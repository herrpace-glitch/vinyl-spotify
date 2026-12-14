import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SidePlayer, type PlayerApi, type PlayerSnapshot } from '../src/player/sidePlayer';
import type { PlaybackState, VinylRecord, SpotifyTrack } from '../src/types';

const t = (id: string): SpotifyTrack => ({ uri: `u:${id}`, name: id, durationMs: 1000, discNumber: 1, trackNumber: 1 });
const record: VinylRecord = {
  source: 'discogs', discogsSideCount: 2,
  sides: [
    { label: 'A', tracks: [t('a1'), t('a2'), t('a3')], durationMs: 3000 },
    { label: 'B', tracks: [t('b1'), t('b2')], durationMs: 2000 },
  ],
};

function setup() {
  const calls: string[] = [];
  let state: PlaybackState | null = null;
  const api: PlayerApi = {
    setShuffle: vi.fn(async () => { calls.push('shuffle'); }),
    setRepeat: vi.fn(async () => { calls.push('repeat'); }),
    playUris: vi.fn(async () => { calls.push('play'); }),
    pause: vi.fn(async () => { calls.push('pause'); }),
    getPlaybackState: vi.fn(async () => state),
  };
  let tick: (() => void) | null = null;
  const player = new SidePlayer(api, {
    setTimer: (fn) => { tick = fn; return 1; },
    clearTimer: () => { tick = null; },
  });
  const snaps: PlayerSnapshot[] = [];
  player.onChange((s) => snaps.push(s));
  const poll = async (s: PlaybackState | null) => { state = s; const fn = tick!; tick = null; fn(); await vi.waitFor(() => expect(api.getPlaybackState).toHaveBeenCalled()); await new Promise((r) => setTimeout(r, 0)); };
  const st = (uri: string | null, isPlaying = true, progressMs = 5000): PlaybackState => ({ itemUri: uri, isPlaying, progressMs, deviceId: 'D' });
  return { api, calls, player, snaps, poll, st, last: () => snaps[snaps.length - 1] };
}

describe('SidePlayer', () => {
  let h: ReturnType<typeof setup>;
  beforeEach(async () => {
    h = setup();
    h.player.load(record, 'D');
    await h.player.playSide(0);
  });

  it('schaltet Shuffle und Repeat aus, bevor die Seite startet', () => {
    expect(h.calls).toEqual(['shuffle', 'repeat', 'play']);
    expect(h.api.playUris).toHaveBeenCalledWith(['u:a1', 'u:a2', 'u:a3'], 'D');
    expect(h.last().status).toBe('playing');
  });

  it('ignoriert einen alten fremden Titel direkt nach dem Start', async () => {
    await h.poll(h.st('u:alt'));
    expect(h.api.pause).not.toHaveBeenCalled();
    expect(h.last().status).toBe('playing');
  });

  it('fremder Titel (Autoplay) nach Seitenstart → pausieren, Seite zu Ende', async () => {
    await h.poll(h.st('u:a3'));
    await h.poll(h.st('u:autoplay'));
    expect(h.api.pause).toHaveBeenCalled();
    expect(h.last().status).toBe('sideEnded');
  });

  it('letzter Titel gestoppt bei 0 → Seite zu Ende', async () => {
    await h.poll(h.st('u:a3'));
    await h.poll(h.st('u:a3', false, 0));
    expect(h.last().status).toBe('sideEnded');
  });

  it('nach dem letzten Titel springt Spotify pausiert auf den ersten → Seite zu Ende', async () => {
    await h.poll(h.st('u:a3'));
    await h.poll(h.st('u:a1', false, 0));
    expect(h.last().status).toBe('sideEnded');
  });

  it('Pause mitten in der Seite ist nur Pause', async () => {
    await h.poll(h.st('u:a2'));
    await h.poll(h.st('u:a2', false, 90_000));
    expect(h.last().status).toBe('paused');
  });

  it('Überspringen innerhalb der Seite bleibt playing', async () => {
    await h.poll(h.st('u:a1'));
    await h.poll(h.st('u:a3'));
    expect(h.last().status).toBe('playing');
    expect(h.last().currentUri).toBe('u:a3');
  });

  it('attach übernimmt eine laufende Seite ohne Neustart und hält am Seitenende an', async () => {
    const g = setup();
    g.player.load(record, 'D');
    await g.player.attach(0, 'u:a2');
    expect(g.api.playUris).not.toHaveBeenCalled();
    expect(g.calls).toEqual(['shuffle', 'repeat']);
    expect(g.last()).toMatchObject({ status: 'playing', sideIndex: 0, currentUri: 'u:a2' });
    await g.poll(g.st('u:b1')); // Spotify spielt im Album einfach weiter
    expect(g.api.pause).toHaveBeenCalled();
    expect(g.last().status).toBe('sideEnded');
  });

  it('erkennt einen Titel der Seite auch an Name und Länge, wenn Spotify eine andere ID meldet', async () => {
    await h.poll({ ...h.st('u:a2-de'), itemName: 'a2', itemDurationMs: 1000 });
    expect(h.api.pause).not.toHaveBeenCalled();
    expect(h.last()).toMatchObject({ status: 'playing', currentUri: 'u:a2' });
    await h.poll({ ...h.st('u:fremd'), itemName: 'Autoplay', itemDurationMs: 200_000 });
    expect(h.last().status).toBe('sideEnded');
  });

  it('wartet geduldig, solange der alte Titel pausiert ist (Lautsprecher wacht auf)', async () => {
    for (let i = 0; i < 12; i++) await h.poll(h.st('u:alt', false, 30_000));
    expect(h.last().status).toBe('playing');
  });

  it('meldet erst nach ~25 s fremder Wiedergabe, dass die Seite nicht startet', async () => {
    for (let i = 0; i < 9; i++) await h.poll(h.st('u:alt'));
    expect(h.last().status).toBe('playing');
    await h.poll(h.st('u:alt'));
    expect(h.last().status).toBe('error');
  });

  it('pause stops Spotify and shows paused', async () => {
    await h.poll(h.st('u:a2', true, 42_000));
    await h.player.pause();
    expect(h.api.pause).toHaveBeenCalled();
    expect(h.last().status).toBe('paused');
  });

  it('resume continues the same track at the same spot, on the chosen speaker', async () => {
    await h.poll(h.st('u:a2', true, 42_000));
    await h.player.pause();
    await h.player.resume();
    expect(h.api.playUris).toHaveBeenLastCalledWith(['u:a1', 'u:a2', 'u:a3'], 'D', { offsetUri: 'u:a2', positionMs: 42_000 });
    expect(h.last().status).toBe('playing');
  });

  it('resume with nothing played yet starts the side from the top', async () => {
    await h.player.resume();
    expect(h.api.playUris).toHaveBeenLastCalledWith(['u:a1', 'u:a2', 'u:a3'], 'D');
  });

  it('flip spielt die nächste Seite, nach der letzten ist die Platte zu Ende', async () => {
    await h.player.flip();
    expect(h.api.playUris).toHaveBeenLastCalledWith(['u:b1', 'u:b2'], 'D');
    expect(h.last().sideIndex).toBe(1);
    await h.player.flip();
    expect(h.last().status).toBe('recordEnded');
  });
});

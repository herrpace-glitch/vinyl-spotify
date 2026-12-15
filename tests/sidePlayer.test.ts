import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SidePlayer, type PlayerApi, type PlayerSnapshot } from '../src/player/sidePlayer';
import type { PlaybackState, VinylRecord, SpotifyTrack } from '../src/types';

const t = (id: string): SpotifyTrack => ({ uri: `u:${id}`, name: id, durationMs: 1000, discNumber: 1, trackNumber: 1 });
const record: VinylRecord = {
  source: 'discogs', discogsSideCount: 2, leftOut: 0,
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

  it('turns off shuffle and repeat before the side starts', () => {
    expect(h.calls).toEqual(['shuffle', 'repeat', 'play']);
    expect(h.api.playUris).toHaveBeenCalledWith(['u:a1', 'u:a2', 'u:a3'], 'D');
    expect(h.last().status).toBe('playing');
  });

  it('still plays the side when Spotify refuses shuffle or repeat (403)', async () => {
    const g = setup();
    vi.mocked(g.api.setShuffle).mockRejectedValueOnce(new Error('Shuffle failed (403)'));
    vi.mocked(g.api.setRepeat).mockRejectedValueOnce(new Error('Repeat failed (403)'));
    g.player.load(record, 'D');
    await g.player.playSide(0);
    expect(g.api.playUris).toHaveBeenCalled();
    expect(g.last().status).toBe('playing');
  });

  it('ignores an old other track right after starting', async () => {
    await h.poll(h.st('u:alt'));
    expect(h.api.pause).not.toHaveBeenCalled();
    expect(h.last().status).toBe('playing');
  });

  it('other track (Autoplay) after the side started → pause, side over', async () => {
    await h.poll(h.st('u:a3'));
    await h.poll(h.st('u:autoplay'));
    expect(h.api.pause).toHaveBeenCalled();
    expect(h.last().status).toBe('sideEnded');
  });

  it('last track stopped at 0 → side over', async () => {
    await h.poll(h.st('u:a3'));
    await h.poll(h.st('u:a3', false, 0));
    expect(h.last().status).toBe('sideEnded');
  });

  it('after the last track Spotify jumps paused to the first → side over', async () => {
    await h.poll(h.st('u:a3'));
    await h.poll(h.st('u:a1', false, 0));
    expect(h.last().status).toBe('sideEnded');
  });

  it('pausing mid-side is just a pause', async () => {
    await h.poll(h.st('u:a2'));
    await h.poll(h.st('u:a2', false, 90_000));
    expect(h.last().status).toBe('paused');
  });

  it('skipping within the side stays playing', async () => {
    await h.poll(h.st('u:a1'));
    await h.poll(h.st('u:a3'));
    expect(h.last().status).toBe('playing');
    expect(h.last().currentUri).toBe('u:a3');
  });

  it('attach takes over a playing side without restart and stops at the side end', async () => {
    const g = setup();
    g.player.load(record, 'D');
    await g.player.attach(0, 'u:a2');
    expect(g.api.playUris).not.toHaveBeenCalled();
    expect(g.calls).toEqual(['shuffle', 'repeat']);
    expect(g.last()).toMatchObject({ status: 'playing', sideIndex: 0, currentUri: 'u:a2' });
    await g.poll(g.st('u:b1')); // Spotify simply plays on through the album
    expect(g.api.pause).toHaveBeenCalled();
    expect(g.last().status).toBe('sideEnded');
  });

  it('recognizes a side track by name and length when Spotify reports another ID', async () => {
    await h.poll({ ...h.st('u:a2-de'), itemName: 'a2', itemDurationMs: 1000 });
    expect(h.api.pause).not.toHaveBeenCalled();
    expect(h.last()).toMatchObject({ status: 'playing', currentUri: 'u:a2' });
    await h.poll({ ...h.st('u:fremd'), itemName: 'Autoplay', itemDurationMs: 200_000 });
    expect(h.last().status).toBe('sideEnded');
  });

  it('waits patiently while the old track is paused (speaker waking up)', async () => {
    for (let i = 0; i < 12; i++) await h.poll(h.st('u:alt', false, 30_000));
    expect(h.last().status).toBe('playing');
  });

  it('reports a failed start only after ~25 s of other music', async () => {
    for (let i = 0; i < 9; i++) await h.poll(h.st('u:alt'));
    expect(h.last().status).toBe('playing');
    await h.poll(h.st('u:alt'));
    expect(h.last().status).toBe('error');
  });

  it('offers the flip in the last 20 seconds of a side', async () => {
    const long = { ...record, sides: [
      { label: 'A', tracks: [{ ...t('a1'), durationMs: 200_000 }, { ...t('a2'), durationMs: 240_000 }], durationMs: 440_000 },
      record.sides[1],
    ] };
    const g = setup();
    g.player.load(long, 'D');
    await g.player.playSide(0);
    await g.poll(g.st('u:a1', true, 195_000));
    expect(g.last().nearEnd).toBeFalsy();          // first track ending is not the side ending
    await g.poll(g.st('u:a2', true, 100_000));
    expect(g.last().nearEnd).toBeFalsy();
    await g.poll(g.st('u:a2', true, 222_000));
    expect(g.last()).toMatchObject({ status: 'playing', nearEnd: true });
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

  it('flip plays the next side; after the last one the record is over', async () => {
    await h.player.flip();
    expect(h.api.playUris).toHaveBeenLastCalledWith(['u:b1', 'u:b2'], 'D');
    expect(h.last().sideIndex).toBe(1);
    await h.player.flip();
    expect(h.last().status).toBe('recordEnded');
  });
});

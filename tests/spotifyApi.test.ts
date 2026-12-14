import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/spotify/http', () => ({ spotifyFetch: vi.fn() }));

import { spotifyFetch } from '../src/spotify/http';
import { getAlbumTracks, getPlaybackState, playUris, getDevices, transferPlayback, SpotifyError } from '../src/spotify/api';

const sf = vi.mocked(spotifyFetch);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const track = (i: number) => ({ uri: `spotify:track:${i}`, name: `T${i}`, duration_ms: 1000, disc_number: 1, track_number: i });

describe('spotify api', () => {
  beforeEach(() => sf.mockReset());

  it('lädt Album-Titel über mehrere Seiten', async () => {
    sf.mockResolvedValueOnce(json({ items: Array.from({ length: 50 }, (_, i) => track(i)), next: 'https://api.spotify.com/v1/albums/X/tracks?offset=50&limit=50' }))
      .mockResolvedValueOnce(json({ items: Array.from({ length: 12 }, (_, i) => track(50 + i)), next: null }));
    const tracks = await getAlbumTracks('X');
    expect(tracks).toHaveLength(62);
    expect(tracks[61].uri).toBe('spotify:track:61');
    expect(sf.mock.calls[0][0]).toBe('albums/X/tracks?limit=50&market=from_token');
    expect(sf.mock.calls[1][0]).toBe('albums/X/tracks?offset=50&limit=50');
  });

  it('getDevices behält gesperrte Geräte, markiert sie aber', async () => {
    sf.mockResolvedValueOnce(json({ devices: [
      { id: 'A', name: 'Box', type: 'Speaker', is_active: false, is_restricted: true },
      { id: null, name: 'Ohne ID', type: 'Speaker', is_active: false, is_restricted: false },
    ] }));
    expect(await getDevices()).toEqual([{ id: 'A', name: 'Box', type: 'Speaker', isActive: false, isRestricted: true }]);
  });

  it('transferPlayback moves playback to the chosen speaker', async () => {
    sf.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await transferPlayback('SPK', true);
    expect(sf.mock.calls[0][0]).toBe('me/player');
    expect(sf.mock.calls[0][1]).toMatchObject({ method: 'PUT' });
    expect(JSON.parse(String(sf.mock.calls[0][1]!.body))).toEqual({ device_ids: ['SPK'], play: true });
  });

  it('getPlaybackState bei 204 → null', async () => {
    sf.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await getPlaybackState()).toBeNull();
  });

  it('getPlaybackState liefert das Album des laufenden Titels', async () => {
    sf.mockResolvedValueOnce(json({ is_playing: true, progress_ms: 10, device: { id: 'D' },
      item: { type: 'track', uri: 'u:1', name: 'Song', album: { id: 'AL', name: 'Platte', artists: [{ name: 'Band' }], images: [], release_date: '1999-01-01' } } }));
    const s = await getPlaybackState();
    expect(s?.album?.id).toBe('AL');
    expect(s?.album?.artists).toEqual(['Band']);
  });

  it('getPlaybackState bei Podcast → album null', async () => {
    sf.mockResolvedValueOnce(json({ is_playing: true, progress_ms: 10, item: { type: 'episode', uri: 'e:1', name: 'Folge' } }));
    expect((await getPlaybackState())?.album).toBeNull();
  });

  it('playUris sendet die URIs an das Gerät', async () => {
    sf.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await playUris(['spotify:track:1', 'spotify:track:2'], 'DEV');
    expect(sf.mock.calls[0][0]).toBe('me/player/play?device_id=DEV');
    expect(JSON.parse(String(sf.mock.calls[0][1]!.body))).toEqual({ uris: ['spotify:track:1', 'spotify:track:2'] });
  });

  it('playUris can resume at a track and position', async () => {
    sf.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await playUris(['u1', 'u2'], 'DEV', { offsetUri: 'u2', positionMs: 1234 });
    expect(JSON.parse(String(sf.mock.calls[0][1]!.body))).toEqual({ uris: ['u1', 'u2'], offset: { uri: 'u2' }, position_ms: 1234 });
  });

  it('wirft SpotifyError mit reason NO_ACTIVE_DEVICE', async () => {
    sf.mockResolvedValueOnce(json({ error: { status: 404, message: 'Player command failed', reason: 'NO_ACTIVE_DEVICE' } }, 404));
    const err = await playUris(['x'], 'DEV').catch((e) => e);
    expect(err).toBeInstanceOf(SpotifyError);
    expect(err.reason).toBe('NO_ACTIVE_DEVICE');
  });
});

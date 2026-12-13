import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/spotify/auth', () => ({
  getAccessToken: vi.fn(async () => 'OLD'),
  forceRefresh: vi.fn(async () => 'NEW'),
}));

import { spotifyFetch } from '../src/spotify/http';
import { forceRefresh } from '../src/spotify/auth';

describe('spotifyFetch', () => {
  beforeEach(() => { vi.restoreAllMocks(); vi.mocked(forceRefresh).mockClear(); });

  it('setzt den Bearer-Token und die Basis-URL', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await spotifyFetch('me/player/devices');
    expect(f.mock.calls[0][0]).toBe('https://api.spotify.com/v1/me/player/devices');
    expect(new Headers((f.mock.calls[0][1] as RequestInit).headers).get('Authorization')).toBe('Bearer OLD');
  });

  it('erneuert bei 401 genau einmal und wiederholt', async () => {
    const f = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const res = await spotifyFetch('me');
    expect(res.status).toBe(200);
    expect(forceRefresh).toHaveBeenCalledTimes(1);
    expect(new Headers((f.mock.calls[1][1] as RequestInit).headers).get('Authorization')).toBe('Bearer NEW');
  });

  it('gibt beim zweiten 401 die Antwort zurück', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }));
    const res = await spotifyFetch('me');
    expect(res.status).toBe(401);
    expect(forceRefresh).toHaveBeenCalledTimes(1);
  });

  it('wartet bei langer Sperre nicht, sondern gibt 429 sofort zurück', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 429, headers: { 'Retry-After': '600' } }));
    expect((await spotifyFetch('me')).status).toBe(429);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('wartet bei 429 laut Retry-After und wiederholt einmal', async () => {
    vi.useFakeTimers();
    const f = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '2' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const p = spotifyFetch('me');
    await vi.advanceTimersByTimeAsync(1999);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).status).toBe(200);
    vi.useRealTimers();
  });
});

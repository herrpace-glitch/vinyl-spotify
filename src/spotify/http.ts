import { getAccessToken, forceRefresh } from './auth';

const BASE = 'https://api.spotify.com/v1/';

const MAX_WAIT_S = 5;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(path: string, init: RequestInit, token: string | null): Promise<Response> {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(BASE + path, { ...init, headers });
}

/**
 * Calls the Spotify Web API.
 * 401 → refresh access once and retry. 429 → wait per Retry-After and retry once.
 */
export type SpotifyInit = RequestInit & {
  /** On 429, don't wait; return the response right away (for background loading). */
  noRetry?: boolean;
};

export async function spotifyFetch(path: string, init: SpotifyInit = {}): Promise<Response> {
  let res = await send(path, init, await getAccessToken());

  if (res.status === 401) {
    const fresh = await forceRefresh();
    if (!fresh) return res;
    res = await send(path, init, fresh);
  }

  if (res.status === 429 && !init.noRetry) {
    const seconds = Number(res.headers.get('Retry-After') ?? '1');
    // Only wait briefly; on long blocks, report right away instead of hanging silently.
    if (!Number.isFinite(seconds) || seconds > MAX_WAIT_S) return res;
    await sleep(seconds * 1000);
    res = await send(path, init, await getAccessToken());
  }

  return res;
}

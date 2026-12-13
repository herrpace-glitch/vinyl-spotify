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
 * Ruft die Spotify Web API auf.
 * 401 → einmal Zugang erneuern und wiederholen. 429 → laut Retry-After warten und einmal wiederholen.
 */
export type SpotifyInit = RequestInit & {
  /** Bei 429 nicht warten, sondern die Antwort sofort zurückgeben (für Hintergrund-Ladevorgänge). */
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
    // Nur kurz warten; bei langen Sperren lieber gleich Bescheid geben als stumm hängen.
    if (!Number.isFinite(seconds) || seconds > MAX_WAIT_S) return res;
    await sleep(seconds * 1000);
    res = await send(path, init, await getAccessToken());
  }

  return res;
}

import { spotifyFetch } from '../spotify/http';
import { SpotifyError } from '../spotify/api';
import type { SpotifyAlbum } from '../types';

const CACHE_KEY = 'vs.crate.cache';

export function toAlbum(a: any): SpotifyAlbum {
  return {
    id: a.id,
    name: a.name,
    artists: (a.artists ?? []).map((x: any) => x.name),
    imageUrl: a.images?.[0]?.url ?? null,
    totalTracks: a.total_tracks ?? 0,
    albumType: a.album_type,
    year: String(a.release_date ?? '').slice(0, 4),
  };
}

const META_KEY = 'vs.crate.meta';
const CHECKED_KEY = 'vs.crate.checkedAt';
const FRESH_MS = 10 * 60_000;

interface Meta { total: number; firstId: string | null }

function readMeta(): Meta | null {
  try { return JSON.parse(localStorage.getItem(META_KEY) ?? 'null'); } catch { return null; }
}

/**
 * Saved albums, most recently saved first. Gentle on Spotify:
 * - no request within 10 minutes of the last check,
 * - otherwise only the first page; if count and newest album match, the cached library stays,
 * - if Spotify throttles (429), the cached library stays, without waiting.
 * onPage reports every newly loaded page.
 */
export async function loadSavedAlbums(onPage?: (soFar: SpotifyAlbum[]) => void): Promise<SpotifyAlbum[]> {
  const cache = cachedAlbums();
  const meta = readMeta();
  const checkedAt = Number(localStorage.getItem(CHECKED_KEY) ?? 0);
  if (cache.length && meta && Date.now() - checkedAt < FRESH_MS) return cache;

  const albums: SpotifyAlbum[] = [];
  let path: string | null = 'me/albums?limit=50';
  let first = true;
  let total = 0;
  while (path) {
    const res = await spotifyFetch(path, { noRetry: true });
    if (res.status === 401 || res.status === 403) {
      throw new SpotifyError(res.status, 'SCOPE', 'Your crate needs one more sign-in.');
    }
    if (res.status === 429 && cache.length) return cache;
    if (!res.ok) throw new SpotifyError(res.status, '', `Loading your library failed (${res.status})`);
    const data: any = await res.json();
    total = Number(data.total ?? 0);
    const page = (data.items ?? []).filter((i: any) => i.album).map((i: any) => toAlbum(i.album));

    if (first) {
      first = false;
      const firstId = page[0]?.id ?? null;
      if (meta && cache.length && meta.total === data.total && meta.firstId === firstId) {
        localStorage.setItem(CHECKED_KEY, String(Date.now()));
        return cache;
      }
    }
    albums.push(...page);
    onPage?.(albums.slice());
    path = data.next ? String(data.next).replace('https://api.spotify.com/v1/', '') : null;
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(albums));
    localStorage.setItem(META_KEY, JSON.stringify({ total, firstId: albums[0]?.id ?? null }));
    localStorage.setItem(CHECKED_KEY, String(Date.now()));
  } catch { /* Speicher voll: egal */ }
  return albums;
}

/** Last loaded library, so the start page can show something right away. */
export function cachedAlbums(): SpotifyAlbum[] {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]'); } catch { return []; }
}

/** Random pick, avoiding the record shown right now. */
export function blindPick<T>(items: T[], current: number, rand: () => number = Math.random): number {
  if (items.length <= 1) return 0;
  let i = Math.floor(rand() * (items.length - 1));
  if (i >= current) i++;
  return i;
}

/** Random number in [0, 1) from the browser's cryptographic generator (better dice than Math.random). */
export function strongRandom(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 2 ** 32;
}

const artistOf = (a: SpotifyAlbum) => (a.artists[0] ?? '').toLowerCase() || `#${a.id}`;

/**
 * The crate: 3 of the last 5 records you played, then random picks from your library up to 5.
 * Random picks choose an artist first, then one of their albums, so every artist has the same chance
 * however many albums they have. They skip artists you played recently and never repeat an artist.
 * Only if there aren't enough artists do further albums fill the gap.
 */
export function crateSelection(library: SpotifyAlbum[], recent: SpotifyAlbum[], rand: () => number = strongRandom): SpotifyAlbum[] {
  const shuffle = <T>(xs: T[]) => {
    const a = xs.slice();
    for (let i = a.length - 1; i > 0; i--) { // Fisher–Yates
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const picked = shuffle(recent.slice(0, 5)).slice(0, 3);
  const takenIds = new Set([...recent.slice(0, 5), ...picked].map((a) => a.id));
  const recentArtists = new Set(recent.slice(0, 5).map(artistOf));

  const byArtist = new Map<string, SpotifyAlbum[]>();
  for (const a of library) {
    if (takenIds.has(a.id)) continue;
    const key = artistOf(a);
    byArtist.set(key, [...(byArtist.get(key) ?? []), a]);
  }
  const fresh = shuffle([...byArtist.keys()].filter((k) => !recentArtists.has(k)));
  const stale = shuffle([...byArtist.keys()].filter((k) => recentArtists.has(k)));

  const result = [...picked];
  for (const artist of [...fresh, ...stale]) {
    if (result.length >= 5) break;
    const albums = byArtist.get(artist)!;
    result.push(albums[Math.floor(rand() * albums.length)]);
  }
  // Not enough artists: fill with any remaining albums.
  if (result.length < 5) {
    const used = new Set(result.map((a) => a.id));
    result.push(...shuffle(library.filter((a) => !used.has(a.id))).slice(0, 5 - result.length));
  }
  return result;
}

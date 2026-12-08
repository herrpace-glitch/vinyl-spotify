import type { DiscogsTrack } from '../types';
import { flattenTracklist, hasSides } from './positions';

const BASE = 'https://api.discogs.com';
export const DISCOGS_TOKEN_KEY = 'vs.discogs.token';

export function getDiscogsToken(): string | null {
  return localStorage.getItem(DISCOGS_TOKEN_KEY);
}
export function setDiscogsToken(token: string | null): void {
  if (token) localStorage.setItem(DISCOGS_TOKEN_KEY, token.trim());
  else localStorage.removeItem(DISCOGS_TOKEN_KEY);
}

// Token als URL-Parameter: einfache GET-Anfrage ohne eigene Header → keine CORS-Vorabfrage.
async function get(path: string, params: Record<string, string>, token: string): Promise<any> {
  const qs = new URLSearchParams({ ...params, token });
  const res = await fetch(`${BASE}${path}?${qs}`);
  if (!res.ok) throw new Error(`Discogs ${res.status}`);
  return res.json();
}

export interface DiscogsResult { tracks: DiscogsTrack[]; url: string }

/**
 * Sucht die Vinyl-Tracklist zu Künstler + Album.
 * 1. Master-Eintrag (dessen Tracklist ist die der Hauptausgabe). 2. Sonst erste Vinyl-Ausgabe.
 * Kein Treffer oder keine Seiten → null.
 */
export async function findVinylTracklist(artist: string, album: string, token: string): Promise<DiscogsResult | null> {
  const query = { artist, release_title: album, per_page: '5' };

  const masters = await get('/database/search', { ...query, type: 'master' }, token);
  const master = masters.results?.[0];
  if (master) {
    const m = await get(`/masters/${master.id}`, {}, token);
    const tracks = flattenTracklist(m.tracklist);
    if (hasSides(tracks)) return { tracks, url: m.uri ?? `https://www.discogs.com/master/${master.id}` };
  }

  const releases = await get('/database/search', { ...query, type: 'release', format: 'Vinyl' }, token);
  const release = releases.results?.[0];
  if (release) {
    const r = await get(`/releases/${release.id}`, {}, token);
    const tracks = flattenTracklist(r.tracklist);
    if (hasSides(tracks)) return { tracks, url: r.uri ?? `https://www.discogs.com/release/${release.id}` };
  }
  return null;
}

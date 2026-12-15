import type { DiscogsTrack } from '../types';
import { flattenTracklist, hasSides } from './positions';
import { sizeFromFormats, type RecordSize } from '../record/size';

const BASE = 'https://api.discogs.com';
export const DISCOGS_TOKEN_KEY = 'vs.discogs.token';

export function getDiscogsToken(): string | null {
  return localStorage.getItem(DISCOGS_TOKEN_KEY);
}
export function setDiscogsToken(token: string | null): void {
  if (token) localStorage.setItem(DISCOGS_TOKEN_KEY, token.trim());
  else localStorage.removeItem(DISCOGS_TOKEN_KEY);
}

// Token as URL parameter: a simple GET without custom headers, so no CORS preflight.
async function get(path: string, params: Record<string, string>, token: string): Promise<any> {
  const qs = new URLSearchParams({ ...params, token });
  const res = await fetch(`${BASE}${path}?${qs}`);
  if (!res.ok) throw new Error(`Discogs ${res.status}`);
  return res.json();
}

// Words that mark an edition rather than the album itself.
const EDITION = /\b(deluxe|edition|remaster(ed)?|expanded|anniversary|legacy|super|bonus|reissue|special|collector'?s?|version|mono|stereo|\d{4}\s+mix)\b/i;

/**
 * The album title without edition suffixes, to find the original vinyl release:
 * "Abbey Road (Remastered)" → "Abbey Road", "Back In Black - 2003 Remaster" → "Back In Black".
 * Brackets without such words stay: "(What's the Story) Morning Glory?".
 */
export function baseAlbumTitle(name: string): string {
  let t = name;
  t = t.replace(/\s*[([][^)\]]*[)\]]/g, (m) => (EDITION.test(m) ? '' : m));
  t = t.replace(/\s+[-–]\s+(.*)$/, (m, rest: string) => (EDITION.test(rest) ? '' : m));
  return t.trim() || name;
}

export interface DiscogsResult { tracks: DiscogsTrack[]; url: string; size: RecordSize | null }

/**
 * Finds the vinyl tracklist for artist + album.
 * 1. The master release (its tracklist is the main release's). 2. Otherwise the first vinyl release.
 * No match or no sides → null.
 */
export async function findVinylTracklist(artist: string, album: string, token: string): Promise<DiscogsResult | null> {
  const query = { artist, release_title: baseAlbumTitle(album), per_page: '5' };

  const masters = await get('/database/search', { ...query, type: 'master' }, token);
  const master = masters.results?.[0];
  if (master) {
    const m = await get(`/masters/${master.id}`, {}, token);
    const tracks = flattenTracklist(m.tracklist);
    if (hasSides(tracks)) return { tracks, url: m.uri ?? `https://www.discogs.com/master/${master.id}`, size: sizeFromFormats(master.format ?? []) };
  }

  const releases = await get('/database/search', { ...query, type: 'release', format: 'Vinyl' }, token);
  const release = releases.results?.[0];
  if (release) {
    const r = await get(`/releases/${release.id}`, {}, token);
    const tracks = flattenTracklist(r.tracklist);
    if (hasSides(tracks)) {
      const formats = (r.formats ?? []).flatMap((f: any) => [f.name, ...(f.descriptions ?? [])]).concat(release.format ?? []);
      return { tracks, url: r.uri ?? `https://www.discogs.com/release/${release.id}`, size: sizeFromFormats(formats) };
    }
  }
  return null;
}

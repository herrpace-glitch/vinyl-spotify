import type { SpotifyTrack, DiscogsTrack } from '../types';
import { parseSide } from '../discogs/positions';

/** Makes titles comparable: suffixes like "- Remastered 2009", "(feat. …)", "[Bonus]" are dropped. */
export function normalizeTitle(s: string): string {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+-\s+.*$/, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\((?:feat|ft|with|remaster|live|mono|stereo|demo|bonus|single|edit|radio)[^)]*\)/gi, '')
    .replace(/[^a-z0-9]/g, '');
}

/** Share of the vinyl tracklist that must be found on Spotify, otherwise it's probably the wrong release. */
const MIN_FOUND = 0.6;

/**
 * Assigns Spotify tracks to the sides of the vinyl release (map uri → side letter).
 * 1. same title, 2. by order if the counts match,
 * 3. a gap between two tracks of the same side gets that side.
 * Everything else isn't on the vinyl (deluxe extras, demos, bonus tracks) and is left out of the map.
 * If too little of the vinyl tracklist is found → null.
 */
export function matchTracks(spotify: SpotifyTrack[], discogs: DiscogsTrack[]): Map<string, string> | null {
  const withSides = discogs
    .map((d) => ({ side: parseSide(d.position), key: normalizeTitle(d.title) }))
    .filter((d): d is { side: string; key: string } => d.side !== null);
  if (withSides.length === 0 || spotify.length === 0) return null;

  const sides: (string | null)[] = spotify.map(() => null);
  const used = new Set<number>();

  spotify.forEach((t, i) => {
    const key = normalizeTitle(t.name);
    const j = withSides.findIndex((d, idx) => !used.has(idx) && d.key === key && key !== '');
    if (j >= 0) { used.add(j); sides[i] = withSides[j].side; }
  });

  if (sides.some((s) => s === null) && spotify.length === withSides.length) {
    return new Map(spotify.map((t, i) => [t.uri, withSides[i].side]));
  }

  // A gap between two tracks of the same side belongs to that side (e.g. a slightly different title).
  const titleMatched = sides.slice();
  for (let i = 0; i < sides.length; i++) {
    if (sides[i] !== null) continue;
    const prev = titleMatched.slice(0, i).reverse().find((s) => s !== null) ?? null;
    const next = titleMatched.slice(i + 1).find((s) => s !== null) ?? null;
    if (prev !== null && prev === next) sides[i] = prev;
  }

  if (titleMatched.filter((s) => s !== null).length < withSides.length * MIN_FOUND) return null;

  const map = new Map<string, string>();
  spotify.forEach((t, i) => { if (sides[i] !== null) map.set(t.uri, sides[i]!); });
  return map;
}

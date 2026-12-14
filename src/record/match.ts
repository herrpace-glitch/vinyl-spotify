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

/**
 * Assigns every Spotify track a side (map uri → side letter).
 * 1. same title, 2. by order if the counts match,
 * 3. gaps between two tracks of the same side get that side, 4. tracks after the last match → last side.
 * Bleibt etwas offen → null.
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

  const lastSide = withSides[withSides.length - 1].side;
  for (let i = 0; i < sides.length; i++) {
    if (sides[i] !== null) continue;
    const prev = sides.slice(0, i).reverse().find((s) => s !== null) ?? null;
    const nextIdx = sides.findIndex((s, k) => k > i && s !== null);
    if (nextIdx === -1) { sides[i] = prev ?? lastSide; continue; } // Bonus am Ende
    const next = sides[nextIdx];
    if (prev === null && i === 0) { sides[i] = next; continue; }    // Intro vor dem ersten Treffer
    if (prev !== null && prev === next) { sides[i] = prev; continue; }
    return null;
  }

  return new Map(spotify.map((t, i) => [t.uri, sides[i]!]));
}

import type { SpotifyTrack, DiscogsTrack, Side, VinylRecord } from '../types';
import { parseSide } from '../discogs/positions';
import { matchTracks } from './match';

const sum = (tracks: SpotifyTrack[]) => tracks.reduce((a, t) => a + t.durationMs, 0);
const side = (label: string, tracks: SpotifyTrack[]): Side => ({ label, tracks, durationMs: sum(tracks) });

/** Teilt zwischen zwei Titeln, möglichst nah an der Hälfte der Gesamtdauer. */
export function splitByDuration(tracks: SpotifyTrack[]): Side[] {
  if (tracks.length <= 1) return [side('A', tracks)];
  const half = sum(tracks) / 2;
  let best = 1;
  let bestDiff = Infinity;
  let acc = 0;
  for (let k = 1; k < tracks.length; k++) {
    acc += tracks[k - 1].durationMs;
    const diff = Math.abs(acc - half);
    if (diff < bestDiff) { bestDiff = diff; best = k; }
  }
  return [side('A', tracks.slice(0, best)), side('B', tracks.slice(best))];
}

export function buildRecord(spotify: SpotifyTrack[], discogs: DiscogsTrack[] | null, mode: 'vinyl' | 'halves'): VinylRecord {
  const byDuration = (discogsSideCount: number | null): VinylRecord =>
    ({ sides: splitByDuration(spotify), source: 'duration', discogsSideCount });

  if (!discogs) return byDuration(null);
  const map = matchTracks(spotify, discogs);
  if (!map) return byDuration(null);

  // Seitenreihenfolge wie auf Discogs
  const order: string[] = [];
  for (const d of discogs) {
    const s = parseSide(d.position);
    if (s && !order.includes(s)) order.push(s);
  }
  const sides = order
    .map((label) => side(label, spotify.filter((t) => map.get(t.uri) === label)))
    .filter((s) => s.tracks.length > 0);

  if (mode === 'halves' && sides.length > 2) return byDuration(sides.length);
  return { sides, source: 'discogs', discogsSideCount: sides.length };
}

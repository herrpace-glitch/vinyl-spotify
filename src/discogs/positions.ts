import type { DiscogsTrack } from '../types';

/**
 * Seitenbuchstabe aus einer Discogs-Position: "A1" → "A", "B2a" → "B", "A" → "A", "AA1" → "AA".
 * Keine Vinyl-Seite ("1", "CD1-1", "") → null.
 */
export function parseSide(position: string): string | null {
  const m = /^([A-Z])(\1)?(?:[-.]?\d+(?:[a-z]|\.\d+)?|[a-z])?$/i.exec(position.trim());
  if (!m) return null;
  return (m[1] + (m[2] ?? '')).toUpperCase();
}

export function parseDuration(d: string | undefined | null): number | null {
  if (!d) return null;
  const parts = d.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/** Überschriften entfernen, Index-Tracks durch ihre Teil-Titel ersetzen. */
export function flattenTracklist(raw: any[]): DiscogsTrack[] {
  const out: DiscogsTrack[] = [];
  for (const t of raw ?? []) {
    if (t.type_ === 'heading') continue;
    if (t.type_ === 'index' && Array.isArray(t.sub_tracks) && t.sub_tracks.length) {
      out.push(...flattenTracklist(t.sub_tracks));
      continue;
    }
    out.push({ position: String(t.position ?? ''), title: String(t.title ?? ''), durationSec: parseDuration(t.duration) });
  }
  return out;
}

/** true, wenn die Tracklist echte Vinyl-Seiten hat (mind. 2 Seiten, fast alle Titel mit Seite). */
export function hasSides(tracks: DiscogsTrack[]): boolean {
  if (tracks.length === 0) return false;
  const sides = tracks.map((t) => parseSide(t.position));
  const withSide = sides.filter(Boolean).length;
  return withSide >= tracks.length * 0.8 && new Set(sides.filter(Boolean)).size >= 2;
}

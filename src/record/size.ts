import type { SpotifyAlbum } from '../types';
import { isSingle } from './single';

/** Record diameter in inches. */
export type RecordSize = 7 | 10 | 12;

/** Max tracks Spotify lists as "single" (EP) that we show as a 10-inch when Discogs doesn't know better. */
const MAX_EP_TRACKS = 8;
const KEY = 'vs.record.sizes';

/** Size from Discogs format descriptions ('7"', '10"', '12"', 'LP'). Null if none or mixed. */
export function sizeFromFormats(formats: string[]): RecordSize | null {
  const sizes = new Set<RecordSize>();
  for (const f of formats) {
    const m = /^\s*(7|10|12)\s*("|''|”|inch)/i.exec(f);
    if (m) sizes.add(Number(m[1]) as RecordSize);
  }
  if (sizes.size === 0 && formats.some((f) => /^LP$/i.test(f.trim()))) return 12;
  return sizes.size === 1 ? [...sizes][0] : null;
}

function sizes(): Record<string, RecordSize> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; }
}

/** Remember the size Discogs gave for an album (the shelf has no Discogs lookups of its own). */
export function rememberSize(albumId: string, size: RecordSize): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...sizes(), [albumId]: size })); } catch { /* full: fine */ }
}

export function knownSize(albumId: string): RecordSize | null {
  return sizes()[albumId] ?? null;
}

/**
 * The record's size: what Discogs says, else what it said earlier, else a guess from Spotify:
 * single with up to 4 tracks → 7", EP (single with 5–8 tracks) → 10", everything else → 12".
 */
export function recordSize(album: SpotifyAlbum, discogs?: RecordSize | null): RecordSize {
  if (discogs) return discogs;
  const known = knownSize(album.id);
  if (known) return known;
  if (isSingle(album)) return 7;
  if (album.albumType === 'single' && album.totalTracks <= MAX_EP_TRACKS) return 10;
  return 12;
}

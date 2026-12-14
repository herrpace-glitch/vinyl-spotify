import type { SpotifyTrack } from '../types';
import { normalizeTitle } from './match';

/**
 * Finds a track in a list: by ID, or, if Spotify reports another ID (regional version),
 * by the same name and nearly the same length. Returns the ID from the list.
 */
export function findTrackUri(tracks: SpotifyTrack[], uri: string | null, name?: string | null, durationMs?: number | null): string | null {
  if (!uri) return null;
  if (tracks.some((t) => t.uri === uri)) return uri;
  const key = name ? normalizeTitle(name) : '';
  if (!key) return null;
  const match = tracks.find((t) => normalizeTitle(t.name) === key
    && (durationMs == null || Math.abs(t.durationMs - durationMs) < 3000));
  return match?.uri ?? null;
}

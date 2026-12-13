import type { SpotifyTrack } from '../types';
import { normalizeTitle } from './match';

/**
 * Findet einen Titel in einer Liste: über die ID oder – falls Spotify eine andere ID meldet
 * (Länderversion) – über gleichen Namen und fast gleiche Länge. Gibt die ID aus der Liste zurück.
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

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
    year: String(a.release_date ?? '').slice(0, 4),
  };
}

/** Gespeicherte Alben, zuletzt gespeichert zuerst. onPage meldet jede geladene Seite (für schnellen Start). */
export async function loadSavedAlbums(onPage?: (soFar: SpotifyAlbum[]) => void): Promise<SpotifyAlbum[]> {
  const albums: SpotifyAlbum[] = [];
  let path: string | null = 'me/albums?limit=50';
  while (path) {
    const res = await spotifyFetch(path);
    if (res.status === 401 || res.status === 403) {
      throw new SpotifyError(res.status, 'SCOPE', 'Für deine Plattenkiste braucht die App einmal eine neue Anmeldung.');
    }
    if (!res.ok) throw new SpotifyError(res.status, '', `Bibliothek laden fehlgeschlagen (${res.status})`);
    const data: any = await res.json();
    for (const item of data.items ?? []) if (item.album) albums.push(toAlbum(item.album));
    onPage?.(albums.slice());
    path = data.next ? String(data.next).replace('https://api.spotify.com/v1/', '') : null;
  }
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(albums)); } catch { /* Speicher voll: egal */ }
  return albums;
}

/** Zuletzt geladene Kiste, damit die Startseite sofort etwas zeigt. */
export function cachedAlbums(): SpotifyAlbum[] {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]'); } catch { return []; }
}

/** Zufälliger Griff, möglichst nicht die gerade gezeigte Platte. */
export function blindPick<T>(items: T[], current: number, rand: () => number = Math.random): number {
  if (items.length <= 1) return 0;
  let i = Math.floor(rand() * (items.length - 1));
  if (i >= current) i++;
  return i;
}

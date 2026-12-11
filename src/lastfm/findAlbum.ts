import type { SpotifyAlbum } from '../types';
import { normalizeTitle } from '../record/match';
import { getRegistered, getAlbumChart, type ChartAlbum } from './api';
import { pickSeason, type Season } from './damals';

type Search = (q: string) => Promise<SpotifyAlbum[]>;

const albumKey = (s: string) => normalizeTitle(s.replace(/\((?:[^)]*(?:deluxe|edition|anniversary|expanded|version)[^)]*)\)/gi, ''));

/** Sucht ein Last.fm-Album in Spotify. Nur ein Treffer mit passendem Künstler und Titel zählt. */
export async function findOnSpotify(a: ChartAlbum, search: Search): Promise<SpotifyAlbum | null> {
  const results = await search(`album:${a.name} artist:${a.artist}`);
  const want = albumKey(a.name);
  const artist = normalizeTitle(a.artist);
  return results.find((r) => albumKey(r.name) === want && r.artists.some((x) => normalizeTitle(x) === artist))
    ?? results.find((r) => albumKey(r.name).startsWith(want) && r.artists.some((x) => normalizeTitle(x) === artist))
    ?? null;
}

export interface DamalsPick { album: SpotifyAlbum; season: Season }

/**
 * Zieht eine Platte, die du in einer zufälligen vergangenen Jahreszeit oft gehört hast.
 * Probiert bis zu drei Jahreszeiten und je bis zu fünf Alben.
 */
export async function damalsPick(user: string, key: string, search: Search, rand: () => number = Math.random): Promise<DamalsPick | null> {
  const registered = await getRegistered(user, key);
  for (let attempt = 0; attempt < 3; attempt++) {
    const season = pickSeason(registered, Date.now(), rand);
    const chart = (await getAlbumChart(user, season.fromSec, season.toSec, key))
      .filter((a) => a.playcount >= 3)
      .slice(0, 15);
    const shuffled = chart.map((a) => [rand(), a] as const).sort((x, y) => x[0] - y[0]).map(([, a]) => a);
    for (const a of shuffled.slice(0, 5)) {
      const album = await findOnSpotify(a, search);
      if (album) return { album, season };
    }
  }
  return null;
}

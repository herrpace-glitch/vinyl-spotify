export interface SpotifyAlbum {
  id: string;
  name: string;
  artists: string[];
  imageUrl: string | null;
  totalTracks: number;
  year: string;
}

export interface SpotifyTrack {
  uri: string;
  name: string;
  durationMs: number;
  discNumber: number;
  trackNumber: number;
}

export interface Device {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  /** Spotify erlaubt keine Fernsteuerung dieses Geräts über die Web API. */
  isRestricted?: boolean;
}

export interface PlaybackState {
  isPlaying: boolean;
  itemUri: string | null;
  itemName?: string | null;
  itemDurationMs?: number | null;
  progressMs: number;
  deviceId: string | null;
  /** Album des laufenden Titels (null bei Podcasts o. Ä.). */
  album?: SpotifyAlbum | null;
}

export interface DiscogsTrack {
  position: string;
  title: string;
  durationSec: number | null;
}

export interface Side {
  label: string;
  tracks: SpotifyTrack[];
  durationMs: number;
}

export interface VinylRecord {
  sides: Side[];
  source: 'discogs' | 'duration';
  /** Anzahl der Seiten laut Discogs (auch wenn nach Spielzeit geteilt wurde), sonst null. */
  discogsSideCount: number | null;
}

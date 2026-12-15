export interface SpotifyAlbum {
  id: string;
  name: string;
  artists: string[];
  imageUrl: string | null;
  /** Smallest cover (64 px), for the shelf's spine colors. */
  thumbUrl?: string | null;
  totalTracks: number;
  /** Spotify's album_type: 'album', 'single' (also EPs) or 'compilation'. */
  albumType?: 'album' | 'single' | 'compilation';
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
  /** Spotify doesn't allow remote control of this device through the Web API. */
  isRestricted?: boolean;
}

export interface PlaybackState {
  isPlaying: boolean;
  itemUri: string | null;
  itemName?: string | null;
  itemDurationMs?: number | null;
  progressMs: number;
  deviceId: string | null;
  /** Album of the playing track (null for podcasts and the like). */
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
  /** Number of sides on Discogs (even if split by length), otherwise null. */
  discogsSideCount: number | null;
  /** Spotify tracks that aren't on the vinyl release (deluxe extras, demos, bonus tracks) and won't play. */
  leftOut: number;
}

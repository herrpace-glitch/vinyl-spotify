import type { SpotifyAlbum } from '../types';

/** Max tracks for a 7-inch single. Spotify also lists EPs (up to 6 tracks) as "single"; those stay 12-inch. */
const MAX_SINGLE_TRACKS = 4;

/** A 7-inch single at 45 rpm. */
export function isSingle(album: SpotifyAlbum): boolean {
  return album.albumType === 'single' && album.totalTracks > 0 && album.totalTracks <= MAX_SINGLE_TRACKS;
}

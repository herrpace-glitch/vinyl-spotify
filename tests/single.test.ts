import { describe, it, expect } from 'vitest';
import { isSingle } from '../src/record/single';
import type { SpotifyAlbum } from '../src/types';

const al = (albumType: SpotifyAlbum['albumType'], totalTracks: number): SpotifyAlbum =>
  ({ id: 'x', name: 'x', artists: [], imageUrl: null, totalTracks, year: '', albumType });

describe('isSingle (7-inch, 45 rpm)', () => {
  it.each([
    ['single', 1, true], ['single', 2, true], ['single', 4, true],
    ['single', 6, false],      // Spotify also calls EPs "single"
    ['album', 2, false], ['compilation', 2, false], [undefined, 2, false],
  ] as const)('%s with %i tracks → %s', (type, n, single) => expect(isSingle(al(type, n))).toBe(single));
});

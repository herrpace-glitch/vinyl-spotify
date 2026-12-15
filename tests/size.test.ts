import { describe, it, expect, beforeEach } from 'vitest';
import { sizeFromFormats, recordSize, rememberSize, knownSize } from '../src/record/size';
import type { SpotifyAlbum } from '../src/types';

const al = (albumType: SpotifyAlbum['albumType'], totalTracks: number, id = 'x'): SpotifyAlbum =>
  ({ id, name: 'x', artists: [], imageUrl: null, totalTracks, year: '', albumType });

describe('sizeFromFormats (Discogs)', () => {
  it.each([
    [['Vinyl', '10"', 'EP'], 10], [['Vinyl', 'LP', 'Album'], 12], [['Vinyl', '7"', '45 RPM', 'Single'], 7],
    [['Vinyl', '12"', '33 ⅓ RPM'], 12], [['Vinyl', '10"', '12"'], null], [['CD'], null], [[], null],
  ] as const)('%j → %s', (f, size) => expect(sizeFromFormats([...f])).toBe(size));
});

describe('recordSize', () => {
  beforeEach(() => localStorage.clear());
  it('Discogs wins', () => expect(recordSize(al('album', 10), 10)).toBe(10));
  it('without Discogs: single 7", EP 10", everything else 12"', () => {
    expect(recordSize(al('single', 2))).toBe(7);
    expect(recordSize(al('single', 6))).toBe(10);
    expect(recordSize(al('album', 6))).toBe(12);
    expect(recordSize(al('compilation', 20))).toBe(12);
  });
  it('remembers what Discogs said, for the shelf', () => {
    rememberSize('abc', 10);
    expect(knownSize('abc')).toBe(10);
    expect(recordSize(al('album', 12, 'abc'))).toBe(10);
  });
});

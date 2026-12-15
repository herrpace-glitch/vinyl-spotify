import { describe, it, expect } from 'vitest';
import { locate, splitColumns } from '../src/wallpaper';
import type { VinylRecord, SpotifyTrack } from '../src/types';

const t = (uri: string, name: string, sec = 200): SpotifyTrack => ({ uri, name, durationMs: sec * 1000, discNumber: 1, trackNumber: 1 });
const record: VinylRecord = {
  source: 'discogs', discogsSideCount: 2, leftOut: 0,
  sides: [
    { label: 'A', tracks: [t('a1', 'Come Together'), t('a2', 'Something')], durationMs: 400_000 },
    { label: 'B', tracks: [t('b1', 'Here Comes The Sun'), t('b2', 'Because', 165)], durationMs: 365_000 },
  ],
};

describe('locate (wallpaper)', () => {
  it('finds side and track by ID', () => {
    expect(locate(record, { itemUri: 'b1', itemName: 'Here Comes The Sun', itemDurationMs: 200_000 })).toEqual({ sideIndex: 1, uri: 'b1' });
  });
  it('finds a regional version by name and length', () => {
    expect(locate(record, { itemUri: 'other', itemName: 'Because - Remastered 2009', itemDurationMs: 165_500 })).toEqual({ sideIndex: 1, uri: 'b2' });
  });
  it('a track that is not on the vinyl → no side', () => {
    expect(locate(record, { itemUri: 'x', itemName: 'Bonus Demo', itemDurationMs: 100_000 })).toEqual({ sideIndex: -1, uri: null });
  });
});

describe('splitColumns (record in the middle)', () => {
  it.each([
    [1, [[0], []]],
    [2, [[0], [1]]],
    [3, [[0, 1], [2]]],
    [4, [[0, 1], [2, 3]]],
  ])('%i sides → %j', (n, cols) => expect(splitColumns(n as number)).toEqual(cols));
});

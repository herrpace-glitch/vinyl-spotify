import { describe, it, expect } from 'vitest';
import { findTrackUri } from '../src/record/findTrack';
import type { SpotifyTrack } from '../src/types';

const t = (uri: string, name: string, sec: number): SpotifyTrack => ({ uri, name, durationMs: sec * 1000, discNumber: 1, trackNumber: 1 });
const side = [t('m1', 'Here Comes The Sun - Remastered 2009', 185), t('m2', 'Because - Remastered 2009', 165)];

describe('findTrackUri', () => {
  it('same ID', () => expect(findTrackUri(side, 'm2')).toBe('m2'));
  it('other ID, same name and length (regional version)', () =>
    expect(findTrackUri(side, 'orig7', 'Because - Remastered 2009', 165_400)).toBe('m2'));
  it('same name but very different length (e.g. live version) doesn’t count', () =>
    expect(findTrackUri(side, 'x', 'Because', 300_000)).toBeNull());
  it('other track', () => expect(findTrackUri(side, 'x', 'Something', 182_000)).toBeNull());
  it('no ID', () => expect(findTrackUri(side, null)).toBeNull());
});

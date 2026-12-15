import { describe, it, expect } from 'vitest';
import { sortKey, shelfSections, spineWidth, averageColor, inkFor, fallbackColor } from '../src/library/shelf';
import type { SpotifyAlbum } from '../src/types';

const al = (artist: string, name: string, extra: Partial<SpotifyAlbum> = {}): SpotifyAlbum =>
  ({ id: artist + name, name, artists: [artist], imageUrl: null, totalTracks: 10, year: '2000', albumType: 'album', ...extra });

describe('sortKey', () => {
  it('drops a leading "The" and ignores case and accents', () => {
    expect(sortKey(al('The Libertines', 'Up the Bracket'))).toBe(sortKey(al('libertines', 'up the bracket')));
    expect(sortKey(al('Björk', 'Homogenic')).startsWith('bjork')).toBe(true);
  });
  it('keeps "The The" readable', () => expect(sortKey(al('The The', 'Soul Mining')).startsWith('the')).toBe(true));
});

describe('shelfSections', () => {
  it('sorts by artist, then title, grouped by first letter', () => {
    const s = shelfSections([al('Radiohead', 'OK Computer'), al('The Beatles', 'Abbey Road'), al('Radiohead', 'In Rainbows'), al('Arcade Fire', 'Funeral')]);
    expect(s.map((x) => x.letter)).toEqual(['A', 'B', 'R']);
    expect(s[2].albums.map((a) => a.name)).toEqual(['In Rainbows', 'OK Computer']);
  });
  it('puts digits and symbols under #, at the front', () => {
    const s = shelfSections([al('Air', 'Moon Safari'), al('2Pac', 'Me Against the World')]);
    expect(s.map((x) => x.letter)).toEqual(['#', 'A']);
  });
  it('files accented letters under their base letter', () => {
    expect(shelfSections([al('Édith Piaf', 'x')])[0].letter).toBe('E');
  });
});

describe('spineWidth', () => {
  it('singles are thin, long albums thick', () => {
    expect(spineWidth(al('a', 'b', { albumType: 'single', totalTracks: 2 }))).toBeLessThan(spineWidth(al('a', 'b')));
    expect(spineWidth(al('a', 'b', { totalTracks: 24 }))).toBeGreaterThan(spineWidth(al('a', 'b')));
  });
});

describe('colors', () => {
  it('averages opaque pixels', () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0]);
    expect(averageColor(px)).toBe('#800080');
  });
  it('picks light ink on dark spines and dark ink on light ones', () => {
    expect(inkFor('#141110')).toBe('light');
    expect(inkFor('#f0d34a')).toBe('dark');
  });
  it('fallback color is stable per album', () => {
    expect(fallbackColor('abc')).toBe(fallbackColor('abc'));
    expect(fallbackColor('abc')).toMatch(/^#[0-9a-f]{6}$/);
  });
});

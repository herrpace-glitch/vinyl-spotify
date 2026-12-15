import { describe, it, expect } from 'vitest';
import { normalizeTitle, matchTracks } from '../src/record/match';
import { buildRecord, splitByDuration } from '../src/record/buildRecord';
import type { SpotifyTrack, DiscogsTrack } from '../src/types';

const sp = (name: string, sec = 200, i = 0): SpotifyTrack => ({ uri: `spotify:track:${name}-${i}`, name, durationMs: sec * 1000, discNumber: 1, trackNumber: i + 1 });
const dc = (position: string, title: string): DiscogsTrack => ({ position, title, durationSec: null });

describe('normalizeTitle', () => {
  it.each([
    ['Here Comes the Sun - Remastered 2009', 'Here Comes The Sun'],
    ['Song (feat. Somebody)', 'Song'],
    ['Song - Live', 'Song'],
    ['Song [Bonus Track]', 'Song'],
    ['Café Olé', 'Cafe Ole'],
    ['Don’t Stop', "Don't Stop"],
  ])('%s ≈ %s', (a, b) => expect(normalizeTitle(a)).toBe(normalizeTitle(b)));
});

const abbeyDiscogs = [
  dc('A1', 'Come Together'), dc('A2', 'Something'), dc('A3', "Maxwell's Silver Hammer"),
  dc('A4', 'Oh! Darling'), dc('A5', "Octopus's Garden"), dc('A6', 'I Want You (She\'s So Heavy)'),
  dc('B1', 'Here Comes The Sun'), dc('B2', 'Because'), dc('B3', 'You Never Give Me Your Money'),
];
const abbeySpotify = [
  'Come Together - Remastered 2009', 'Something - Remastered 2009', "Maxwell's Silver Hammer - Remastered 2009",
  'Oh! Darling - Remastered 2009', "Octopus's Garden - Remastered 2009", "I Want You (She's So Heavy) - Remastered 2009",
  'Here Comes The Sun - Remastered 2009', 'Because - Remastered 2009', 'You Never Give Me Your Money - Remastered 2009',
].map((n, i) => sp(n, 200, i));

describe('matchTracks', () => {
  it('assigns remastered titles to their sides', () => {
    const m = matchTracks(abbeySpotify, abbeyDiscogs)!;
    expect(m.get(abbeySpotify[0].uri)).toBe('A');
    expect(m.get(abbeySpotify[6].uri)).toBe('B');
  });

  it('assigns by order when counts match but titles differ', () => {
    const s = [sp('Eins', 200, 0), sp('Zwei', 200, 1), sp('Drei', 200, 2), sp('Vier', 200, 3)];
    const d = [dc('A1', 'One'), dc('A2', 'Two'), dc('B1', 'Three'), dc('B2', 'Four')];
    const m = matchTracks(s, d)!;
    expect([...m.values()]).toEqual(['A', 'A', 'B', 'B']);
  });

  it('tracks that are not on the vinyl (bonus, demos) are left out', () => {
    const s = [...abbeySpotify, sp('Bonus Demo', 200, 9)];
    const m = matchTracks(s, abbeyDiscogs)!;
    expect(m.has(s[9].uri)).toBe(false);
    expect(m.size).toBe(9);
  });

  it('deluxe edition: album tracks keep their sides, demos of the same songs are left out', () => {
    const s = [...abbeySpotify,
      sp('Something - Demo', 200, 9), sp('Because - Take 1', 200, 10), sp('Come Together - Take 5', 200, 11)];
    const m = matchTracks(s, abbeyDiscogs)!;
    expect(m.size).toBe(9);
    expect(m.get(abbeySpotify[0].uri)).toBe('A');
    expect(m.get(abbeySpotify[7].uri)).toBe('B');
    expect([9, 10, 11].some((i) => m.has(s[i].uri))).toBe(false);
  });

  it('too few vinyl tracks found → null (probably the wrong release)', () => {
    const s = [sp('Come Together', 200, 0), sp('Other', 200, 1), sp('Another', 200, 2)];
    expect(matchTracks(s, abbeyDiscogs)).toBeNull();
  });

  it('unknown track between two tracks of one side gets that side', () => {
    const s = [sp('Come Together', 200, 0), sp('Fremd', 200, 1), sp('Something', 200, 2), sp('Because', 200, 3)];
    const d = [dc('A1', 'Come Together'), dc('A2', 'Something'), dc('B1', 'Because')];
    expect(matchTracks(s, d)!.get(s[1].uri)).toBe('A');
  });

  it('unknown track right at the side break is left out', () => {
    const s = [sp('Come Together', 200, 0), sp('Fremd', 200, 1), sp('Because', 200, 2)];
    const d = [dc('A1', 'Come Together'), dc('B1', 'Because')];
    const m = matchTracks(s, d)!;
    expect(m.has(s[1].uri)).toBe(false);
    expect(m.size).toBe(2);
  });
});

describe('splitByDuration', () => {
  it('splits 4 equal tracks 2:2', () => {
    const sides = splitByDuration([0, 1, 2, 3].map((i) => sp(`T${i}`, 300, i)));
    expect(sides.map((s) => s.tracks.length)).toEqual([2, 2]);
    expect(sides.map((s) => s.label)).toEqual(['A', 'B']);
    expect(sides[0].durationMs).toBe(600_000);
  });

  it('splits at the point closest to half', () => {
    const sides = splitByDuration([sp('a', 600, 0), sp('b', 100, 1), sp('c', 100, 2), sp('d', 400, 3)]);
    expect(sides.map((s) => s.tracks.length)).toEqual([1, 3]);
  });

  it('a single track → one side', () => {
    expect(splitByDuration([sp('x', 100)]).map((s) => s.label)).toEqual(['A']);
  });
});

describe('buildRecord', () => {
  it('Abbey Road from Discogs → sides A and B', () => {
    const r = buildRecord(abbeySpotify, abbeyDiscogs, 'vinyl');
    expect(r.source).toBe('discogs');
    expect(r.sides.map((s) => s.label)).toEqual(['A', 'B']);
    expect(r.sides[0].tracks).toHaveLength(6);
  });

  const s8 = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => sp(`T${i}`, 240, i));
  const d8 = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2'].map((p, i) => dc(p, `T${i}`));

  it('double LP: 4 sides in vinyl mode', () => {
    const r = buildRecord(s8, d8, 'vinyl');
    expect(r.sides.map((s) => s.label)).toEqual(['A', 'B', 'C', 'D']);
    expect(r.discogsSideCount).toBe(4);
  });

  it('double LP: 2 halves in halves mode', () => {
    const r = buildRecord(s8, d8, 'halves');
    expect(r.sides).toHaveLength(2);
    expect(r.source).toBe('duration');
    expect(r.discogsSideCount).toBe(4);
  });

  it('without Discogs → by length', () => {
    const r = buildRecord(s8, null, 'vinyl');
    expect(r.source).toBe('duration');
    expect(r.discogsSideCount).toBeNull();
  });

  it('matching fails → by length, nothing left out', () => {
    const s = [sp('Come Together', 200, 0), sp('Other', 200, 1), sp('Another', 200, 2)];
    const r = buildRecord(s, abbeyDiscogs, 'vinyl');
    expect(r.source).toBe('duration');
    expect(r.leftOut).toBe(0);
  });

  it('deluxe edition → only the vinyl tracks, and says how many were left out', () => {
    const s = [...abbeySpotify, sp('Something - Demo', 200, 9), sp('Bonus', 200, 10)];
    const r = buildRecord(s, abbeyDiscogs, 'vinyl');
    expect(r.source).toBe('discogs');
    expect(r.sides.flatMap((x) => x.tracks)).toHaveLength(9);
    expect(r.leftOut).toBe(2);
  });

  it('halves of a deluxe double LP also leave the extras out', () => {
    const s = [...s8, sp('Bonus', 200, 8)];
    const r = buildRecord(s, d8, 'halves');
    expect(r.sides.flatMap((x) => x.tracks)).toHaveLength(8);
    expect(r.leftOut).toBe(1);
  });
});

import { displayTitle } from '../src/app';
describe('displayTitle', () => {
  it.each([
    ['Come Together - Remastered 2009', 'Come Together'],
    ['Something - 2019 Mix', 'Something - 2019 Mix'],
    ['Song (2011 Remaster)', 'Song'],
    ['Song - Mono', 'Song'],
  ])('%s → %s', (a, b) => expect(displayTitle(a)).toBe(b));
});

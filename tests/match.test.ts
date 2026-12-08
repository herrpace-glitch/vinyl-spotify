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
  it('ordnet Remaster-Titel ihren Seiten zu', () => {
    const m = matchTracks(abbeySpotify, abbeyDiscogs)!;
    expect(m.get(abbeySpotify[0].uri)).toBe('A');
    expect(m.get(abbeySpotify[6].uri)).toBe('B');
  });

  it('ordnet bei gleicher Anzahl nach Reihenfolge zu, wenn Titel abweichen', () => {
    const s = [sp('Eins', 200, 0), sp('Zwei', 200, 1), sp('Drei', 200, 2), sp('Vier', 200, 3)];
    const d = [dc('A1', 'One'), dc('A2', 'Two'), dc('B1', 'Three'), dc('B2', 'Four')];
    const m = matchTracks(s, d)!;
    expect([...m.values()]).toEqual(['A', 'A', 'B', 'B']);
  });

  it('Bonus-Titel am Ende kommen auf die letzte Seite', () => {
    const s = [...abbeySpotify, sp('Bonus Demo', 200, 9)];
    expect(matchTracks(s, abbeyDiscogs)!.get(s[9].uri)).toBe('B');
  });

  it('unbekannter Titel zwischen zwei Titeln derselben Seite bekommt diese Seite', () => {
    const s = [sp('Come Together', 200, 0), sp('Fremd', 200, 1), sp('Something', 200, 2), sp('Because', 200, 3)];
    const d = [dc('A1', 'Come Together'), dc('A2', 'Something'), dc('B1', 'Because')];
    expect(matchTracks(s, d)!.get(s[1].uri)).toBe('A');
  });

  it('unbekannter Titel genau an der Seitengrenze → null', () => {
    const s = [sp('Come Together', 200, 0), sp('Fremd', 200, 1), sp('Because', 200, 2)];
    const d = [dc('A1', 'Come Together'), dc('B1', 'Because')];
    expect(matchTracks(s, d)).toBeNull();
  });
});

describe('splitByDuration', () => {
  it('teilt 4 gleich lange Titel 2:2', () => {
    const sides = splitByDuration([0, 1, 2, 3].map((i) => sp(`T${i}`, 300, i)));
    expect(sides.map((s) => s.tracks.length)).toEqual([2, 2]);
    expect(sides.map((s) => s.label)).toEqual(['A', 'B']);
    expect(sides[0].durationMs).toBe(600_000);
  });

  it('teilt an der Stelle, die der Hälfte am nächsten ist', () => {
    const sides = splitByDuration([sp('a', 600, 0), sp('b', 100, 1), sp('c', 100, 2), sp('d', 400, 3)]);
    expect(sides.map((s) => s.tracks.length)).toEqual([1, 3]);
  });

  it('ein einziger Titel → eine Seite', () => {
    expect(splitByDuration([sp('x', 100)]).map((s) => s.label)).toEqual(['A']);
  });
});

describe('buildRecord', () => {
  it('Abbey Road laut Discogs → Seiten A und B', () => {
    const r = buildRecord(abbeySpotify, abbeyDiscogs, 'vinyl');
    expect(r.source).toBe('discogs');
    expect(r.sides.map((s) => s.label)).toEqual(['A', 'B']);
    expect(r.sides[0].tracks).toHaveLength(6);
  });

  const s8 = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => sp(`T${i}`, 240, i));
  const d8 = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2'].map((p, i) => dc(p, `T${i}`));

  it('Doppel-LP: 4 Seiten im Modus vinyl', () => {
    const r = buildRecord(s8, d8, 'vinyl');
    expect(r.sides.map((s) => s.label)).toEqual(['A', 'B', 'C', 'D']);
    expect(r.discogsSideCount).toBe(4);
  });

  it('Doppel-LP: 2 Hälften im Modus halves', () => {
    const r = buildRecord(s8, d8, 'halves');
    expect(r.sides).toHaveLength(2);
    expect(r.source).toBe('duration');
    expect(r.discogsSideCount).toBe(4);
  });

  it('ohne Discogs → nach Spielzeit', () => {
    const r = buildRecord(s8, null, 'vinyl');
    expect(r.source).toBe('duration');
    expect(r.discogsSideCount).toBeNull();
  });

  it('Zuordnung scheitert → nach Spielzeit', () => {
    const s = [sp('Come Together', 200, 0), sp('Fremd', 200, 1), sp('Because', 200, 2)];
    const r = buildRecord(s, [dc('A1', 'Come Together'), dc('B1', 'Because')], 'vinyl');
    expect(r.source).toBe('duration');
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

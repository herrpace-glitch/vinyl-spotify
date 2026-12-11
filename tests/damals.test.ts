import { describe, it, expect } from 'vitest';
import { seasonOf, pickSeason } from '../src/lastfm/damals';

describe('Jahreszeiten', () => {
  it.each([
    [new Date(2012, 0, 15), 'Winter 2011/12'],
    [new Date(2011, 11, 3), 'Winter 2011/12'],
    [new Date(2011, 3, 1), 'Frühling 2011'],
    [new Date(2011, 6, 1), 'Sommer 2011'],
    [new Date(2011, 9, 31), 'Herbst 2011'],
  ])('%s → %s', (d, label) => expect(seasonOf(d).label).toBe(label));

  it('Zeitraum umfasst drei Monate', () => {
    const s = seasonOf(new Date(2011, 6, 1));
    expect(new Date(s.fromSec * 1000).getMonth()).toBe(5);
    expect(new Date(s.toSec * 1000).getMonth()).toBe(7);
  });

  it('wählt nur Zeiten zwischen Kontobeginn und vor zwei Jahren', () => {
    const reg = Date.UTC(2008, 0, 1) / 1000;
    const now = Date.UTC(2026, 11, 11);
    for (const r of [0, 0.5, 0.999]) {
      const s = pickSeason(reg, now, () => r);
      expect(s.fromSec * 1000).toBeGreaterThanOrEqual(new Date(2007, 11, 1).getTime());
      expect(s.toSec * 1000).toBeLessThan(new Date(2025, 2, 1).getTime());
    }
  });
});

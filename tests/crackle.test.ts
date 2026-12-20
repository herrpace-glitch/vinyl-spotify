import { describe, it, expect, beforeEach } from 'vitest';
import { crackleSamples, crackleOn, setCrackle, seeded, continueAt } from '../src/player/crackle';

describe('crackleSamples', () => {
  const rate = 8000;
  const s = crackleSamples(2, rate, seeded(7));

  it('has the right length and never clips', () => {
    expect(s.length).toBe(2 * rate);
    expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
  });

  it('is a quiet hiss with a few clear pops in it', () => {
    const sorted = [...s].map(Math.abs).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const loud = s.filter((v) => Math.abs(v) > median * 8).length;
    expect(median).toBeGreaterThan(0);
    expect(median).toBeLessThan(0.05);
    expect(loud).toBeGreaterThan(5);
  });

  it('starts with the thud of the needle going down', () => {
    const rms = (xs: Float32Array) => Math.sqrt(xs.reduce((a, v) => a + v * v, 0) / xs.length);
    const start = rms(s.slice(0, rate * 0.06));
    const later = rms(s.slice(rate * 0.5, rate * 0.56));
    expect(start).toBeGreaterThan(later);
  });

  it('sounds a little different every time', () => {
    expect(crackleSamples(1, rate, seeded(1))).not.toEqual(crackleSamples(1, rate, seeded(2)));
  });
});

describe('setting', () => {
  beforeEach(() => localStorage.clear());
  it('is off until switched on', () => {
    expect(crackleOn()).toBe(false);
    setCrackle(true);
    expect(crackleOn()).toBe(true);
  });
});

describe('continueAt', () => {
  it('goes on after the needle drop and leaves room before the end', () => {
    expect(continueAt(30, () => 0)).toBeGreaterThan(0.5);
    expect(continueAt(30, () => 0.999)).toBeLessThanOrEqual(22);
    expect(continueAt(30, seeded(3))).not.toBe(continueAt(30, seeded(4)));
  });
});

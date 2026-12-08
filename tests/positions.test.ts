import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseSide, flattenTracklist, parseDuration, hasSides } from '../src/discogs/positions';
import { findVinylTracklist } from '../src/discogs/api';

describe('parseSide', () => {
  it.each([
    ['A1', 'A'], ['B2a', 'B'], ['A', 'A'], ['AA1', 'AA'], ['D12', 'D'], ['a3', 'A'], ['A-1', 'A'], ['C1.2', 'C'],
    ['1', null], ['CD1-1', null], ['', null], ['Video', null],
  ])('%s → %s', (pos, side) => expect(parseSide(pos)).toBe(side));
});

describe('flattenTracklist', () => {
  it('entfernt Überschriften und zieht Index-Teiltitel ein', () => {
    const out = flattenTracklist([
      { type_: 'heading', position: '', title: 'Side One' },
      { type_: 'track', position: 'A1', title: 'Come Together', duration: '4:20' },
      { type_: 'index', position: '', title: 'Medley', sub_tracks: [
        { type_: 'track', position: 'B1a', title: 'Part 1', duration: '' },
        { type_: 'track', position: 'B1b', title: 'Part 2', duration: '1:05' },
      ] },
    ]);
    expect(out.map((t) => t.title)).toEqual(['Come Together', 'Part 1', 'Part 2']);
    expect(out[0].durationSec).toBe(260);
    expect(out[1].durationSec).toBeNull();
  });

  it('parseDuration', () => {
    expect(parseDuration('4:05')).toBe(245);
    expect(parseDuration('1:02:03')).toBe(3723);
  });

  it('hasSides', () => {
    expect(hasSides([{ position: 'A1', title: 'x', durationSec: null }, { position: 'B1', title: 'y', durationSec: null }])).toBe(true);
    expect(hasSides([{ position: '1', title: 'x', durationSec: null }, { position: '2', title: 'y', durationSec: null }])).toBe(false);
  });
});

describe('findVinylTracklist', () => {
  beforeEach(() => vi.restoreAllMocks());
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });

  it('nimmt die Vinyl-Ausgabe, wenn der Master keine Seiten hat', async () => {
    const f = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ results: [{ id: 1 }] }))
      .mockResolvedValueOnce(json({ tracklist: [{ position: '1', title: 'x' }, { position: '2', title: 'y' }] }))
      .mockResolvedValueOnce(json({ results: [{ id: 99 }] }))
      .mockResolvedValueOnce(json({ uri: 'https://www.discogs.com/release/99', tracklist: [{ position: 'A1', title: 'x' }, { position: 'B1', title: 'y' }] }));
    const r = await findVinylTracklist('Artist', 'Album', 'TOK');
    expect(r?.tracks.map((t) => t.position)).toEqual(['A1', 'B1']);
    expect(String(f.mock.calls[2][0])).toContain('format=Vinyl');
    expect(String(f.mock.calls[0][0])).toContain('token=TOK');
  });

  it('kein Treffer → null', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ results: [] }));
    expect(await findVinylTracklist('A', 'B', 'T')).toBeNull();
  });
});

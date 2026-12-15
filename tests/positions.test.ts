import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseSide, flattenTracklist, parseDuration, hasSides } from '../src/discogs/positions';
import { findVinylTracklist, baseAlbumTitle } from '../src/discogs/api';

describe('parseSide', () => {
  it.each([
    ['A1', 'A'], ['B2a', 'B'], ['A', 'A'], ['AA1', 'AA'], ['D12', 'D'], ['a3', 'A'], ['A-1', 'A'], ['C1.2', 'C'],
    ['1', null], ['CD1-1', null], ['', null], ['Video', null],
  ])('%s → %s', (pos, side) => expect(parseSide(pos)).toBe(side));
});

describe('flattenTracklist', () => {
  it('drops headings and pulls in index sub-tracks', () => {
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

  it('takes the vinyl release if the master has no sides', async () => {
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

  it('reads the size: from the master search result, or from the vinyl release', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ results: [{ id: 1, format: ['Vinyl', '10"', 'EP'] }] }))
      .mockResolvedValueOnce(json({ tracklist: [{ position: 'A1', title: 'x' }, { position: 'B1', title: 'y' }] }));
    expect((await findVinylTracklist('A', 'B', 'T'))?.size).toBe(10);
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ results: [] }))
      .mockResolvedValueOnce(json({ results: [{ id: 99 }] }))
      .mockResolvedValueOnce(json({ formats: [{ name: 'Vinyl', descriptions: ['7"', 'Single'] }], tracklist: [{ position: 'A', title: 'x' }, { position: 'B', title: 'y' }] }));
    expect((await findVinylTracklist('A', 'B', 'T'))?.size).toBe(7);
  });

  it('no match → null', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ results: [] }));
    expect(await findVinylTracklist('A', 'B', 'T')).toBeNull();
  });
});

describe('baseAlbumTitle', () => {
  it.each([
    ['Abbey Road (Remastered)', 'Abbey Road'],
    ['Rumours (Super Deluxe)', 'Rumours'],
    ['Nevermind (30th Anniversary Super Deluxe)', 'Nevermind'],
    ['Blue (Deluxe Edition) [Remastered]', 'Blue'],
    ['Kind of Blue (Legacy Edition)', 'Kind of Blue'],
    ['Back In Black - 2003 Remaster', 'Back In Black'],
    ['Purple Rain - Deluxe Expanded Edition', 'Purple Rain'],
    ['Live at Leeds', 'Live at Leeds'],
    ['(What\'s the Story) Morning Glory?', '(What\'s the Story) Morning Glory?'],
  ])('%s → %s', (a, b) => expect(baseAlbumTitle(a)).toBe(b));

  it('searches Discogs with the base title', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ results: [] }), { status: 200 }));
    await findVinylTracklist('The Beatles', 'Abbey Road (Remastered)', 'T');
    expect(String(f.mock.calls[0][0])).toContain('release_title=Abbey+Road&');
  });
});

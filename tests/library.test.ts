import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../src/spotify/http', () => ({ spotifyFetch: vi.fn() }));
import { spotifyFetch } from '../src/spotify/http';
import { loadSavedAlbums, blindPick, cachedAlbums } from '../src/library/crate';
import { getStack, pushStack, STACK_SIZE } from '../src/library/stack';
import type { SpotifyAlbum } from '../src/types';

const sf = vi.mocked(spotifyFetch);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const raw = (i: number) => ({ added_at: '', album: { id: `al${i}`, name: `Album ${i}`, artists: [{ name: 'Band' }], images: [{ url: 'x' }], total_tracks: 9, release_date: '1999-02-03' } });
const al = (id: string): SpotifyAlbum => ({ id, name: id, artists: [], imageUrl: null, totalTracks: 1, year: '' });

describe('library', () => {
  beforeEach(() => { sf.mockReset(); localStorage.clear(); });

  it('loads all pages, reports each page and caches the library', async () => {
    sf.mockResolvedValueOnce(json({ items: [raw(1), raw(2)], next: 'https://api.spotify.com/v1/me/albums?offset=50&limit=50' }))
      .mockResolvedValueOnce(json({ items: [raw(3)], next: null }));
    const pages: number[] = [];
    const all = await loadSavedAlbums((a) => pages.push(a.length));
    expect(all.map((a) => a.id)).toEqual(['al1', 'al2', 'al3']);
    expect(pages).toEqual([2, 3]);
    expect(all[0].year).toBe('1999');
    expect(cachedAlbums()).toHaveLength(3);
  });

  it('unchanged library: one request, the rest from cache', async () => {
    sf.mockResolvedValueOnce(json({ total: 3, items: [raw(1), raw(2)], next: 'https://api.spotify.com/v1/me/albums?offset=50&limit=50' }))
      .mockResolvedValueOnce(json({ total: 3, items: [raw(3)], next: null }));
    await loadSavedAlbums();
    localStorage.setItem('vs.crate.checkedAt', '0');
    sf.mockReset();
    sf.mockResolvedValueOnce(json({ total: 3, items: [raw(1), raw(2)], next: 'https://api.spotify.com/v1/me/albums?offset=50&limit=50' }));
    const again = await loadSavedAlbums();
    expect(sf).toHaveBeenCalledTimes(1);
    expect(again).toHaveLength(3);
  });

  it('new album saved → reloads', async () => {
    sf.mockResolvedValueOnce(json({ total: 1, items: [raw(1)], next: null }));
    await loadSavedAlbums();
    localStorage.setItem('vs.crate.checkedAt', '0');
    sf.mockReset();
    sf.mockResolvedValueOnce(json({ total: 2, items: [raw(9), raw(1)], next: null }));
    expect((await loadSavedAlbums()).map((a) => a.id)).toEqual(['al9', 'al1']);
  });

  it('shortly after the last load: no request at all', async () => {
    sf.mockResolvedValueOnce(json({ total: 1, items: [raw(1)], next: null }));
    await loadSavedAlbums();
    sf.mockReset();
    await loadSavedAlbums();
    expect(sf).not.toHaveBeenCalled();
  });

  it('Spotify throttles (429) → stops without waiting and keeps the library', async () => {
    sf.mockResolvedValueOnce(json({ total: 1, items: [raw(1)], next: null }));
    await loadSavedAlbums();
    localStorage.setItem('vs.crate.checkedAt', '0');
    sf.mockReset();
    sf.mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '30' } }));
    expect((await loadSavedAlbums()).map((a) => a.id)).toEqual(['al1']);
    expect(sf.mock.calls[0][1]).toMatchObject({ noRetry: true });
  });

  it('missing permission → error with reason SCOPE', async () => {
    sf.mockResolvedValueOnce(json({ error: { status: 403, message: 'Insufficient client scope' } }, 403));
    await expect(loadSavedAlbums()).rejects.toMatchObject({ reason: 'SCOPE' });
  });

  it('random pick never takes the current record', () => {
    for (const r of [0, 0.3, 0.6, 0.99]) expect(blindPick([1, 2, 3, 4], 2, () => r)).not.toBe(2);
    expect(blindPick([1], 0)).toBe(0);
  });
});

describe('stack', () => {
  beforeEach(() => localStorage.clear());

  it('newest on top, no duplicates, limited', () => {
    pushStack(al('a')); pushStack(al('b')); pushStack(al('a'));
    expect(getStack().map((x) => x.id)).toEqual(['a', 'b']);
    for (let i = 0; i < 20; i++) pushStack(al(`n${i}`));
    expect(getStack()).toHaveLength(STACK_SIZE);
    expect(getStack()[0].id).toBe('n19');
  });
});

import { crateSelection } from '../src/library/crate';
describe('crateSelection', () => {
  const lib = Array.from({ length: 20 }, (_, i) => al(`lib${i}`));
  const recent = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map(al);

  it('3 of the last 5 played, then 2 random from the library', () => {
    const crate = crateSelection(lib, recent);
    expect(crate).toHaveLength(5);
    expect(crate.slice(0, 3).every((a) => ['r1', 'r2', 'r3', 'r4', 'r5'].includes(a.id))).toBe(true);
    expect(crate.slice(3).every((a) => a.id.startsWith('lib'))).toBe(true);
  });

  it('no history yet → 5 random', () => {
    expect(crateSelection(lib, []).every((a) => a.id.startsWith('lib'))).toBe(true);
    expect(crateSelection(lib, [])).toHaveLength(5);
  });

  it('a recent record that is also in the library is not picked twice', () => {
    const ids = crateSelection([al('r1'), al('x'), al('y')], [al('r1')]).map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('small library → as many as there are', () => {
    expect(crateSelection([al('a')], [])).toHaveLength(1);
  });
});

describe('crateSelection: random picks are as random as possible', () => {
  const by = (id: string, artist: string): SpotifyAlbum => ({ id, name: id, artists: [artist], imageUrl: null, totalTracks: 10, year: '' });
  // 20 Libertines records, 5 other artists with one record each
  const lib = [
    ...Array.from({ length: 20 }, (_, i) => by(`lib${i}`, 'The Libertines')),
    by('x1', 'Joni Mitchell'), by('x2', 'Miles Davis'), by('x3', 'Kate Bush'), by('x4', 'Radiohead'), by('x5', 'Fleetwood Mac'),
  ];

  it('every artist has the same chance, however many albums they have', () => {
    let libertines = 0;
    const runs = 3000;
    for (let i = 0; i < runs; i++) {
      libertines += crateSelection(lib, []).filter((a) => a.artists[0] === 'The Libertines').length;
    }
    // 5 slots, 6 artists, each artist at most once → expected 5/6 ≈ 0.83 Libertines per crate (album-uniform would be 4)
    expect(libertines / runs).toBeGreaterThan(0.6);
    expect(libertines / runs).toBeLessThan(1.05);
  });

  it('random picks are all different artists', () => {
    for (let i = 0; i < 200; i++) {
      const artists = crateSelection(lib, []).map((a) => a.artists[0]);
      expect(new Set(artists).size).toBe(artists.length);
    }
  });

  it('random picks avoid the artists you played recently', () => {
    const recent = [by('lib0', 'The Libertines')];
    for (let i = 0; i < 200; i++) {
      const random = crateSelection(lib, recent).slice(1);
      expect(random.some((a) => a.artists[0] === 'The Libertines')).toBe(false);
    }
  });

  it('a library with just one artist still fills the crate', () => {
    expect(crateSelection(lib.slice(0, 20), [])).toHaveLength(5);
  });
});

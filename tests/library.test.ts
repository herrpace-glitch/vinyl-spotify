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

describe('Plattenkiste', () => {
  beforeEach(() => { sf.mockReset(); localStorage.clear(); });

  it('lädt alle Seiten, meldet jede Seite und merkt sich die Kiste', async () => {
    sf.mockResolvedValueOnce(json({ items: [raw(1), raw(2)], next: 'https://api.spotify.com/v1/me/albums?offset=50&limit=50' }))
      .mockResolvedValueOnce(json({ items: [raw(3)], next: null }));
    const pages: number[] = [];
    const all = await loadSavedAlbums((a) => pages.push(a.length));
    expect(all.map((a) => a.id)).toEqual(['al1', 'al2', 'al3']);
    expect(pages).toEqual([2, 3]);
    expect(all[0].year).toBe('1999');
    expect(cachedAlbums()).toHaveLength(3);
  });

  it('unveränderte Bibliothek: nur eine Anfrage, Rest aus dem Speicher', async () => {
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

  it('neues Album gespeichert → lädt neu', async () => {
    sf.mockResolvedValueOnce(json({ total: 1, items: [raw(1)], next: null }));
    await loadSavedAlbums();
    localStorage.setItem('vs.crate.checkedAt', '0');
    sf.mockReset();
    sf.mockResolvedValueOnce(json({ total: 2, items: [raw(9), raw(1)], next: null }));
    expect((await loadSavedAlbums()).map((a) => a.id)).toEqual(['al9', 'al1']);
  });

  it('kurz nach dem letzten Laden: gar keine Anfrage', async () => {
    sf.mockResolvedValueOnce(json({ total: 1, items: [raw(1)], next: null }));
    await loadSavedAlbums();
    sf.mockReset();
    await loadSavedAlbums();
    expect(sf).not.toHaveBeenCalled();
  });

  it('Spotify bremst (429) → bricht ab, ohne zu warten, und behält die Kiste', async () => {
    sf.mockResolvedValueOnce(json({ total: 1, items: [raw(1)], next: null }));
    await loadSavedAlbums();
    localStorage.setItem('vs.crate.checkedAt', '0');
    sf.mockReset();
    sf.mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '30' } }));
    expect((await loadSavedAlbums()).map((a) => a.id)).toEqual(['al1']);
    expect(sf.mock.calls[0][1]).toMatchObject({ noRetry: true });
  });

  it('fehlende Berechtigung → Fehler mit reason SCOPE', async () => {
    sf.mockResolvedValueOnce(json({ error: { status: 403, message: 'Insufficient client scope' } }, 403));
    await expect(loadSavedAlbums()).rejects.toMatchObject({ reason: 'SCOPE' });
  });

  it('blind greifen nimmt nie die aktuelle Platte', () => {
    for (const r of [0, 0.3, 0.6, 0.99]) expect(blindPick([1, 2, 3, 4], 2, () => r)).not.toBe(2);
    expect(blindPick([1], 0)).toBe(0);
  });
});

describe('Stapel', () => {
  beforeEach(() => localStorage.clear());

  it('neueste oben, ohne Doppelte, begrenzt', () => {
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

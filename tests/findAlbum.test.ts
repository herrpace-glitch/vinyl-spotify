import { describe, it, expect, vi, beforeEach } from 'vitest';
import { findOnSpotify, damalsPick } from '../src/lastfm/findAlbum';
import type { SpotifyAlbum } from '../src/types';

const sa = (name: string, artist: string): SpotifyAlbum => ({ id: name, name, artists: [artist], imageUrl: null, totalTracks: 1, year: '' });

describe('findOnSpotify', () => {
  it.each([
    ['Abbey Road', 'The Beatles', 'Abbey Road (Remastered)'],
    ['OK Computer', 'Radiohead', 'OK Computer OKNOTOK 1997 2017'],
    ['Rumours', 'Fleetwood Mac', 'Rumours (Super Deluxe)'],
  ])('%s → %s', async (name, artist, found) => {
    const search = vi.fn(async () => [sa('Irgendwas', artist), sa(found, artist)]);
    expect((await findOnSpotify({ name, artist, playcount: 9 }, search))?.name).toBe(found);
  });

  it('falscher Künstler zählt nicht', async () => {
    const search = vi.fn(async () => [sa('Abbey Road', 'Cover Band')]);
    expect(await findOnSpotify({ name: 'Abbey Road', artist: 'The Beatles', playcount: 9 }, search)).toBeNull();
  });
});

describe('damalsPick', () => {
  beforeEach(() => vi.restoreAllMocks());
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });

  it('zieht ein oft gehörtes Album aus Last.fm und findet es in Spotify', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes('user.getinfo')) return json({ user: { registered: { unixtime: '1199145600' } } });
      return json({ weeklyalbumchart: { album: [
        { artist: { '#text': 'The Beatles' }, name: 'Abbey Road', playcount: '12' },
        { artist: { '#text': 'Selten' }, name: 'Einmal gehört', playcount: '1' },
      ] } });
    });
    const search = vi.fn(async () => [sa('Abbey Road (Remastered)', 'The Beatles')]);
    const pick = await damalsPick('Felixinlondon', 'KEY', search, () => 0.5);
    expect(pick?.album.name).toBe('Abbey Road (Remastered)');
    expect(pick?.season.label).toMatch(/\d{4}/);
    expect(String(f.mock.calls[0][0])).toContain('user=Felixinlondon');
    expect(search).toHaveBeenCalledTimes(1); // das selten gehörte Album wird gar nicht erst gesucht
  });
});

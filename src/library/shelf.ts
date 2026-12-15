import type { SpotifyAlbum } from '../types';
import { recordSize } from '../record/size';

/** Shelf order: artist without a leading "The", then title. Case and accents don't count. */
export function sortKey(album: SpotifyAlbum): string {
  const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  let artist = plain(album.artists[0] ?? '');
  if (artist.startsWith('the ') && artist !== 'the the') artist = artist.slice(4);
  return `${artist}\u0000${plain(album.name)}`;
}

export interface ShelfSection { letter: string; albums: SpotifyAlbum[] }

/** Albums sorted like a record cabinet, with a divider card per letter ('#' for digits and symbols). */
export function shelfSections(albums: SpotifyAlbum[]): ShelfSection[] {
  const sorted = albums.map((a) => ({ a, k: sortKey(a) })).sort((x, y) => (x.k < y.k ? -1 : x.k > y.k ? 1 : 0));
  const sections: ShelfSection[] = [];
  for (const { a, k } of sorted) {
    const c = k.charAt(0).toUpperCase();
    const letter = c >= 'A' && c <= 'Z' ? c : '#';
    let last = sections[sections.length - 1];
    if (!last || last.letter !== letter) sections.push(last = { letter, albums: [] });
    last.albums.push(a);
  }
  // '#' first, like in a record shop
  return sections.sort((x, y) => (x.letter === '#' ? -1 : y.letter === '#' ? 1 : 0));
}

/** Spine thickness in px: a 7-inch is thin, a 10-inch slim, a long album (double LP) thick. */
export function spineWidth(album: SpotifyAlbum): number {
  const size = recordSize(album);
  if (size === 7) return 12;
  if (size === 10) return 16;
  if (album.totalTracks >= 18) return 30;
  return 22;
}

const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/** Average color of RGBA pixels (transparent ones ignored), as #rrggbb. */
export function averageColor(px: Uint8ClampedArray): string {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
  }
  if (!n) return '#cfc2ad';
  return `#${hex(r / n)}${hex(g / n)}${hex(b / n)}`;
}

/** Which ink reads on this spine. */
export function inkFor(color: string): 'light' | 'dark' {
  const c = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 0.3 ? 'light' : 'dark';
}

const QUIET = ['#c9b27a', '#5f7a5a', '#2f3a5c', '#d8d2c4', '#8a5a3c', '#5a2d4f', '#a7b7b9', '#3b3530', '#b5352b', '#d98aa0', '#e2b84a', '#7a6a55'];

/** Placeholder color until the cover has been looked at (stable per album). */
export function fallbackColor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return QUIET[h % QUIET.length];
}

// Wallpaper view (?wallpaper): only shows what plays in Spotify. Spinning record on the left,
// album and artist below it, the sides with their tracks on the right. It never controls playback.

import { APP_NAME } from './config';
import { startLogin, isLoggedIn, importLogin } from './spotify/auth';
import * as spotify from './spotify/api';
import { findVinylTracklist, getDiscogsToken, baseAlbumTitle } from './discogs/api';
import { buildRecord } from './record/buildRecord';
import { findTrackUri } from './record/findTrack';
import { displayTitle } from './app';
import type { SpotifyAlbum, VinylRecord } from './types';

const POLL_MS = 5000;
const BACKOFF_MS = 30_000;
export const RETURN_KEY = 'vs.returnTo';

/** Which side the playing track is on, and its ID as the record knows it. */
export function locate(
  record: VinylRecord,
  state: { itemUri: string | null; itemName?: string | null; itemDurationMs?: number | null },
): { sideIndex: number; uri: string | null } {
  for (let i = 0; i < record.sides.length; i++) {
    const uri = findTrackUri(record.sides[i].tracks, state.itemUri, state.itemName, state.itemDurationMs);
    if (uri) return { sideIndex: i, uri };
  }
  return { sideIndex: -1, uri: null };
}

/** For the centered layout: first half of the sides on the left, the rest on the right (A | B, or A B | C D). */
export function splitColumns(sideCount: number): [number[], number[]] {
  const leftCount = Math.ceil(sideCount / 2);
  const all = Array.from({ length: sideCount }, (_, i) => i);
  return [all.slice(0, leftCount), all.slice(leftCount)];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** Sides of an album: from Discogs if there's a key and a vinyl release, otherwise by length. */
async function loadRecord(album: SpotifyAlbum): Promise<VinylRecord> {
  const tracks = await spotify.getAlbumTracks(album.id);
  const token = getDiscogsToken();
  let discogs = null;
  if (token) {
    try { discogs = (await findVinylTracklist(album.artists[0] ?? '', album.name, token))?.tracks ?? null; } catch { /* by length then */ }
  }
  return buildRecord(tracks, discogs, 'vinyl');
}

/** layout 'side': record left, sides right. 'center': record in the middle, side A left, side B right. */
export function runWallpaper(root: HTMLElement, layout: 'side' | 'center' = 'side') {
  document.title = APP_NAME;
  document.body.classList.add('wall-mode');
  if (!isLoggedIn()) return renderSignIn(root);

  const records = new Map<string, VinylRecord>();
  let shownAlbumId: string | null = null;
  let view: { disc: HTMLElement; sides: HTMLElement[]; rows: Map<string, HTMLElement> } | null = null;

  const showEmpty = () => {
    shownAlbumId = null;
    view = null;
    root.replaceChildren(el('div', 'wall wall-empty', el('p', 'quiet', 'Nothing playing in Spotify.')));
  };

  const showAlbum = (album: SpotifyAlbum, record: VinylRecord) => {
    const label = el('div', 'label');
    if (album.imageUrl) { const img = el('img'); img.src = album.imageUrl; img.alt = ''; label.append(img); }
    const disc = el('div', 'disc', label);
    const rows = new Map<string, HTMLElement>();
    const sides = record.sides.map((s) => {
      const list = el('ol', 'wall-tracks', ...s.tracks.map((t) => {
        const row = el('li', '', el('span', '', displayTitle(t.name)), el('span', 'quiet', fmt(t.durationMs)));
        rows.set(t.uri, row);
        return row;
      }));
      return el('section', 'wall-side', el('div', 'wall-letter', s.label), list);
    });
    const recordColumn = el('div', 'wall-left',
      el('div', 'wall-disc', disc),
      el('h2', 'wall-album', baseAlbumTitle(album.name)),
      el('p', 'quiet wall-artist', album.artists.join(', ')));
    if (layout === 'center') {
      const [left, right] = splitColumns(sides.length);
      root.replaceChildren(el('div', 'wall wall-center',
        el('div', 'wall-right wall-col-left', ...left.map((i) => sides[i])),
        recordColumn,
        el('div', 'wall-right wall-col-right', ...right.map((i) => sides[i]))));
      // Both track columns as tall as the taller one, so side A and side B start at the same height.
      requestAnimationFrame(() => {
        const cols = [...root.querySelectorAll<HTMLElement>('.wall-col-left, .wall-col-right')];
        const tallest = Math.max(...cols.map((c) => c.offsetHeight));
        cols.forEach((c) => { c.style.minHeight = `${tallest}px`; });
      });
    } else {
      root.replaceChildren(el('div', 'wall', recordColumn, el('div', 'wall-right', ...sides)));
    }
    view = { disc, sides, rows };
    shownAlbumId = album.id;
  };

  const tick = async (): Promise<number> => {
    if (document.visibilityState === 'hidden') return POLL_MS;
    let state;
    try {
      state = await spotify.getPlaybackState();
    } catch (e) {
      return (e as { status?: number }).status === 429 ? BACKOFF_MS : POLL_MS;
    }
    if (!state?.album) {
      if (!shownAlbumId) showEmpty();
      else view?.disc.classList.remove('spinning');
      return POLL_MS;
    }
    const album = state.album;
    let record = records.get(album.id);
    if (!record) {
      try { record = await loadRecord(album); } catch { return POLL_MS; }
      records.set(album.id, record);
    }
    if (shownAlbumId !== album.id) showAlbum(album, record);
    if (!view) return POLL_MS;
    const { sideIndex, uri } = locate(record, state);
    view.disc.classList.toggle('spinning', state.isPlaying);
    view.sides.forEach((s, i) => s.classList.toggle('current', i === sideIndex));
    view.rows.forEach((row, rowUri) => row.classList.toggle('now', rowUri === uri));
    return POLL_MS;
  };

  const loop = async () => { setTimeout(loop, await tick()); };
  void loop();
}

function renderSignIn(root: HTMLElement) {
  const button = el('button', 'primary', 'Sign in with Spotify');
  button.addEventListener('click', () => {
    localStorage.setItem(RETURN_KEY, 'wallpaper'); // come back here after Spotify
    void startLogin();
  });
  const input = el('input') as HTMLInputElement;
  input.placeholder = 'Or paste a sign-in code';
  input.setAttribute('aria-label', 'Sign-in code');
  const note = el('p', 'quiet');
  const use = el('button', 'ghost', 'Use code');
  use.addEventListener('click', () => {
    try { importLogin(input.value); location.reload(); } catch (e) { note.textContent = (e as Error).message; }
  });
  root.replaceChildren(el('div', 'wall wall-empty',
    el('div', 'wall-signin',
      el('h1', '', APP_NAME),
      el('p', 'quiet', 'Sign in once to show what plays in Spotify. You can also create a code on your phone under Settings, “Use on another device”.'),
      button, el('div', 'row', input, use), note)));
}

const fmt = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

import { APP_NAME, redirectUri, clientId, ownClientId, hostedClientId, setOwnClientId, isValidClientId } from './config';
import { startLogin, handleRedirect, isLoggedIn, logout, exportLogin, importLogin, isStandalone } from './spotify/auth';
import * as spotify from './spotify/api';
import { findVinylTracklist, getDiscogsToken, setDiscogsToken } from './discogs/api';
import { buildRecord } from './record/buildRecord';
import { findTrackUri } from './record/findTrack';
import { loadSavedAlbums, cachedAlbums, crateSelection } from './library/crate';
import { getStack, pushStack } from './library/stack';
import { SidePlayer, type PlayerSnapshot } from './player/sidePlayer';
import { requestPersistence, logLaunch } from './storage';
import { LAYOUTS, LAYOUT_NAMES, type Layout, stepLayout, swipeDirection, saveLayout, splitColumns, defaultLayout, setDefaultLayout, startLayout } from './layouts';
import { baseAlbumTitle } from './discogs/api';
import { recordSize, rememberSize, type RecordSize } from './record/size';
import { withNeedleDrop, crackleOn, setCrackle, crackleSample, unlockAudioOnFirstTap, loadRecording } from './player/crackle';
import { shelfSections, spineWidth, averageColor, inkFor, fallbackColor } from './library/shelf';
import { forceReload } from './version';
import type { SpotifyAlbum, SpotifyTrack, DiscogsTrack, VinylRecord, Device } from './types';

// ---------- small DOM helper ----------
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'className') node.className = String(v);
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, String(v));
  }
  for (const c of children) if (c) node.append(c);
  return node;
}
const nodes = (children: Child[]) => children.filter(Boolean) as (Node | string)[];

/** Track title without suffixes like "- Remastered 2009". */
export const displayTitle = (name: string) =>
  name.replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|mono|stereo)\b.*$/i, '').replace(/\s*\((?:\d{4}\s+)?remaster(?:ed)?[^)]*\)/i, '') || name;
const fmt = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function show(...children: Child[]) {
  document.body.classList.remove('wide-player', 'idle');
  playingActive = false;
  root.replaceChildren(...nodes(children));
  // iOS sometimes carries the scroll position over into the new view.
  const top = () => { window.scrollTo(0, 0); if (document.scrollingElement) document.scrollingElement.scrollTop = 0; };
  top();
  requestAnimationFrame(top);
}

async function copyText(text: string, button: HTMLElement) {
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = 'Copy it by hand'; }
}

// ---------- state ----------
interface NowPlaying { uri: string; name: string; durationMs: number | null; deviceId: string | null }

interface Loaded {
  album: SpotifyAlbum;
  now: NowPlaying | null;
  tracks: SpotifyTrack[];
  discogs: DiscogsTrack[] | null;
  size: RecordSize;
  discogsUrl: string | null;
  discogsNote: string | null;
  mode: 'vinyl' | 'halves';
  record: VinylRecord;
}

const DEVICE_KEY = 'vs.device';

let root: HTMLElement;
let loaded: Loaded | null = null;
let devices: Device[] = [];
let deviceId = '';
let deviceError: string | null = null;
const player = new SidePlayer(spotify);
let unsubscribe: (() => void) | null = null;

export async function startApp(el: HTMLElement) {
  root = el;
  document.title = APP_NAME;
  logLaunch(isStandalone(), await requestPersistence());
  try {
    if (await handleRedirect(new URL(location.href))) {
      // Signed in from the wallpaper view? Go back there.
      if (localStorage.getItem('vs.returnTo') === 'wallpaper') {
        localStorage.removeItem('vs.returnTo');
        return location.replace(`${redirectUri()}?wallpaper`);
      }
      history.replaceState(null, '', redirectUri());
    }
  } catch (e) {
    return renderLogin(String((e as Error).message ?? e));
  }
  if (!isLoggedIn()) return renderLogin();
  void renderHome();
}

// ---------- sign in ----------
function renderLogin(error?: string) {
  const hasId = !!clientId();
  show(
    h('h1', {}, APP_NAME),
    h('p', {}, 'One album. One side. Then flip it. Plays through your Spotify app and needs Spotify Premium.'),
    error ? h('p', { className: 'error' }, error) : null,
    hasId ? h('button', { className: 'primary', onclick: () => startLogin().catch((e) => renderLogin(String(e.message))) }, 'Sign in with Spotify') : null,
    isStandalone() ? loginCodeImport() : null,
    spotifyAppSetup(!hasId),
  );
}

/** Home screen app: paste a sign-in code from Safari if sign-in doesn't stick here. */
function loginCodeImport() {
  const input = h('input', { type: 'text', placeholder: 'Paste code', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Sign-in code' }) as HTMLInputElement;
  const note = h('p', { className: 'quiet' });
  return h('details', { className: 'row-item' },
    h('summary', {}, 'Sign-in not sticking?'),
    h('p', {}, 'The home screen app keeps its own storage. Sign in in Safari, open Settings, then “Use on another device”. Copy the code and paste it here.'),
    h('div', { className: 'row' }, input, h('button', { className: 'ghost', onclick: () => {
      try { importLogin(input.value); void renderHome(); } catch (e) { note.className = 'error'; note.textContent = (e as Error).message; }
    } }, 'Sign in')),
    note,
  );
}

// ---------- header ----------
type View = 'crate' | 'shelf' | 'find' | 'settings' | 'record';

/** Title and three quiet links. */
let currentView: View = 'record';

function header(current: View = 'record') {
  currentView = current;
  const link = (view: View, label: string, go: () => void) =>
    h('button', { className: 'nav-link', 'aria-current': current === view ? 'page' : null, onclick: go }, label);
  return h('div', { className: 'top' },
    h('h1', {}, h('button', { className: 'title-link', 'aria-label': 'Go to the player', onclick: () => { if (!playingActive) void renderHome(); } }, APP_NAME)),
    h('nav', { className: 'nav', 'aria-label': 'Navigation' },
      link('crate', 'Crate', () => renderCrateView()),
      link('shelf', 'Shelf', () => renderShelf()),
      link('find', 'Search', () => renderFind()),
      link('settings', 'Settings', () => renderSettings()),
    ),
  );
}

// ---------- design: plain label, or the side letter printed on the label as an outline ----------
const DESIGN_KEY = 'vs.design';
function applyDesign() {
  document.body.classList.toggle('design-letter', localStorage.getItem(DESIGN_KEY) === 'letter');
}
function switchDesign() {
  if (currentView === 'shelf' && redrawShelf) {
    localStorage.setItem(SHELF_VIEW_KEY, shelfView() === 'stack' ? 'row' : 'stack');
    shelfScrollY = 0;
    redrawShelf();
    return;
  }
  localStorage.setItem(DESIGN_KEY, localStorage.getItem(DESIGN_KEY) === 'letter' ? 'plain' : 'letter');
  applyDesign();
}
applyDesign();
unlockAudioOnFirstTap();
// The heart in the footer is the design switch.
document.querySelector('.credit .heart')?.addEventListener('click', switchDesign);

// Coming back to the app while the crate shows: if something plays now, go to the player.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !isLoggedIn()) return;
  if (currentView === 'crate' && !playingActive) void renderHome();
  // Back from the Spotify app: this phone may now be in the speaker list.
  else if (currentView === 'settings') void renderSettings();
});

function leaveAlbum() {
  player.stop();
  unsubscribe?.();
  loaded = null;
}

// ---------- start: playing album, otherwise the crate ----------
function nowFrom(state: { itemUri: string | null; itemName?: string | null; itemDurationMs?: number | null; deviceId: string | null }): NowPlaying {
  return { uri: state.itemUri ?? '', name: state.itemName ?? '', durationMs: state.itemDurationMs ?? null, deviceId: state.deviceId };
}

async function renderHome() {
  show(header('crate'));
  let state = null;
  try { state = await spotify.getPlaybackState(); } catch { /* fall back to the crate */ }
  if (state?.isPlaying && state.album && state.itemUri) return openAlbum(state.album, nowFrom(state), 'continue');
  renderCrateView();
}

// ---------- settings ----------
async function renderSettings() {
  leaveAlbum();
  const speakerBox = h('section', { className: 'speaker' }, h('h2', {}, 'Speaker'), h('p', { className: 'quiet' }, 'Looking for speakers…'));
  show(header('settings'), speakerBox,
    playerSettings(),
    shelfSettings(),
    discogsRow(),
    spotifyAppSetup(false),
    isStandalone() ? null : loginCodeExport(),
    h('p', { className: 'quiet small tip' }, 'Tip: turn off Autoplay in Spotify’s settings so it stays quiet after a side.'),
    h('div', { className: 'row end-links' },
      h('button', { className: 'link', onclick: forceReload }, 'Reload app'),
      h('a', { href: '?diagnose', className: 'link' }, 'Diagnostics'),
      h('button', { className: 'link', onclick: () => { logout(); location.href = redirectUri(); } }, 'Sign out'),
    ),
  );
  await refreshDevices();
  if (speakerBox.isConnected) speakerBox.replaceChildren(...nodes([h('h2', {}, 'Speaker'), ...speakerPicker()]));
}

/** Player: the view it opens with. */
function playerSettings() {
  const choice = defaultLayout();
  const select = h('select', { id: 'player-view', 'aria-label': 'Player view', onchange: (e: Event) => {
    setDefaultLayout((e.target as HTMLSelectElement).value as Layout | 'last');
  } },
    h('option', { value: 'last', selected: choice === 'last' }, 'The one you used last'),
    ...LAYOUTS.map((l) => h('option', { value: l, selected: choice === l }, LAYOUT_NAMES[l])));
  return h('section', { className: 'shelf-settings' },
    h('h2', {}, 'Player'),
    h('label', { className: 'check' },
      h('input', { type: 'checkbox', checked: crackleOn(), onchange: (e: Event) => {
        const on = (e.target as HTMLInputElement).checked;
        setCrackle(on);
        if (on) void loadRecording();
      } }),
      'Needle crackle when a side starts'),
    h('button', { className: 'link', onclick: () => { void loadRecording(); crackleSample(); } }, 'Play a sample'),
    h('p', { className: 'quiet small' }, 'Plays on this device, not on your speaker. Sounds best when the app runs on the device that plays the music. ',
      'Recording: ', h('a', { href: 'https://freesound.org/s/140295/', target: '_blank', rel: 'noopener' }, 'vinyl_record_needle_static_01'),
      ' by joedeshon, ', h('a', { href: 'https://creativecommons.org/licenses/by/4.0/', target: '_blank', rel: 'noopener' }, 'CC BY 4.0'), ', shortened.'),
    h('label', { className: 'quiet small', for: 'player-view' }, 'Opens with'),
    select,
    h('p', { className: 'quiet small' }, 'Swipe or use the arrow keys in the player to page through the views.'),
  );
}

/** Shelf: mouse wheel on or off (off = move along with the keyboard). */
function shelfSettings() {
  const box = h('input', { type: 'checkbox', checked: mouseScroll(), onchange: (e: Event) => {
    localStorage.setItem(MOUSE_KEY, (e.target as HTMLInputElement).checked ? 'on' : 'off');
  } });
  return h('section', { className: 'shelf-settings' },
    h('h2', {}, 'Shelf'),
    h('label', { className: 'check' }, box, 'Scroll the shelf with the mouse or trackpad'),
    h('p', { className: 'quiet small' }, 'Off: move along with the arrow keys, a letter key jumps there. Touch screens always scroll.'),
  );
}

/** Choose a speaker and move playback there with “Play here”. */
function speakerPicker(): Child[] {
  const refresh = h('button', { className: 'link', onclick: () => renderSettings() }, 'Refresh');
  // A phone only shows up while the Spotify app is open on it (iOS puts it to sleep in the background).
  const thisPhone = window.matchMedia?.('(pointer: coarse)').matches
    ? h('p', { className: 'quiet small' }, 'This phone isn’t listed? ',
      h('a', { href: 'spotify:' }, 'Open Spotify'),
      ' on it, then come back here. The list updates by itself.')
    : null;
  if (devices.length === 0) {
    return [
      h('p', { className: deviceError ? 'error' : '' }, deviceError
        ?? 'No Spotify speaker found. Speakers on standby often don’t show up: play something on it in the Spotify app, pause, then refresh.'),
      thisPhone,
      refresh,
    ];
  }
  const current = devices.find((d) => d.id === deviceId);
  const status = h('p', { className: 'quiet', 'aria-live': 'polite' }, current ? `Plays on ${current.name}.` : 'No speaker chosen.');
  const select = h('select', { 'aria-label': 'Speaker' },
    ...devices.map((d) => h('option', { value: d.id, selected: d.id === deviceId, disabled: !!d.isRestricted },
      `${d.name}${d.isRestricted ? ' (can’t be controlled)' : ''}`))) as HTMLSelectElement;
  const playHere = h('button', { className: 'ghost', onclick: async () => {
    const target = devices.find((d) => d.id === select.value);
    if (!target) return;
    status.className = 'quiet';
    status.textContent = `Moving to ${target.name}…`;
    try {
      const state = await spotify.getPlaybackState().catch(() => null);
      await spotify.transferPlayback(target.id, !!state?.isPlaying);
      setDevice(target.id);
      status.textContent = state?.isPlaying ? `Now playing on ${target.name}.` : `Plays on ${target.name}.`;
    } catch (e) {
      status.className = 'error';
      status.textContent = (e as Error).message;
    }
  } }, 'Play here');
  return [
    h('div', { className: 'row' }, select, playHere),
    status,
    devices.some((d) => d.isRestricted)
      ? h('p', { className: 'quiet small' }, 'Spotify doesn’t allow remote control for some speakers. Start the music there in Spotify, then use “Continue”.')
      : null,
    thisPhone,
    refresh,
  ];
}

function setDevice(id: string) {
  deviceId = id;
  localStorage.setItem(DEVICE_KEY, id);
  player.setDevice(id);
}

/** Discogs row: the key stays hidden until you open the row and choose to change it. */
function discogsRow() {
  const token = getDiscogsToken();
  const body = h('div', {});
  const drawSaved = () => {
    const t = getDiscogsToken();
    if (!t) return drawForm();
    body.replaceChildren(
      h('p', { className: 'quiet' }, `Key saved (…${t.slice(-4)}).`),
      h('div', { className: 'links' },
        h('button', { className: 'link', onclick: drawForm }, 'Change'),
        h('button', { className: 'link', onclick: (e: Event) => {
          // Two taps, so a mis-tap next to “Change” can’t delete the key.
          const btn = e.currentTarget as HTMLButtonElement;
          if (btn.dataset.armed !== '1') { btn.dataset.armed = '1'; btn.textContent = 'Tap again to remove'; return; }
          setDiscogsToken(null); drawForm(); status.textContent = 'Off';
        } }, 'Remove'),
      ),
    );
  };
  const drawForm = () => {
    const input = h('input', { type: 'password', placeholder: 'Discogs token', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Discogs token' }) as HTMLInputElement;
    const save = () => {
      const v = input.value.trim();
      if (!v) return; // an empty field never removes anything
      setDiscogsToken(v);
      status.textContent = 'On';
      drawSaved();
    };
    input.addEventListener('change', save);
    body.replaceChildren(
      h('div', { className: 'row' }, input, h('button', { className: 'ghost', onclick: save }, 'Save')),
      h('p', { className: 'quiet small' }, 'Get one at ',
        h('a', { href: 'https://www.discogs.com/settings/developers', target: '_blank', rel: 'noopener' }, 'discogs.com/settings/developers'),
        ' with “Generate new token”.'),
    );
  };
  const status = h('span', { className: 'status' }, token ? 'On' : 'Off');
  if (token) drawSaved(); else drawForm();
  return h('details', { className: 'row-item' },
    h('summary', {}, h('span', {}, 'Discogs'), status),
    h('p', {}, 'Splits albums into the real sides of the vinyl release.'),
    body,
  );
}

/** Spotify app: setup steps and your own Client ID. */
function spotifyAppSetup(open: boolean) {
  const uri = redirectUri();
  const own = ownClientId();
  const input = h('input', { type: 'password', value: own ?? '', placeholder: 'Client ID (32 characters)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Spotify Client ID' }) as HTMLInputElement;
  const note = h('p', { className: 'quiet' });
  const copy = h('button', { className: 'ghost', onclick: () => copyText(uri, copy) }, 'Copy');
  const save = () => {
    const v = input.value.trim();
    if (v && !isValidClientId(v)) { note.className = 'error'; note.textContent = 'A Client ID has 32 characters (0–9, a–f).'; return; }
    setOwnClientId(v || null);
    logout(); // the sign-in belongs to the old Client ID
    renderLogin();
  };
  return h('details', { className: 'row-item', open },
    h('summary', {}, h('span', {}, 'Spotify app'), h('span', { className: 'status' }, own ? 'Your own' : hostedClientId() ? 'Shared' : 'Not set')),
    hostedClientId()
      ? h('p', {}, 'Without your own app, sign-in only works if the owner of this page added your Spotify account. Your own app works right away. Once, about five minutes:')
      : h('p', {}, 'Once, about five minutes:'),
    h('ol', { className: 'steps' },
      h('li', {}, 'Open ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ' and sign in.'),
      h('li', {}, 'Tap “Create app”. Name and description don’t matter.'),
      h('li', {}, 'Under “Redirect URIs”, add exactly this address:', h('div', { className: 'row uri' }, h('code', {}, uri), copy)),
      h('li', {}, 'Tick “Web API”, save, and copy the Client ID. You don’t need the Client Secret.'),
    ),
    h('div', { className: 'row' }, input, h('button', { className: 'ghost', onclick: save }, 'Save')),
    note,
  );
}

/** Safari: create a code that signs in the home screen app or another device. */
function loginCodeExport() {
  const body = h('div', {});
  const create = h('button', { className: 'ghost', onclick: () => {
    const code = exportLogin();
    if (!code) return;
    const copy = h('button', { className: 'ghost', onclick: () => copyText(code, copy) }, 'Copy');
    body.replaceChildren(
      h('div', { className: 'row uri' }, h('code', {}, code), copy),
      h('p', { className: 'quiet' }, 'Paste this code on the other device. Keep it private, it works like a password. This browser is now signed out.'),
    );
  } }, 'Create code');
  body.append(create);
  return h('details', { className: 'row-item' },
    h('summary', {}, h('span', {}, 'Use on another device')),
    h('p', {}, 'For the home screen app or a tablet next to the stereo. Your Discogs key comes along.'),
    body,
  );
}

// ---------- another record (search) ----------
function renderFind() {
  leaveAlbum();
  const results = h('ul', { className: 'results' });
  const status = h('p', { className: 'quiet' });
  const input = h('input', { type: 'search', placeholder: 'Album or artist', enterkeyhint: 'search', 'aria-label': 'Search albums' }) as HTMLInputElement;
  const form = h('form', {
    onsubmit: async (e: Event) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      status.textContent = 'Searching…';
      results.replaceChildren();
      try {
        const albums = await spotify.searchAlbums(q);
        status.textContent = albums.length ? '' : 'Nothing found. Try artist and album title.';
        for (const a of albums) {
          results.append(h('li', {}, h('button', { onclick: () => openAlbum(a) },
            a.imageUrl ? h('img', { src: a.imageUrl, alt: '' }) : h('div', { className: 'noimg' }),
            h('span', {}, h('strong', {}, a.name), `${a.artists.join(', ')}${a.year ? `, ${a.year}` : ''}`),
          )));
        }
      } catch (err) {
        status.textContent = (err as Error).message;
      }
    },
  }, input);
  show(header('find'), h('section', { className: 'search-section' }, form, status, results));
  input.focus();
}

// ---------- the crate ----------
let crate: SpotifyAlbum[] = [];   // the 5 records in the crate (kept for this session)
let cratePos = 0;

function renderCrateView(message?: string) {
  leaveAlbum();
  const crateBox = h('section', { className: 'crate-section', 'aria-label': 'Crate' });
  show(header('crate'), message ? h('p', { className: 'error' }, message) : null, crateBox);
  fillCrate(crateBox);
}

function fillCrate(box: HTMLElement, reshuffle = false) {
  const build = (library: SpotifyAlbum[]) => {
    if (reshuffle || crate.length === 0) {
      crate = crateSelection(library, getStack());
      cratePos = 0;
    }
    drawCrate(box);
  };
  const cached = cachedAlbums();
  if (cached.length) build(cached); else drawCrate(box);
  loadSavedAlbums().then((library) => {
    if (box.isConnected && crate.length === 0) build(library);
  }).catch((e) => {
    if (!box.isConnected) return;
    if ((e as { reason?: string }).reason === 'SCOPE') {
      box.replaceChildren(
        h('p', {}, 'Your crate is your saved albums in Spotify. Sign in again once to allow this.'),
        h('button', { className: 'primary', onclick: () => startLogin().catch((err) => renderLogin(String(err.message))) }, 'Sign in again'),
      );
    } else if (crate.length === 0) {
      box.replaceChildren(h('p', { className: 'error' }, (e as Error).message));
    }
  });
}

function drawCrate(box: HTMLElement) {
  if (crate.length === 0) {
    box.replaceChildren(h('p', { className: 'quiet' }, 'Filling the crate…'));
    return;
  }
  const album = crate[cratePos];

  // Edges of the next sleeves: a thin strip from the top of the next covers
  const edges = h('div', { className: 'edges', 'aria-hidden': 'true' },
    ...[3, 2, 1].map((k) => {
      const next = crate[(cratePos + k) % crate.length];
      const edge = h('div', { className: `edge edge-${k}` });
      if (next?.imageUrl && crate.length > k) edge.style.backgroundImage = `url("${next.imageUrl}")`;
      return edge;
    }));

  const cover = h('button', { className: 'crate-cover', 'aria-label': `View ${album.name}`, onclick: () => { if (!dragged) void openAlbum(album); } },
    album.imageUrl ? h('img', { src: album.imageUrl, alt: '', draggable: 'false' }) : h('div', { className: 'noimg' }));
  enableSwipe(cover, (dir) => step(box, dir));

  box.replaceChildren(
    h('div', { className: 'crate' }, edges, cover),
    h('div', { className: 'crate-info' },
      h('button', { className: 'flip-btn', 'aria-label': 'Previous record', onclick: () => step(box, -1) }, '‹'),
      h('div', {}, h('h2', {}, album.name), h('p', { className: 'quiet' }, album.artists.join(', '))),
      h('button', { className: 'flip-btn', 'aria-label': 'Next record', onclick: () => step(box, 1) }, '›'),
    ),
    h('button', { className: 'primary', onclick: () => openAlbum(album, null, 'play') }, 'Put it on'),
    h('button', { className: 'link center', onclick: () => fillCrate(box, true) }, 'Shuffle the crate'),
  );
}

function step(box: HTMLElement, dir: 1 | -1) {
  if (crate.length === 0) return;
  cratePos = (cratePos + dir + crate.length) % crate.length;
  drawCrate(box);
  const cover = box.querySelector('.crate-cover') as HTMLElement | null;
  if (cover && !reducedMotion()) {
    cover.style.transition = 'none';
    cover.style.transform = `translateX(${dir * 18}%)`;
    void cover.offsetWidth;
    cover.style.transition = '';
    cover.style.transform = '';
  }
}

// ---------- the shelf: every saved record, spine out, A to Z ----------
const COLORS_KEY = 'vs.shelf.colors';
let shelfColors: Record<string, string> | null = null;
let shelfScroll = 0;
let shelfPicked: string | null = null;
let shelfScrollY = 0;
type ShelfView = 'row' | 'stack';
const SHELF_VIEW_KEY = 'vs.shelf.view';
const MOUSE_KEY = 'vs.shelf.mouse';
const mouseScroll = () => localStorage.getItem(MOUSE_KEY) === 'on';
let redrawShelf: (() => void) | null = null;
const shelfView = (): ShelfView => (localStorage.getItem(SHELF_VIEW_KEY) === 'stack' ? 'stack' : 'row');

function colors(): Record<string, string> {
  if (!shelfColors) {
    try { shelfColors = JSON.parse(localStorage.getItem(COLORS_KEY) ?? '{}'); } catch { shelfColors = {}; }
  }
  return shelfColors!;
}
let saveColorsTimer = 0;
function rememberColor(id: string, color: string) {
  colors()[id] = color;
  clearTimeout(saveColorsTimer);
  saveColorsTimer = window.setTimeout(() => {
    try { localStorage.setItem(COLORS_KEY, JSON.stringify(colors())); } catch { /* full: colors just get looked at again */ }
  }, 800);
}

function paintSpine(spine: HTMLElement, color: string) {
  spine.style.background = color;
  spine.classList.toggle('ink-light', inkFor(color) === 'light');
}

/** Reads the cover's average color once it's near the screen. Stays on the placeholder if the image can't be read. */
function colorFromCover(album: SpotifyAlbum, spine: HTMLElement) {
  const url = album.thumbUrl ?? album.imageUrl;
  if (!url) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, 16, 16);
      const color = averageColor(ctx.getImageData(0, 0, 16, 16).data);
      rememberColor(album.id, color);
      paintSpine(spine, color);
    } catch { /* cover not readable: placeholder color stays */ }
  };
  img.src = url;
}

function renderShelf() {
  leaveAlbum();
  const box = h('section', { className: 'shelf-section', 'aria-label': 'Shelf' });
  show(header('shelf'), box);
  const cached = cachedAlbums();
  if (cached.length) drawShelf(box, cached); else box.append(h('p', { className: 'quiet' }, 'Setting up the shelf…'));
  loadSavedAlbums().then((library) => {
    const changed = library.length !== cached.length || library[0]?.id !== cached[0]?.id;
    if (box.isConnected && changed) drawShelf(box, library);
  }).catch((e) => {
    if (box.isConnected && !cached.length) box.replaceChildren(h('p', { className: 'error' }, (e as Error).message));
  });
}

function drawShelf(box: HTMLElement, library: SpotifyAlbum[]) {
  if (!library.length) {
    box.replaceChildren(h('p', { className: 'quiet' }, 'Your shelf is empty. Save albums in Spotify and they show up here.'));
    return;
  }
  const sections = shelfSections(library);
  const known = colors();
  const stack = shelfView() === 'stack';
  const detail = h('div', { className: 'shelf-detail' });
  const spines = new Map<string, HTMLElement>();
  const byId = new Map(library.map((a) => [a.id, a]));

  const observer = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer!.unobserve(e.target);
      const album = byId.get((e.target as HTMLElement).dataset.id!);
      if (album && !colors()[album.id]) colorFromCover(album, e.target as HTMLElement);
    }
  }, { rootMargin: stack ? '600px 0px' : '0px 600px' }) : null;

  const pick = (id: string | null) => {
    shelfPicked = id;
    for (const [sid, el] of spines) {
      el.classList.toggle('out', sid === id);
      el.setAttribute('aria-pressed', String(sid === id));
    }
    const album = id ? byId.get(id) ?? null : null;
    drawDetail(detail, album);
    if (stack) {
      // Stacked: the record opens right under its spine.
      if (album) spines.get(album.id)!.after(detail); else detail.remove();
    }
  };

  const shelf = h('div', { className: `shelf${stack ? ' stack' : ''}` },
    ...sections.flatMap((sec) => [
      ...sec.albums.map((album, i) => {
        const spine = h('button', {
          className: 'spine', 'data-id': album.id, 'aria-pressed': 'false',
          'aria-label': `${album.artists.join(', ')}, ${album.name}`,
          onclick: () => pick(shelfPicked === album.id ? null : album.id),
        }, h('span', { className: 'spine-artist' }, album.artists[0] ?? ''), h('span', { className: 'spine-title' }, album.name));
        if (stack) spine.style.height = `${spineWidth(album) + 4}px`;
        else spine.style.width = `${spineWidth(album)}px`;
        spine.classList.add(`size-${recordSize(album)}`);
        if (i === 0) { spine.classList.add('first'); spine.id = `shelf-${sec.letter}`; spine.dataset.letter = sec.letter; }
        paintSpine(spine, known[album.id] ?? fallbackColor(album.id));
        if (!known[album.id]) observer?.observe(spine);
        spines.set(album.id, spine);
        return spine;
      }),
    ]));
  const letters = h('nav', { className: `shelf-letters${stack ? ' stack' : ''}`, 'aria-label': 'Jump to letter' },
    ...sections.map((sec) => h('button', {
      'aria-label': `Jump to ${sec.letter}`, 'data-letter': sec.letter,
      onclick: () => {
        const el = document.getElementById(`shelf-${sec.letter}`);
        const behavior = reducedMotion() ? 'auto' : 'smooth';
        if (!el) return;
        if (stack) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 16, behavior });
        else shelf.scrollTo({ left: el.offsetLeft - shelf.offsetLeft - 8, behavior });
      },
    }, sec.letter)));

  // The letter bar goes along: the letter of the records at the left edge is marked.
  const firsts = [...shelf.querySelectorAll<HTMLElement>('.spine.first')];
  let marked = '';
  const mark = () => {
    let cur = firsts[0]?.dataset.letter ?? '';
    if (stack) {
      for (const el of firsts) if (el.getBoundingClientRect().top <= 24) cur = el.dataset.letter!;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) cur = firsts[firsts.length - 1]?.dataset.letter ?? cur;
    } else {
      const x = shelf.scrollLeft + 8;
      for (const el of firsts) if (el.offsetLeft - shelf.offsetLeft <= x) cur = el.dataset.letter!;
      if (shelf.scrollLeft + shelf.clientWidth >= shelf.scrollWidth - 2) cur = firsts[firsts.length - 1]?.dataset.letter ?? cur;
    }
    if (cur === marked) return;
    marked = cur;
    for (const b of letters.querySelectorAll<HTMLElement>('button')) {
      b.setAttribute('aria-current', String(b.dataset.letter === cur));
    }
  };
  let raf = 0;
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(mark); };
  if (stack) {
    const onScroll = () => {
      if (!shelf.isConnected) return window.removeEventListener('scroll', onScroll);
      shelfScrollY = window.scrollY;
      later();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
  } else {
    shelf.addEventListener('scroll', () => { shelfScroll = shelf.scrollLeft; later(); }, { passive: true });
  }

  // No mouse wheel by default: you move along the shelf with the keyboard (setting in Settings).
  const order = [...spines.values()];
  if (!mouseScroll()) {
    const block = (e: WheelEvent) => {
      if (!shelf.isConnected) return window.removeEventListener('wheel', block);
      if (stack || shelf.contains(e.target as Node)) e.preventDefault();
    };
    window.addEventListener('wheel', block, { passive: false });
  }
  const onKey = (e: KeyboardEvent) => {
    if (!shelf.isConnected) return document.removeEventListener('keydown', onKey);
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.cover-large')) return;
    if ((e.target as HTMLElement).closest?.('input, select, textarea')) return;
    const active = document.activeElement as HTMLElement | null;
    let i = active?.classList.contains('spine') ? order.indexOf(active) : -1;
    if (i < 0) i = shelfPicked ? order.findIndex((el) => el.dataset.id === shelfPicked) : nearestSpine();
    const go = (j: number) => {
      j = Math.max(0, Math.min(order.length - 1, j));
      const el = order[j];
      el.focus({ preventScroll: true });
      if (shelfPicked && shelfPicked !== el.dataset.id) pick(el.dataset.id!);
      const behavior = reducedMotion() ? 'auto' : 'smooth';
      if (stack) el.scrollIntoView({ block: 'center', behavior });
      else shelf.scrollTo({ left: el.offsetLeft - shelf.offsetLeft - shelf.clientWidth / 2 + el.offsetWidth / 2, behavior });
    };
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowDown') go(i + 1);
    else if (k === 'ArrowLeft' || k === 'ArrowUp') go(i - 1);
    else if (k === 'Home') go(0);
    else if (k === 'End') go(order.length - 1);
    else if (k === 'Escape' && shelfPicked) pick(null);
    else if (k === 'Enter' || k === ' ') {
      const id = order[i]?.dataset.id;
      if (!id) return;
      if (k === 'Enter' && shelfPicked === id) { void openAlbum(byId.get(id)!, null, 'play'); }
      else { pick(shelfPicked === id ? null : id); order[i].focus({ preventScroll: true }); }
    } else if (/^[a-z#]$/i.test(k)) {
      const want = k.toUpperCase();
      const sec = sections.find((x) => x.letter >= want && (want !== '#' || x.letter === '#')) ?? sections[sections.length - 1];
      go(order.findIndex((el) => el.dataset.id === sec.albums[0].id));
    } else return;
    e.preventDefault();
  };
  // The spine nearest to where you are on the shelf.
  const nearestSpine = () => {
    const idx = order.findIndex((el) => {
      const rect = el.getBoundingClientRect();
      return stack ? rect.bottom > 0 : rect.right > shelf.getBoundingClientRect().left;
    });
    return Math.max(0, idx);
  };
  document.addEventListener('keydown', onKey);
  redrawShelf = () => drawShelf(box, library);

  box.replaceChildren(...nodes([shelf, letters, stack ? null : detail]));
  if (stack) window.scrollTo(0, shelfScrollY); else shelf.scrollLeft = shelfScroll;
  mark();
  pick(shelfPicked && byId.has(shelfPicked) ? shelfPicked : null);
}

function drawDetail(box: HTMLElement, album: SpotifyAlbum | null) {
  if (!album) {
    const keys = window.matchMedia?.('(pointer: fine)').matches;
    box.replaceChildren(h('p', { className: 'quiet' }, keys
      ? 'Arrow keys move along the shelf, a letter key jumps there. Enter pulls a record out, Enter again puts it on, Escape puts it back.'
      : 'Scroll along the shelf. Tap a spine to pull the record out (tap again to put it back), or a letter to jump there.'));
    return;
  }
  const cover = h('button', { className: 'shelf-cover', 'aria-label': `Show the cover of ${album.name} larger`, onclick: () => showCoverLarge(album) },
    album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : h('div', { className: 'noimg' }));
  box.replaceChildren(
    h('div', { className: 'shelf-pick' },
      cover,
      h('div', {},
        h('h2', {}, album.name),
        h('p', { className: 'quiet' }, [album.artists.join(', '), album.year, recordSize(album) === 12 ? '' : `${recordSize(album)}-inch`].filter(Boolean).join(', ')),
      ),
    ),
    h('div', { className: 'shelf-actions' },
      h('button', { className: 'primary', onclick: () => openAlbum(album, null, 'play') }, 'Put it on'),
    ),
  );
}

/** The cover big, like holding the sleeve. Tap or Escape puts it down. */
function showCoverLarge(album: SpotifyAlbum) {
  if (!album.imageUrl) return;
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  const overlay = h('div', { className: 'cover-large', role: 'dialog', 'aria-label': `Cover of ${album.name}`, onclick: close },
    h('img', { src: album.imageUrl, alt: `Cover of ${album.name} by ${album.artists.join(', ')}` }),
    h('p', {}, album.name, h('span', {}, album.artists.join(', '))),
  );
  document.addEventListener('keydown', onKey);
  document.body.append(overlay);
}

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

// Swipe: the cover follows your finger, past 60 px it flips to the next record.
let dragged = false;
function enableSwipe(el: HTMLElement, onSwipe: (dir: 1 | -1) => void) {
  let startX = 0;
  let startY = 0;
  let dx = 0;
  let active = false;
  el.addEventListener('pointerdown', (e) => {
    active = true; dragged = false; startX = e.clientX; startY = e.clientY; dx = 0;
    el.style.transition = 'none';
  });
  el.addEventListener('pointermove', (e) => {
    if (!active) return;
    dx = e.clientX - startX;
    if (!dragged && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - startY)) {
      dragged = true;
      el.setPointerCapture(e.pointerId);
    }
    if (dragged) el.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
  });
  const end = () => {
    if (!active) return;
    active = false;
    el.style.transition = '';
    if (dragged && Math.abs(dx) > 60) onSwipe(dx < 0 ? 1 : -1);
    else el.style.transform = '';
    setTimeout(() => { dragged = false; }, 0);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ---------- a record ----------
/**
 * Loads an album and builds its sides.
 * 'show': record view, 'play': put on side A right away,
 * 'continue': keep listening on the side of the playing track (otherwise the crate).
 */
async function openAlbum(album: SpotifyAlbum, now: NowPlaying | null = null, mode: 'show' | 'play' | 'continue' = 'show') {
  layout = startLayout();
  show(header(), h('p', { className: 'quiet' }, `Getting “${album.name}” ready…`));
  try {
    const tracks = await spotify.getAlbumTracks(album.id);
    let discogs: DiscogsTrack[] | null = null;
    let discogsUrl: string | null = null;
    let discogsNote: string | null = null;
    let discogsSize: RecordSize | null = null;
    const token = getDiscogsToken();
    if (!token) {
      discogsNote = 'Split by length. Add Discogs in Settings for the real sides.';
    } else {
      try {
        const found = await findVinylTracklist(album.artists[0] ?? '', album.name, token);
        if (found) { discogs = found.tracks; discogsUrl = found.url; discogsSize = found.size; }
        else discogsNote = 'No vinyl release on Discogs, so split by length.';
      } catch (e) {
        discogsNote = `Discogs not reachable (${(e as Error).message}), so split by length.`;
      }
    }
    const record = buildRecord(tracks, discogs, 'vinyl');
    if (discogs && record.source === 'duration') discogsNote = 'Discogs tracks didn’t match Spotify, so split by length.';
    if (discogsSize) rememberSize(album.id, discogsSize);
    loaded = { album, now, tracks, discogs, discogsUrl, discogsNote, mode: 'vinyl', record, size: recordSize(album, discogsSize) };
    await refreshDevices();
    if (mode === 'play' && deviceId) return putOn(0);
    if (mode === 'continue') {
      // The music already plays somewhere: follow that speaker.
      if (now?.deviceId && devices.some((d) => d.id === now.deviceId)) deviceId = now.deviceId;
      for (let i = 0; now && i < record.sides.length; i++) {
        const uri = findTrackUri(record.sides[i].tracks, now.uri, now.name, now.durationMs);
        if (uri) return continueOn(i, uri);
      }
      return renderRecord(); // the track is on no side (e.g. a deluxe extra): show the record
    }
    renderRecord();
  } catch (e) {
    renderCrateView((e as Error).message);
  }
}

async function refreshDevices() {
  try {
    devices = await spotify.getDevices();
    deviceError = null;
  } catch (e) {
    devices = [];
    const status = (e as { status?: number }).status;
    deviceError = status === 429
      ? 'Spotify is slowing this app down. Wait a minute or two, then refresh.'
      : (e as Error).message;
  }
  const usable = devices.filter((d) => !d.isRestricted);
  if (!usable.some((d) => d.id === deviceId)) {
    const preferred = localStorage.getItem(DEVICE_KEY);
    // Where Spotify plays right now comes first; the saved speaker only when nothing is active.
    deviceId = (usable.find((d) => d.isActive) ?? usable.find((d) => d.id === preferred) ?? usable[0])?.id ?? '';
  }
}

/** Side list. With onPick, every side can be tapped to put it on. */
function sideList(record: VinylRecord, opts: { nowSide?: number; nowUri?: string | null; onPick?: (i: number) => void } = {}) {
  const { nowSide, nowUri, onPick } = opts;
  return h('ul', { className: 'sides' }, ...record.sides.map((s, i) =>
    h('li', onPick ? {
      className: `pickable${i === nowSide ? ' current' : ''}`,
      role: 'button', tabindex: '0', 'aria-label': `Put on side ${s.label}`,
      onclick: () => onPick(i),
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(i); } },
    } : {},
      h('span', { className: 'letter', 'aria-hidden': 'true' }, s.label),
      h('div', {},
        h('ol', {}, ...s.tracks.map((t) =>
          h('li', { className: i === nowSide && t.uri === nowUri ? 'now' : '' }, h('span', {}, displayTitle(t.name)), h('span', {}, fmt(t.durationMs))))),
        h('div', { className: 'total' }, fmt(s.durationMs)),
      ),
    )));
}

function renderRecord() {
  if (!loaded) return;
  const { album, record, discogsNote, discogsUrl } = loaded;
  const sourceText = record.source === 'discogs'
    ? h('p', { className: 'quiet' }, `${record.sides.length} sides from `, discogsUrl ? h('a', { href: discogsUrl, target: '_blank', rel: 'noopener' }, 'Discogs') : 'Discogs', '.')
    : h('p', { className: 'quiet' }, record.discogsSideCount ? `Split in two halves. The record has ${record.discogsSideCount} sides.` : (discogsNote ?? 'Split by length.'));
  const leftOutNote = record.leftOut > 0
    ? h('p', { className: 'quiet' }, record.leftOut === 1
      ? '1 extra track left out. It’s not on the vinyl.'
      : `${record.leftOut} extra tracks left out. They’re not on the vinyl.`)
    : null;

  const modeToggle = (record.discogsSideCount ?? 0) > 2 ? h('div', { className: 'segmented', role: 'group', 'aria-label': 'Sides' },
    h('button', { className: 'ghost', 'aria-pressed': String(loaded.mode === 'vinyl'), onclick: () => setMode('vinyl') }, `${record.discogsSideCount} sides`),
    h('button', { className: 'ghost', 'aria-pressed': String(loaded.mode === 'halves'), onclick: () => setMode('halves') }, '2 halves'),
  ) : null;

  show(
    header(),
    h('div', { className: 'album-head' },
      album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : h('div', {}),
      h('div', {}, h('h2', {}, album.name), h('p', { className: 'quiet' }, album.artists.join(', '))),
    ),
    sourceText,
    leftOutNote,
    modeToggle,
    sideList(record, { onPick: (i) => { if (deviceId) void putOn(i); } }),
    h('p', { className: 'quiet' }, 'Tap a side to put it on.'),
    deviceId ? null : h('p', { className: 'error' }, deviceError ?? 'No speaker found. Open Spotify on a device or pick one in Settings.'),
    ...startButtons(record),
  );
}

function startButtons(record: VinylRecord): Child[] {
  const now = loaded?.now;
  let idx = -1;
  let nowUri: string | null = null;
  if (now) {
    for (let i = 0; i < record.sides.length && idx < 0; i++) {
      nowUri = findTrackUri(record.sides[i].tracks, now.uri, now.name, now.durationMs);
      if (nowUri) idx = i;
    }
  }
  const firstLabel = record.sides[0]?.label ?? 'A';
  const first = h('button', { className: idx >= 0 ? 'ghost wide' : 'primary', disabled: !deviceId, onclick: () => putOn(0) },
    idx >= 0 ? `Start over: side ${firstLabel}` : `Put on side ${firstLabel}`);
  if (idx < 0 || !now) return [first];
  const side = record.sides[idx];
  return [
    h('p', {}, `Now playing: “${displayTitle(now.name)}”, side ${side.label}.`),
    h('button', { className: 'primary', disabled: !deviceId, onclick: () => continueOn(idx, nowUri!) }, `Continue on side ${side.label}`),
    first,
  ];
}

async function continueOn(sideIndex: number, uri: string) {
  if (!loaded) return;
  pushStack(loaded.album);
  player.load(loaded.record, deviceId);
  unsubscribe?.();
  renderPlaying();
  unsubscribe = player.onChange(updatePlaying);
  await player.attach(sideIndex, uri);
}

function setMode(mode: 'vinyl' | 'halves') {
  if (!loaded) return;
  loaded.mode = mode;
  loaded.record = buildRecord(loaded.tracks, loaded.discogs, mode);
  renderRecord();
}

async function putOn(sideIndex: number) {
  if (!loaded) return;
  pushStack(loaded.album);
  player.load(loaded.record, deviceId);
  unsubscribe?.();
  renderPlaying();
  unsubscribe = player.onChange(updatePlaying);
  await withNeedleDrop(() => player.playSide(sideIndex));
}

// ---------- playing ----------
let disc: HTMLElement;
let message: HTMLElement;
let listBox: HTMLElement;

let card: HTMLElement;
let labelLetter: HTMLElement;
let backLetter: HTMLElement;
let backText: HTMLElement;
let backSub: HTMLElement;
let backButton: HTMLButtonElement;

function renderPlaying() {
  if (!loaded) return;
  const { album, size } = loaded;
  disc = h('button', { className: `disc${size === 7 ? ' single' : size === 10 ? ' ten' : ''}`, 'aria-label': 'Pause or play', onclick: onDiscTap },
    h('div', { className: 'label' }, album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : null,
      labelLetter = h('span', { className: 'label-letter', 'aria-hidden': 'true' })),
    h('span', { className: 'play-hint', 'aria-hidden': 'true' }, '▶'));
  backLetter = h('div', { className: 'side-letter' });
  backText = h('div', { className: 'now-title' });
  backSub = h('div', { className: 'side-of' });
  backButton = h('button', { className: 'side-face back', tabindex: '-1', 'aria-hidden': 'true', onclick: onAction },
    backLetter, h('div', {}, backText, backSub)) as HTMLButtonElement;
  // The album card: front shows album and artist, back offers the flip. It turns over in place, nothing moves.
  // The playing song stays highlighted in the track list.
  card = h('div', { className: 'side-card album-card' },
    h('div', { className: 'side-card-inner' },
      h('div', { className: 'side-face front now-album' }, h('h2', {}, baseAlbumTitle(album.name)), h('p', { className: 'quiet' }, album.artists.join(', '))),
      backButton));
  message = h('p', { className: 'quiet msg' });
  listBox = h('div', {});
  leftBox = h('div', { className: 'wall-right wall-col-left' });
  rightBox = h('div', { className: 'wall-right wall-col-right' });
  arrange();
}

// ---------- player layouts: page through them by swiping or with the arrow keys ----------
let layout: Layout = startLayout();
let leftBox: HTMLElement;
let rightBox: HTMLElement;
let playingActive = false;
let suppressClickUntil = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function layoutDots() {
  return h('div', { className: 'layout-dots', role: 'group', 'aria-label': 'View' },
    ...LAYOUTS.map((l) => h('button', {
      'aria-label': LAYOUT_NAMES[l], 'aria-pressed': String(l === layout),
      onclick: () => setLayout(l),
    })));
}

/** Puts the player parts into the chosen layout. The parts (record, card, lists) stay the same objects. */
function arrange() {
  const discWrap = h('div', { className: 'disc-wrap' }, disc);
  if (layout === 'classic') {
    show(header(), discWrap, card, message, listBox, layoutDots());
  } else if (layout === 'side') {
    show(header(), h('div', { className: 'wall player-wall' },
      h('div', { className: 'wall-left' }, h('div', { className: 'wall-disc' }, discWrap), card, message),
      leftBox), layoutDots());
  } else {
    show(header(), h('div', { className: 'wall wall-center player-wall' },
      leftBox,
      h('div', { className: 'wall-left' }, h('div', { className: 'wall-disc' }, discWrap), card, message),
      rightBox), layoutDots());
  }
  document.body.classList.toggle('wide-player', layout !== 'classic');
  playingActive = true;
  wakeUp();
  if (loaded) updatePlaying(player.snapshot);
}

function setLayout(next: Layout) {
  if (next === layout) return;
  layout = next;
  saveLayout(next);
  arrange();
}

/** In the wide layouts the header and the dots fade out after a few quiet seconds. */
function wakeUp() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  if (layout !== 'classic' && playingActive) idleTimer = setTimeout(() => document.body.classList.add('idle'), 3000);
}

let swipeStart: { x: number; y: number } | null = null;
document.addEventListener('pointerdown', (e) => { swipeStart = { x: e.clientX, y: e.clientY }; wakeUp(); });
document.addEventListener('pointermove', () => wakeUp());
document.addEventListener('pointerup', (e) => {
  if (!playingActive || !swipeStart) return;
  const dir = swipeDirection(e.clientX - swipeStart.x, e.clientY - swipeStart.y);
  swipeStart = null;
  if (dir === 0) return;
  suppressClickUntil = Date.now() + 400; // a swipe is not a tap on the record or a side
  setLayout(stepLayout(layout, dir));
});
document.addEventListener('click', (e) => {
  if (Date.now() < suppressClickUntil) { e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('keydown', (e) => {
  wakeUp();
  if (!playingActive || (e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (e.key === 'ArrowRight') setLayout(stepLayout(layout, 1));
  if (e.key === 'ArrowLeft') setLayout(stepLayout(layout, -1));
});

/** Sides as columns for the wide layouts; tap a side to put it on. */
function wallSides(record: VinylRecord, s: PlayerSnapshot, indices: number[]) {
  return indices.map((i) => {
    const side = record.sides[i];
    return h('section', {
      className: `wall-side pickable${i === s.sideIndex ? ' current' : ''}`,
      role: 'button', tabindex: '0', 'aria-label': `Put on side ${side.label}`,
      onclick: () => pickSide(i),
    },
      h('div', { className: 'wall-letter' }, side.label),
      h('ol', { className: 'wall-tracks' }, ...side.tracks.map((t) =>
        h('li', { className: i === s.sideIndex && t.uri === s.currentUri ? 'now' : '' },
          h('span', {}, displayTitle(t.name)), h('span', { className: 'quiet' }, fmt(t.durationMs))))));
  });
}

function updatePlaying(s: PlayerSnapshot) {
  if (!loaded || !disc) return;
  const { record } = loaded;
  const side = record.sides[s.sideIndex];
  const next = record.sides[s.sideIndex + 1];
  labelLetter.textContent = side?.label ?? '';
  disc.classList.toggle('spinning', s.status === 'playing');
  disc.classList.toggle('paused', s.status === 'paused' || s.status === 'error');
  disc.setAttribute('aria-label', s.status === 'playing' ? 'Pause' : 'Play');
  message.className = s.status === 'error' ? 'error msg' : 'quiet msg';

  // What the back of the card offers, if anything
  let back: { letter: string; text: string; sub: string } | null = null;
  if ((s.status === 'sideEnded' || (s.status === 'playing' && s.nearEnd)) && next) {
    back = { letter: next.label, text: `Flip to side ${next.label}`, sub: s.status === 'sideEnded' ? `Side ${side.label} is over` : `Side ${side.label} is almost over` };
  } else if (s.status === 'recordEnded') back = { letter: '', text: 'That’s the record', sub: 'Pick another one' };
  else if (s.status === 'error') back = { letter: side?.label ?? '', text: `Try side ${side?.label ?? ''} again`, sub: '' };
  if (back) { backLetter.textContent = back.letter; backText.textContent = back.text; backSub.textContent = back.sub; }
  card.classList.toggle('flipped', !!back);
  backButton.tabIndex = back ? 0 : -1;
  backButton.setAttribute('aria-hidden', back ? 'false' : 'true');

  switch (s.status) {
    case 'paused': message.textContent = s.message ?? 'Paused. Tap the record to play.'; break;
    case 'error': message.textContent = s.message ?? 'Something went wrong.'; break;
    default: message.textContent = s.message ?? '';
  }
  if (layout === 'classic') {
    listBox.replaceChildren(sideList(record, { nowSide: s.sideIndex, nowUri: s.currentUri, onPick: pickSide }));
  } else if (layout === 'side') {
    leftBox.replaceChildren(...wallSides(record, s, record.sides.map((_, i) => i)));
  } else {
    const [left, right] = splitColumns(record.sides.length);
    leftBox.replaceChildren(...wallSides(record, s, left));
    rightBox.replaceChildren(...wallSides(record, s, right));
    // both columns as tall as the taller one, so the sides start at the same height
    leftBox.style.minHeight = rightBox.style.minHeight = '';
    requestAnimationFrame(() => {
      const tallest = Math.max(leftBox.offsetHeight, rightBox.offsetHeight);
      leftBox.style.minHeight = rightBox.style.minHeight = `${tallest}px`;
    });
  }
}

/** Put on a chosen side, like at a turntable. The playing side is not restarted. */
async function pickSide(i: number) {
  const s = player.snapshot;
  if (i === s.sideIndex && s.status === 'playing') return;
  flipAnimation();
  await withNeedleDrop(() => player.playSide(i));
}

function flipAnimation() {
  disc.classList.remove('flipping');
  void disc.offsetWidth; // restart the animation
  disc.classList.add('flipping');
}

/** Tap on the record: pause while playing, play when paused, flip when the side is over. */
async function onDiscTap() {
  if (Date.now() < suppressClickUntil) return;
  const s = player.snapshot;
  if (s.status === 'playing') return player.pause();
  if (s.status === 'paused') return player.resume();
  if (s.status === 'error') return player.resume();
  if (s.status === 'sideEnded') return onAction();
}

async function onAction() {
  const s = player.snapshot;
  if (s.status === 'recordEnded') return renderCrateView();
  if (s.status === 'error') return withNeedleDrop(() => player.playSide(s.sideIndex));
  if (s.status === 'sideEnded' || (s.status === 'playing' && s.nearEnd)) {
    flipAnimation();
    const another = !!loaded && s.sideIndex + 1 < loaded.record.sides.length;
    await (another ? withNeedleDrop(() => player.flip()) : player.flip());
  }
}

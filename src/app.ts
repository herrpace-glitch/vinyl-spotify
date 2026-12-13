import { APP_NAME, redirectUri, clientId, ownClientId, hostedClientId, setOwnClientId, isValidClientId } from './config';
import { startLogin, handleRedirect, isLoggedIn, logout, exportLogin, importLogin, isStandalone } from './spotify/auth';
import * as spotify from './spotify/api';
import { findVinylTracklist, getDiscogsToken, setDiscogsToken } from './discogs/api';
import { buildRecord } from './record/buildRecord';
import { findTrackUri } from './record/findTrack';
import { loadSavedAlbums, cachedAlbums, blindPick } from './library/crate';
import { getStack, pushStack } from './library/stack';
import { getLastfmUser, getLastfmKey, setLastfm } from './lastfm/api';
import { damalsPick } from './lastfm/findAlbum';
import { SidePlayer, type PlayerSnapshot } from './player/sidePlayer';
import type { SpotifyAlbum, SpotifyTrack, DiscogsTrack, VinylRecord, Device } from './types';

// ---------- kleine DOM-Hilfe ----------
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
/** Anzeige ohne Zusätze wie "- Remastered 2009". */
export const displayTitle = (name: string) =>
  name.replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|mono|stereo)\b.*$/i, '').replace(/\s*\((?:\d{4}\s+)?remaster(?:ed)?[^)]*\)/i, '') || name;
/** Albumname ohne Zusätze wie "(Remastered)" oder "(Deluxe Edition)". */
export const displayAlbum = (name: string) =>
  name.replace(/\s*[([](?:[^)\]]*\b(?:remaster(?:ed)?|deluxe|edition|anniversary|expanded|bonus)\b[^)\]]*)[)\]]/gi, '').trim() || name;
const fmt = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function show(...children: Child[]) {
  root.replaceChildren(...(children.filter(Boolean) as (Node | string)[]));
  // iOS übernimmt die Scrollposition sonst manchmal in die neue Ansicht.
  const top = () => { window.scrollTo(0, 0); if (document.scrollingElement) document.scrollingElement.scrollTop = 0; };
  top();
  requestAnimationFrame(top);
}

// ---------- Zustand ----------
interface NowPlaying { uri: string; name: string; durationMs: number | null; deviceId: string | null }

interface Loaded {
  album: SpotifyAlbum;
  now: NowPlaying | null;
  tracks: SpotifyTrack[];
  discogs: DiscogsTrack[] | null;
  discogsUrl: string | null;
  discogsNote: string | null;
  mode: 'vinyl' | 'halves';
  record: VinylRecord;
}

let root: HTMLElement;
let loaded: Loaded | null = null;
let devices: Device[] = [];
let deviceId = '';
const player = new SidePlayer(spotify);
let unsubscribe: (() => void) | null = null;

export async function startApp(el: HTMLElement) {
  root = el;
  document.title = APP_NAME;
  try {
    if (await handleRedirect(new URL(location.href))) history.replaceState(null, '', redirectUri());
  } catch (e) {
    return renderLogin(String((e as Error).message ?? e));
  }
  if (!isLoggedIn()) return renderLogin();
  renderSearch();
}

// ---------- Ansichten ----------
function renderLogin(error?: string) {
  const hasId = !!clientId();
  show(
    h('h1', {}, APP_NAME),
    h('p', {}, 'Ein Album, eine Seite, dann umdrehen. Gespielt wird über deine Spotify-App. Du brauchst Spotify Premium.'),
    error ? h('p', { className: 'error' }, error) : null,
    hasId ? h('button', { className: 'primary', onclick: () => startLogin().catch((e) => renderLogin(String(e.message))) }, 'Mit Spotify anmelden') : null,
    isStandalone() ? loginCodeImport() : null,
    spotifyAppSetup(!hasId),
  );
}

/** Home-Bildschirm-App: Anmeldecode aus Safari einfügen (falls die Anmeldung hier nicht durchkommt). */
function loginCodeImport() {
  const input = h('input', { type: 'text', placeholder: 'Anmeldecode einfügen', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Anmeldecode' }) as HTMLInputElement;
  const note = h('p', { className: 'quiet' });
  return h('details', {},
    h('summary', {}, 'Anmeldung kommt nicht an?'),
    h('p', {}, 'Die Home-Bildschirm-App hat einen eigenen Speicher. Melde dich in Safari auf dieser Seite an, öffne dort Einstellungen → „Anmeldung übertragen“, kopiere den Code und füge ihn hier ein.'),
    h('div', { className: 'row' }, input, h('button', { className: 'ghost', onclick: () => {
      try { importLogin(input.value); renderSearch(); } catch (e) { note.className = 'error'; note.textContent = (e as Error).message; }
    } }, 'Anmelden')),
    note,
  );
}

/** Safari: Code erzeugen, mit dem sich die Home-Bildschirm-App anmeldet. */
function loginCodeExport() {
  const box = h('div', {});
  const start = h('button', { className: 'ghost', onclick: () => {
    const code = exportLogin();
    if (!code) return;
    const copy = h('button', { className: 'ghost', onclick: async () => {
      try { await navigator.clipboard.writeText(code); copy.textContent = 'Kopiert'; } catch { copy.textContent = 'Bitte von Hand kopieren'; }
    } }, 'Kopieren');
    box.replaceChildren(
      h('div', { className: 'row uri' }, h('code', {}, code), copy),
      h('p', { className: 'quiet' }, 'Füge den Code in der Home-Bildschirm-App ein. Gib ihn niemandem weiter, er funktioniert wie ein Passwort. Dieser Browser ist jetzt abgemeldet.'),
    );
  } }, 'Anmeldung übertragen');
  box.append(
    h('p', { className: 'quiet' }, 'Für die App auf dem Home-Bildschirm oder ein anderes Gerät (z. B. ein Tablet neben der Anlage). Der Discogs-Schlüssel wird mit übertragen.'),
    start,
  );
  return box;
}

/** Anleitung + Feld für die eigene Spotify Client ID. */
function spotifyAppSetup(open: boolean) {
  const uri = redirectUri();
  const input = h('input', { type: 'text', value: ownClientId() ?? '', placeholder: 'Client ID (32 Zeichen)', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Spotify Client ID' }) as HTMLInputElement;
  const note = h('p', { className: 'quiet' });
  const copy = h('button', { className: 'ghost', onclick: async () => {
    try { await navigator.clipboard.writeText(uri); copy.textContent = 'Kopiert'; } catch { copy.textContent = 'Bitte von Hand kopieren'; }
  } }, 'Kopieren');
  const save = () => {
    const v = input.value.trim();
    if (v && !isValidClientId(v)) { note.className = 'error'; note.textContent = 'Eine Client ID hat 32 Zeichen aus 0–9 und a–f.'; return; }
    setOwnClientId(v || null);
    logout(); // Anmeldung gehört zur alten Client ID
    renderLogin();
  };
  return h('details', { open },
    h('summary', {}, hostedClientId() ? 'Eigene Spotify-App verwenden' : 'Spotify-App einrichten'),
    hostedClientId()
      ? h('p', {}, 'Ohne eigene App klappt die Anmeldung nur, wenn der Betreiber dieser Seite dein Spotify-Konto freigeschaltet hat. Mit eigener App geht es sofort:')
      : h('p', {}, 'Einmalig, etwa fünf Minuten:'),
    h('ol', { className: 'steps' },
      h('li', {}, 'Öffne ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ' und melde dich mit deinem Spotify-Konto an.'),
      h('li', {}, 'Tippe auf „Create app“. Name und Beschreibung sind egal.'),
      h('li', {}, 'Trag bei „Redirect URIs“ genau diese Adresse ein:', h('div', { className: 'row uri' }, h('code', {}, uri), copy)),
      h('li', {}, 'Hake „Web API“ an, speichere und kopiere die Client ID. Das Client Secret brauchst du nicht.'),
    ),
    h('div', { className: 'field' },
      h('div', { className: 'row' }, input, h('button', { className: 'ghost', onclick: save }, 'Speichern')),
      note,
    ),
  );
}

function header(back?: () => void) {
  return h('div', { className: 'top' },
    h('h1', {}, APP_NAME),
    back ? h('button', { className: 'link', onclick: back }, 'Zur Kiste') : null,
  );
}

function settings() {
  const saved = h('p', { className: 'quiet', 'aria-live': 'polite' }, getDiscogsToken() ? 'Gespeichert.' : 'Noch kein Schlüssel eingetragen.');
  // Ein leeres Feld löscht nie etwas – entfernen nur über den eigenen Knopf.
  const save = () => {
    const v = input.value.trim();
    if (!v || v === getDiscogsToken()) return;
    setDiscogsToken(v);
    saved.textContent = 'Gespeichert.';
  };
  // Speichert beim Einfügen bzw. Verlassen des Felds, nicht erst über den Knopf.
  const input = h('input', { type: 'text', value: getDiscogsToken() ?? '', placeholder: 'Discogs-Schlüssel', autocomplete: 'off', spellcheck: 'false',
    'aria-label': 'Discogs-Schlüssel', onchange: save, onblur: save, oninput: () => { if (input.value.trim().length >= 20) save(); } }) as HTMLInputElement;
  return h('details', {},
    h('summary', {}, 'Einstellungen'),
    h('div', { className: 'field' },
      h('label', {}, 'Discogs-Schlüssel (für die echte Seitenaufteilung)'),
      h('div', { className: 'row' },
        input,
        h('button', { className: 'ghost', onclick: () => { save(); input.blur(); } }, 'Speichern'),
      ),
      h('button', { className: 'link', onclick: () => { setDiscogsToken(null); input.value = ''; saved.textContent = 'Schlüssel entfernt.'; } }, 'Entfernen'),
      saved,
      h('p', { className: 'quiet' },
        'Erstellen unter ', h('a', { href: 'https://www.discogs.com/settings/developers', target: '_blank', rel: 'noopener' }, 'discogs.com/settings/developers'),
        ' → „Generate new token“.'),
    ),
    lastfmSettings(),
    spotifyAppSetup(false),
    isStandalone() ? null : loginCodeExport(),
    h('p', { className: 'quiet' }, 'Tipp: Schalte in Spotify unter Einstellungen „Autoplay“ aus. Die App hält zwar selbst an, aber so bleibt es ganz still.'),
    h('div', { className: 'row' },
      h('a', { href: '?diagnose', className: 'link' }, 'Diagnose'),
      h('button', { className: 'link', onclick: () => { logout(); location.href = redirectUri(); } }, 'Abmelden'),
    ),
  );
}

function lastfmSettings() {
  const user = h('input', { type: 'text', value: getLastfmUser() ?? '', placeholder: 'Last.fm-Name', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Last.fm-Name' }) as HTMLInputElement;
  const key = h('input', { type: 'text', value: getLastfmKey() ?? '', placeholder: 'Last.fm API-Schlüssel', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Last.fm API-Schlüssel' }) as HTMLInputElement;
  const note = h('p', { className: 'quiet', 'aria-live': 'polite' }, getLastfmUser() && getLastfmKey() ? 'Gespeichert.' : '');
  const save = () => { setLastfm(user.value, key.value); note.textContent = user.value.trim() && key.value.trim() ? 'Gespeichert.' : ''; };
  for (const el of [user, key]) { el.addEventListener('change', save); el.addEventListener('blur', save); }
  return h('div', { className: 'field' },
    h('label', {}, 'Last.fm (für „Was hast du damals gehört?“)'),
    user, h('div', { style: 'height:.5rem' }), key,
    note,
    h('p', { className: 'quiet' }, 'API-Schlüssel erstellen unter ', h('a', { href: 'https://www.last.fm/api/account/create', target: '_blank', rel: 'noopener' }, 'last.fm/api/account/create'), '.'),
  );
}

function renderSearch(message?: string) {
  player.stop();
  unsubscribe?.();
  loaded = null;

  const nowBox = h('div', {});
  const crateBox = h('section', { className: 'crate-section', 'aria-label': 'Plattenkiste' });
  const damalsBox = h('section', { className: 'damals' });
  const stackBox = h('section', { className: 'stack-section' });

  show(header(), message ? h('p', { className: 'error' }, message) : null, nowBox, crateBox, damalsBox, stackBox, searchForm(), settings());
  void showNowPlaying(nowBox);
  renderCrate(crateBox);
  renderDamals(damalsBox);
  renderStack(stackBox);
}

// ---------- Suche (am Rand) ----------
function searchForm() {
  const results = h('ul', { className: 'results' });
  const status = h('p', { className: 'quiet' });
  const input = h('input', { type: 'search', placeholder: 'Etwas Bestimmtes suchen', enterkeyhint: 'search', 'aria-label': 'Album suchen' }) as HTMLInputElement;
  const form = h('form', {
    onsubmit: async (e: Event) => {
      e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      status.textContent = 'Suche …';
      results.replaceChildren();
      try {
        const albums = await spotify.searchAlbums(q);
        status.textContent = albums.length ? '' : 'Nichts gefunden. Versuch es mit Künstler und Albumtitel.';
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
  return h('section', { className: 'search-section' }, form, status, results);
}

// ---------- Plattenkiste ----------
const CRATE_POS_KEY = 'vs.crate.pos';
let crate: SpotifyAlbum[] = [];
let cratePos = 0;

function renderCrate(box: HTMLElement) {
  crate = cachedAlbums();
  const savedId = localStorage.getItem(CRATE_POS_KEY);
  cratePos = Math.max(0, crate.findIndex((a) => a.id === savedId));
  drawCrate(box);
  loadSavedAlbums((soFar) => {
    if (!box.isConnected) return;
    const currentId = crate[cratePos]?.id ?? savedId;
    // Erst ersetzen, wenn alles geladen ist oder noch nichts angezeigt wird – sonst springt die Kiste.
    if (crate.length === 0 || soFar.length >= crate.length) {
      crate = soFar;
      cratePos = Math.max(0, crate.findIndex((a) => a.id === currentId));
      drawCrate(box);
    }
  }).then((all) => {
    if (!box.isConnected) return;
    const currentId = crate[cratePos]?.id;
    crate = all;
    cratePos = Math.max(0, crate.findIndex((a) => a.id === currentId));
    drawCrate(box);
  }).catch((e) => {
    if (!box.isConnected) return;
    if ((e as { reason?: string }).reason === 'SCOPE') {
      box.replaceChildren(
        h('p', {}, 'Deine Plattenkiste sind die Alben aus deiner Spotify-Bibliothek. Dafür braucht die App einmal eine neue Anmeldung.'),
        h('button', { className: 'primary', onclick: () => startLogin().catch((err) => renderLogin(String(err.message))) }, 'Neu anmelden'),
      );
    } else if (crate.length === 0) {
      box.replaceChildren(h('p', { className: 'error' }, (e as Error).message));
    }
  });
}

function drawCrate(box: HTMLElement) {
  if (crate.length === 0) {
    box.replaceChildren(h('p', { className: 'quiet' }, 'Die Kiste wird gefüllt …'));
    return;
  }
  const album = crate[cratePos];
  localStorage.setItem(CRATE_POS_KEY, album.id);

  // Kanten der nächsten Hüllen: je ein schmaler Streifen vom oberen Rand der nächsten Cover
  const edges = h('div', { className: 'edges', 'aria-hidden': 'true' },
    ...[3, 2, 1].map((k) => {
      const next = crate[(cratePos + k) % crate.length];
      const edge = h('div', { className: `edge edge-${k}` });
      if (next?.imageUrl && crate.length > k) edge.style.backgroundImage = `url("${next.imageUrl}")`;
      return edge;
    }));

  const cover = h('button', { className: 'crate-cover', 'aria-label': `${album.name} ansehen`, onclick: () => { if (!dragged) void openAlbum(album); } },
    album.imageUrl ? h('img', { src: album.imageUrl, alt: '', draggable: 'false' }) : h('div', { className: 'noimg' }));
  enableSwipe(cover, (dir) => step(box, dir));

  box.replaceChildren(
    h('div', { className: 'crate' }, edges, cover),
    h('div', { className: 'crate-info' },
      h('button', { className: 'flip-btn', 'aria-label': 'Vorige Platte', onclick: () => step(box, -1) }, '‹'),
      h('div', {}, h('h2', {}, album.name), h('p', { className: 'quiet' }, album.artists.join(', '))),
      h('button', { className: 'flip-btn', 'aria-label': 'Nächste Platte', onclick: () => step(box, 1) }, '›'),
    ),
    h('button', { className: 'primary', onclick: () => openAlbum(album, null, true) }, 'Auflegen'),
    h('button', { className: 'link center', onclick: () => {
      cratePos = blindPick(crate, cratePos);
      drawCrate(box);
    } }, 'Blind greifen'),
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

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

// Wischen: Cover folgt dem Finger, ab 60 px blättert es weiter.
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

// ---------- Damals (Last.fm) ----------
function renderDamals(box: HTMLElement) {
  const user = getLastfmUser();
  const key = getLastfmKey();
  if (!user || !key) { box.replaceChildren(); return; }
  const load = async () => {
    box.replaceChildren(h('p', { className: 'quiet' }, 'Blättere in alten Jahren …'));
    try {
      const pick = await damalsPick(user, key, spotify.searchAlbums);
      if (!pick) {
        box.replaceChildren(h('p', { className: 'quiet' }, 'Diesmal nichts gefunden.'), h('button', { className: 'link', onclick: load }, 'Noch mal'));
        return;
      }
      const a = pick.album;
      box.replaceChildren(
        h('p', { className: 'quiet' }, `${pick.season.label} oft gehört`),
        h('button', { className: 'now-card', onclick: () => openAlbum(a) },
          a.imageUrl ? h('img', { src: a.imageUrl, alt: '' }) : h('div', { className: 'noimg' }),
          h('span', {}, h('strong', {}, a.name), a.artists.join(', ')),
        ),
        h('button', { className: 'link', onclick: load }, 'Andere Zeit'),
      );
    } catch (e) {
      box.replaceChildren(h('p', { className: 'error' }, (e as Error).message), h('button', { className: 'link', onclick: load }, 'Noch mal'));
    }
  };
  box.replaceChildren(h('button', { className: 'ghost wide', onclick: load }, 'Was hast du damals gehört?'));
}

// ---------- Stapel ----------
function renderStack(box: HTMLElement) {
  const stack = getStack();
  if (stack.length === 0) { box.replaceChildren(); return; }
  box.replaceChildren(
    h('p', { className: 'quiet' }, 'Zuletzt aufgelegt'),
    h('div', { className: 'stack' }, ...stack.map((a, i) =>
      h('button', { className: 'stack-item', style: `z-index:${stack.length - i}`, 'aria-label': `${a.name} von ${a.artists.join(', ')}`, onclick: () => openAlbum(a) },
        a.imageUrl ? h('img', { src: a.imageUrl, alt: '' }) : h('div', { className: 'noimg' })))),
  );
}

async function showNowPlaying(box: HTMLElement) {
  let state;
  try { state = await spotify.getPlaybackState(); } catch { return; }
  if (!state?.album || !state.itemUri || loaded) return;
  const album = state.album;
  const now: NowPlaying = { uri: state.itemUri, name: state.itemName ?? '', durationMs: state.itemDurationMs ?? null, deviceId: state.deviceId };
  box.replaceChildren(h('section', { className: 'now-playing' },
    h('p', { className: 'quiet' }, state.isPlaying ? 'Läuft gerade in Spotify' : 'Zuletzt in Spotify'),
    h('button', { className: 'now-card', onclick: () => openAlbum(album, now) },
      album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : h('div', { className: 'noimg' }),
      h('span', {}, h('strong', {}, album.name), album.artists.join(', '), h('br'), h('span', { className: 'quiet' }, displayTitle(now.name))),
    ),
  ));
}

async function openAlbum(album: SpotifyAlbum, now: NowPlaying | null = null, autoplay = false) {
  show(header(() => renderSearch()), h('p', { className: 'quiet' }, `Lege „${album.name}“ bereit …`));
  try {
    const tracks = await spotify.getAlbumTracks(album.id);
    let discogs: DiscogsTrack[] | null = null;
    let discogsUrl: string | null = null;
    let discogsNote: string | null = null;
    const token = getDiscogsToken();
    if (!token) {
      discogsNote = 'Ohne Discogs-Schlüssel wird nach Spielzeit geteilt. Du kannst ihn unten in den Einstellungen eintragen.';
    } else {
      try {
        const found = await findVinylTracklist(album.artists[0] ?? '', album.name, token);
        if (found) { discogs = found.tracks; discogsUrl = found.url; }
        else discogsNote = 'Bei Discogs keine Vinyl-Ausgabe gefunden, darum nach Spielzeit geteilt.';
      } catch (e) {
        discogsNote = `Discogs nicht erreichbar (${(e as Error).message}), darum nach Spielzeit geteilt.`;
      }
    }
    const record = buildRecord(tracks, discogs, 'vinyl');
    if (discogs && record.source === 'duration') discogsNote = 'Die Discogs-Titel passten nicht zu Spotify, darum nach Spielzeit geteilt.';
    loaded = { album, now, tracks, discogs, discogsUrl, discogsNote, mode: 'vinyl', record };
    await refreshDevices();
    if (now?.deviceId && devices.some((d) => d.id === now.deviceId)) deviceId = now.deviceId;
    if (autoplay && deviceId) return putOn(0);
    renderRecord();
  } catch (e) {
    renderSearch((e as Error).message);
  }
}

let deviceError: string | null = null;

async function refreshDevices() {
  try {
    devices = await spotify.getDevices();
    deviceError = null;
  } catch (e) {
    devices = [];
    const status = (e as { status?: number }).status;
    deviceError = status === 429
      ? 'Spotify bremst gerade zu viele Anfragen dieser App. Bitte ein, zwei Minuten warten und dann „Geräte neu laden“.'
      : (e as Error).message;
  }
  const usable = devices.filter((d) => !d.isRestricted);
  if (!usable.some((d) => d.id === deviceId)) {
    deviceId = (usable.find((d) => d.isActive) ?? usable[0])?.id ?? '';
  }
}

/** Seitenliste. Mit onPick lässt sich jede Seite antippen und auflegen. */
function sideList(record: VinylRecord, opts: { nowSide?: number; nowUri?: string | null; onPick?: (i: number) => void } = {}) {
  const { nowSide, nowUri, onPick } = opts;
  return h('ul', { className: 'sides' }, ...record.sides.map((s, i) =>
    h('li', onPick ? {
      className: `pickable${i === nowSide ? ' current' : ''}`,
      role: 'button', tabindex: '0', 'aria-label': `Seite ${s.label} auflegen`,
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
  const source = record.source === 'discogs'
    ? h('p', { className: 'quiet small' }, `${record.sides.length} Seiten laut `, discogsUrl ? h('a', { href: discogsUrl, target: '_blank', rel: 'noopener' }, 'Discogs') : 'Discogs')
    : h('p', { className: 'quiet small' }, record.discogsSideCount ? `In zwei Hälften geteilt, die Platte hat ${record.discogsSideCount} Seiten` : (discogsNote ?? 'Nach Spielzeit geteilt'));

  const modeToggle = (record.discogsSideCount ?? 0) > 2 ? h('div', { className: 'segmented', role: 'group', 'aria-label': 'Aufteilung' },
    h('button', { className: 'ghost', 'aria-pressed': String(loaded.mode === 'vinyl'), onclick: () => setMode('vinyl') }, `${record.discogsSideCount} Seiten`),
    h('button', { className: 'ghost', 'aria-pressed': String(loaded.mode === 'halves'), onclick: () => setMode('halves') }, '2 Hälften'),
  ) : null;

  // Läuft dieses Album gerade? Dann ist Weiterhören die Hauptaktion.
  const now = loaded.now;
  let nowIdx = -1;
  let nowUri: string | null = null;
  if (now) {
    for (let i = 0; i < record.sides.length && nowIdx < 0; i++) {
      nowUri = findTrackUri(record.sides[i].tracks, now.uri, now.name, now.durationMs);
      if (nowUri) nowIdx = i;
    }
  }
  const first = record.sides[0]?.label ?? 'A';
  const nowBlock = nowIdx >= 0 && nowUri ? h('div', { className: 'continue' },
    h('p', {}, `Gerade läuft „${displayTitle(now!.name)}“ auf Seite ${record.sides[nowIdx].label}.`),
    h('button', { className: 'primary', disabled: !deviceId, onclick: () => continueOn(nowIdx, nowUri!) }, `Auf Seite ${record.sides[nowIdx].label} weiterhören`),
  ) : null;

  show(
    header(() => renderSearch()),
    h('div', { className: 'album-head' },
      album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : h('div', { className: 'noimg' }),
      h('div', {}, h('h2', {}, displayAlbum(album.name)), h('p', { className: 'quiet' }, album.artists.join(', ')), source),
    ),
    nowBlock,
    modeToggle,
    h('p', { className: 'quiet small hint' }, 'Tippe eine Seite an, um sie aufzulegen.'),
    sideList(record, { nowSide: nowIdx >= 0 ? nowIdx : undefined, nowUri, onPick: (i) => { if (deviceId) void putOn(i); } }),
    h('button', { className: nowBlock ? 'ghost wide' : 'primary', disabled: !deviceId, onclick: () => putOn(0) },
      nowBlock ? `Von vorn: Seite ${first} auflegen` : `Seite ${first} auflegen`),
    deviceLine(),
  );
}

/** Eine ruhige Zeile „Spielt auf …“; die Auswahl erscheint erst auf Wunsch. */
function deviceLine() {
  const reload = async () => { await refreshDevices(); renderRecord(); };
  const usable = devices.filter((d) => !d.isRestricted);
  if (usable.length === 0) {
    return h('div', { className: 'device-line' },
      deviceError
        ? h('p', { className: 'error' }, deviceError)
        : h('p', { className: 'quiet' }, 'Kein Spotify-Gerät gefunden. Lautsprecher im Standby zeigt Spotify oft nicht: Starte dort kurz etwas in der Spotify-App, pausiere und lade dann neu.'),
      h('button', { className: 'link', onclick: reload }, 'Geräte neu laden'));
  }
  const current = devices.find((d) => d.id === deviceId);
  const select = h('select', { 'aria-label': 'Abspielgerät', onchange: (e: Event) => { deviceId = (e.target as HTMLSelectElement).value; renderRecord(); } },
    ...devices.map((d) => h('option', { value: d.id, selected: d.id === deviceId, disabled: !!d.isRestricted },
      `${d.name}${d.isRestricted ? ' (nicht steuerbar)' : ''}`)));
  const picker = h('div', { className: 'device-picker', hidden: true },
    h('div', { className: 'row' }, select, h('button', { className: 'ghost', onclick: reload }, 'Neu laden')),
    devices.some((d) => d.isRestricted)
      ? h('p', { className: 'quiet small' }, '„Nicht steuerbar“: Spotify erlaubt dort keine Fernsteuerung. Starte die Musik in der Spotify-App und nutze dann „Weiterhören“.')
      : null);
  return h('div', { className: 'device-line' },
    h('p', { className: 'quiet' }, 'Spielt auf ', h('strong', {}, current?.name ?? '–'), ' ',
      h('button', { className: 'link inline', onclick: () => { picker.hidden = !picker.hidden; } }, 'ändern')),
    picker);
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
  await player.playSide(sideIndex);
}

// ---------- Spielt ----------
let disc: HTMLElement;
let letter: HTMLElement;
let sideOf: HTMLElement;
let nowTitle: HTMLElement;
let message: HTMLElement;
let action: HTMLButtonElement;
let listBox: HTMLElement;

function renderPlaying() {
  if (!loaded) return;
  const { album } = loaded;
  disc = h('div', { className: 'disc' }, h('div', { className: 'label' }, album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : null));
  const albumLine = h('div', { className: 'now-album' }, h('h2', {}, displayAlbum(album.name)), h('p', { className: 'quiet' }, album.artists.join(', ')));
  letter = h('div', { className: 'side-letter', 'aria-live': 'polite' });
  sideOf = h('div', { className: 'side-of' });
  nowTitle = h('div', { className: 'now-title' });
  message = h('p', { className: 'quiet' });
  action = h('button', { className: 'primary', onclick: onAction }) as HTMLButtonElement;
  listBox = h('div', {});
  show(
    header(() => renderSearch()),
    h('div', { className: 'disc-wrap' }, disc),
    albumLine,
    h('div', { className: 'side-head' }, letter, h('div', {}, nowTitle, sideOf)),
    message, action, listBox,
    h('p', { className: 'quiet small playing-device' }, 'Spielt auf ', h('strong', {}, devices.find((d) => d.id === deviceId)?.name ?? 'deinem Spotify-Gerät')),
  );
}

function updatePlaying(s: PlayerSnapshot) {
  if (!loaded || !disc) return;
  const { record } = loaded;
  const side = record.sides[s.sideIndex];
  letter.textContent = side?.label ?? '';
  sideOf.textContent = `Seite ${s.sideIndex + 1} von ${record.sides.length}`;
  const track = side?.tracks.find((t) => t.uri === s.currentUri);
  nowTitle.textContent = track ? displayTitle(track.name) : '';
  disc.classList.toggle('spinning', s.status === 'playing');
  message.className = s.status === 'error' ? 'error' : 'quiet';

  const next = record.sides[s.sideIndex + 1];
  action.hidden = false;
  switch (s.status) {
    case 'idle':
    case 'playing':
      message.textContent = s.message ?? '';
      action.hidden = true;
      break;
    case 'paused':
      message.textContent = s.message ?? 'Pausiert. Weiter geht es in der Spotify-App.';
      action.hidden = true;
      break;
    case 'sideEnded':
      message.textContent = `Seite ${side.label} ist zu Ende.`;
      action.textContent = `Umdrehen: Seite ${next?.label ?? ''}`;
      break;
    case 'recordEnded':
      message.textContent = 'Die Platte ist zu Ende.';
      action.textContent = 'Andere Platte auflegen';
      break;
    case 'error':
      message.textContent = s.message ?? 'Etwas ist schiefgegangen.';
      action.textContent = `Seite ${side?.label ?? ''} erneut auflegen`;
      break;
  }
  listBox.replaceChildren(...([
    record.sides.length > 1 ? h('div', { className: 'side-switch', role: 'group', 'aria-label': 'Seite wählen' },
      ...record.sides.map((sd, i) => h('button', {
        'aria-pressed': String(i === s.sideIndex), 'aria-label': `Seite ${sd.label} auflegen`, onclick: () => pickSide(i),
      }, sd.label))) : null,
    side ? h('ol', { className: 'tracks' }, ...side.tracks.map((t) =>
      h('li', { className: t.uri === s.currentUri ? 'now' : '' }, h('span', {}, displayTitle(t.name)), h('span', {}, fmt(t.durationMs))))) : null,
  ].filter(Boolean) as Node[]));
}

/** Eine bestimmte Seite auflegen, wie am Plattenspieler. Die laufende Seite wird nicht neu gestartet. */
async function pickSide(i: number) {
  const s = player.snapshot;
  if (i === s.sideIndex && s.status === 'playing') return;
  flipAnimation();
  await player.playSide(i);
}

function flipAnimation() {
  disc.classList.remove('flipping');
  void disc.offsetWidth; // Animation neu starten
  disc.classList.add('flipping');
}

async function onAction() {
  const s = player.snapshot;
  if (s.status === 'recordEnded') return renderSearch();
  if (s.status === 'error') return player.playSide(s.sideIndex);
  if (s.status === 'sideEnded') {
    flipAnimation();
    await player.flip();
  }
}

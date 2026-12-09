import { APP_NAME, redirectUri, clientId, ownClientId, hostedClientId, setOwnClientId, isValidClientId } from './config';
import { startLogin, handleRedirect, isLoggedIn, logout, exportLogin, importLogin, isStandalone } from './spotify/auth';
import * as spotify from './spotify/api';
import { findVinylTracklist, getDiscogsToken, setDiscogsToken } from './discogs/api';
import { buildRecord } from './record/buildRecord';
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
const fmt = (ms: number) => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function show(...children: Child[]) {
  root.replaceChildren(...(children.filter(Boolean) as (Node | string)[]));
  window.scrollTo(0, 0);
}

// ---------- Zustand ----------
interface NowPlaying { uri: string; name: string; deviceId: string | null }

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
    back ? h('button', { className: 'link', onclick: back }, 'Andere Platte') : null,
  );
}

function settings() {
  const saved = h('p', { className: 'quiet', 'aria-live': 'polite' }, getDiscogsToken() ? 'Gespeichert.' : 'Noch kein Schlüssel eingetragen.');
  const save = () => {
    const v = input.value.trim();
    if (v === (getDiscogsToken() ?? '')) return;
    setDiscogsToken(v || null);
    saved.textContent = v ? 'Gespeichert.' : 'Schlüssel entfernt.';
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
      saved,
      h('p', { className: 'quiet' },
        'Erstellen unter ', h('a', { href: 'https://www.discogs.com/settings/developers', target: '_blank', rel: 'noopener' }, 'discogs.com/settings/developers'),
        ' → „Generate new token“.'),
    ),
    spotifyAppSetup(false),
    isStandalone() ? null : loginCodeExport(),
    h('p', { className: 'quiet' }, 'Tipp: Schalte in Spotify unter Einstellungen „Autoplay“ aus. Die App hält zwar selbst an, aber so bleibt es ganz still.'),
    h('div', { className: 'row' },
      h('a', { href: '?diagnose', className: 'link' }, 'Diagnose'),
      h('button', { className: 'link', onclick: () => { logout(); location.href = redirectUri(); } }, 'Abmelden'),
    ),
  );
}

function renderSearch(message?: string) {
  player.stop();
  unsubscribe?.();
  loaded = null;
  const results = h('ul', { className: 'results' });
  const status = h('p', { className: 'quiet' }, message ?? '');
  const input = h('input', { type: 'search', placeholder: 'Album oder Künstler', enterkeyhint: 'search', 'aria-label': 'Album suchen' }) as HTMLInputElement;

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

  const nowBox = h('div', {});
  show(header(), nowBox, form, status, results, settings());
  void showNowPlaying(nowBox);
}

async function showNowPlaying(box: HTMLElement) {
  let state;
  try { state = await spotify.getPlaybackState(); } catch { return; }
  if (!state?.album || !state.itemUri || loaded) return;
  const album = state.album;
  const now: NowPlaying = { uri: state.itemUri, name: state.itemName ?? '', deviceId: state.deviceId };
  box.replaceChildren(h('section', { className: 'now-playing' },
    h('p', { className: 'quiet' }, state.isPlaying ? 'Läuft gerade in Spotify' : 'Zuletzt in Spotify'),
    h('button', { className: 'now-card', onclick: () => openAlbum(album, now) },
      album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : h('div', { className: 'noimg' }),
      h('span', {}, h('strong', {}, album.name), album.artists.join(', '), h('br'), h('span', { className: 'quiet' }, displayTitle(now.name))),
    ),
  ));
}

async function openAlbum(album: SpotifyAlbum, now: NowPlaying | null = null) {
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
    renderRecord();
  } catch (e) {
    renderSearch((e as Error).message);
  }
}

async function refreshDevices() {
  try {
    devices = await spotify.getDevices();
  } catch {
    devices = [];
  }
  if (!devices.some((d) => d.id === deviceId)) {
    deviceId = (devices.find((d) => d.isActive) ?? devices[0])?.id ?? '';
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
  const sourceText = record.source === 'discogs'
    ? h('p', { className: 'quiet' }, `${record.sides.length} Seiten laut `, discogsUrl ? h('a', { href: discogsUrl, target: '_blank', rel: 'noopener' }, 'Discogs') : 'Discogs', '.')
    : h('p', { className: 'quiet' }, record.discogsSideCount ? `In zwei Hälften nach Spielzeit geteilt (die Platte hat ${record.discogsSideCount} Seiten).` : (discogsNote ?? 'Nach Spielzeit geteilt.'));

  const modeToggle = (record.discogsSideCount ?? 0) > 2 ? h('div', { className: 'segmented', role: 'group', 'aria-label': 'Aufteilung' },
    h('button', { className: 'ghost', 'aria-pressed': String(loaded.mode === 'vinyl'), onclick: () => setMode('vinyl') }, `${record.discogsSideCount} Seiten wie die Platte`),
    h('button', { className: 'ghost', 'aria-pressed': String(loaded.mode === 'halves'), onclick: () => setMode('halves') }, '2 Hälften'),
  ) : null;

  const select = h('select', { 'aria-label': 'Abspielgerät', onchange: (e: Event) => { deviceId = (e.target as HTMLSelectElement).value; } },
    ...devices.map((d) => h('option', { value: d.id, selected: d.id === deviceId }, `${d.name}${d.isActive ? ' (aktiv)' : ''}`)));

  const devicesField = h('div', { className: 'field' },
    h('label', {}, 'Abspielen auf'),
    devices.length
      ? h('div', { className: 'row' }, select, h('button', { className: 'ghost', onclick: async () => { await refreshDevices(); renderRecord(); } }, 'Neu laden'))
      : h('div', {},
          h('p', {}, 'Kein Spotify-Gerät gefunden. Öffne Spotify auf dem Handy, Rechner oder Lautsprecher.'),
          h('button', { className: 'ghost', onclick: async () => { await refreshDevices(); renderRecord(); } }, 'Geräte neu laden')),
  );

  show(
    header(() => renderSearch()),
    h('div', { className: 'album-head' },
      album.imageUrl ? h('img', { src: album.imageUrl, alt: '' }) : h('div', {}),
      h('div', {}, h('h2', {}, album.name), h('p', { className: 'quiet' }, album.artists.join(', '))),
    ),
    sourceText,
    modeToggle,
    sideList(record, { onPick: (i) => { if (deviceId) void putOn(i); } }),
    h('p', { className: 'quiet' }, 'Tippe auf eine Seite, um sie aufzulegen.'),
    devicesField,
    ...startButtons(record),
    settings(),
  );
}

function startButtons(record: VinylRecord): Child[] {
  const now = loaded?.now;
  const idx = now ? record.sides.findIndex((s) => s.tracks.some((t) => t.uri === now.uri)) : -1;
  const first = h('button', { className: idx >= 0 ? 'ghost wide' : 'primary', disabled: !deviceId, onclick: () => putOn(0) },
    idx >= 0 ? `Von vorn: Seite ${record.sides[0]?.label ?? 'A'} auflegen` : `Seite ${record.sides[0]?.label ?? 'A'} auflegen`);
  if (idx < 0 || !now) return [first];
  const side = record.sides[idx];
  return [
    h('p', {}, `Gerade läuft „${displayTitle(now.name)}“ auf Seite ${side.label}.`),
    h('button', { className: 'primary', disabled: !deviceId, onclick: () => continueOn(idx, now.uri) }, `Auf Seite ${side.label} weiterhören`),
    first,
  ];
}

async function continueOn(sideIndex: number, uri: string) {
  if (!loaded) return;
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
  const albumLine = h('div', { className: 'now-album' }, h('h2', {}, album.name), h('p', { className: 'quiet' }, album.artists.join(', ')));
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
  listBox.replaceChildren(sideList(record, { nowSide: s.sideIndex, nowUri: s.currentUri, onPick: pickSide }));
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

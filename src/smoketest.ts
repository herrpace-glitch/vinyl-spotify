// Mini-Test (Schritt 1): anmelden, Geräte anzeigen, einen Titel auf einem Gerät starten.
import { SPOTIFY_CLIENT_ID, REDIRECT_URI } from './config';
import { startLogin, handleRedirect, isLoggedIn, logout } from './spotify/auth';
import { spotifyFetch } from './spotify/http';

interface DeviceJson { id: string | null; name: string; type: string; is_active: boolean; is_restricted: boolean }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export async function runSmoketest(root: HTMLElement) {
  const log = el('div', { className: 'log' });
  const write = (text: string, kind: 'ok' | 'err' | '' = '') => {
    log.append(el('div', { className: kind }, text));
  };
  const writeResponse = async (label: string, res: Response) => {
    const body = await res.text();
    write(`${label}: ${res.status} ${body.slice(0, 400)}`, res.ok ? 'ok' : 'err');
  };

  root.replaceChildren(el('h1', {}, 'Vinyl-Seiten · Mini-Test'));

  if (SPOTIFY_CLIENT_ID.startsWith('HIER_')) {
    root.append(el('p', { className: 'err' }, 'In src/config.ts fehlt noch die Spotify Client ID.'));
    return;
  }

  try {
    if (await handleRedirect(new URL(window.location.href))) {
      history.replaceState(null, '', REDIRECT_URI);
    }
  } catch (e) {
    root.append(el('p', { className: 'err' }, String(e)));
  }

  if (!isLoggedIn()) {
    root.append(
      el('p', {}, 'Schritt 1: Bei Spotify anmelden.'),
      el('button', { onclick: () => startLogin() }, 'Mit Spotify anmelden'),
    );
    return;
  }

  const deviceList = el('ul');
  let trackUri: string | null = null;

  const loadDevices = async () => {
    deviceList.replaceChildren();
    const res = await spotifyFetch('me/player/devices');
    if (!res.ok) return writeResponse('Geräte', res);
    const { devices } = (await res.json()) as { devices: DeviceJson[] };
    write(`Geräte gefunden: ${devices.length}`, devices.length ? 'ok' : 'err');
    if (!devices.length) {
      deviceList.append(el('li', {}, 'Kein Gerät gefunden. Öffne Spotify auf Handy, Rechner oder Lautsprecher und tippe „Geräte neu laden“.'));
    }
    for (const d of devices) {
      const label = `${d.name} (${d.type})${d.is_active ? ' · aktiv' : ''}${d.is_restricted ? ' · eingeschränkt' : ''}`;
      deviceList.append(el('li', {},
        el('button', { disabled: !d.id, onclick: () => playOn(d.id!, d.name) }, `▶ ${label}`),
      ));
    }
  };

  const findTrack = async () => {
    if (trackUri) return trackUri;
    const res = await spotifyFetch(`search?type=track&limit=1&q=${encodeURIComponent('Here Comes the Sun')}`);
    if (!res.ok) { await writeResponse('Suche', res); return null; }
    const data = await res.json();
    const item = data.tracks?.items?.[0];
    if (!item) { write('Suche: kein Treffer', 'err'); return null; }
    write(`Testtitel: ${item.name} – ${item.artists?.[0]?.name}`, 'ok');
    trackUri = item.uri as string;
    return trackUri;
  };

  const playOn = async (deviceId: string, name: string) => {
    const uri = await findTrack();
    if (!uri) return;
    const res = await spotifyFetch(`me/player/play?device_id=${encodeURIComponent(deviceId)}`, {
      method: 'PUT',
      body: JSON.stringify({ uris: [uri] }),
    });
    if (res.ok) write(`Läuft auf „${name}“? Wenn ja: Test bestanden ✔`, 'ok');
    else await writeResponse(`Abspielen auf „${name}“`, res);
  };

  root.append(
    el('p', { className: 'ok' }, 'Angemeldet.'),
    el('p', {}, 'Schritt 2: Gerät wählen. Der Testtitel startet dort.'),
    deviceList,
    el('button', { onclick: loadDevices }, 'Geräte neu laden'),
    el('button', { onclick: () => { logout(); location.reload(); } }, 'Abmelden'),
    el('h2', {}, 'Protokoll'),
    log,
  );
  await loadDevices();
}

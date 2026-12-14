// Mini-Test (Schritt 1): anmelden, Geräte anzeigen, einen Titel auf einem Gerät starten.
import { clientId, redirectUri } from './config';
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

  root.replaceChildren(el('h1', {}, 'Spotify on Vinyl: Diagnostics'));

  if (!clientId()) {
    root.append(el('p', { className: 'err' }, 'No Spotify Client ID. Set it up on the start page.'));
    return;
  }

  try {
    if (await handleRedirect(new URL(window.location.href))) {
      history.replaceState(null, '', redirectUri() + '?diagnose');
    }
  } catch (e) {
    root.append(el('p', { className: 'err' }, String(e)));
  }

  if (!isLoggedIn()) {
    root.append(
      el('p', {}, 'Step 1: sign in with Spotify.'),
      el('button', { onclick: () => startLogin() }, 'Sign in with Spotify'),
    );
    return;
  }

  const deviceList = el('ul');
  let trackUri: string | null = null;

  const loadDevices = async () => {
    deviceList.replaceChildren();
    const res = await spotifyFetch('me/player/devices');
    if (!res.ok) return writeResponse('Speakers', res);
    const { devices } = (await res.json()) as { devices: DeviceJson[] };
    write(`Speakers found: ${devices.length}`, devices.length ? 'ok' : 'err');
    if (!devices.length) {
      deviceList.append(el('li', {}, 'No speaker found. Open Spotify on a phone, computer or speaker and tap “Reload speakers”.'));
    }
    for (const d of devices) {
      const label = `${d.name} (${d.type})${d.is_active ? ' (active)' : ''}${d.is_restricted ? ' (restricted)' : ''}`;
      deviceList.append(el('li', {},
        el('button', { disabled: !d.id, onclick: () => playOn(d.id!, d.name) }, `▶ ${label}`),
      ));
    }
  };

  const findTrack = async () => {
    if (trackUri) return trackUri;
    const res = await spotifyFetch(`search?type=track&limit=1&q=${encodeURIComponent('Here Comes the Sun')}`);
    if (!res.ok) { await writeResponse('Search', res); return null; }
    const data = await res.json();
    const item = data.tracks?.items?.[0];
    if (!item) { write('Search: no result', 'err'); return null; }
    write(`Test track: ${item.name} by ${item.artists?.[0]?.name}`, 'ok');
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
    if (res.ok) write(`Playing on “${name}”? Then the test passed ✔`, 'ok');
    else await writeResponse(`Play on “${name}”`, res);
  };

  root.append(
    el('p', { className: 'ok' }, 'Signed in.'),
    el('p', {}, 'Step 2: pick a speaker. The test track starts there.'),
    deviceList,
    el('button', { onclick: loadDevices }, 'Reload speakers'),
    el('button', { onclick: () => { logout(); location.reload(); } }, 'Sign out'),
    el('h2', {}, 'Log'),
    log,
  );
  await loadDevices();
}

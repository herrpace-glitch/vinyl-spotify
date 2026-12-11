// Name der App – an einer Stelle, weil er sich noch ändern wird.
export const APP_NAME = 'Spotify on Vinyl';

export const SPOTIFY_SCOPES = 'user-read-playback-state user-modify-playback-state user-library-read';

/**
 * Die Spotify-App des Betreibers dieser Seite. Gilt nur unter genau dieser Adresse,
 * denn Spotify akzeptiert die Anmeldung nur mit der dort eingetragenen Redirect URI.
 * Wer das Repo forkt, trägt hier seine eigenen Werte ein – oder lässt beides leer;
 * dann gibt jeder Nutzer seine eigene Client ID ein.
 */
export const HOSTED_URL = 'https://herrpace-glitch.github.io/vinyl-spotify/';
export const HOSTED_CLIENT_ID = '20286ba85dfa4f6bb144d66098084ee6';

const CLIENT_ID_KEY = 'vs.spotify.clientId';

/** Adresse dieser Seite ohne Parameter, z. B. https://name.github.io/repo/ – das ist die Redirect URI. */
export function redirectUri(loc: Location = window.location): string {
  const path = loc.pathname.replace(/index\.html$/, '');
  return loc.origin + (path.endsWith('/') ? path : path + '/');
}

export function ownClientId(): string | null {
  return localStorage.getItem(CLIENT_ID_KEY);
}

export function setOwnClientId(id: string | null): void {
  const clean = id?.trim();
  if (clean) localStorage.setItem(CLIENT_ID_KEY, clean);
  else localStorage.removeItem(CLIENT_ID_KEY);
}

export function hostedClientId(): string | null {
  return HOSTED_CLIENT_ID && redirectUri() === HOSTED_URL ? HOSTED_CLIENT_ID : null;
}

/** Eigene Client ID vor der des Betreibers. null = Nutzer muss eine eintragen. */
export function clientId(): string | null {
  return ownClientId() ?? hostedClientId();
}

export const isValidClientId = (id: string) => /^[0-9a-f]{32}$/i.test(id.trim());

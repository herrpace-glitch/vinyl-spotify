// App name, kept in one place because it may still change.
export const APP_NAME = 'Spotify on Vinyl';

export const SPOTIFY_SCOPES = 'user-read-playback-state user-modify-playback-state user-library-read';

/**
 * The Spotify app of whoever hosts this page. Only valid at exactly this address,
 * because Spotify only accepts sign-in with the Redirect URI registered there.
 * If you fork the repo, put your own values here, or leave both empty;
 * then every user enters their own Client ID.
 */
export const HOSTED_URL = 'https://herrpace-glitch.github.io/vinyl-spotify/';
export const HOSTED_CLIENT_ID = '20286ba85dfa4f6bb144d66098084ee6';

const CLIENT_ID_KEY = 'vs.spotify.clientId';

/** Address of this page without parameters, e.g. https://name.github.io/repo/. This is the Redirect URI. */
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

/** Your own Client ID wins over the host's. null = the user has to enter one. */
export function clientId(): string | null {
  return ownClientId() ?? hostedClientId();
}

export const isValidClientId = (id: string) => /^[0-9a-f]{32}$/i.test(id.trim());

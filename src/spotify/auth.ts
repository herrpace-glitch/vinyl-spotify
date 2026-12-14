import { getDiscogsToken, setDiscogsToken } from '../discogs/api';
import { clientId, redirectUri, SPOTIFY_SCOPES, setOwnClientId, hostedClientId, isValidClientId } from '../config';

export const TOKENS_KEY = 'vs.spotify.tokens';
const VERIFIER_KEY = 'vs.spotify.verifier';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const REFRESH_MARGIN_MS = 60_000;

interface Tokens { access: string; refresh: string; expiresAt: number }

// --- PKCE helpers (taken from vinyl-groove2) ---
function generateRandomString(length: number): string {
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const values = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(values, (x) => possible[x % possible.length]).join('');
}

function base64url(input: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(input)))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(digest);
}

// --- Speicher ---
function loadTokens(): Tokens | null {
  try {
    const raw = localStorage.getItem(TOKENS_KEY);
    return raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    return null;
  }
}

function saveFromResponse(data: { access_token: string; expires_in: number; refresh_token?: string }, oldRefresh?: string) {
  const tokens: Tokens = {
    access: data.access_token,
    refresh: data.refresh_token ?? oldRefresh ?? '',
    expiresAt: Date.now() + data.expires_in * 1000,
  };
  localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens));
  return tokens;
}

// --- Ablauf ---
export async function startLogin(): Promise<void> {
  const id = clientId();
  if (!id) throw new Error('No Spotify Client ID set.');
  const verifier = generateRandomString(64);
  // localStorage, not sessionStorage: survives the trip to Spotify, also in the home screen app.
  localStorage.setItem(VERIFIER_KEY, verifier);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: id,
    scope: SPOTIFY_SCOPES,
    redirect_uri: redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await codeChallenge(verifier),
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${params}`);
}

/** Handles ?code=… after returning from Spotify. true = signed in. */
export async function handleRedirect(url: URL): Promise<boolean> {
  const error = url.searchParams.get('error');
  if (error) throw new Error(`Spotify sign-in was declined: ${error}`);
  const code = url.searchParams.get('code');
  if (!code) return false;
  const verifier = localStorage.getItem(VERIFIER_KEY);
  if (!verifier) throw new Error('Sign-in started in another window. Tap “Sign in with Spotify” here once more.');

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId() ?? '',
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      code_verifier: verifier,
    }).toString(),
  });
  if (!res.ok) throw new Error(`Sign-in failed (${res.status}): ${await res.text()}`);
  saveFromResponse(await res.json());
  localStorage.removeItem(VERIFIER_KEY);
  return true;
}

let refreshing: Promise<string | null> | null = null;

/** Refreshes access. Simultaneous calls share one request. */
export function forceRefresh(): Promise<string | null> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const tokens = loadTokens();
    if (!tokens?.refresh) return null;
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId() ?? '',
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh,
      }).toString(),
    });
    if (!res.ok) {
      if (res.status === 400) logout(); // refresh token invalid → sign in again
      return null;
    }
    return saveFromResponse(await res.json(), tokens.refresh).access;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export async function getAccessToken(): Promise<string | null> {
  const tokens = loadTokens();
  if (!tokens) return null;
  if (tokens.expiresAt - Date.now() > REFRESH_MARGIN_MS) return tokens.access;
  return forceRefresh();
}

export function isLoggedIn(): boolean {
  return loadTokens() !== null;
}

export function logout(): void {
  localStorage.removeItem(TOKENS_KEY);
}

// --- Move sign-in (Safari → home screen app, which has its own storage) ---

/** Code with Client ID and refresh token. Signs this browser out, because the refresh token may only live on in one place. */
export function exportLogin(): string | null {
  const tokens = loadTokens();
  const id = clientId();
  if (!tokens?.refresh || !id) return null;
  const d = getDiscogsToken();
  const code = btoa(JSON.stringify(d ? { c: id, r: tokens.refresh, d } : { c: id, r: tokens.refresh })).replace(/=+$/, '');
  logout();
  return code;
}

export function importLogin(code: string): void {
  let data: { c?: string; r?: string; d?: string };
  try {
    data = JSON.parse(atob(code.trim()));
  } catch {
    throw new Error('That’s not a valid sign-in code.');
  }
  if (!data.c || !data.r || !isValidClientId(data.c)) throw new Error('That’s not a valid sign-in code.');
  setOwnClientId(data.c === hostedClientId() ? null : data.c);
  localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: '', refresh: data.r, expiresAt: 0 }));
  if (data.d) setDiscogsToken(data.d);
}

/** true in the home screen app (iOS) or an installed web app. */
export function isStandalone(): boolean {
  return (navigator as { standalone?: boolean }).standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

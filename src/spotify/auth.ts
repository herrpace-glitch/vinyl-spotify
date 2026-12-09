import { getDiscogsToken, setDiscogsToken } from '../discogs/api';
import { clientId, redirectUri, SPOTIFY_SCOPES, setOwnClientId, hostedClientId, isValidClientId } from '../config';

export const TOKENS_KEY = 'vs.spotify.tokens';
const VERIFIER_KEY = 'vs.spotify.verifier';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const REFRESH_MARGIN_MS = 60_000;

interface Tokens { access: string; refresh: string; expiresAt: number }

// --- PKCE-Helfer (aus vinyl-groove2 übernommen) ---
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
  if (!id) throw new Error('Keine Spotify Client ID eingetragen.');
  const verifier = generateRandomString(64);
  // localStorage statt sessionStorage: übersteht den Ausflug zu Spotify auch in der Home-Bildschirm-App.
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

/** Verarbeitet ?code=… nach der Rückkehr von Spotify. true = angemeldet. */
export async function handleRedirect(url: URL): Promise<boolean> {
  const error = url.searchParams.get('error');
  if (error) throw new Error(`Spotify-Anmeldung abgelehnt: ${error}`);
  const code = url.searchParams.get('code');
  if (!code) return false;
  const verifier = localStorage.getItem(VERIFIER_KEY);
  if (!verifier) throw new Error('Die Anmeldung wurde in einem anderen Fenster gestartet. Bitte hier noch einmal auf „Mit Spotify anmelden“ tippen.');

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
  if (!res.ok) throw new Error(`Token-Tausch fehlgeschlagen (${res.status}): ${await res.text()}`);
  saveFromResponse(await res.json());
  localStorage.removeItem(VERIFIER_KEY);
  return true;
}

let refreshing: Promise<string | null> | null = null;

/** Erneuert den Zugang. Gleichzeitige Aufrufe teilen sich eine Anfrage. */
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
      if (res.status === 400) logout(); // Refresh-Token ungültig → neu anmelden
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

// --- Anmeldung übertragen (Safari → Home-Bildschirm-App, die einen eigenen Speicher hat) ---

/** Code mit Client ID und Refresh-Token. Meldet diesen Browser ab, weil der Refresh-Token nur an einer Stelle weiterleben darf. */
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
    throw new Error('Das ist kein gültiger Anmeldecode.');
  }
  if (!data.c || !data.r || !isValidClientId(data.c)) throw new Error('Das ist kein gültiger Anmeldecode.');
  setOwnClientId(data.c === hostedClientId() ? null : data.c);
  localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: '', refresh: data.r, expiresAt: 0 }));
  if (data.d) setDiscogsToken(data.d);
}

/** true in der Home-Bildschirm-App (iOS) bzw. installierten Web-App. */
export function isStandalone(): boolean {
  return (navigator as { standalone?: boolean }).standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { codeChallenge, getAccessToken, handleRedirect, TOKENS_KEY, exportLogin, importLogin, isLoggedIn } from '../src/spotify/auth';
import { clientId } from '../src/config';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('PKCE', () => {
  it('berechnet die Code-Challenge wie RFC 7636', async () => {
    expect(await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
      .toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('getAccessToken', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('liefert ohne Anmeldung null', async () => {
    expect(await getAccessToken()).toBeNull();
  });

  it('nutzt einen noch gültigen Token ohne Netzwerk', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A1', refresh: 'R1', expiresAt: Date.now() + 10 * 60_000 }));
    expect(await getAccessToken()).toBe('A1');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('erneuert einen bald ablaufenden Token per refresh_token', async () => {
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A1', refresh: 'R1', expiresAt: Date.now() + 30_000 }));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ access_token: 'A2', expires_in: 3600, refresh_token: 'R2' }),
    );
    expect(await getAccessToken()).toBe('A2');
    const body = String((fetchSpy.mock.calls[0][1] as RequestInit).body);
    expect(body).toContain('grant_type=refresh_token');
    expect(body).toContain('refresh_token=R1');
    expect(JSON.parse(localStorage.getItem(TOKENS_KEY)!).refresh).toBe('R2');
  });

  it('behält den alten Refresh-Token, wenn Spotify keinen neuen schickt', async () => {
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A1', refresh: 'R1', expiresAt: 0 }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ access_token: 'A2', expires_in: 3600 }));
    await getAccessToken();
    expect(JSON.parse(localStorage.getItem(TOKENS_KEY)!).refresh).toBe('R1');
  });
});

describe('handleRedirect', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });

  it('tauscht den Code gegen Tokens', async () => {
    localStorage.setItem('vs.spotify.verifier', 'VER');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ access_token: 'A', expires_in: 3600, refresh_token: 'R' }),
    );
    const ok = await handleRedirect(new URL('https://x.test/vinyl-spotify/?code=C123'));
    expect(ok).toBe(true);
    const body = String((fetchSpy.mock.calls[0][1] as RequestInit).body);
    expect(body).toContain('code=C123');
    expect(body).toContain('code_verifier=VER');
    expect(JSON.parse(localStorage.getItem(TOKENS_KEY)!).access).toBe('A');
  });

  it('ignoriert Adressen ohne Code', async () => {
    expect(await handleRedirect(new URL('https://x.test/vinyl-spotify/'))).toBe(false);
  });
});

describe('Anmeldecode (Übertragung in die Home-Bildschirm-App)', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('überträgt Refresh-Token und Client ID und meldet die Quelle ab', () => {
    localStorage.setItem('vs.spotify.clientId', 'abcdef0123456789abcdef0123456789');
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A', refresh: 'R1', expiresAt: Date.now() + 3600e3 }));
    const code = exportLogin()!;
    expect(isLoggedIn()).toBe(false); // Refresh-Token darf nur an einer Stelle weiterleben
    localStorage.clear();
    importLogin(code);
    expect(clientId()).toBe('abcdef0123456789abcdef0123456789');
    const t = JSON.parse(localStorage.getItem(TOKENS_KEY)!);
    expect(t.refresh).toBe('R1');
    expect(t.expiresAt).toBe(0); // erster Aufruf erneuert den Zugang
  });

  it('nimmt den Discogs-Schlüssel mit', () => {
    localStorage.setItem('vs.spotify.clientId', 'abcdef0123456789abcdef0123456789');
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A', refresh: 'R1', expiresAt: 0 }));
    localStorage.setItem('vs.discogs.token', 'DISCOGS123');
    const code = exportLogin()!;
    localStorage.clear();
    importLogin(code);
    expect(localStorage.getItem('vs.discogs.token')).toBe('DISCOGS123');
  });

  it('alte Codes ohne Discogs-Schlüssel funktionieren weiter', () => {
    const code = btoa(JSON.stringify({ c: 'abcdef0123456789abcdef0123456789', r: 'R' })).replace(/=+$/, '');
    importLogin(code);
    expect(localStorage.getItem('vs.discogs.token')).toBeNull();
  });

  it('lehnt kaputte Codes ab', () => {
    expect(() => importLogin('quatsch')).toThrow();
  });
});

describe('Verifier', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
  it('fehlender Verifier → verständlicher Fehler', async () => {
    await expect(handleRedirect(new URL('https://x.test/?code=C'))).rejects.toThrow(/anderen Fenster/);
  });
});

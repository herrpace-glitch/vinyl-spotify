import { describe, it, expect, beforeEach, vi } from 'vitest';
import { codeChallenge, getAccessToken, handleRedirect, TOKENS_KEY, exportLogin, importLogin, isLoggedIn } from '../src/spotify/auth';
import { clientId } from '../src/config';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('PKCE', () => {
  it('computes the code challenge like RFC 7636', async () => {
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

  it('returns null when not signed in', async () => {
    expect(await getAccessToken()).toBeNull();
  });

  it('uses a still valid token without network', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A1', refresh: 'R1', expiresAt: Date.now() + 10 * 60_000 }));
    expect(await getAccessToken()).toBe('A1');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refreshes a token that expires soon via refresh_token', async () => {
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

  it('keeps the old refresh token if Spotify sends no new one', async () => {
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A1', refresh: 'R1', expiresAt: 0 }));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ access_token: 'A2', expires_in: 3600 }));
    await getAccessToken();
    expect(JSON.parse(localStorage.getItem(TOKENS_KEY)!).refresh).toBe('R1');
  });
});

describe('handleRedirect', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); });

  it('exchanges the code for tokens', async () => {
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

  it('ignores addresses without a code', async () => {
    expect(await handleRedirect(new URL('https://x.test/vinyl-spotify/'))).toBe(false);
  });
});

describe('sign-in code (moving to the home screen app)', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('moves refresh token and Client ID and signs out the source', () => {
    localStorage.setItem('vs.spotify.clientId', 'abcdef0123456789abcdef0123456789');
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A', refresh: 'R1', expiresAt: Date.now() + 3600e3 }));
    const code = exportLogin()!;
    expect(isLoggedIn()).toBe(false); // the refresh token may only live on in one place
    localStorage.clear();
    importLogin(code);
    expect(clientId()).toBe('abcdef0123456789abcdef0123456789');
    const t = JSON.parse(localStorage.getItem(TOKENS_KEY)!);
    expect(t.refresh).toBe('R1');
    expect(t.expiresAt).toBe(0); // the first call refreshes access
  });

  it('takes the Discogs key along', () => {
    localStorage.setItem('vs.spotify.clientId', 'abcdef0123456789abcdef0123456789');
    localStorage.setItem(TOKENS_KEY, JSON.stringify({ access: 'A', refresh: 'R1', expiresAt: 0 }));
    localStorage.setItem('vs.discogs.token', 'DISCOGS123');
    const code = exportLogin()!;
    localStorage.clear();
    importLogin(code);
    expect(localStorage.getItem('vs.discogs.token')).toBe('DISCOGS123');
  });

  it('old codes without a Discogs key still work', () => {
    const code = btoa(JSON.stringify({ c: 'abcdef0123456789abcdef0123456789', r: 'R' })).replace(/=+$/, '');
    importLogin(code);
    expect(localStorage.getItem('vs.discogs.token')).toBeNull();
  });

  it('rejects broken codes', () => {
    expect(() => importLogin('quatsch')).toThrow();
  });
});

describe('Verifier', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
  it('missing verifier → clear error', async () => {
    await expect(handleRedirect(new URL('https://x.test/?code=C'))).rejects.toThrow(/another window/);
  });
});

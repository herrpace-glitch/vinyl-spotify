import { describe, it, expect, beforeEach, vi } from 'vitest';
import { codeChallenge, getAccessToken, handleRedirect, TOKENS_KEY } from '../src/spotify/auth';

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
    sessionStorage.setItem('vs.spotify.verifier', 'VER');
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

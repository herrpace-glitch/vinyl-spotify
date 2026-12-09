import { describe, it, expect, beforeEach } from 'vitest';
import { redirectUri, clientId, setOwnClientId, isValidClientId, HOSTED_CLIENT_ID } from '../src/config';

const loc = (href: string) => new URL(href) as unknown as Location;

describe('redirectUri', () => {
  it.each([
    ['https://anna.github.io/vinyl-spotify/?code=x', 'https://anna.github.io/vinyl-spotify/'],
    ['https://anna.github.io/vinyl-spotify/index.html', 'https://anna.github.io/vinyl-spotify/'],
    ['https://anna.github.io/vinyl-spotify', 'https://anna.github.io/vinyl-spotify/'],
    ['http://127.0.0.1:5173/', 'http://127.0.0.1:5173/'],
  ])('%s → %s', (href, uri) => expect(redirectUri(loc(href))).toBe(uri));
});

describe('clientId', () => {
  beforeEach(() => localStorage.clear());

  it('ohne eigene ID und fremde Adresse (Fork, lokal) → null', () => {
    expect(clientId()).toBeNull(); // jsdom läuft nicht unter der gehosteten Adresse
  });

  it('eigene ID hat Vorrang', () => {
    setOwnClientId(' abcdef0123456789abcdef0123456789 ');
    expect(clientId()).toBe('abcdef0123456789abcdef0123456789');
    setOwnClientId('');
    expect(clientId()).toBeNull();
  });

  it('prüft das Format', () => {
    expect(isValidClientId(HOSTED_CLIENT_ID)).toBe(true);
    expect(isValidClientId('zu-kurz')).toBe(false);
  });
});

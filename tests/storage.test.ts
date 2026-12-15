import { describe, it, expect, beforeEach } from 'vitest';
import { logLaunch, launchLog } from '../src/storage';

describe('launch log', () => {
  beforeEach(() => localStorage.clear());

  it('records what was stored at each launch, newest first', () => {
    logLaunch(false);
    localStorage.setItem('vs.discogs.token', 'T');
    localStorage.setItem('vs.spotify.tokens', '{}');
    logLaunch(true);
    const log = launchLog();
    expect(log).toHaveLength(2);
    expect(log[0]).toMatchObject({ homeScreen: true, signedIn: true, discogs: true });
    expect(log[1]).toMatchObject({ homeScreen: false, signedIn: false, discogs: false });
  });

  it('keeps only the last 20 launches', () => {
    for (let i = 0; i < 30; i++) logLaunch(false);
    expect(launchLog()).toHaveLength(20);
  });
});

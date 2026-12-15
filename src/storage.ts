// Keeping stored keys around, and recording what was stored at each launch (shown on the Diagnostics page).

const LOG_KEY = 'vs.launchLog';
const MAX = 20;

export interface Launch { at: string; homeScreen: boolean; signedIn: boolean; discogs: boolean; persisted?: boolean }

/** Asks the browser not to clear this site's storage when space runs low. */
export async function requestPersistence(): Promise<boolean | undefined> {
  try {
    if (!navigator.storage?.persist) return undefined;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return undefined;
  }
}

export function launchLog(): Launch[] {
  try { return JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]'); } catch { return []; }
}

/** One line per launch: where it ran and what it found in storage. */
export function logLaunch(homeScreen: boolean, persisted?: boolean): void {
  const entry: Launch = {
    at: new Date().toISOString(),
    homeScreen,
    signedIn: localStorage.getItem('vs.spotify.tokens') !== null,
    discogs: localStorage.getItem('vs.discogs.token') !== null,
    persisted,
  };
  try { localStorage.setItem(LOG_KEY, JSON.stringify([entry, ...launchLog()].slice(0, MAX))); } catch { /* storage full: skip */ }
}

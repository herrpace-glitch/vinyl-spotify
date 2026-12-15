// Which build is running, and whether a newer one is online.

declare const __APP_VERSION__: string;
declare const __BUILD_TIME__: string;

export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
export const BUILD_TIME: string = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '';

/** "Version 1ab3a66, 15 Dec, 13:50" */
export function versionLabel(version = APP_VERSION, builtAt = BUILD_TIME): string {
  if (!builtAt) return `Version ${version}`;
  const d = new Date(builtAt);
  const when = d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `Version ${version}, ${when}`;
}

/** The deployed version if it differs from the running one, otherwise null. Never throws. */
export async function newerVersion(current = APP_VERSION): Promise<string | null> {
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const { version } = await res.json();
    return typeof version === 'string' && version !== current ? version : null;
  } catch {
    return null;
  }
}

/** Loads the newest version, past any cache: a fresh address the browser hasn't stored yet. */
export function forceReload(): void {
  location.replace(`${location.pathname}?v=${Date.now().toString(36)}`);
}

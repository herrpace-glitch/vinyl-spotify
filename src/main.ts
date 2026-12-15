import './style.css';
import { runSmoketest } from './smoketest';
import { startApp } from './app';
import { runWallpaper } from './wallpaper';
import { versionLabel, newerVersion, forceReload } from './version';

const root = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
if (params.has('diagnose')) runSmoketest(root);
else if (params.has('wallpaper')) runWallpaper(root, params.get('wallpaper') === 'center' ? 'center' : 'side');
else startApp(root);

// Version in the footer, and a quiet note when a newer version is online.
const versionEl = document.getElementById('version');
if (versionEl) {
  versionEl.textContent = `${versionLabel()} `;
  const reload = document.createElement('button');
  reload.className = 'reload-link';
  reload.textContent = 'Reload';
  reload.addEventListener('click', forceReload);
  versionEl.append(reload);
}

async function checkForUpdate() {
  const next = await newerVersion();
  if (!next || document.getElementById('update-note')) return;
  const note = document.createElement('button');
  note.id = 'update-note';
  note.className = 'update-note';
  note.textContent = 'New version ready. Reload';
  // A fresh address makes sure the phone doesn't serve the old page from its cache.
  note.addEventListener('click', forceReload);
  document.body.prepend(note);
}
void checkForUpdate();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void checkForUpdate(); });

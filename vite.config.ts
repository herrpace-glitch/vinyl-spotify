import { defineConfig, type Plugin } from 'vite';
import { execSync } from 'node:child_process';

// Version = short commit hash (GitHub Actions sets GITHUB_SHA; locally ask git).
function commitHash(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try { return execSync('git rev-parse --short=7 HEAD').toString().trim(); } catch { return 'dev'; }
}
const version = commitHash();
const builtAt = new Date().toISOString();

/** Publishes version.json next to the app, so a running app can see that a newer one is online. */
const versionFile = (): Plugin => ({
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version, builtAt }) });
  },
});

export default defineConfig({
  base: './', // relative: works under any address, forks included
  server: { host: '127.0.0.1' }, // Spotify only allows 127.0.0.1 locally, not localhost
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_TIME__: JSON.stringify(builtAt) },
  plugins: [versionFile()],
  test: { environment: 'jsdom' },
} as any);

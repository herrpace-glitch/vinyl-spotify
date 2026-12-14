import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative: works under any address, forks included
  server: { host: '127.0.0.1' }, // Spotify only allows 127.0.0.1 locally, not localhost
  test: { environment: 'jsdom' },
} as any);

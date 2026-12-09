import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relativ: läuft unter jeder Adresse, auch in Forks
  server: { host: '127.0.0.1' }, // Spotify erlaubt lokal nur 127.0.0.1, nicht localhost
  test: { environment: 'jsdom' },
} as any);

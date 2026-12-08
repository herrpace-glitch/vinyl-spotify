import { defineConfig } from 'vite';

export default defineConfig({
  base: '/vinyl-spotify/',
  test: { environment: 'jsdom' },
} as any);

import { defineConfig } from 'vite';

export default defineConfig({
  base: '/vinyl-seiten/',
  test: { environment: 'jsdom' },
} as any);

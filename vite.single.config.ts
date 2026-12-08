import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Build di revisione: un solo file HTML autonomo (senza service worker).
export default defineConfig({
  plugins: [viteSingleFile()],
  resolve: { alias: { 'virtual:pwa-register': new URL('./src/stubs/pwa-register.ts', import.meta.url).pathname } },
  build: { target: 'es2022', outDir: 'dist-single', assetsInlineLimit: 100000000, emptyOutDir: true },
});

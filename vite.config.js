import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build`        -> dist/ (normal multi-file static site, host anywhere)
// `npm run build:single` -> dist-single/index.html (one file, works offline by double-click)
// `npm run build:app`    -> app/index.html (one file, loaded by the Electron desktop shell)
const OUT = { single: 'dist-single', desktop: 'app' };
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: OUT[mode] ? [viteSingleFile()] : [],
  build: {
    outDir: OUT[mode] ?? 'dist',
    chunkSizeWarningLimit: 2000,
  },
}));

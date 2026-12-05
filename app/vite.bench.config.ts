import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The GPU benchmark page (bench/gpu.html), built after the app into dist/bench/gpu.html (one self-contained file,
// worker inlined). Not linked from the app. Pages serves it at <site>/bench/gpu.html.
export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [viteSingleFile()],
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: { input: 'bench/gpu.html' },
  },
});

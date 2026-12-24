import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { buildInfo, predictionConfigSha } from './buildInfo.ts';
import { devMarkingServe, noDevPhotosInDist } from './devMarking.ts';

const build = buildInfo();

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile(), devMarkingServe(), noDevPhotosInDist()],
  define: {
    __BUILD_SHA__: JSON.stringify(build.sha),
    __BUILD_DATE__: JSON.stringify(build.date),
    __PREDICTION_CONFIG_SHA__: JSON.stringify(predictionConfigSha()),
  },
});

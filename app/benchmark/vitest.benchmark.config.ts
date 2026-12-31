import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The production scorecard (stage 1 plan, section 2): a vitest run, like app/sims, because production modules import
// `?worker&inline` that need the vite transform. Options by environment: MODE=quick|full, OUT, COMMIT.
export default defineConfig({
  plugins: [react()],
  test: {
    include: ['benchmark/**/*.bench.ts'],
    testTimeout: 1_800_000,
    globalSetup: ['tests/runTmpDir.ts'],
    setupFiles: ['tests/helpers/oldTable.ts'],
  },
});

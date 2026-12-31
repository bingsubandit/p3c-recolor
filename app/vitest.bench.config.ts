import { defineConfig } from 'vitest/config';

// Measurement files (*.bench.ts): print numbers, assert no timing. Run by the CI bench job (npm run bench:card).
export default defineConfig({
  test: {
    testTimeout: 300_000,
    globalSetup: ['tests/runTmpDir.ts'],
    include: ['src/**/*.bench.ts'],
  },
});

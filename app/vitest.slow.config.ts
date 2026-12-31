import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Slow tier: files named *.slow.test.ts(x). Not part of `npx vitest run`; CI runs them as the `slow` job.
export default defineConfig({
  plugins: [react()],
  test: {
    testTimeout: 300_000,
    globalSetup: ['tests/runTmpDir.ts'],
    setupFiles: ['tests/noGitEnv.ts', 'tests/legacyFiles.ts'],
    include: ['src/**/*.slow.test.{ts,tsx}', 'tests/**/*.slow.test.{ts,tsx}'],
  },
});

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { predictionConfigSha } from './buildInfo.ts';

// Lib tests run in node; component tests opt in with `// @vitest-environment jsdom`.
export default defineConfig({
  plugins: [react()],
  // the same embedded hash as the build (vite.config.ts), so a test can compare it with the code's
  define: { __PREDICTION_CONFIG_SHA__: JSON.stringify(predictionConfigSha()) },
  test: {
    testTimeout: 120_000,
    globalSetup: ['tests/runTmpDir.ts'],
    setupFiles: ['tests/noGitEnv.ts', 'tests/legacyFiles.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    // slow tier: *.slow.test.ts, run by vitest.slow.config.ts (npm run test:slow)
    exclude: ['**/node_modules/**', '**/*.slow.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts'],
      exclude: [
        'src/lib/**/*.test.ts',
        // Monte Carlo light model + calibration: slow under coverage instrumentation, so their
        // tests run in a separate uninstrumented step (npm run test:mc) and are not part of this gate
        'src/lib/calibration/**',
        'src/lib/lightmodel/**',
        'src/lib/stubModel.ts',
        'src/lib/textured/testAssets.ts',
        'src/lib/textured/nodeImage.ts',
        'src/lib/lightmodel/bake.worker.ts',
      ],
      reporter: ['text-summary', 'text'],
      reportsDirectory: './coverage',
      // set just under the measured values (94 / 82.6 / 93.5 / 94.8)
      thresholds: { statements: 92, branches: 80, functions: 91, lines: 93 },
    },
  },
});

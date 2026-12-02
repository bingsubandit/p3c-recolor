import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Lib tests run in node; component tests opt in with `// @vitest-environment jsdom`.
export default defineConfig({
  plugins: [react()],
  test: {
    testTimeout: 120_000,
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/**/*.ts'],
      exclude: [
        'src/lib/**/*.test.ts',
        // owned by the calibration feature; its tests are slow and not part of this coverage gate
        'src/lib/calibration/**',
        'src/lib/stubModel.ts',
        'src/lib/textured/testAssets.ts',
        'src/lib/textured/nodeImage.ts',
        'src/lib/lightmodel/bake.worker.ts',
      ],
      reporter: ['text-summary', 'text'],
      reportsDirectory: './coverage',
      // set just under the measured values (92 / 79 / 91.5 / 92.8)
      thresholds: { statements: 90, branches: 77, functions: 89, lines: 91 },
    },
  },
});

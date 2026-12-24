import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['gpuscratch/**/*.sim.ts'],
    testTimeout: 3_600_000,
    root: '.',
  },
});

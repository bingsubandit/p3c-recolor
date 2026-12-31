import { defineConfig } from 'vitest/config';

// Long simulation scripts (ablations, identifiability checks) run by .github/workflows/sim.yml.
// Each script reads its variant from environment variables and writes results to process.env.SIM_OUT.
export default defineConfig({
  test: {
    include: ['sims/**/*.sim.ts'],
    testTimeout: 21_600_000,
    globalSetup: ['tests/runTmpDir.ts'],
    root: '.',
    // the sims are about the old built-in spools: their table is the default one
    setupFiles: ['tests/helpers/oldTable.ts'],
  },
});

import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Locally the container ships a Chromium at /opt/pw-browsers/chromium; CI installs its own
// (`npx playwright install --with-deps chromium`) and sets CI=true, so the override is skipped there.
const local = '/opt/pw-browsers/chromium';
const executablePath =
  process.env.PW_CHROMIUM_PATH ??
  (!process.env.CI && existsSync(local) ? local : undefined);

// Port of the preview server; set PW_PORT to run several checkouts at once.
const port = Number(process.env.PW_PORT ?? 4173);
// The ?dev page needs the marking photos, which only the dev server serves (never the production build).
const devPort = port + 1000;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // the json file is read by CI to keep the report of a run with tests that passed only on retry
  reporter: process.env.CI
    ? [
        ['list'],
        ['html', { open: 'never' }],
        ['json', { outputFile: 'playwright-results.json' }],
      ]
    : 'list',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /dev\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        // Software GL for headless runs; Chromium-only flags.
        launchOptions: {
          executablePath,
          args: [
            '--use-gl=angle',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist',
          ],
        },
      },
    },
    {
      // Safari engine (Maia and iPhone users). The slow rebake flow stays on Chromium only.
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testIgnore: /rebake\.spec\.ts|dev\.spec\.ts/,
    },
    {
      name: 'chromium-dev',
      testMatch: /dev\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${devPort}`,
        launchOptions: { executablePath },
      },
    },
  ],
  // Serves the production build (run `npm run build` first). Never reuse a running server: a stale
  // preview of another checkout on the same port made 24 of 32 tests fail against an old UI.
  webServer: [
    {
      command: `npm run preview -- --port ${port} --strictPort`,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npm run dev -- --port ${devPort} --strictPort`,
      url: `http://localhost:${devPort}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

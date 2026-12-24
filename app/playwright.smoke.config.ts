import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Smoke check of the built artifact: serves app/dist (run `npm run build` first), Chromium only.
const local = '/opt/pw-browsers/chromium';
const executablePath =
  process.env.PW_CHROMIUM_PATH ??
  (!process.env.CI && existsSync(local) ? local : undefined);
const port = Number(process.env.PW_SMOKE_PORT ?? 4180);

export default defineConfig({
  testDir: './smoke',
  outputDir: './test-results-smoke',
  retries: 0,
  reporter: process.env.CI
    ? [
        ['list'],
        ['html', { open: 'never', outputFolder: 'playwright-report-smoke' }],
      ]
    : 'list',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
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
  ],
  webServer: {
    command: `npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

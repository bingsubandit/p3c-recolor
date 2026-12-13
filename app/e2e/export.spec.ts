import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const CUBE = join(HERE, '..', 'tests', 'fixtures', 'files', 'painted_cube.3mf');
const CHECK = join(HERE, '..', '..', 'tools', 'check_3mf.py');
// screenshots at deviceScaleFactor 2 when SHOTS names a folder
const SHOTS = process.env.SHOTS;

test('export flow: summary with estimates, settings and the estimate check, download that passes check_3mf', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: SHOTS ? 2 : 1,
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);

  // the print summary of the inspector shows the estimates, never a bare number
  const sum = page.getByTestId('print-summary');
  await expect(page.getByTestId('estimate-time')).toContainText('≈');
  await expect(page.getByTestId('estimate-time')).toContainText(
    /\d–\d.*(h|min)/,
  );
  await expect(page.getByTestId('estimate-grams')).toContainText(
    /≈ [\d.]+–[\d.]+ g/,
  );
  await expect(page.getByTestId('estimate-layers')).toContainText('100');
  await expect(page.getByTestId('switch-tile')).toContainText(/per layer/);
  await expect(sum.locator('.uselist li').first()).toContainText(/≈ [\d.]+ g/);
  if (SHOTS)
    await page.screenshot({ path: join(SHOTS, 'summary-with-estimates.png') });

  // step 1: summary and the filaments by head
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(dlg.getByTestId('export-tiles')).toContainText('≈');
  await expect(
    dlg.getByRole('list', { name: 'Filaments to load' }).locator('li'),
  ).toHaveCount(5);
  await expect(
    dlg.getByRole('button', { name: /^Next: settings/ }),
  ).toBeEnabled();
  if (SHOTS)
    await page.screenshot({ path: join(SHOTS, 'export-1-summary.png') });

  // step 2: settings to keep, then the estimate check against what Studio shows
  await dlg.getByRole('button', { name: /^Next: settings/ }).click();
  await expect(dlg.getByLabel('Print settings')).toContainText('Layer height');
  await dlg.getByLabel('Studio print time').fill('1h 10m');
  await dlg.getByLabel('Studio weight in grams').fill('14');
  await expect(dlg.getByTestId('estimate-diff')).toContainText(
    /(above|below) Studio/,
  );
  if (SHOTS)
    await page.screenshot({ path: join(SHOTS, 'export-2-settings.png') });

  // step 3: the download is the file that was built
  await dlg.getByRole('button', { name: /^Next: download/ }).click();
  await expect(dlg.getByTestId('export-filename')).toHaveText(
    'painted_cube_P3C.3mf',
  );
  await expect(dlg.getByText(/MB/)).toBeVisible();
  if (SHOTS)
    await page.screenshot({ path: join(SHOTS, 'export-3-download.png') });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: 'Download painted_cube_P3C.3mf' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('painted_cube_P3C.3mf');
  const out = execFileSync('python3', [CHECK, (await download.path())!], {
    encoding: 'utf8',
  });
  expect(out).toContain('OK');
  // a plain save needs no further reading: the dialog closes
  await expect(dlg).toBeHidden();
  await ctx.close();
});

test('under 1024 px a button opens the print summary drawer with nothing selected', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const drawer = page.locator('aside.right');
  await expect(drawer).toBeHidden();
  await page.getByRole('button', { name: 'Print summary' }).click();
  await expect(drawer).toBeVisible();
  await expect(page.getByTestId('print-summary')).toBeVisible();
  await expect(page.getByTestId('estimate-time')).toContainText('≈');
  await page.getByRole('button', { name: 'Close summary' }).click();
  await expect(drawer).toBeHidden();
  // on a wide screen the button is not there
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(
    page.getByRole('button', { name: 'Print summary' }),
  ).toBeHidden();
});

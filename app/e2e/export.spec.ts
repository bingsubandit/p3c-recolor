import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openSummary } from './helpers';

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

  // the print summary shows the estimates, never a bare number
  await openSummary(page);
  const sum = page.getByTestId('print-summary');
  await expect(page.getByTestId('estimate-time')).toContainText('≈');
  await expect(page.getByTestId('estimate-time')).toContainText(
    /≈ (\d+ h)?( ?\d+ min)?/,
  );
  await expect(page.getByTestId('estimate-grams')).toContainText(/≈ \d+ g/);
  await expect(page.getByTestId('estimate-layers')).toContainText('100');
  await expect(page.getByTestId('switch-tile')).toContainText(/per layer/);
  await expect(sum.locator('.uselist li').first()).toContainText(/≈ [\d.]+ g/);
  if (SHOTS)
    await page.screenshot({ path: join(SHOTS, 'summary-with-estimates.png') });
  await page.keyboard.press('Escape');

  // one page: the spools by number, what to keep, the facts. The file is built in a worker
  const built = page.waitForEvent('worker');
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await built;
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(dlg.getByTestId('export-facts')).toContainText('h');
  await expect(
    dlg.getByRole('list', { name: 'Filaments to load' }).locator('li'),
  ).toHaveCount(5);
  await expect(dlg.getByTestId('cl-orientation')).toContainText('This side up');
  await expect(dlg.getByTestId('cl-walls')).toContainText('3+ walls');
  const button = dlg.getByRole('button', {
    name: 'Download 3MF: painted_cube_P3C.3mf',
  });
  await expect(button).toBeEnabled();
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'export-1-page.png') });

  // Studio settings: what to keep, then the estimate check against what Studio shows
  await dlg.getByRole('button', { name: 'Studio settings' }).click();
  await expect(dlg.getByLabel('Print settings')).toContainText('Layer height');
  await dlg.getByLabel('Studio print time').fill('1h 10m');
  await dlg.getByLabel('Studio weight in grams').fill('14');
  await expect(dlg.getByTestId('estimate-diff')).toContainText(
    /(above|below) Studio/,
  );
  if (SHOTS)
    await page.screenshot({ path: join(SHOTS, 'export-2-settings.png') });
  await dlg.getByRole('button', { name: 'Studio settings' }).click();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button.click(),
  ]);
  expect(download.suggestedFilename()).toBe('painted_cube_P3C.3mf');
  const out = execFileSync('python3', [CHECK, (await download.path())!], {
    encoding: 'utf8',
  });
  expect(out).toContain('OK');
  // then how to open it in Studio
  await expect(dlg.getByTestId('export-filename')).toHaveText(
    'painted_cube_P3C.3mf',
  );
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'export-3-done.png') });
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(dlg).toBeHidden();
  await ctx.close();
});

test('the facts line opens the print summary at any width, and it closes again', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  for (const width of [900, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByTestId('print-summary')).toHaveCount(0);
    await openSummary(page);
    await expect(page.getByTestId('estimate-time')).toContainText('≈');
    // on a phone the summary is a page of the sheet, left by going back
    const close = width < 720 ? 'Back to palette' : 'Close summary';
    await page.getByRole('button', { name: close }).click();
    await expect(page.getByTestId('print-summary')).toHaveCount(0);
  }
});

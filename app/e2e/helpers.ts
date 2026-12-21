import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

/** The historical owner fit as an explicit calibration file (project/calibrations/): the e2e way to a calibrated set. */
export const OWNER_CALIBRATION = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'project',
  'calibrations',
  'owner-p3c-2026-12-10.json',
);

/** Import the owner calibration file through the calibration dialog's import (the public path), then close the dialog. */
export async function importOwnerCalibration(page: Page) {
  await page
    .locator('.ui-toolbar')
    .getByRole('button', { name: 'Calibrate' })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await dlg
    .locator('input[type=file][accept=".json,application/json"]')
    .setInputFiles(OWNER_CALIBRATION);
  await expect(dlg.getByRole('status')).toContainText(
    'Calibration imported and applied.',
  );
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(dlg).toBeHidden();
}

/** Open the Printer and filaments panel (it holds the printer card, the filament set and its calibration state). */
export async function openPrinter(page: Page) {
  const dlg = page.getByRole('dialog', { name: 'Printer and filaments' });
  if (!(await dlg.isVisible()))
    await page.getByRole('button', { name: /^Printer:/ }).click();
  await expect(dlg).toBeVisible();
  return dlg;
}

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);
const CHECK = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'tools',
  'check_3mf.py',
);

/** Open the app (low photon count for speed) and load the self-made painted cube. */
export async function loadCube(page: Page, url = '/?calphotons=100') {
  await page.goto(url);
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
}

/** Export through the public dialog; returns the checker output and the downloaded file's path. */
export async function exportOk(page: Page) {
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(
    dlg.getByRole('button', { name: /^Next: settings/ }),
  ).toBeEnabled({ timeout: 120_000 });
  await dlg.getByRole('button', { name: /^Next: settings/ }).click();
  await dlg.getByRole('button', { name: /^Next: download/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: /^Download / }).click(),
  ]);
  const path = (await download.path())!;
  const out = execFileSync('python3', [CHECK, path], { encoding: 'utf8' });
  expect(out).toContain('OK');
  await expect(dlg).toBeHidden();
  return { out, path };
}

export async function openHeadsAdvanced(page: Page) {
  const d = page.getByTestId('heads-advanced');
  if (!(await d.evaluate((e) => (e as HTMLDetailsElement).open)))
    await d.locator('summary').click();
}

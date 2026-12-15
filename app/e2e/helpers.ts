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
    .locator('input[type=file][accept*="json"]')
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

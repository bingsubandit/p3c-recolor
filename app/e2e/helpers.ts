import { expect, type Page } from '@playwright/test';

/** Open the Printer and filaments panel (it holds the printer card, the filament set and its calibration state). */
export async function openPrinter(page: Page) {
  const dlg = page.getByRole('dialog', { name: 'Printer and filaments' });
  if (!(await dlg.isVisible()))
    await page.getByRole('button', { name: /^Printer:/ }).click();
  await expect(dlg).toBeVisible();
  return dlg;
}

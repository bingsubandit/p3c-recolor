import { expect, test, type Page } from '@playwright/test';
import { importOwnerCalibration, loadCube } from './helpers';

const chip = (page: Page) =>
  page.getByTestId('trust-chip').getByRole('button').first();

/** Every store refuses the built-in set's calibration table, as a full quota does; the hold keeps the rebuild waiting. */
function refuseTable() {
  const KEY = 'p3c-recolor.calibration.v1';
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k: string, v: string) {
    if (k === KEY) throw new DOMException('full', 'QuotaExceededError');
    set.call(this, k, v);
  };
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (v: unknown, k?: IDBValidKey) {
    if (k === KEY) throw new DOMException('full', 'QuotaExceededError');
    return put.call(this, v, k);
  };
  if (sessionStorage.getItem('hold'))
    window.__p3cHoldEstimate = new Promise((res) => {
      (window as unknown as { release: () => void }).release = () => res();
    });
}

test('a calibration table the browser refused: not shown as calibrated after a reload until it is baked again', async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(refuseTable);
  await loadCube(page);
  await importOwnerCalibration(page);
  await expect(page.getByTestId('storage-notice')).toContainText(
    'this browser could not save its colour table',
  );
  await expect(chip(page)).toContainText('Calibrated for this printer');

  await page.evaluate(() => sessionStorage.setItem('hold', '1'));
  await page.reload();
  // the measurements were saved, the table was not: nothing says calibrated while the default table is in use
  await expect(chip(page)).toContainText('Provisional preview');
  await expect(chip(page)).not.toContainText('Calibrated');

  await page.evaluate(() =>
    (window as unknown as { release: () => void }).release(),
  );
  await expect(chip(page)).toContainText(
    'Calibrated for this printer and these filaments, 2026-12-10',
    { timeout: 180_000 },
  );
});

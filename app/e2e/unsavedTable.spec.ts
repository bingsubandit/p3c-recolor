import { expect, test } from '@playwright/test';
import {
  expectTrust,
  importOwnerCalibration,
  loadCube,
  setupState,
  oldSpools,
} from './helpers';

test.beforeEach(({ context }) => oldSpools(context));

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
    'this browser could not save its colours',
  );
  await expect(setupState(page)).toHaveText('Not saved');
  await expectTrust(page, 'Calibrated, ');

  // a setup file also brings the table to keep with the stored calibration; this browser has no table at all
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('p3c-recolor');
      r.onsuccess = () => res(r.result);
    });
    const kv = db.transaction('kv', 'readwrite').objectStore('kv');
    kv.delete(
      IDBKeyRange.bound(
        'p3c-recolor.calibration-table.',
        'p3c-recolor.calibration-table.\uffff',
      ),
    );
    await new Promise((res) => (kv.transaction.oncomplete = res));
    db.close();
  });
  await page.evaluate(() => sessionStorage.setItem('hold', '1'));
  await page.reload();
  // the measurements were saved, the table was not: nothing says calibrated while the default table is in use
  await expect(setupState(page)).toHaveText(/^Updating/);
  await expectTrust(page, 'Preview not final yet');

  await page.evaluate(() =>
    (window as unknown as { release: () => void }).release(),
  );
  await expect(setupState(page)).not.toHaveText(/^Updating/, {
    timeout: 180_000,
  });
  await expectTrust(page, 'Calibrated,  2026-12-10');
});

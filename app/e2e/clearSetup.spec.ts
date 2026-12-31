import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  importOwnerCalibration,
  loadCube,
  newSet,
  openSetup,
  setRow,
  spools,
  oldSpools,
} from './helpers';

test.beforeEach(({ context }) => oldSpools(context));

const records = (page: Page) =>
  page.evaluate(async () => {
    const local = Object.entries(localStorage)
      .filter(([k]) => !/user-state|cleared-at|session|guide/.test(k))
      .sort();
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open('p3c-recolor');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const store = db.transaction('kv').objectStore('kv');
    const all = <T>(r: IDBRequest<T>) =>
      new Promise<T>((res) => (r.onsuccess = () => res(r.result)));
    const [keys, values] = await Promise.all([
      all(store.getAllKeys()),
      all(store.getAll()),
    ]);
    db.close();
    return JSON.stringify([
      local,
      keys
        .map((k, i) => [String(k), values[i]])
        .filter(([k]) => !String(k).includes('cleared-setup')),
    ]);
  });

async function clearSetup(page: Page, button: string) {
  await openSetup(page);
  await page.getByRole('button', { name: 'Clear…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Clear this setup?' });
  await dlg.getByRole('button', { name: button, exact: true }).click();
  await expect(dlg).toBeHidden();
}

const state = (page: Page) => page.getByTestId('setup-state');

test('clear lists what goes and keeps the model; Undo gives it back', async ({ page }) => {
  await loadCube(page);
  await importOwnerCalibration(page);
  await expect(state(page)).toHaveText('Calibrated');
  await openSetup(page);
  await page.getByRole('button', { name: 'Clear…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Clear this setup?' });
  await expect(dlg.getByRole('list', { name: 'Removed' })).toContainText(
    '5 calibrations',
  );
  await expect(dlg.getByRole('list', { name: 'Stays' })).toContainText(
    'painted_cube',
  );
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(state(page)).toHaveText('Calibrated');

  await page.getByRole('button', { name: 'Close setup' }).click();
  await clearSetup(page, 'Clear');
  await expect(state(page)).toHaveText('Estimate');
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await page
    .getByTestId('setup-cleared')
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect(state(page)).toHaveText('Calibrated');

  // Ctrl+Z does the same while nothing else has been done
  await clearSetup(page, 'Clear');
  await expect(state(page)).toHaveText('Estimate');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(state(page)).toHaveText('Calibrated');
});

test('cleared, reloaded, restored: the same records', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  await openSetup(page);
  await newSet(page, 'CMY');
  await expect(spools(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Close setup' }).click();
  await expect(state(page)).not.toHaveText(/Updating/);
  // as any later visit finds it: the next start marks the slot's calibration as one the store holds
  await page.reload();
  await expect(
    page.getByTestId('set-name').or(state(page)).first(),
  ).toBeVisible();
  await expect(state(page)).not.toHaveText(/Updating/);
  const before = await records(page);
  await clearSetup(page, 'Clear');
  await page.reload();
  await expect(state(page)).toHaveText('Estimate');
  const setup = await openSetup(page);
  await expect(setRow(page, 'CMY')).toHaveCount(0);
  await setup.getByRole('button', { name: /^Restore cleared setup/ }).click();
  await expect(page.getByText('Setup restored')).toBeVisible();
  await expect(page.getByTestId('set-name')).toHaveText('CMY');
  await expect.poll(() => records(page)).toBe(before);
});

test('Save file and clear saves the file first', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    clearSetup(page, 'Save file and clear'),
  ]);
  const file = JSON.parse(readFileSync((await download.path())!, 'utf8'));
  expect(file.calibrations.length).toBeGreaterThan(0);
  await expect(state(page)).toHaveText('Estimate');
});

test('with another tab open nothing is cleared, and the dialog says why', async ({ context, page: a }) => {
  await a.goto('/?calphotons=100');
  await importOwnerCalibration(a);
  const b = await context.newPage();
  await b.goto('/?calphotons=100');
  await expect(state(b)).toHaveText('Calibrated');
  await openSetup(a);
  await a.getByRole('button', { name: 'Clear…' }).click();
  const dlg = a.getByRole('dialog', { name: 'Clear this setup?' });
  await expect(dlg).toContainText('Close other tabs');
  await expect(dlg.getByRole('button', { name: 'Clear' })).toHaveCount(0);
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await b.close();
  await a.getByRole('button', { name: 'Close setup' }).click();
  await clearSetup(a, 'Clear');
  await expect(state(a)).toHaveText('Estimate');
  const c = await context.newPage();
  await c.goto('/?calphotons=100');
  await expect(state(c)).toHaveText('Estimate');
});

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openPrinter } from './helpers';

async function fileMenu(page: Page, item: string) {
  await page.getByRole('menuitem', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

test('save my setup, clear the browser storage, load it again: the filament set and its place come back', async ({ page }) => {
  await page.goto('/');
  // a set of my own: the CMY starting point, which makes a copy that is mine
  await openPrinter(page);
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('menuitem', { name: /^CMY \(3\)/ }).click();
  await expect(
    page.getByRole('button', { name: /^Slot 3: Yellow/ }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();

  // save: one file for the whole site
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    fileMenu(page, 'Save my setup…'),
  ]);
  expect(download.suggestedFilename()).toBe('p3c_recolor_my_setup.json');
  const path = await download.path();
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  expect(saved).toMatchObject({ kind: 'user-state', version: 1 });
  expect(
    saved.loadouts.some((l: { heads: unknown[] }) => l.heads.length === 3),
  ).toBe(true);

  // clear everything this site stored, then reload: back to the starter set
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase('p3c-recolor');
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  });
  await page.goto('about:blank');
  await page.goto('/');
  await openPrinter(page);
  await expect(page.getByTestId('filament-count')).toHaveText('5');
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();

  // load: nothing here differs, so there is no question and the set is back
  await page.getByRole('menuitem', { name: 'File' }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Load my setup…' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('mysetup-file').first().setInputFiles(path);
  await expect(
    page.getByText(/Loaded your setup: 1 filament set added/),
  ).toBeVisible();
  await expect(page.getByTestId('mysetup-prompt')).toHaveCount(0);
  await openPrinter(page);
  await page.getByRole('button', { name: 'Sets…' }).click();
  await expect(
    page.getByRole('menuitem', { name: /^CMY \(3\)/ }).first(),
  ).toBeVisible();
});

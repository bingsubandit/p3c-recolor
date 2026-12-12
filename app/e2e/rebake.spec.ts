import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

test('swapping a filament keeps unaffected predictions, shows progress, re-solves when done', async ({ page }) => {
  test.setTimeout(420_000);
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(3);
  const before = await rows.allInnerTexts();
  // row 3 (C + M) does not use slot 3; rows 1 and 2 do
  expect(before[2]).toContain('Cyan 65% · Magenta 35%');

  // swap the yellow for a pale green white
  await page.getByRole('button', { name: /^Slot 3:/ }).click();
  await page.getByLabel('Search filaments').fill('Jade White');
  await page
    .getByRole('button', { name: /Jade White/ })
    .first()
    .click();
  const t0 = Date.now();
  // right after the swap the row that does not use slot 3 shows the same prediction as before
  const after = await rows.allInnerTexts();
  expect(after[2]).toBe(before[2]);
  // progress with a cancel option is visible in the main view
  const progress = page.locator('.stage').getByTestId('rebake-progress');
  await expect(progress).toBeVisible({ timeout: 20_000 });
  await expect(progress).toContainText(/Updating colour predictions… \d+%/);
  await expect(progress.getByRole('button', { name: 'Cancel' })).toBeVisible();
  // recipes are named by colour, not by the "P" of "PLA Basic ..."
  await expect(rows.nth(1)).not.toContainText(/\bP \d+%/);

  await expect(progress).toHaveCount(0, { timeout: 400_000 });
  const rebakeSeconds = (Date.now() - t0) / 1000;
  const done = await rows.allInnerTexts();
  // the rows that used slot 3 were solved again on the new table, the other one is as before
  expect(done[0]).not.toBe(after[0]);
  expect(done[1]).not.toBe(after[1]);
  expect(done[2]).toBe(before[2]);
  console.log(
    `rebake ${rebakeSeconds.toFixed(0)} s; before ${JSON.stringify(before)}; right after the swap ${JSON.stringify(after)}; done ${JSON.stringify(done)}`,
  );
});

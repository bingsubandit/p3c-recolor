import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openSetup, oldSpools } from './helpers';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

test.beforeEach(({ context }) => oldSpools(context));

test('swapping a filament keeps unaffected predictions, shows progress, re-solves when done', async ({ page }) => {
  test.setTimeout(420_000);
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(3);
  // a row's prediction: its mix (bar name) and the colour it will print
  const sig = () =>
    rows.evaluateAll((rs) =>
      rs.map(
        (e) =>
          `${e.querySelector('.mixbar')!.getAttribute('aria-label')} | ${e.querySelector('[aria-label^="Will print"]')!.getAttribute('aria-label')}`,
      ),
    );
  const before = await sig();
  // row 3 (C + M) does not use slot 3; rows 1 and 2 do (55/45 with the engine-inverted default table of stage 2 S1; 60/40 on the v1-inverted one, 70/30 with the nominal hexes)
  expect(before[2]).toContain('Cyan 55 percent, Magenta 45 percent');

  // swap the yellow for a pale green white
  await openSetup(page);
  await page.getByRole('button', { name: /^Slot 3:/ }).click();
  await page.getByLabel('Search filaments').fill('Jade White');
  await page
    .getByRole('button', { name: /Jade White/ })
    .first()
    .click();
  const t0 = Date.now();
  // right after the swap the row that does not use slot 3 shows the same prediction as before
  const after = await sig();
  expect(after[2]).toBe(before[2]);
  // progress with a cancel option is visible in the main view
  const progress = page.getByTestId('rebake-progress');
  await expect(progress).toBeVisible({ timeout: 20_000 });
  await expect(progress).toContainText(/Updating colours \d+%/);
  await expect(progress.getByRole('button', { name: 'Stop' })).toBeVisible();
  // mixes are named by colour, not by the "P" of "PLA Basic ..."
  expect((await sig())[1]).not.toMatch(/\bP \d+ percent/);

  await expect(progress).toHaveCount(0, { timeout: 400_000 });
  const rebakeSeconds = (Date.now() - t0) / 1000;
  const done = await sig();
  // the rows that used slot 3 were solved again on the new table, the other one is as before
  expect(done[0]).not.toBe(after[0]);
  expect(done[1]).not.toBe(after[1]);
  expect(done[2]).toBe(before[2]);
  console.log(
    `rebake ${rebakeSeconds.toFixed(0)} s; before ${JSON.stringify(before)}; right after the swap ${JSON.stringify(after)}; done ${JSON.stringify(done)}`,
  );
});

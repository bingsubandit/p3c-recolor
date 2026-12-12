import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
// 1200 x 420 synthetic photos of pieces 1 and 2 of the user plate, rendered from the plate layout
// (tests/helpers/userPlatePhoto.ts; a unit test keeps them in step), and the click points per piece.
const W = 1200;
const H = 420;
const clicks = JSON.parse(
  readFileSync(join(FIX, 'synth_userplate_clicks.json'), 'utf8'),
) as { first: { x: number; y: number }; last: { x: number; y: number } }[];

// The whole user path of the first-time calibration: photo -> clicks -> fit -> table applied -> preview changes.
// The fit and the rebake run with 100 photons (`?calphotons`): this checks the code path, not accuracy.
test('calibration: fixture photos -> clicks -> fit -> table applied -> preview changes', async ({ page }) => {
  test.setTimeout(600_000);
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?calphotons=100');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(3);
  const before = await rows.evaluateAll((r) => r.map((e) => e.innerHTML));

  // the Calibration section is collapsed once a model is loaded
  await page.getByRole('heading', { name: /Calibration$/ }).click();
  await page
    .getByRole('button', { name: /Calibrate for my filaments/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  // the user plate: separate pieces, no legacy note, no old-plate switch
  await expect(dlg.getByText(/Piece 1 of 4: nubs 1 to 8/)).toBeVisible();
  await expect(dlg.getByTestId('legacy-plate-note')).toHaveCount(0);
  await expect(dlg.getByRole('checkbox', { name: /old plate/ })).toHaveCount(0);
  const fit = dlg.getByRole('button', { name: 'Fit and rebuild table' });
  await expect(fit).toBeDisabled();

  // photos of pieces 1 and 2, first and last nub clicked in each (16 nubs >= the 10 a fit needs)
  for (const k of [0, 1]) {
    await dlg
      .getByLabel('Choose photo')
      .nth(k)
      .setInputFiles(join(FIX, `synth_userplate_p${k + 1}.png`));
    const canvas = dlg.getByLabel(`Photo of piece ${k + 1}`);
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!;
    for (const p of [clicks[k].first, clicks[k].last])
      await canvas.click({
        position: { x: (p.x / W) * b.width, y: (p.y / H) * b.height },
      });
    await expect(dlg.getByText(/normalized by/).nth(k)).toBeVisible();
  }
  await expect(dlg.locator('table.legend').first()).toBeVisible();
  await expect(fit).toBeEnabled();

  await fit.click();
  await expect(dlg.getByText(/Calibration applied/)).toBeVisible({
    timeout: 540_000,
  });
  await dlg.getByRole('button', { name: /^Close$/ }).click();
  // the fitted table is now the active one: the preview was re-solved and is not the old guess
  await expect
    .poll(async () => rows.evaluateAll((r) => r.map((e) => e.innerHTML)))
    .not.toEqual(before);
  expect(await page.getByTestId('trust-chip').innerText()).not.toBe('');
  expect(errors).toEqual([]);
});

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
// 1200 x 420 synthetic photo of the calibration card, rendered from the card layout (tests/helpers/cardPhoto.ts; a
// unit test keeps it in step), with a lighting gradient, and the four outer corners to click.
const W = 1200;
const H = 420;
const corners = JSON.parse(
  readFileSync(join(FIX, 'synth_card_clicks.json'), 'utf8'),
) as { x: number; y: number }[];

// The whole user path of the first-time calibration: photo -> clicks -> fit -> table applied -> preview changes.
// The fit and the rebake run with 100 photons (`?calphotons`): this checks the code path, not accuracy.
test('calibration: card photo -> four corners -> fit -> table applied -> preview changes', async ({ page }) => {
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
  // the card: one upright wall, one photo, no plate choice, no legacy note, no old-plate switch
  await expect(dlg.getByTestId('card-description')).toContainText(
    '12 color cells in 2 rows',
  );
  await expect(dlg.getByRole('radiogroup', { name: 'Plate' })).toHaveCount(0);
  await expect(dlg.getByTestId('legacy-plate-note')).toHaveCount(0);
  await expect(dlg.getByRole('checkbox', { name: /old plate/ })).toHaveCount(0);
  const fit = dlg.getByRole('button', { name: 'Fit and rebuild table' });
  await expect(fit).toBeDisabled();

  // the photo of the card, its four outer corners clicked (12 cells + 2 strips >= the 10 a fit needs)
  await dlg
    .getByLabel('Choose photo')
    .setInputFiles(join(FIX, 'synth_card.png'));
  const canvas = dlg.getByLabel('Photo of the card');
  await canvas.scrollIntoViewIfNeeded();
  const b = (await canvas.boundingBox())!;
  for (const p of corners)
    await canvas.click({
      position: { x: (p.x / W) * b.width, y: (p.y / H) * b.height },
    });
  await expect(dlg.getByText(/normalized by/)).toBeVisible();
  await expect(dlg.getByText(/12 of 12/)).toBeVisible();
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

// Two photos of the same card under different light: each is marked on its own, the cells are combined, the
// table shows the spread between the photos.
test('calibration: a second photo of the card is combined and the spread is shown', async ({ page }) => {
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await page.getByRole('heading', { name: /Calibration$/ }).click();
  await page
    .getByRole('button', { name: /Calibrate for my filaments/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  const mark = async (testid: string, file: string, label: string) => {
    const photo = dlg.getByTestId(testid);
    await photo.getByLabel('Choose photo').setInputFiles(join(FIX, file));
    const canvas = photo.getByLabel(label, { exact: true });
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!;
    for (const p of corners)
      await canvas.click({
        position: { x: (p.x / W) * b.width, y: (p.y / H) * b.height },
      });
  };
  await mark('card-photo-1', 'synth_card.png', 'Photo of the card');
  await expect(dlg.getByText(/Spread between photos/)).toHaveCount(0);
  await dlg.getByRole('button', { name: /Add another photo/ }).click();
  await mark(
    'card-photo-2',
    'synth_card_b.png',
    'Extra photo 2, Photo of the card',
  );
  await expect(dlg.getByText('Spread between photos (dE00)')).toBeVisible();
  await expect(
    dlg.getByRole('button', { name: 'Fit and rebuild table' }),
  ).toBeEnabled();
  expect(errors).toEqual([]);
});

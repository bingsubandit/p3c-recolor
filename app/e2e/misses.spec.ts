// A patch a photo did not read is shown before calculating, another photo is recommended, and that photo (which
// keeps the first) settles it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import { openCalibrate, oldSpools, searchCard } from './helpers';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
const corners = JSON.parse(
  readFileSync(join(FIX, 'synth_card_clicks.json'), 'utf8'),
) as { x: number; y: number }[];

/** The synthetic card photo with a shadow over the lower half of patch 5 (card mm: u 61 to 71, v 5 to 10 of 119 x 20). */
function shadowed() {
  const png = PNG.sync.read(readFileSync(join(FIX, 'synth_card.png')));
  const [tl, tr, br, bl] = corners;
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  for (let u = 61; u <= 71; u += 0.05)
    for (let v = 5; v <= 10; v += 0.05) {
      const x = mix(mix(tl.x, tr.x, u / 119), mix(bl.x, br.x, u / 119), v / 20),
        y = mix(mix(tl.y, tr.y, u / 119), mix(bl.y, br.y, u / 119), v / 20);
      const o = (Math.round(y) * png.width + Math.round(x)) * 4;
      png.data.fill(40, o, o + 3);
    }
  return PNG.sync.write(png);
}

test.beforeEach(({ context }) => oldSpools(context));

test('a missed patch is shown, another photo is recommended and settles it', async ({ page }) => {
  test.setTimeout(400_000);
  page.setDefaultTimeout(30_000);
  await page.goto('/');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const dlg = await openCalibrate(page);
  await dlg.getByRole('button', { name: 'Next', exact: true }).click();
  await searchCard(dlg, () =>
    dlg.getByLabel('Choose photo').setInputFiles({
      name: 'shadow.png',
      mimeType: 'image/png',
      buffer: shadowed(),
    }),
  );
  const misses = dlg.getByTestId('misses');
  await expect(misses.getByText(/patch 5/).first()).toBeVisible();
  await expect(misses.getByRole('img', { name: /Photo 1/ })).toBeVisible();
  await expect(
    dlg.getByRole('button', { name: 'Calibrate anyway' }),
  ).toBeEnabled();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    dlg.getByRole('button', { name: 'Take another photo' }).click(),
  ]);
  await searchCard(dlg, () => chooser.setFiles(join(FIX, 'synth_card.png')));
  await expect(dlg.getByTestId('misses-all')).toContainText(
    'Read in another photo',
  );
  // the earlier photo stays; once the filaments are checked nothing is recommended
  await expect(dlg.getByRole('button', { name: /Photo 1/ })).toBeVisible();
  await expect(dlg.getByText(/Checking filaments/)).toHaveCount(0, {
    timeout: 300_000,
  });
  await expect(
    dlg.getByRole('button', { name: 'Next', exact: true }),
  ).toBeEnabled();
  await expect(
    dlg.getByRole('button', { name: 'Take another photo' }),
  ).toHaveCount(0);
});

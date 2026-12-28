// The next card finder, switched on for one page (`?finder2`): it runs in its workers, finds the card, and a photo
// without one is refused in one sentence.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import { openCalibrate, oldSpools } from './helpers';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);

/** A picture with nothing in it. */
function flatPhoto() {
  const png = new PNG({ width: 800, height: 600 });
  png.data.fill(200);
  return PNG.sync.write(png);
}

test.beforeEach(({ context }) => oldSpools(context));

test('the next card finder finds the card, and says why when it does not', async ({ page }) => {
  test.setTimeout(400_000);
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?finder2');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const dlg = await openCalibrate(page);
  await dlg.getByRole('button', { name: 'Next', exact: true }).click();
  await dlg
    .getByLabel('Choose photo')
    .setInputFiles(join(FIX, 'synth_card.png'));
  await expect(dlg.getByTestId('card-found')).toBeVisible({ timeout: 180_000 });
  await dlg.getByLabel('Choose photo').setInputFiles({
    name: 'no-card.png',
    mimeType: 'image/png',
    buffer: flatPhoto(),
  });
  await expect(dlg.getByRole('alert')).toHaveText(
    'Card not found. Retake it with the whole card clear and evenly lit, or click its corners below.',
    { timeout: 180_000 },
  );
  await expect(dlg.getByText(/Click the top left outer corner/)).toBeVisible();
  expect(errors).toEqual([]);
});

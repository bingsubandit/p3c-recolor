// A textured or vertex-coloured model is converted in a worker: the page keeps running, says it is busy, and
// opening another model ends the conversion.
import { expect, test } from '@playwright/test';
import { sphereObj } from './helpers';

test('the page stays responsive while a model is converted, and another model cancels it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?calphotons=100');
  const file = page.locator('input[type="file"]:not([accept*="json"])').first();
  const sphere = {
    name: 'sphere.obj',
    mimeType: 'text/plain',
    buffer: sphereObj(),
  };
  await file.setInputFiles(sphere);
  await expect(page.getByText('Processing…').first()).toBeVisible();
  // a timer of the page fires while the conversion runs: it is not on the main thread
  await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
  await expect(page.getByText('Processing…').first()).toBeVisible();
  await expect(page.locator('.palette .row')).toHaveCount(8, {
    timeout: 90_000,
  });
  // again, and another model before it is done
  await page.getByText('Closest colour', { exact: true }).click();
  await expect(page.getByText('Processing…')).toBeVisible();
  await file.setInputFiles('tests/fixtures/files/painted_cube.3mf');
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(page.getByText('Processing…')).toHaveCount(0);
  expect(errors).toEqual([]);
});

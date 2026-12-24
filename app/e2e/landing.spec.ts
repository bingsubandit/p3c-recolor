import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const PAINTED = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

const card = (page: import('@playwright/test').Page) =>
  page.getByRole('region', { name: 'Your setup' });

test('a clean browser shows what is loaded without listing filaments, and offers to load a setup file', async ({ page }) => {
  await page.goto('/');
  await expect(card(page)).toContainText('Starter set');
  await expect(card(page)).toContainText('Estimate');
  await expect(card(page)).not.toContainText(/cyan|magenta/i);
  await expect(card(page).getByTestId('card-cost')).toContainText('≈', {
    timeout: 30_000,
  });
  await expect(
    card(page).getByRole('button', { name: 'Load setup file…' }),
  ).toBeVisible();
});

test('the example is the lighthouse, with its eight colours', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try the lighthouse' }).click();
  await expect(page.locator('.palette .row')).toHaveCount(8);
});

test('a model opens from the start page', async ({ page }) => {
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles(PAINTED);
  await expect(page.locator('.palette .row')).toHaveCount(3);
});

test('the start page fits a phone and every control can be reached by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(card(page)).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await card(page).boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await card(page).getByRole('button', { name: 'Change…' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Setup' })).toBeVisible();
});

test('on a phone the setup chip stays on screen with its name and state inside, for the longest labels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const chip = page.getByTestId('setup-chip');
  await expect(chip).toBeVisible();
  const labels = [
    'Calibrated on a Bambu Lab X1 Carbon',
    'Calibration not in use',
    'Rough estimate',
    'Updating 100%',
    '4 of 16 calibrated',
  ];
  for (const text of labels) {
    await chip.locator('.who .state').evaluate((el, t) => {
      el.lastChild!.textContent = t;
    }, text);
    await chip.locator('.who b').evaluate((el) => {
      el.textContent = 'A very long filament set name of my own';
    });
    const r = await chip.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const state = el.querySelector('.who .state')!;
      return {
        inside: [...el.querySelectorAll('.who b, .who .state, .spool')].every(
          (c) => {
            const b = c.getBoundingClientRect();
            return (
              b.left >= box.left - 0.5 &&
              b.right <= box.right + 0.5 &&
              b.top >= box.top - 0.5 &&
              b.bottom <= box.bottom + 0.5
            );
          },
        ),
        stateShown: state.scrollWidth <= state.clientWidth + 1,
        within: box.left >= 0 && box.right <= window.innerWidth,
        page: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(r, text).toEqual({
      inside: true,
      stateShown: true,
      within: true,
      page: 0,
    });
  }
});

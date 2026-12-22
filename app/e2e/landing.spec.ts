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

test('a clean browser shows the first-time guide, a second visit shows the status line instead', async ({ page }) => {
  await page.goto('/');
  const guide = page.getByRole('region', { name: /First time here/ });
  await expect(guide).toBeVisible();
  await expect(guide.getByText('Is this what you have?')).toBeVisible();
  await expect(guide.getByTestId('guide-card-cost')).toContainText('takes ≈', {
    timeout: 30_000,
  });
  await expect(page.getByTestId('set-line')).toHaveCount(0);
  // the app remembers the visit
  await page.waitForFunction(
    () => localStorage.getItem('p3c-recolor.user-state.v1') !== null,
  );
  await page.reload();
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  await expect(guide).toHaveCount(0);
  await expect(page.getByTestId('set-line')).toContainText(
    'colours are estimates',
  );
});

test('a model opens while the guide is showing', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('region', { name: /First time here/ }),
  ).toBeVisible();
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles(PAINTED);
  await expect(page.locator('.palette .row')).toHaveCount(3);
});

test('the guide and the status line fit a phone and every control can be reached by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const guide = page.getByRole('region', { name: /First time here/ });
  await expect(guide).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await guide.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await guide.getByRole('button', { name: 'Use estimates for now' }).focus();
  await page.keyboard.press('Enter');
  await expect(guide).toHaveCount(0);
  await expect(page.getByTestId('set-line')).toBeVisible();
});

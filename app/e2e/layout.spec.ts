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

test.describe('phone layout (390x844)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('viewer is about half the screen and Export stays reachable at the bottom', async ({ page }) => {
    await page.goto('/');
    await page.locator('.stage input[type=file]').setInputFiles(CUBE);
    await expect(page.locator('.palette .row')).toHaveCount(3);
    const viewer = await page.locator('.stage').boundingBox();
    expect(viewer!.width).toBeGreaterThan(380);
    expect(viewer!.height).toBeGreaterThan(844 * 0.45);
    expect(viewer!.height).toBeLessThan(844 * 0.6);
    const canvas = await page.locator('canvas').boundingBox();
    expect(canvas!.height).toBeGreaterThan(300);
    const exp = page.getByRole('button', { name: /^Export 3MF/ });
    await expect(exp).toBeInViewport({ ratio: 1 });
    // still reachable after scrolling to the end of the page
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(exp).toBeInViewport({ ratio: 1 });
    const b = await exp.boundingBox();
    expect(b!.y + b!.height).toBeLessThanOrEqual(844);
    expect(b!.height).toBeGreaterThanOrEqual(40);
    // no sideways scrolling
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test('tabs switch between the colors and the printer setup', async ({ page }) => {
    await page.goto('/');
    await page.locator('.stage input[type=file]').setInputFiles(CUBE);
    await expect(page.locator('.palette .row')).toHaveCount(3);
    await expect(page.locator('aside.left')).toBeHidden();
    await page.getByRole('tab', { name: 'Printer' }).click();
    await expect(page.locator('aside.right')).toBeHidden();
    await expect(page.getByLabel('Printer model')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Filaments' }),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Colors' }).click();
    await expect(page.locator('.palette .row').first()).toBeVisible();
  });
});

test('desktop keeps three columns: printer, viewer, colors', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const l = await page.locator('aside.left').boundingBox();
  const s = await page.locator('.stage').boundingBox();
  const r = await page.locator('aside.right').boundingBox();
  expect(l!.x + l!.width).toBeLessThanOrEqual(s!.x + 1);
  expect(s!.x + s!.width).toBeLessThanOrEqual(r!.x + 8);
  expect(s!.width).toBeGreaterThan(500);
  await expect(page.getByRole('tab', { name: 'Printer' })).toBeHidden();
});

test('phone: the trust popover stays inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('trust-chip').getByRole('button').click();
  const pop = await page
    .getByRole('dialog', { name: 'About the preview' })
    .boundingBox();
  expect(pop!.x).toBeGreaterThanOrEqual(0);
  expect(pop!.x + pop!.width).toBeLessThanOrEqual(390);
});

test('breakpoints: 1280 drops the toolbar labels, 1024 stacks the panels as tabs, 720 collapses the menu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const label = page.locator('.ui-toolbar .calibrate-btn .lbl');
  await expect(label).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'File' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Printer' })).toBeHidden();

  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(label).toBeHidden();
  // the icon button keeps its name for assistive tech and the pointer
  await expect(
    page.locator('.ui-toolbar').getByRole('button', { name: 'Calibrate' }),
  ).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Printer' })).toBeHidden();

  await page.setViewportSize({ width: 1000, height: 900 });
  await expect(page.getByRole('tab', { name: 'Printer' })).toBeVisible();

  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.getByRole('menuitem', { name: 'File' })).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'File' })).toBeVisible();
});

test('menu bar: File opens, arrow keys move, Escape closes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('menuitem', { name: 'File' }).click();
  await expect(page.getByRole('menu', { name: 'File' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Edit' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
});

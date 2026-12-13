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

  test('the palette is a bottom sheet over the viewer, Export stays reachable and nothing scrolls sideways', async ({ page }) => {
    await page.goto('/');
    await page.locator('.stage input[type=file]').setInputFiles(CUBE);
    await expect(page.locator('.palette .row')).toHaveCount(3);
    const stage = await page.locator('.stage').boundingBox();
    expect(stage!.width).toBeGreaterThan(380);
    const sheet = await page.locator('aside.left').boundingBox();
    expect(sheet!.width).toBeGreaterThan(380);
    // the sheet sits on the lower part of the viewer, the model stays visible above it
    expect(sheet!.y).toBeGreaterThan(stage!.y + stage!.height * 0.3);
    expect(sheet!.y + sheet!.height).toBeLessThanOrEqual(
      stage!.y + stage!.height + 1,
    );
    const canvas = await page.locator('canvas').boundingBox();
    expect(canvas!.height).toBeGreaterThan(300);
    const exp = page.getByRole('button', { name: /^Export 3MF/ });
    await expect(exp).toBeInViewport({ ratio: 1 });
    expect((await exp.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    // the handle folds the sheet down to its header and opens it again
    await page.getByRole('button', { name: 'Fold the palette down' }).click();
    await expect(page.locator('.palette .row').first()).toBeHidden();
    await page.getByRole('button', { name: 'Open the palette' }).click();
    await expect(page.locator('.palette .row').first()).toBeVisible();
  });

  test('selecting a colour opens a full-height inspector sheet; closing it returns to the palette', async ({ page }) => {
    await page.goto('/');
    await page.locator('.stage input[type=file]').setInputFiles(CUBE);
    await expect(page.locator('.palette .row')).toHaveCount(3);
    await expect(page.locator('aside.right')).toBeHidden();
    await page.locator('.palette .row .rowhead').first().click();
    const ins = page.locator('aside.right');
    await expect(ins).toBeVisible();
    const main = await page.locator('main').boundingBox();
    const b = await ins.boundingBox();
    expect(b!.width).toBeGreaterThan(380);
    expect(b!.height).toBeGreaterThan(main!.height - 2);
    await expect(ins.getByRole('heading', { name: 'Colour 1' })).toBeVisible();
    await ins.getByRole('button', { name: 'Close inspector' }).click();
    await expect(ins).toBeHidden();
    await expect(page.locator('.palette .row').first()).toBeVisible();
  });

  test('the Printer and filaments panel is a full-screen sheet', async ({ page }) => {
    await page.goto('/');
    // on a phone the printer chip is not in the toolbar: the menu (hamburger) has it
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('menuitem', { name: 'Printer' }).click();
    await page.getByRole('menuitem', { name: /Printer and filaments/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Printer and filaments' });
    await expect(dlg).toBeVisible();
    const b = await dlg.boundingBox();
    expect(b!.width).toBeGreaterThan(380);
    expect(b!.height).toBeGreaterThan(700);
    await expect(page.getByLabel('Printer model')).toBeVisible();
    await dlg
      .getByRole('button', { name: 'Hide printer and filaments' })
      .click();
    await expect(dlg).toBeHidden();
  });
});

test('under 1024 px the inspector is a drawer over the viewer that opens on selection', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const ins = page.locator('aside.right');
  await expect(ins).toBeHidden();
  await page.locator('.palette .row .rowhead').nth(1).click();
  await expect(ins).toBeVisible();
  const stage = await page.locator('.stage').boundingBox();
  const d = await ins.boundingBox();
  // over the viewer: it starts inside the stage and ends at the right edge of the window
  expect(d!.x).toBeGreaterThan(stage!.x + 200);
  expect(d!.x + d!.width).toBeGreaterThan(1000 - 2);
  expect(stage!.width).toBeGreaterThan(700);
  await page.getByRole('button', { name: 'Close inspector' }).click();
  await expect(ins).toBeHidden();
});

test('desktop keeps three columns: palette 312 px, viewer, inspector; no selection shows the print summary', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const l = await page.locator('aside.left').boundingBox();
  const s = await page.locator('.stage').boundingBox();
  const r = await page.locator('aside.right').boundingBox();
  expect(l!.width).toBeGreaterThanOrEqual(311);
  expect(l!.width).toBeLessThanOrEqual(313);
  expect(l!.x + l!.width).toBeLessThanOrEqual(s!.x + 1);
  expect(s!.x + s!.width).toBeLessThanOrEqual(r!.x + 8);
  expect(s!.width).toBeGreaterThan(500);
  expect(r!.width).toBeGreaterThanOrEqual(343);
  await expect(page.getByTestId('print-summary')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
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

test('breakpoints: 1280 drops the toolbar labels, 720 collapses the menu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const label = page.locator('.ui-toolbar .calibrate-btn .lbl');
  await expect(label).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'File' })).toBeVisible();

  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(label).toBeHidden();
  // the icon button keeps its name for assistive tech and the pointer
  await expect(
    page.locator('.ui-toolbar').getByRole('button', { name: 'Calibrate' }),
  ).toBeVisible();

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

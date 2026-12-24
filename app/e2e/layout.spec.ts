import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { openSetup, openSummary, loadCube, openPrinterRow } from './helpers';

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

  test('the Setup panel is a full-screen sheet', async ({ page }) => {
    await page.goto('/');
    const dlg = await openSetup(page);
    const b = await dlg.boundingBox();
    expect(b!.width).toBeGreaterThan(380);
    expect(b!.height).toBeGreaterThan(700);
    await openPrinterRow(page);
    await expect(page.getByLabel('Printer model')).toBeVisible();
    await dlg.getByRole('button', { name: 'Close setup' }).click();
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

test('desktop: palette 312 px and the viewer; a selected colour adds the inspector as a third column', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  // nothing selected: the stage has the room, the print summary is behind the facts line
  await expect(page.locator('aside.right')).toBeHidden();
  await openSummary(page);
  await page.keyboard.press('Escape');
  await page.locator('.palette .row .rowhead').nth(1).click();
  const l = await page.locator('aside.left').boundingBox();
  const s = await page.locator('.stage').boundingBox();
  const r = await page.locator('aside.right').boundingBox();
  expect(l!.width).toBeGreaterThanOrEqual(311);
  expect(l!.width).toBeLessThanOrEqual(313);
  expect(l!.x + l!.width).toBeLessThanOrEqual(s!.x + 1);
  expect(s!.x + s!.width).toBeLessThanOrEqual(r!.x + 8);
  expect(s!.width).toBeGreaterThan(500);
  expect(r!.width).toBeGreaterThanOrEqual(343);
  await expect(page.getByRole('tab')).toHaveCount(0);
});

test('phone: the Setup panel stays inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const box = (await (await openSetup(page)).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test('phone: open, undo, redo and Export sit in a bottom dock, at least 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadCube(page);
  for (const name of ['Open model', 'Undo', 'Redo', 'Export 3MF']) {
    const b = (await page
      .getByRole('button', { name, exact: true })
      .boundingBox())!;
    expect(b.y, name).toBeGreaterThan(844 - 80);
    expect(b.height, name).toBeGreaterThanOrEqual(44);
    expect(b.width, name).toBeGreaterThanOrEqual(44);
  }
  for (const id of ['setup-chip']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  // above the dock and the palette sheet the model stays visible
  await expect(page.locator('.stage canvas')).toBeInViewport();
});

test('the menu bar: opens from the keyboard, arrows move within and between menus, Escape returns focus', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const bar = page.getByRole('menubar');
  const file = bar.getByRole('menuitem', { name: 'File', exact: true });
  await file.focus();
  await page.keyboard.press('ArrowDown');
  const menu = page.getByRole('menu', { name: 'File' });
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Edit' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(
    bar.getByRole('menuitem', { name: 'Edit', exact: true }),
  ).toBeFocused();
});

// the palette header is one line whatever it holds: hiding a colour (which shows "show all") moves nothing
for (const [name, width, height] of [
  ['narrow desktop', 1024, 768],
  ['tablet', 768, 1024],
  ['phone', 390, 844],
] as const)
  test(`the palette header keeps its height and controls on a ${name} screen with larger text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?calphotons=100');
    await page.getByRole('button', { name: 'Try the lighthouse' }).click();
    await expect(page.locator('.palette .row').first()).toBeVisible();
    await page.addStyleTag({ content: ':root { font-size: 20px; }' });
    const head = page.locator('.palhead');
    const sort = page.getByRole('button', { name: 'Sort colours' });
    const before = [await head.boundingBox(), await sort.boundingBox()];
    const row = page.locator('.palette .row').first();
    await row.hover();
    const name1 = await row.locator('.rowname').boundingBox();
    await row.getByRole('button', { name: 'Hide colour' }).click();
    await expect(
      page.getByRole('button', { name: 'Show all hidden colours' }),
    ).toBeVisible();
    expect([await head.boundingBox(), await sort.boundingBox()]).toEqual(
      before,
    );
    expect(await row.locator('.rowname').boundingBox()).toEqual(name1);
    // nothing runs out of the header
    const right = (await head.boundingBox())!;
    for (const b of await head.locator('.palrow button:visible').all()) {
      const box = (await b.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(right.x + right.width);
    }
  });

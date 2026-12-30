// The phone layout: the sheet by drag with the model turned beside it, and no control lying on another.
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openSetup, setupReaches } from './helpers';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

async function open(page: Page) {
  await page.goto('/?calphotons=100');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
}

const handle = (page: Page) =>
  page.getByRole('button', { name: /^Panel height/ });

async function dragHandle(page: Page, by: number) {
  const b = (await handle(page).boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + by, { steps: 8 });
  await page.mouse.up();
}

/** Colour rows shown whole in the sheet. */
const wholeRows = (page: Page) =>
  page.evaluate(() => {
    const box = document
      .querySelector('.ui-sheet > aside.left')!
      .getBoundingClientRect();
    return [...document.querySelectorAll('.palette .row')].filter((row) => {
      const r = row.getBoundingClientRect();
      return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
    }).length;
  });

/** Wait for the sheet to rest: while it slides it passes the controls that are already at their new place. */
const sheetRests = (page: Page) =>
  expect
    .poll(() =>
      page.locator('.ui-sheet').evaluate((el) => el.getAnimations().length),
    )
    .toBe(0);

/** Controls in view that pass the window's edge or lie on one another; under a full sheet the stage does not count. */
const faults = async (page: Page) => {
  await sheetRests(page);
  return page.evaluate(() => {
    const full = document.querySelector('.ui-sheet[data-snap="full"]');
    const within = full
      ? '.topbar, .ui-sheet'
      : '.topbar, .ui-sheet, .stagehead, .stagesteps';
    // what a scrolled or clipped parent leaves of a control
    const seen = (el: Element) => {
      let { left, top, right, bottom } = el.getBoundingClientRect();
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
        const q = p.getBoundingClientRect();
        left = Math.max(left, q.left);
        top = Math.max(top, q.top);
        right = Math.min(right, q.right);
        bottom = Math.min(bottom, q.bottom);
      }
      return { left, top, right, bottom };
    };
    const shown = [...document.querySelectorAll('button, input, label')]
      .filter((el) => el.closest(within) && !el.closest('[hidden]'))
      .filter((el) => getComputedStyle(el).opacity !== '0')
      .filter((el) => getComputedStyle(el).visibility !== 'hidden')
      .map((el) => ({ el, r: seen(el) }))
      .filter(({ r }) => r.right - r.left > 2 && r.bottom - r.top > 2);
    const name = (el: Element) =>
      el.getAttribute('aria-label') || el.textContent || el.className;
    const out = shown
      .filter(({ r }) => r.left < -0.5 || r.right > window.innerWidth + 0.5)
      .map(({ el }) => `${name(el)} off the screen`);
    // a row's own parts lie on the row's button on purpose
    const row = (el: Element) => el.closest('.rowhead');
    for (const [i, a] of shown.entries())
      for (const b of shown.slice(i + 1))
        if (
          !a.el.contains(b.el) &&
          !b.el.contains(a.el) &&
          !(row(a.el) && row(a.el) === row(b.el)) &&
          Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 0.5 &&
          Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.5
        )
          out.push(`${name(a.el)} on ${name(b.el)}`);
    return out;
  });
};

for (const [size, rows] of [
  [{ width: 360, height: 640 }, 2],
  [{ width: 390, height: 844 }, 3],
] as const)
  test(`at half ${rows} colours show whole at ${size.width} wide`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    expect(await wholeRows(page)).toBeGreaterThanOrEqual(rows);
  });

test('setup and the export dialog are full pages with a title and a close', async ({ page }) => {
  const size = { width: 390, height: 664 };
  await page.setViewportSize(size);
  await open(page);
  await page.getByTestId('setup-chip').click();
  const setup = page.getByRole('dialog', { name: 'Setup' });
  await expect(setup.getByRole('heading', { name: 'Setup' })).toBeVisible();
  expect(await setup.boundingBox()).toEqual({ x: 0, y: 0, ...size });
  await setup.getByRole('button', { name: 'Close setup' }).click();
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export 3MF' });
  expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, ...size });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('a colour opens, the sheet is dragged and the model is turned beside it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const sheet = page.locator('.ui-sheet');
  const canvas = page.locator('.viewer canvas');
  await page.locator('.palette .row .rowhead').first().click();
  await expect(page.getByRole('heading', { name: 'Colour 1' })).toBeVisible();
  const half = (await canvas.boundingBox())!.height;
  await dragHandle(page, -350);
  await expect(sheet).toHaveAttribute('data-snap', 'full');
  await dragHandle(page, 600);
  await expect(sheet).toHaveAttribute('data-snap', 'peek');
  // the view takes what the sheet leaves
  await expect
    .poll(async () => (await canvas.boundingBox())!.height)
    .toBeGreaterThan(half + 150);
  const before = await canvas.screenshot();
  const b = (await canvas.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.5, {
    steps: 6,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await canvas.screenshot()).equals(before))
    .toBe(false);
  // a temporary page is dragged away from low: back to the palette
  await dragHandle(page, 140);
  await expect(page.locator('.palette .row').first()).toBeAttached();
  await expect(page.getByRole('heading', { name: 'Colour 1' })).toHaveCount(0);
});

/** The Window example without a transparent spool: the bar carries a warning chip. */
async function openWindow(page: Page) {
  await page.goto('/?calphotons=100');
  await page.getByRole('button', { name: 'Window' }).click();
  await expect(page.locator('.topbar .warnchip')).toBeVisible();
}

/** The set chip's state is whole, inside the chip, and the chip ends before Export. */
async function chipIsClear(page: Page, width: number) {
  const boxes = await page.evaluate(() => {
    const box = (s: string) =>
      document.querySelector(s)!.getBoundingClientRect().toJSON() as DOMRect;
    const state = document.querySelector('.setupchip .state')!;
    return {
      state: box('.setupchip .state'),
      chip: box('.setupchip'),
      export: box('.topbar .export'),
      cut: state.scrollWidth - state.clientWidth,
    };
  });
  expect(boxes.state.right).toBeLessThanOrEqual(boxes.chip.right);
  expect(boxes.chip.right).toBeLessThanOrEqual(boxes.export.left);
  expect(boxes.cut).toBe(0);
  expect(boxes.export.right).toBeLessThanOrEqual(width);
}

for (const width of [320, 360, 390, 430]) {
  test(`at ${width} px with a warning the set chip keeps its words clear of Export`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await openWindow(page);
    await chipIsClear(page, width);
  });

  test(`at ${width} px six spools leave the set chip its words`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await openWindow(page);
    await openSetup(page);
    await page.getByRole('button', { name: 'Add filament' }).click();
    const picker = page.getByRole('dialog', { name: /^Filament for slot/ });
    await picker.getByRole('searchbox').fill('SUNLU PLA Transparent');
    await picker
      .getByRole('button', { name: 'SUNLU PLA Transparent', exact: true })
      .click();
    await page.getByRole('button', { name: 'Close setup' }).click();
    await setupReaches(page, 'estimate');
    await expect(page.locator('.topbar .warnchip')).toHaveCount(0);
    await chipIsClear(page, width);
  });
}

test("a scrolled colour page keeps its eye and lock beside 'Back'", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWindow(page);
  await page.locator('.palette .row .rowhead').first().click();
  const back = page.getByRole('button', { name: 'Back to palette' });
  const lock = page.getByRole('button', { name: 'Keep this mix' });
  await page
    .getByRole('slider', { name: 'Transparency' })
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.locator('.inspector .alts').evaluate((el) => el.scrollIntoView());
  const b = (await back.boundingBox())!;
  const l = (await lock.boundingBox())!;
  expect(Math.abs(l.y + l.height / 2 - (b.y + b.height / 2))).toBeLessThan(4);
  await lock.click();
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
});

for (const [name, size] of [
  ['small', { width: 360, height: 640 }],
  ['usual', { width: 390, height: 664 }],
  ['tall', { width: 430, height: 932 }],
] as const)
  test(`no control lies on another: a ${name} phone`, async ({ page }) => {
    await page.setViewportSize(size);
    await open(page);
    expect(await faults(page), 'half').toEqual([]);
    for (const [key, state] of [
      ['End', 'low'],
      ['Home', 'full'],
    ]) {
      await handle(page).press(key);
      expect(await faults(page), state).toEqual([]);
    }
    await handle(page).press('ArrowDown');
    await page.locator('.palette .row .rowhead').first().click();
    expect(await faults(page), 'colour').toEqual([]);
    await page.getByRole('button', { name: 'Back to palette' }).click();
    for (const [button, title] of [
      [/^Print summary/, 'Print summary'],
      ['Palette settings', 'Palette settings'],
    ] as const) {
      await page.getByRole('button', { name: button }).click();
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
      expect(await faults(page), title).toEqual([]);
      await page.getByRole('button', { name: 'Back to palette' }).click();
    }
  });

test.describe('held sideways', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });

  test('the panel is a column beside the model and no control lies on another', async ({ page }) => {
    await open(page);
    await expect(handle(page)).toHaveCount(0);
    const sheet = (await page.locator('.ui-sheet').boundingBox())!;
    const stage = (await page.locator('.stage').boundingBox())!;
    expect(sheet.x + sheet.width).toBeLessThanOrEqual(stage.x + 1);
    expect(stage.width).toBeGreaterThan(450);
    expect(await faults(page), 'palette').toEqual([]);
    await page.locator('.palette .row .rowhead').first().click();
    expect(await faults(page), 'colour').toEqual([]);
  });
});

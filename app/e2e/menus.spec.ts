import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { newSet, openSetup } from './helpers';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);
const SHOTS = process.env.SHOTS;

/** Every control of an open panel is inside the window and on top at its centre: nothing cuts it off or covers it. */
async function allReachable(panel: Locator) {
  await expect(panel).toBeVisible();
  const items = panel.locator('button, input, [role^="menuitem"]');
  const n = await items.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    const item = items.nth(i);
    await item.scrollIntoViewIfNeeded();
    const hit = await item.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const at = document.elementFromPoint(
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
      return (
        r.left >= 0 &&
        r.top >= 0 &&
        r.right <= innerWidth &&
        r.bottom <= innerHeight &&
        !!at &&
        (el.contains(at) || !!at.closest('label')?.contains(el))
      );
    });
    expect(hit, `${await item.textContent()} can be reached`).toBe(true);
  }
}

const look = (item: Locator) =>
  item.evaluate((el) => {
    const s = getComputedStyle(el);
    return `${s.backgroundColor} ${s.filter}`;
  });

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

for (const [size, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['short', { width: 1100, height: 520 }],
  ['phone', { width: 390, height: 780 }],
] as const) {
  test(`menus and popovers are whole and reachable (${size})`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.locator('.stage input[type=file]').setInputFiles(CUBE);
    await expect(page.locator('.palette .row')).toHaveCount(3);
    const phone = size === 'phone';

    // the app's menus
    const tops = phone ? ['Menu'] : ['File', 'Edit', 'View', 'Help'];
    for (const name of tops) {
      const top = phone
        ? page.getByRole('button', { name, exact: true })
        : page.getByRole('menuitem', { name, exact: true });
      if (!(await top.count())) continue;
      await top.click();
      await allReachable(page.getByRole('menu', { name }));
      await page.keyboard.press('Escape');
    }

    // the palette's settings
    if (!phone) {
      await page.getByRole('button', { name: 'Palette settings' }).click();
      await allReachable(
        page.getByRole('dialog', { name: 'Palette settings' }),
      );
      await page.keyboard.press('Escape');
    }

    // Setup: the loaded set's menu and the other sets' menus, the last one above the panel's footer
    await openSetup(page);
    await newSet(page, 'CMY');
    await newSet(page, 'CMY');
    await openSetup(page);
    await page.getByRole('button', { name: 'Manage set' }).click();
    const manage = page.getByRole('menu', { name: 'Manage set' });
    await allReachable(manage);
    const rename = manage.getByRole('menuitem', { name: 'Rename' });
    const del = manage.getByRole('menuitem', { name: 'Delete set' });
    await page.mouse.move(0, 0);
    for (const item of [rename, del]) {
      const rest = await look(item);
      await item.hover();
      expect(await look(item)).not.toBe(rest);
      expect(await look(item)).toContain('none');
    }
    await shot(page, `menu-manage-${size}`);
    await page.keyboard.press('Escape');
    await openSetup(page);
    const edits = page
      .locator('.setrow')
      .getByRole('button', { name: /^Edit / });
    for (let i = 0; i < (await edits.count()); i++) {
      await edits.nth(i).scrollIntoViewIfNeeded();
      await edits.nth(i).click();
      const menu = page.getByRole('menu', { name: /^Edit / });
      await allReachable(menu);
      if (i === (await edits.count()) - 1) await shot(page, `menu-set-${size}`);
      await page.keyboard.press('Escape');
      await openSetup(page);
    }
    await shot(page, `sets-${size}`);
    await page.keyboard.press('Escape');

    // the warning chip's list (a set without white)
    const chip = page.locator('.warnchip > button');
    if (await chip.count()) {
      await chip.click();
      await allReachable(page.locator('.warnchip .popmenu'));
      await shot(page, `warnings-${size}`);
    }
    await ctx.close();
  });
}

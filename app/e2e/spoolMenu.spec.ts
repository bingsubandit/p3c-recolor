import { expect, test, type Page } from '@playwright/test';
import {
  importOwnerCalibration,
  loadCube,
  oldSpools,
  openSetup,
  setupReaches,
  setupState,
} from './helpers';

// The calibration menu of a spool, on stored synthetic calibrations: two sets that share a filament, one filament
// with an earlier calibration.

const SHOTS = process.env.SPOOL_SHOTS;
const TERMS = {
  rback: 0.5705569661914365,
  ri: 0.5705569661914365,
  layer: 0.2,
  depth: 1.2000000000000002,
};
const HEX: Record<string, string> = { Cyan: '#0086d6', Magenta: '#ec008c' };
const key = (name: string) => `||${name.toLowerCase()}|pla`;

async function stored(page: Page) {
  const record = (id: string, day: number, names: string[], alb: number) => ({
    id,
    fittedAt: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
    printerModel: 'bambu-p3c',
    family: 'v1',
    shared: TERMS,
    source: 'calibration',
    filaments: names.map((n) => ({
      key: key(n),
      mut: [1, 1, 1],
      alb: [alb, alb, alb],
    })),
  });
  const set = (id: string, names: string[]) => ({
    id,
    name: id,
    filaments: names.map((name, i) => ({ slot: i + 1, name, hex: HEX[name] })),
  });
  await page.addInitScript(
    (items) => {
      if (localStorage.getItem('p3c-recolor.setup.v1')) return;
      for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
    },
    {
      'p3c-recolor.setup.v1': JSON.stringify({
        printers: [],
        sets: [set('Both', ['Cyan', 'Magenta']), set('Alone', ['Cyan'])],
        printerId: 'bambu-p3c',
        setId: 'Both',
        v: 2,
      }),
      'p3c-recolor.calibrations.v1': JSON.stringify({
        version: 1,
        records: [
          record('new', 10, ['Cyan', 'Magenta'], 0.7),
          record('old', 5, ['Cyan'], 0.4),
        ],
        retired: [],
        aliases: {},
        tables: [],
      }),
    },
  );
}

const spool = (page: Page, slot: number) =>
  page.getByRole('button', { name: new RegExp(`^Slot ${slot}:`) });
const menuButton = (page: Page) =>
  page.getByRole('button', { name: 'Calibration of Cyan' });
const item = (page: Page, name: string | RegExp) =>
  page.getByRole('menuitem', { name });
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function open(page: Page) {
  await stored(page);
  await loadCube(page);
  await setupReaches(page, 'calibrated');
  await openSetup(page);
}

for (const [device, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`forget one spool, undo, reload, use an earlier one (${device})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);
    await spool(page, 1).click();
    await menuButton(page).click();
    await expect(page.getByRole('menu')).toContainText('In use: 10 Dec');
    await expect(item(page, /^Use 5 Dec/)).toBeInViewport({ ratio: 1 });
    await expect(item(page, 'Forget calibration')).toBeInViewport({ ratio: 1 });
    await shot(page, `menu-${device}`);
    await item(page, 'Forget calibration').click();
    await expect(spool(page, 1)).toHaveAccessibleName(/, estimate\./);
    await expect(spool(page, 2)).toHaveAccessibleName(/, calibrated\./);
    await expect(
      page.getByText('Cyan is an estimate again in every set.'),
    ).toBeVisible();
    await shot(page, `forgotten-${device}`);
    await page
      .locator('.message')
      .getByRole('button', { name: 'Undo' })
      .click();
    await expect(spool(page, 1)).toHaveAccessibleName(/, calibrated\./);
    await setupReaches(page, 'calibrated');

    await spool(page, 1).click();
    await menuButton(page).click();
    await item(page, 'Forget calibration').click();
    await setupReaches(page, 'partial');
    await page.reload();
    await setupReaches(page, 'partial');
    await openSetup(page);
    await spool(page, 1).click();
    await menuButton(page).click();
    await expect(page.getByRole('menu')).toContainText('None in use');
    await expect(item(page, 'Forget calibration')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await item(page, /^Use 5 Dec/).click();
    await expect(spool(page, 1)).toHaveAccessibleName(/, calibrated\./);
    await expect(setupState(page)).toHaveText('Calibrated');
  });
}

test('the menu and the same-spool question work by keyboard', async ({ page }) => {
  await open(page);
  await spool(page, 1).focus();
  await page.keyboard.press('Enter');
  await menuButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(item(page, /^Use 5 Dec/)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menuButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Save calibration')).toBeFocused();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  expect((await download).suggestedFilename()).toBe(
    'p3c_recolor_Cyan_calibration.json',
  );

  await page.getByRole('button', { name: 'Edit details' }).press('Enter');
  await page.getByRole('textbox', { name: 'Filament name' }).fill('Sky');
  await page.keyboard.press('Enter');
  const same = page.getByRole('dialog', { name: 'Same spool?' });
  await expect(same).toBeVisible();
  await shot(page, 'same-spool');
  await same.getByRole('button', { name: 'Keep calibration' }).press('Enter');
  await expect(spool(page, 1)).toHaveAccessibleName(
    /^Slot 1: Sky, calibrated\./,
  );
});

test('the old built-in set keeps its other four calibrations', async ({ page }) => {
  await oldSpools(page);
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  await openSetup(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  await spool(page, 1).click();
  await menuButton(page).click();
  await item(page, 'Forget calibration').click();
  await setupReaches(page, 'partial');
  await expect(spool(page, 1)).toHaveAccessibleName(/, estimate\./);
  for (const n of [2, 3, 4, 5])
    await expect(spool(page, n)).toHaveAccessibleName(/, calibrated\./);
  await page.locator('.message').getByRole('button', { name: 'Undo' }).click();
  await setupReaches(page, 'calibrated');
});

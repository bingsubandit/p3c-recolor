import { expect, test, type Page } from '@playwright/test';
import {
  importOwnerCalibration,
  loadCube,
  newSet,
  openSetup,
  setRow,
  oldSpools,
  setOption,
} from './helpers';

test.beforeEach(({ context }) => oldSpools(context));

// every set but the loaded one is a row
const savedRows = (page: Page) => page.locator('.setrow');
/** Close the Setup panel, so that the keyboard reaches the app. */
const closePanels = async (page: Page) => {
  const panel = page.getByRole('dialog', { name: 'Setup' });
  while (await panel.isVisible()) await page.keyboard.press('Escape');
};

test('two tabs: neither overwrites the other’s sets or calibration, and undo stays in its tab', async ({ context, page: a }) => {
  const b = await context.newPage();
  await loadCube(a);
  await b.goto('/?calphotons=100');

  // A calibrates; B, opened before that, then changes a filament
  await importOwnerCalibration(a);
  await openSetup(b);
  await setOption(b, 'Duplicate');
  await b.getByRole('button', { name: /^Slot 1:/ }).click();
  await b.getByRole('button', { name: 'Custom filament…' }).click();
  await b.getByLabel('Filament name').fill('Tab B blue');
  await b
    .getByRole('dialog', { name: /^Filament for slot/ })
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(
    b.getByRole('button', { name: /^Slot 1: Tab B blue/ }),
  ).toBeVisible();

  // A adds a set of its own; B's menu shows it without a reload and B keeps its own active set
  await openSetup(a);
  await newSet(a, 'CMY');
  await expect(a.getByTestId('set-name')).toHaveText('CMY');
  await expect(savedRows(b)).toHaveCount(2);
  await expect(
    b.getByRole('button', { name: /^Slot 1: Tab B blue/ }),
  ).toBeVisible();

  // B's undo takes back B's set only
  await closePanels(b);
  // B's two steps: the copy and its edit
  await b.keyboard.press('Control+z');
  await b.keyboard.press('Control+z');
  await openSetup(b);
  await expect(savedRows(b)).toHaveCount(1);
  await openSetup(a);
  await expect(savedRows(a)).toHaveCount(1);
  await closePanels(b);
  await b.keyboard.press('Control+Shift+z');
  await b.keyboard.press('Control+Shift+z');
  await openSetup(b);
  await expect(savedRows(b)).toHaveCount(2);

  await a.reload();
  await openSetup(a);
  await expect(savedRows(a)).toHaveCount(2);
  await setRow(a, 'CMYKW').click();
  await expect(a.getByTestId('setup-status')).toContainText('Calibrated');
});

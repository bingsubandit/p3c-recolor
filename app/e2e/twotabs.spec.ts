import { expect, test, type Page } from '@playwright/test';
import { importOwnerCalibration, loadCube, openPrinter } from './helpers';

// the built-in set is a row too
const savedRows = (page: Page) => page.locator('.setmenu .savedset');
const openSets = async (page: Page) => {
  await openPrinter(page);
  await page.getByRole('button', { name: 'Sets…' }).click();
};
/** Close the sets menu and the printer panel, so that the keyboard reaches the app. */
const closePanels = async (page: Page) => {
  const panel = page.getByRole('dialog', { name: 'Printer and filaments' });
  while (await panel.isVisible()) await page.keyboard.press('Escape');
};

test('two tabs: neither overwrites the other’s sets or calibration, and undo stays in its tab', async ({ context, page: a }) => {
  const b = await context.newPage();
  await loadCube(a);
  await b.goto('/?calphotons=100');

  // A calibrates; B, opened before that, then changes a filament
  await importOwnerCalibration(a);
  await openPrinter(b);
  await b.getByRole('button', { name: /^Slot 1:/ }).click();
  await b.getByRole('button', { name: 'Custom filament…' }).click();
  await b.getByLabel('Filament name').fill('Tab B blue');
  await b.getByRole('button', { name: 'Use this filament' }).click();
  await expect(
    b.getByRole('button', { name: /^Slot 1: Tab B blue/ }),
  ).toBeVisible();

  // A adds a set of its own; B's menu shows it without a reload and B keeps its own active set
  await openSets(a);
  await a.getByRole('menuitem', { name: /^CMY \(3\)/ }).click();
  await expect(a.getByTestId('set-name')).toContainText('Your set');
  await b.getByRole('button', { name: 'Sets…' }).click();
  await expect(savedRows(b)).toHaveCount(3);
  await expect(
    b.getByRole('button', { name: /^Slot 1: Tab B blue/ }),
  ).toBeVisible();

  // B's undo takes back B's set only
  await closePanels(b);
  await b.keyboard.press('Control+z');
  await openSets(b);
  await expect(savedRows(b)).toHaveCount(2);
  await openSets(a);
  await expect(savedRows(a)).toHaveCount(2);
  await closePanels(b);
  await b.keyboard.press('Control+Shift+z');
  await openSets(b);
  await expect(savedRows(b)).toHaveCount(3);

  await a.reload();
  await openSets(a);
  await expect(savedRows(a)).toHaveCount(3);
  await a.getByRole('menuitem', { name: /^CMYKW starter set/ }).click();
  await expect(a.getByTestId('set-cal-count')).toHaveText('5 of 5 calibrated');
});

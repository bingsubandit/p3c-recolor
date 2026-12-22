import { expect, test, type Page } from '@playwright/test';
import { importOwnerCalibration, openPrinter } from './helpers';

const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });
const calKey = 'p3c-recolor.calibration.v1';
/** What the built-in set's stored table and fits are, as one string. */
const stored = (page: Page) =>
  page.evaluate((k) => localStorage.getItem(k), calKey);
const savedRows = (page: Page) => page.locator('.setmenu .savedset');

async function setFilament(page: Page, slot: number, name: string) {
  await page
    .getByRole('button', { name: new RegExp(`^Slot ${slot}:`) })
    .click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill(name);
  await page.getByRole('button', { name: 'Use this filament' }).click();
  await expect(
    page.getByRole('button', { name: new RegExp(`^Slot ${slot}: ${name}`) }),
  ).toBeVisible();
}

test('switch to another set and back: fully calibrated again, same stored table, one undo step per action', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  await openPrinter(page);
  const count = page.getByTestId('set-cal-count');
  await expect(count).toHaveText('5 of 5 calibrated');
  const before = await stored(page);
  expect(before).toBeTruthy();

  await page.getByRole('button', { name: 'Sets…' }).click();
  await expect(page.getByTestId('set-status-cmykw')).toContainText(
    /^calibrated \d{4}-\d{2}-\d{2}$/,
  );
  await page.getByRole('menuitem', { name: /^CMY \(3\)/ }).click();
  await expect(page.getByTestId('set-name')).toContainText('Your set');
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Copy filament set/,
  );

  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('menuitem', { name: /^CMYKW starter set/ }).click();
  await expect(page.getByTestId('set-name')).toContainText('Starter set');
  await expect(count).toHaveText('5 of 5 calibrated');
  expect(await stored(page)).toBe(before);
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Change filament set/,
  );

  // each of the two actions is one step: two undos reach the state before the first
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('set-name')).toContainText('Your set');
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Copy filament set/,
  );
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('set-name')).toContainText('Starter set');
  await expect(count).toHaveText('5 of 5 calibrated');
  expect(await stored(page)).toBe(before);
});

test('editing twice leaves one custom set', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  await openPrinter(page);
  await setFilament(page, 5, 'Frosty');
  await setFilament(page, 4, 'Jet');
  await page.getByRole('button', { name: 'Sets…' }).click();
  await expect(savedRows(page)).toHaveCount(2);
  await expect(page.getByTestId('set-status-cmykw')).toContainText(
    /^calibrated/,
  );
  // the second edit changed the first custom set
  await expect(page.getByTestId('set-name')).toContainText('Your set');
});

test('rename and delete in the Sets menu; deleting keeps the calibrations', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  await openPrinter(page);
  await setFilament(page, 5, 'Frosty');
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('button', { name: /^Rename set/ }).click();
  await page.getByLabel(/^New name of/).fill('Winter');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByTestId('set-name')).toContainText('Winter');
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Rename filament set/,
  );
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('button', { name: /^Delete set/ }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'keep their calibrations' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(page.getByTestId('set-name')).toContainText('Starter set');
  await expect(page.getByTestId('set-cal-count')).toHaveText(
    '5 of 5 calibrated',
  );
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Delete filament set/,
  );
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('set-name')).toContainText('Winter');
});

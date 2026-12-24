import { expect, test, type Page } from '@playwright/test';
import {
  importOwnerCalibration,
  newSet,
  openSetup,
  setOption,
  setRow,
} from './helpers';

const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });
const calKey = 'p3c-recolor.calibration.v1';
/** What the built-in set's stored table and fits are, as one string. */
const stored = (page: Page) =>
  page.evaluate((k) => localStorage.getItem(k), calKey);
// the sets that are not loaded
const otherRows = (page: Page) => page.locator('.setrow');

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
  await openSetup(page);
  const state = page.getByTestId('setup-status');
  await expect(state).toContainText('Calibrated');
  const before = await stored(page);
  expect(before).toBeTruthy();

  await newSet(page, 'CMY');
  await expect(page.getByTestId('set-name')).toHaveText('CMY');
  await expect(page.getByTestId('set-status-cmykw')).toContainText(
    /^calibrated \d{4}-\d{2}-\d{2}$/,
  );
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Copy filament set/,
  );

  await setRow(page, 'Starter set').click();
  await expect(page.getByTestId('set-name')).toHaveText('Starter set');
  await expect(state).toContainText('Calibrated');
  expect(await stored(page)).toBe(before);
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Change filament set/,
  );

  // each of the two actions is one step: two undos reach the state before the first
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('set-name')).toHaveText('CMY');
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Copy filament set/,
  );
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('set-name')).toHaveText('Starter set');
  await expect(state).toContainText('Calibrated');
  expect(await stored(page)).toBe(before);
});

test('editing twice leaves one custom set', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  await openSetup(page);
  await setFilament(page, 5, 'Frosty');
  await setFilament(page, 4, 'Jet');
  // the second edit changed the first custom set: beside it there is the starter set only
  await expect(otherRows(page)).toHaveCount(1);
  await expect(page.getByTestId('set-status-cmykw')).toContainText(
    /^calibrated/,
  );
  await expect(page.getByTestId('set-name')).not.toHaveText('Starter set');
});

test('rename and delete a set; deleting keeps the calibrations', async ({ page }) => {
  await page.goto('/?calphotons=100');
  await importOwnerCalibration(page);
  await openSetup(page);
  await setFilament(page, 5, 'Frosty');
  await setOption(page, 'Rename');
  await page.getByLabel(/^New name of/).fill('Winter');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByTestId('set-name')).toHaveText('Winter');
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Rename filament set/,
  );
  await setOption(page, 'Delete set');
  await expect(
    page.getByRole('alert').filter({ hasText: 'stay calibrated' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByTestId('set-name')).toHaveText('Starter set');
  await expect(page.getByTestId('setup-status')).toContainText('Calibrated');
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo Delete filament set/,
  );
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('set-name')).toHaveText('Winter');
});

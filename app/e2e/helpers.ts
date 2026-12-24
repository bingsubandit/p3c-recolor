import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

/** The historical owner fit as an explicit calibration file (project/calibrations/): the e2e way to a calibrated set. */
export const OWNER_CALIBRATION = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'project',
  'calibrations',
  'owner-p3c-2026-12-10.json',
);

/** The top bar's setup chip: what is loaded. Its words say how far it can be trusted. */
export const setupState = (page: Page) => page.getByTestId('setup-state');

/** Open Setup from the chip (printer, filament set with its calibration state, setup file). */
export async function openSetup(page: Page) {
  const dlg = page.getByRole('dialog', { name: 'Setup' });
  if (!(await dlg.isVisible())) await page.getByTestId('setup-chip').click();
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Start a set of your own from a starting point (the Setup panel must be open). */
export async function newSet(page: Page, name: string) {
  await page.getByRole('button', { name: 'New set' }).click();
  await page
    .getByRole('list', { name: 'Start from' })
    .getByRole('button', { name, exact: true })
    .click();
}

/** The row that loads another set (the Setup panel must be open). */
export const setRow = (page: Page, name: string) =>
  page.locator('.setrow button.use').filter({
    has: page.getByText(name, { exact: true }),
  });

/** Pick an item of the loaded set's menu (the Setup panel must be open). */
export async function setOption(page: Page, item: string) {
  await page.getByRole('button', { name: 'Manage set' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Unfold the printer row of the open Setup panel. */
export async function openPrinterRow(page: Page) {
  const row = page.getByRole('button', { name: /^Printer:/ });
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
}

/** The spools of the loaded set in the open Setup panel. */
export const spools = (page: Page) => page.getByTestId('spool');

/** Remove the spool of a slot in its picker. */
export async function removeSpool(page: Page, slot: number) {
  await page
    .getByRole('button', { name: new RegExp(`^Slot ${slot}:`) })
    .click();
  await page.getByRole('button', { name: 'Remove this slot' }).click();
}

/** The full trust sentence, under the state in Setup. */
export async function expectTrust(page: Page, text: string) {
  const setup = await openSetup(page);
  const state = setup.getByTestId('setup-status');
  if ((await state.getAttribute('aria-expanded')) !== 'true')
    await state.click();
  await expect(setup.getByTestId('trust-detail')).toContainText(text);
  await setup.getByRole('button', { name: 'Close setup' }).click();
}

/** Open the calibration dialog from Setup. */
export async function openCalibrate(page: Page) {
  const setup = await openSetup(page);
  await setup.getByTestId('setup-calibrate').click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Pick an item of a menu of the menu bar; a phone has all of them behind one Menu button. */
export async function pickMenu(
  page: Page,
  menu: 'File' | 'Edit' | 'View' | 'Calibrate' | 'Help',
  item: string | RegExp,
) {
  const phone = page.getByRole('button', { name: 'Menu', exact: true });
  if (await phone.isVisible()) await phone.click();
  else
    await page
      .getByRole('menubar')
      .getByRole('menuitem', { name: menu, exact: true })
      .click();
  await page
    .getByRole('menu', { name: (await phone.isVisible()) ? 'Menu' : menu })
    .getByRole('menuitem', { name: item })
    .click();
}

/** Open the orientation tools on the stage. */
export async function openOrientation(page: Page) {
  const panel = page.getByRole('group', { name: 'Print orientation' });
  if (!(await panel.isVisible()))
    await page
      .getByRole('button', { name: 'Orientation', exact: true })
      .click();
  await expect(panel).toBeVisible();
}

/** Open the print summary from the facts line on the stage. */
export async function openSummary(page: Page) {
  await page.getByRole('button', { name: /^Print summary: about/ }).click();
  await expect(page.getByTestId('print-summary')).toBeVisible();
}

/** Pick a lighting preset on the stage, then close the light panel. */
export async function pickLight(page: Page, label: string) {
  await page.getByRole('button', { name: /^Lighting:/ }).click();
  const panel = page.getByRole('group', { name: 'Lighting' });
  await panel.getByText(label, { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

/** Import the owner calibration file through the calibration dialog's import (the public path), then close the dialog. */
export async function importOwnerCalibration(page: Page) {
  const dlg = await openCalibrate(page);
  await dlg
    .locator('input[type=file][accept=".json,application/json"]')
    .setInputFiles(OWNER_CALIBRATION);
  await expect(dlg.getByRole('status')).toContainText(
    'Calibration imported and applied.',
  );
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(dlg).toBeHidden();
}

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);
const CHECK = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'tools',
  'check_3mf.py',
);

/** Open the app (low photon count for speed) and load the self-made painted cube. */
export async function loadCube(page: Page, url = '/?calphotons=100') {
  await page.goto(url);
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
}

/** Export through the public dialog; returns the checker output and the downloaded file's path. */
export async function exportOk(page: Page) {
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(
    dlg.getByRole('button', { name: /^Next: settings/ }),
  ).toBeEnabled({ timeout: 120_000 });
  await dlg.getByRole('button', { name: /^Next: settings/ }).click();
  await dlg.getByRole('button', { name: /^Next: download/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: /^Download / }).click(),
  ]);
  const path = (await download.path())!;
  const out = execFileSync('python3', [CHECK, path], { encoding: 'utf8' });
  expect(out).toContain('OK');
  await expect(dlg).toBeHidden();
  return { out, path };
}

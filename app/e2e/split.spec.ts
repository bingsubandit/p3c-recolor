// Split: the objects of one file as objects of their own (project/tracker.md U.19).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';
import { MULTI, multi3mf } from '../tests/helpers/multi3mf';
import { exportOk, pickMenu, turnByKeys } from './helpers';

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);

const list = (page: Page) => page.getByRole('list', { name: 'Objects' });
const objects = (page: Page) => list(page).getByRole('listitem');
const rows = (page: Page) => page.locator('.palette .row');
const split = (page: Page) => page.getByRole('button', { name: 'Split' });
const title = (page: Page) => page.getByTestId('model-name');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });
const redo = (page: Page) => page.getByRole('button', { name: 'Redo' });

/** How far what Fit view frames reaches under the tool rail and under the facts bar, px. */
/** How far the framed box passes under the tools at the top and past the foot of the view (where the sheet is). */
const underTools = async (page: Page) => {
  const view = page.locator('.viewer');
  const framed = await view.getAttribute('data-framed');
  if (!framed) return null;
  const [, top, , bottom] = JSON.parse(framed) as number[];
  const at = (await view.boundingBox())!;
  const head = (await page.locator('.stagehead').boundingBox())!;
  return [
    Math.max(0, head.y + head.height - at.y - top),
    Math.max(0, bottom - at.height),
  ];
};

const file = async (name: string, fixture: string) => ({
  name,
  mimeType: 'model/3mf',
  buffer: Buffer.from(await multi3mf(MULTI[fixture])),
});

async function open(page: Page, name: string, fixture: string) {
  await page.goto('/?calphotons=100');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(await file(name, fixture));
  await expect(split(page)).toBeVisible();
}

const objectNames = async (path: string) => {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const ms = await zip.file('Metadata/model_settings.config')!.async('string');
  return [
    ...ms.matchAll(/<object id="\d+">\s*<metadata key="name" value="([^"]*)"/g),
  ].map((m) => m[1]);
};

test('split, turn one, export, undo, redo, reload, remove', async ({ page }) => {
  await open(page, 'vase.3mf', 'painted');
  await expect(objects(page)).toHaveText(['vaseSplit']);
  const colours = await rows(page).count();
  await split(page).click();
  await expect(objects(page)).toHaveText(['Body', 'Lid']);
  await expect(rows(page)).toHaveCount(colours);
  await expect(title(page)).toHaveText('vase');
  await expect(split(page)).toHaveCount(0);

  await objects(page).filter({ hasText: 'Lid' }).click();
  await turnByKeys(page, 'X', 'ArrowUp');
  const { path } = await exportOk(page);
  expect(await objectNames(path)).toEqual(['Body', 'Lid']);

  await undo(page).click();
  await expect(undo(page)).toHaveAttribute('data-step', 'Split model');
  await undo(page).click();
  await expect(objects(page)).toHaveText(['vaseSplit']);
  await redo(page).click();
  await expect(objects(page)).toHaveText(['Body', 'Lid']);

  await page.reload();
  await expect(objects(page)).toHaveText(['Body', 'Lid']);
  await expect(title(page)).toHaveText('vase');
  await expect(rows(page)).toHaveCount(colours);

  // one object left of the split: it is placed like several, and comes back so
  await objects(page).filter({ hasText: 'Lid' }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(list(page)).toHaveCount(0);
  await expect(title(page)).toHaveText('vase');
  await expect(page.locator('.viewer')).toHaveAttribute('data-plates', '1');
  await page.reload();
  await expect(rows(page).first()).toBeVisible();
  await expect(title(page)).toHaveText('vase');
  const alone = await exportOk(page);
  expect(await objectNames(alone.path)).toEqual(['Body']);
});

test('by keyboard: the first new row takes the focus', async ({ page }) => {
  await open(page, 'vase.3mf', 'painted');
  await split(page).press('Enter');
  await expect(list(page).getByRole('button', { name: 'Body' })).toBeFocused();
});

test('objects that fit together are named after the split and at export', async ({ page }) => {
  await open(page, 'sign.3mf', 'inlay');
  const note = 'Body and Inlay print apart';
  await split(page).click();
  await expect(page.getByText(note)).toBeVisible();
  await page.reload();
  await expect(objects(page)).toHaveCount(2);
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(dialog.getByTestId('cl-apart')).toHaveText(note);
  await page.keyboard.press('Escape');
  await objects(page).filter({ hasText: 'Inlay' }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(dialog.getByTestId('cl-layers')).toBeVisible();
  await expect(dialog.getByTestId('cl-apart')).toHaveCount(0);
});

test('a file with several plates is split when a model joins it, in one step', async ({ page }) => {
  await open(page, 'set.3mf', 'plates');
  const chooser = page.waitForEvent('filechooser');
  await pickMenu(page, 'File', 'Add model…');
  await (await chooser).setFiles(await file('more.3mf', 'plates'));
  await expect(objects(page)).toHaveText([
    'One',
    'Two',
    'Three',
    'One',
    'Two',
    'Three',
  ]);
  await exportOk(page);
  await undo(page).click();
  await expect(objects(page)).toHaveText(['setSplit']);
  // a model opened in its place; the plates file joins it
  const opener = page.waitForEvent('filechooser');
  await pickMenu(page, 'File', /^Open/);
  await (await opener).setFiles(CUBE);
  await expect(list(page)).toHaveCount(0);
  await expect(title(page)).toHaveText('painted_cube');
  const again = page.waitForEvent('filechooser');
  await pickMenu(page, 'File', 'Add model…');
  await (await again).setFiles(await file('set.3mf', 'plates'));
  await expect(objects(page)).toHaveText([
    'painted_cube',
    'One',
    'Two',
    'Three',
  ]);
});

test('phone: split in the Objects tab', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?calphotons=100');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(await file('vase.3mf', 'painted'));
  const tabs = page.getByRole('group', { name: 'Sheet' });
  await tabs.getByRole('button', { name: 'Objects 1' }).click();
  await split(page).click();
  await expect(objects(page)).toHaveText(['Body', 'Lid']);
  await expect(tabs.getByRole('button', { name: 'Objects 2' })).toBeVisible();
  // the plate is framed under the row of tools and above the sheet
  await expect.poll(() => underTools(page)).toEqual([0, 0]);
  await page.getByRole('button', { name: 'Fit view' }).click();
  await expect.poll(() => underTools(page)).toEqual([0, 0]);
});

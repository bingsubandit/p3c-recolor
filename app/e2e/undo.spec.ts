import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';
import {
  exportOk,
  loadCube,
  openSetup,
  openOrientation,
  pickMenu,
} from './helpers';

const mixOf = (page: Page, i: number) =>
  page
    .locator('.palette .row')
    .nth(i)
    .locator('.mixbar')
    .getAttribute('aria-label');
const lock = (page: Page, i: number) =>
  page.locator('.palette .row').nth(i).locator('.lockbtn');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' });
const redo = (page: Page) => page.getByRole('button', { name: 'Redo' });

test('lock, undo with the keyboard, redo with Ctrl+Y and Shift+Ctrl+Z', async ({ page }) => {
  await loadCube(page);
  // opening the model is the first step
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Open model/);
  await lock(page, 0).click();
  await expect(lock(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Lock mix/);
  await page.keyboard.press('Control+z');
  await expect(lock(page, 0)).toHaveAttribute('aria-pressed', 'false');
  await expect(redo(page)).toBeEnabled();
  await page.keyboard.press('Control+y');
  await expect(lock(page, 0)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+z');
  await expect(lock(page, 0)).toHaveAttribute('aria-pressed', 'true');
});

test('hide a row and undo it', async ({ page }) => {
  await loadCube(page);
  await page.getByRole('button', { name: 'Hide colour' }).first().click();
  await expect(page.getByRole('button', { name: 'Show colour' })).toHaveCount(
    1,
  );
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('button', { name: 'Show colour' })).toHaveCount(
    0,
  );
});

test('the switch slider moves in one undo step and undo restores the earlier mixes', async ({ page }) => {
  await loadCube(page);
  const before = await Promise.all([0, 1, 2].map((i) => mixOf(page, i)));
  const slider = page.getByRole('slider', {
    name: 'Simpler mixes or closer colour',
  });
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, {
    steps: 8,
  });
  await page.mouse.move(box.x + 2, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Simpler mixes/);
  await page.keyboard.press('Control+z');
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Open model/);
  await expect
    .poll(() => Promise.all([0, 1, 2].map((i) => mixOf(page, i))))
    .toEqual(before);
});

test('Ctrl+Z inside a text field is left to the field', async ({ page }) => {
  await loadCube(page);
  await lock(page, 0).click();
  await page.locator('.palette .rowhead').first().click();
  const hex = page.getByLabel('Target colour hex');
  await hex.focus();
  await page.keyboard.press('Control+z');
  await expect(lock(page, 0)).toHaveAttribute('aria-pressed', 'true');
});

const clear = (page: Page) => pickMenu(page, 'File', /^Close model/);

test('Clear is immediate (no confirmation) and Undo brings the model back with its colours, also after a reload', async ({ page }) => {
  await loadCube(page);
  await lock(page, 0).click();
  const before = await Promise.all([0, 1, 2].map((i) => mixOf(page, i)));
  await clear(page);
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Really clear?' })).toHaveCount(
    0,
  );
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Clear model/);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(lock(page, 0)).toHaveAttribute('aria-pressed', 'true');
  expect(await Promise.all([0, 1, 2].map((i) => mixOf(page, i)))).toEqual(
    before,
  );
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  await page.keyboard.press('Control+z');
  // the project store follows the document: the model is back after a reload, files included
  await page.waitForFunction(() =>
    /"project":\{/.test(localStorage.getItem('p3c-recolor.session') ?? ''),
  );
  await page.reload();
  await expect(page.locator('.palette .row')).toHaveCount(3);
});

test('Clear then reload: the model is gone', async ({ page }) => {
  await loadCube(page);
  await clear(page);
  await page.waitForFunction(() =>
    /"project":null/.test(localStorage.getItem('p3c-recolor.session') ?? ''),
  );
  await page.reload();
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
});

test('lay on face and tip are undoable and the export carries the restored orientation', async ({ page }) => {
  await loadCube(page);
  await openOrientation(page);
  const bar = page.getByRole('group', { name: 'Print orientation' });
  const reset = bar.getByRole('button', { name: 'Reset orientation' });
  await bar.getByRole('button', { name: 'Tip forward' }).click();
  await expect(reset).toBeEnabled();
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Tip model/);
  await page.keyboard.press('Control+z');
  await expect(reset).toBeDisabled();
  const { path } = await exportOk(page);
  const zip = await JSZip.loadAsync(readFileSync(path));
  const xml = await zip.file('3D/3dmodel.model')!.async('string');
  const t = /<item\b[^>]*transform="([^"]*)"/
    .exec(xml)![1]
    .split(/\s+/)
    .map(Number);
  // identity rotation
  expect(t.slice(0, 9).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
    1, 0, 0, 0, 1, 0, 0, 0, 1,
  ]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+y');
  await openOrientation(page);
  await expect(reset).toBeEnabled();
  const lay = bar.getByRole('button', {
    name: /^(Lay a face down|Click a face)$/,
  });
  await lay.click();
  const box = (await page.locator('.stage canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Lay on face/);
  await page.keyboard.press('Control+z');
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Tip model/);
});

const undoUntil = async (page: Page, tip: string) => {
  for (let i = 0; i < 4; i++) {
    if ((await undo(page).getAttribute('data-tip')) === tip) return;
    await page.keyboard.press('Control+z');
  }
  await expect(undo(page)).toHaveAttribute('data-tip', tip);
};

const chooseCmy = async (page: Page) => {
  await openSetup(page);
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('menuitem', { name: /^CMY \(3\)/ }).click();
  await expect(
    page.getByRole('button', { name: /^Slot 3: Yellow/ }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
};

test('a filament set that cannot draw the palette: the change and its new colours are one step; undo brings back the set and the palette', async ({ page }) => {
  await loadCube(page);
  await page.locator('.palette .rowhead').first().click();
  const hex = page.getByLabel('Target colour hex');
  await hex.fill('#336699');
  await hex.press('Enter');
  await expect(undo(page)).toHaveAttribute('data-tip', /^Undo Change colour/);
  const stepBefore = await undo(page).getAttribute('data-tip');
  const mixesBefore = await Promise.all([0, 1, 2].map((i) => mixOf(page, i)));
  await chooseCmy(page);
  // choosing the set is a step (with the colours it made stale); the background estimate that follows is another
  await expect(undo(page)).toHaveAttribute(
    'data-tip',
    /^Undo (Copy filament set|Update colours for the new estimate)/,
  );
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(page.getByLabel('Target colour hex')).toHaveValue('#336699');
  await undoUntil(page, stepBefore!);
  await expect(redo(page)).toHaveAttribute(
    'data-tip',
    /^Redo Copy filament set/,
  );
  await expect(page.getByLabel('Target colour hex')).toHaveValue('#336699');
  // the set is back too, with the palette it drew
  await openSetup(page);
  await expect(page.getByRole('button', { name: /^Slot 5: / })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect
    .poll(() => Promise.all([0, 1, 2].map((i) => mixOf(page, i))))
    .toEqual(mixesBefore);
  // redo chooses the three-filament set again, and Undo once more leaves the built-in set stored
  while (await redo(page).isEnabled()) await page.keyboard.press('Control+y');
  await openSetup(page);
  await expect(
    page.getByRole('button', { name: /^Slot 3: Yellow/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Slot 5: / })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await undoUntil(page, stepBefore!);
  await page.waitForFunction(() =>
    /"setId":"cmykw"/.test(localStorage.getItem('p3c-recolor.setup.v1') ?? ''),
  );
  await page.reload();
  await openSetup(page);
  await expect(page.getByRole('button', { name: /^Slot 5: / })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect
    .poll(() => Promise.all([0, 1, 2].map((i) => mixOf(page, i))))
    .toEqual(mixesBefore);
});

import { expect, test, type Page } from '@playwright/test';
import { loadCube } from './helpers';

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
  await expect(undo(page)).toBeDisabled();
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
  await expect(undo(page)).toBeDisabled();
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

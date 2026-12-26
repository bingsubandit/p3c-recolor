import { expect, test, type Page } from '@playwright/test';
import { loadCube, newSet, openSetup, setRow, oldSpools } from './helpers';

test.beforeEach(({ context }) => oldSpools(context));

const palette = (page: Page) =>
  page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('p3c-recolor.session')!);
    const { recipes, locked } = s.project.palette;
    return { recipes, locked } as {
      recipes: Record<string, { slots: number[] }>;
      locked: number[];
    };
  });

test('a kept mix is released when its filaments leave the set, and undo brings it back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await loadCube(page);
  await openSetup(page);
  await newSet(page, 'RGB + White');
  await page.getByRole('button', { name: 'Close setup' }).click();
  await expect(page.getByTestId('setup-state')).not.toHaveText(/Updating/, {
    timeout: 40000,
  });
  await page
    .locator('.palette .row')
    .first()
    .getByRole('button', { name: 'Keep this mix' })
    .click({ force: true });
  await expect.poll(async () => (await palette(page)).locked.length).toBe(1);
  const before = await palette(page);
  await openSetup(page);
  // the starter set holds none of red, green or blue
  await setRow(page, 'CMYKW').click();
  await page.keyboard.press('Escape');
  const kept = before.locked[0];
  const slotsOf = async () =>
    JSON.stringify((await palette(page)).recipes[kept]?.slots);
  const usesOnlyWhite = before.recipes[kept].slots.every((s) => s === 4);
  if (!usesOnlyWhite)
    await expect.poll(async () => (await palette(page)).locked).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await palette(page)).locked).toEqual([kept]);
  await expect.poll(slotsOf).toBe(JSON.stringify(before.recipes[kept].slots));
  expect(errors).toEqual([]);
});

test('a clear releases a kept mix of its set, and Undo brings it back', async ({ page }) => {
  await loadCube(page);
  await openSetup(page);
  await newSet(page, 'RGB + White');
  await page.getByRole('button', { name: 'Close setup' }).click();
  await expect(page.getByTestId('setup-state')).not.toHaveText(/Updating/, {
    timeout: 40000,
  });
  await page
    .locator('.palette .row')
    .first()
    .getByRole('button', { name: 'Keep this mix' })
    .click({ force: true });
  await expect.poll(async () => (await palette(page)).locked.length).toBe(1);
  const before = await palette(page);
  await openSetup(page);
  await page.getByRole('button', { name: 'Clear…' }).click();
  await page
    .getByRole('dialog', { name: 'Clear this setup?' })
    .getByRole('button', { name: 'Clear', exact: true })
    .click();
  await expect.poll(async () => (await palette(page)).locked).toEqual([]);
  await page
    .getByTestId('setup-cleared')
    .getByRole('button', { name: 'Undo' })
    .click();
  await expect
    .poll(async () => (await palette(page)).locked)
    .toEqual(before.locked);
});

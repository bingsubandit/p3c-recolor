import { expect, test, type Page } from '@playwright/test';
import { openSetup } from './helpers';

// What a user types and picks in the filament picker while the big list is still on its way stays when the
// list arrives: text, focus, caret and filters.

async function openHeld(page: Page) {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/openprinttag-full\.json/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await openSetup(page);
  await page.getByRole('button', { name: /^Slot 1:/ }).click();
  return release;
}

const count = (page: Page) =>
  page.getByRole('dialog', { name: 'Filament for slot 1' }).getByRole('status');

// more brands in the filter: the full list is in
const brands = (page: Page) =>
  page.getByLabel('Brand').locator('option').count();

for (const [device, size] of [
  ['desktop', { width: 1280, height: 720 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test.describe(device, () => {
    test.use({ viewport: size });

    test('typed text, caret and filters stay when the full list arrives', async ({ page }) => {
      const release = await openHeld(page);
      const search = page.getByLabel('Search filaments');
      await expect(search).toBeFocused();
      const before = await count(page).textContent();
      await page.getByLabel('Material').selectOption('PLA');
      await page.getByLabel('Has TD').check();
      await search.click();
      await search.pressSequentially('Jade Whte');
      // caret in the middle: the next key goes there
      await search.press('ArrowLeft');
      await search.press('ArrowLeft');
      release();
      await expect(count(page)).not.toHaveText(before!);
      await page.keyboard.type('i');
      await expect(search).toHaveValue('Jade White');
      await expect(search).toBeFocused();
      await expect(page.getByLabel('Material')).toHaveValue('PLA');
      await expect(page.getByLabel('Has TD')).toBeChecked();
    });

    test('text filled in before the full list arrives is still there', async ({ page }) => {
      const release = await openHeld(page);
      const search = page.getByLabel('Search filaments');
      await search.fill('Jade White');
      const short = await brands(page);
      release();
      await expect.poll(() => brands(page)).toBeGreaterThan(short);
      await expect(
        page.getByRole('button', { name: /Jade White/ }).first(),
      ).toBeVisible();
      await expect(search).toHaveValue('Jade White');
      await expect(search).toBeFocused();
    });

    test('a list arriving while the user types loses nothing', async ({ page }) => {
      const release = await openHeld(page);
      const search = page.getByLabel('Search filaments');
      await expect(search).toBeFocused();
      const short = await brands(page);
      const typed = search.pressSequentially('Bambu Lab Jade White', {
        delay: 20,
      });
      setTimeout(release, 100);
      await typed;
      await expect.poll(() => brands(page)).toBeGreaterThan(short);
      await expect(search).toHaveValue('Bambu Lab Jade White');
      await expect(search).toBeFocused();
    });
  });
}

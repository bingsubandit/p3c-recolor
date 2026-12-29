import { expect, test, type Page } from '@playwright/test';
import { openSetup, pickMenu } from './helpers';

const NAMES = [
  'Lighthouse',
  'Slopes',
  'Colours',
  'Details',
  'Window',
  'Beach ball',
];
const rows = (page: Page) => page.locator('.palette .row');
const tiles = (page: Page) =>
  page.getByRole('group', { name: 'Examples' }).getByRole('button');

for (const [screen, width, height] of [
  ['desktop', 1440, 900],
  ['phone', 390, 844],
] as const)
  test(`${screen}: every example is a picture tile on the start page, the lighthouse first`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await expect(tiles(page)).toHaveText(NAMES);
    for (const img of await tiles(page).locator('img').all())
      expect(
        await img.evaluate((el: HTMLImageElement) =>
          el.decode().then(() => el.naturalWidth),
        ),
      ).toBeGreaterThan(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await tiles(page).filter({ hasText: 'Slopes' }).click();
    await expect(rows(page)).toHaveCount(4);
  });

test('File > Examples replaces the open model in one undo step', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Window' }).click();
  await expect(rows(page)).toHaveCount(2);
  await pickMenu(page, 'File', 'Examples…');
  const dialog = page.getByRole('dialog', { name: 'Examples' });
  await dialog.getByRole('button', { name: 'Colours' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(page)).toHaveCount(16);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rows(page)).toHaveCount(2);
});

test('the textured example opens through the texture path', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Beach ball' }).click();
  await expect(rows(page).nth(3)).toBeVisible({ timeout: 40_000 });
});

test('Window: adding SUNLU PLA Transparent turns the glass see-through', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?calphotons=100'); // a quick estimate: the test is about the glass, not the colours
  await page.getByRole('button', { name: 'Window' }).click();
  await expect(rows(page)).toHaveCount(2);
  const glass = rows(page).filter({
    has: page.getByRole('img', { name: 'transparent', exact: true }),
  });
  await expect(glass).toHaveCount(1);
  await openSetup(page);
  await page.getByRole('button', { name: 'Add filament' }).click();
  const picker = page.getByRole('dialog', { name: /^Filament for slot/ });
  await picker.getByRole('searchbox').fill('SUNLU PLA Transparent');
  await picker
    .getByRole('button', { name: 'SUNLU PLA Transparent', exact: true })
    .click();
  await page.getByRole('button', { name: 'Close setup' }).click();
  // the glass prints in the clear filament alone, shown with its estimated colour
  await expect(glass.locator('.rowhead .mixbar')).toHaveAttribute(
    'aria-label',
    /Transparent 100 percent/,
    { timeout: 60_000 },
  );
  await glass.locator('.rowhead').click();
  await expect(page.getByTestId('see-estimate')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTestId('transparent-added')).toHaveCount(0);
});

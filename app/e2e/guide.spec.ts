import { expect, test, type Page } from '@playwright/test';
import { pickMenu } from './helpers';

const guide = (page: Page) =>
  page.getByRole('dialog', { name: 'Getting started' });
const rows = (page: Page) => page.locator('.palette .row');

for (const [screen, width, height] of [
  ['desktop', 1440, 900],
  ['phone', 390, 844],
] as const)
  test(`${screen}: Help > Getting started shows its pictures, a step goes to its place and the model stays`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const pictures: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/guide/')) pictures.push(r.url());
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Window' }).click();
    await expect(rows(page)).toHaveCount(2);
    // nothing of the page is fetched before it is opened
    expect(pictures).toEqual([]);

    await pickMenu(page, 'Help', 'Getting started');
    await expect(guide(page)).toBeVisible();
    for (const img of await guide(page).locator('img').all()) {
      await img.scrollIntoViewIfNeeded();
      await expect
        .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBeGreaterThan(0);
    }
    expect(
      await guide(page)
        .locator('.ui-dialog-body')
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);

    await guide(page).getByRole('button', { name: 'Calibrate…' }).click();
    await expect(guide(page)).toHaveCount(0);
    const calibrate = page.getByRole('dialog', { name: 'Calibrate' });
    await expect(calibrate).toBeVisible();
    await calibrate.getByRole('button', { name: 'Close' }).click();
    await expect(rows(page)).toHaveCount(2);

    await pickMenu(page, 'Help', 'Getting started');
    await guide(page).getByRole('button', { name: 'Open Setup' }).click();
    await expect(page.getByRole('dialog', { name: 'Setup' })).toBeVisible();
    await page.getByRole('button', { name: 'Close setup' }).click();

    await pickMenu(page, 'Help', 'Getting started');
    await page.keyboard.press('Escape');
    await expect(guide(page)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
  });

test('the start page links to the page, which can open the lighthouse', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Getting started/ }).click();
  await guide(page)
    .getByRole('button', { name: 'Try the lighthouse' })
    .click();
  await expect(rows(page)).toHaveCount(8);
});

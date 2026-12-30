import { expect, test } from '@playwright/test';
import { openSetup } from './helpers';
import { dump, probe } from './zz_probe';

test('the full filament list is fetched when the picker opens, and a brand only it has can be picked', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('openprinttag-full')) requests.push(r.url());
  });
  await probe(page);
  await page.goto('/');
  await openSetup(page);
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);

  await page
    .getByRole('button', { name: /^Slot 1: .*Change filament/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Filament for slot 1' });
  await dlg.getByLabel('Search filaments').fill('fiberlogy');
  const row = dlg.getByRole('button', { name: /^Fiberlogy / }).first();
  await dump(page, () => expect(row).toBeVisible());
  await expect(dlg.getByText(/full list failed to load/)).toHaveCount(0);
  expect(requests).toHaveLength(1);
  expect(new URL(requests[0]).origin).toBe(new URL(page.url()).origin);

  const label = (await row.getAttribute('aria-label')) ?? '';
  await row.click();
  await expect(dlg).toBeHidden();
  await expect(
    page.getByRole('button', { name: /^Slot 1: .*Fiberlogy.*Change filament/ }),
  ).toBeVisible();
  expect(label).toMatch(/^Fiberlogy /);
  expect(requests).toHaveLength(1);
});

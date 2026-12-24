import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openSetup } from './helpers';

const fc = JSON.parse(readFileSync('public/filamentcolors.json', 'utf8'));
const row = fc.attach.find(
  (r: [string, string, string, number, number]) => r[0] === 'SUNLU' && !r[4],
);

test('a SUNLU entry without an OpenPrintTag TD gets the filamentcolors one, shown with its source in the slot', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('filamentcolors.json')) requests.push(r.url());
  });
  await page.goto('/');
  await openSetup(page);
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);

  await page
    .getByRole('button', { name: /^Slot 1: .*Change filament/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Filament for slot 1' });
  await dlg.getByLabel('Search filaments').fill(`sunlu ${row[2]}`);
  // TD and its source are shown on demand
  await dlg.getByRole('checkbox', { name: 'Show TD' }).check();
  const entry = dlg.getByRole('button', { name: `SUNLU ${row[2]}` });
  await expect(entry).toContainText('filamentcolors.xyz (community)');
  await expect(entry).toContainText(`TD ${row[3]}`);
  expect(requests).toHaveLength(1);
  await entry.click();
  await expect(dlg).toBeHidden();
  await expect(page.getByTestId('slot-td-1')).toHaveText(
    `TD ${row[3]} · filamentcolors.xyz (community)`,
  );
});

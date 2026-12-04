import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
const upload = (page: import('@playwright/test').Page, f: string) =>
  page.locator('.stage input[type=file]').setInputFiles(join(FIX, f));

test('layers: select, hide, lock, merge', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await upload(page, 'painted_cube.3mf');
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(3);

  // select: clicking a layer marks it and opens its alternatives
  await rows.nth(1).locator('.rowhead').click();
  await expect(rows.nth(1)).toHaveClass(/active/);
  await expect(rows.nth(1)).toHaveClass(/open/);
  await expect(rows.nth(1).locator('.alts')).toBeVisible();
  // painted colors are surface-only: no see-through control
  await expect(page.getByLabel('See-through', { exact: true })).toHaveCount(0);

  // hide and show all
  await rows.nth(0).getByRole('button', { name: 'Hide color' }).click();
  await expect(rows.nth(0)).toHaveClass(/hid/);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(rows.nth(0)).not.toHaveClass(/hid/);
  await expect(page.getByRole('button', { name: 'Show all' })).toHaveCount(0);

  // lock
  await rows.nth(2).getByRole('button', { name: 'Lock recipe' }).click();
  await expect(
    rows.nth(2).getByRole('button', { name: 'Unlock recipe' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // order only changes the display
  await page.getByLabel('Order of the layers').selectOption('area');
  await expect(rows).toHaveCount(3);
  await page.getByLabel('Order of the layers').selectOption('model');

  // merge: needs two ticked layers; three merge into one, unmerge brings them back
  const merge = page.getByRole('button', { name: 'Merge selected' });
  await expect(merge).toBeDisabled();
  const boxes = page.locator('.palette input.sel');
  await boxes.nth(0).check();
  await expect(merge).toBeDisabled();
  await boxes.nth(1).check();
  await boxes.nth(2).check();
  await expect(merge).toBeEnabled();
  await merge.click();
  await expect(rows).toHaveCount(1);
  await rows.first().locator('.rowhead').click();
  await page.getByRole('button', { name: /^Unmerge/ }).click();
  await expect(rows).toHaveCount(3);
});

test('layers: a solid part can be marked see-through (preview only)', async ({ page }) => {
  await page.goto('/');
  await upload(page, 'unpainted_cube.3mf');
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(1);
  await rows.first().locator('.rowhead').click();
  await expect(page.getByText('solid part')).toBeVisible();
  await page.getByLabel('See-through', { exact: true }).selectOption('clear');
  await expect(page.getByText('see-through (preview only)')).toBeVisible();
  await expect(page.getByText(/Preview only for now/)).toBeVisible();
  // the export checklist warns that the print stays opaque
  await page.getByRole('button', { name: /^Export unpainted_cube/ }).click();
  await expect(page.getByTestId('cl-see-through')).toContainText('opaque');
});

test('export checklist opens before export, lists slots and settings, and the download is a valid 3MF', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await upload(page, 'painted_cube.3mf');
  await expect(page.locator('.palette .row')).toHaveCount(3);
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.getByRole('button', { name: /^Export painted_cube/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Before you export' });
  await expect(dlg).toBeVisible();
  expect(downloads).toBe(0);
  await expect(
    dlg.getByRole('list', { name: 'Filaments to load' }).locator('li'),
  ).toHaveCount(5);
  await expect(
    dlg.getByRole('list', { name: 'Filaments to load' }),
  ).toContainText('Overture');
  const settings = dlg.getByLabel('Print settings');
  await expect(settings).toContainText('Layer height');
  await expect(settings).toContainText('0.2 mm');
  await expect(settings).toContainText('Walls');
  await expect(settings).toContainText('0.20mm CMYK');
  await expect(
    dlg.getByLabel('Checks in Bambu Studio').locator('li').first(),
  ).toBeVisible();
  // Escape closes it without exporting
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  expect(downloads).toBe(0);

  await page.getByRole('button', { name: /^Export painted_cube/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg
      .getByRole('button', { name: /^Download painted_cube_P3C\.3mf$/ })
      .click(),
  ]);
  const path = await download.path();
  const out = execFileSync(
    'python3',
    [join(FIX, '..', '..', '..', '..', 'tools', 'check_3mf.py'), path],
    { encoding: 'utf8' },
  );
  expect(out).toMatch(/OK/);
  await expect(dlg).toBeHidden();
});

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { openSetup, openSummary, oldSpools } from './helpers';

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

  // select: clicking a layer marks it and opens it in the inspector with its alternatives
  await openSummary(page);
  await page.keyboard.press('Escape');
  await rows.nth(1).locator('.rowhead').click();
  await expect(rows.nth(1)).toHaveClass(/active/);
  await expect(page.locator('aside.right .alts')).toBeVisible();
  await expect(page.getByTestId('print-summary')).toHaveCount(0);
  // painted colors are surface-only: no see-through control
  await expect(page.getByLabel('Transparent', { exact: true })).toHaveCount(0);

  // hide and show all
  await rows.nth(0).getByRole('button', { name: 'Hide colour' }).click();
  await expect(rows.nth(0)).toHaveClass(/hid/);
  await page.getByRole('button', { name: 'Show all hidden colours' }).click();
  await expect(rows.nth(0)).not.toHaveClass(/hid/);
  await expect(
    page.getByRole('button', { name: 'Show all hidden colours' }),
  ).toHaveCount(0);

  // lock: filled means keep this mix
  await rows.nth(2).getByRole('button', { name: 'Keep this mix' }).click();
  await expect(
    rows.nth(2).getByRole('button', { name: 'Keep this mix' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // order only changes the display
  await page.getByRole('button', { name: 'Sort colours' }).click();
  await page.getByRole('menuitemradio', { name: 'Largest first' }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: 'Sort colours' }).click();
  await page.getByRole('menuitemradio', { name: 'Model order' }).click();

  // merge: needs two ticked layers; three merge into one, unmerge brings them back
  const merge = page.getByRole('button', { name: 'Merge selected' });
  await expect(merge).toBeDisabled();
  const boxes = page.locator('.palette .sel input');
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

test('layers: a see-through part without a clear filament says what to add and exports opaque', async ({ page }) => {
  await page.goto('/');
  await upload(page, 'unpainted_cube.3mf');
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(1);
  await rows.first().locator('.rowhead').click();
  await expect(page.getByText('solid part')).toBeVisible();
  await page
    .getByRole('checkbox', { name: 'Transparent', exact: true })
    .check();
  await expect(page.getByText('transparent', { exact: true })).toBeVisible();
  await expect(page.getByText('Needs a transparent spool')).toBeVisible();
  // the export checklist warns that the print stays opaque
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Export 3MF' })
      .getByTestId('warning-see-through-opaque'),
  ).toContainText('opaque');
});

const CLEAR_SETUP = JSON.stringify({
  printers: [],
  sets: [
    {
      id: 'e2e-clear',
      name: 'CMYK + clear',
      filaments: [
        ['Cyan', '#0086D6', 3],
        ['Magenta', '#EC008C', 3],
        ['Yellow', '#F4EE2A', 3],
        ['Black', '#111111', 0.5],
        ['Clear', '#F4F4F4', 80],
      ].map(([name, hex, td], i) => ({
        slot: i + 1,
        name,
        hex,
        td,
        ...(i === 4
          ? { transparency: { kind: 'clear', attenuationMm: 20 } }
          : {}),
      })),
    },
  ],
  printerId: 'bambu-p3c',
  setId: 'e2e-clear',
});

test('layers: a see-through part with an added colour is exported solid in the mix of the two', async ({ page }) => {
  await page.addInitScript((setup) => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem('p3c-recolor.setup.v1', setup);
    }
  }, CLEAR_SETUP);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?calphotons=100'); // the export waits for the set's estimate: keep it quick
  await upload(page, 'unpainted_cube.3mf');
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(1);
  await rows.first().locator('.rowhead').click();
  await page
    .getByRole('checkbox', { name: 'Transparent', exact: true })
    .check();
  await expect(page.getByText('transparent', { exact: true })).toBeVisible();
  await expect(page.getByTestId('see-estimate')).toBeVisible();
  // a colour added to the clear filament: the part prints in a mix of the two
  await page.getByLabel('Transparency added colour').selectOption('1');
  await page.getByLabel('Transparency colour amount').selectOption('0.2');
  await expect(page.getByTestId('see-estimate')).toBeVisible();
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(page.getByTestId('cl-see-through')).toContainText('100% infill');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg
      .getByRole('button', { name: 'Download 3MF: unpainted_cube_P3C.3mf' })
      .click(),
  ]);
  const path = await download.path();
  const out = execFileSync(
    'python3',
    [join(FIX, '..', '..', '..', '..', 'tools', 'check_3mf.py'), path],
    { encoding: 'utf8' },
  );
  expect(out).toMatch(/OK/);
  const zip = await JSZip.loadAsync(readFileSync(path));
  const ms = await zip.file('Metadata/model_settings.config')!.async('string');
  expect(ms).toContain('key="sparse_infill_density" value="100%"');
  expect(ms).toContain('key="sparse_infill_pattern" value="zig-zag"');
  // the first mixed slot after the five physical ones: cyan under clear
  expect(ms).toContain('key="extruder" value="6"');
  const ps = JSON.parse(
    await zip.file('Metadata/project_settings.config')!.async('string'),
  );
  expect(ps.filament_mixed_components[5]).toBe('1,5');
  expect(ps.filament_mixed_sublayer_ratios[5]).toBe('0.2000,0.8000');
});

test('export checklist opens before export, lists slots and settings, and the download is a valid 3MF', async ({ page }) => {
  await oldSpools(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await upload(page, 'painted_cube.3mf');
  await expect(page.locator('.palette .row')).toHaveCount(3);
  let downloads = 0;
  page.on('download', () => downloads++);
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(dlg).toBeVisible();
  expect(downloads).toBe(0);
  await expect(
    dlg.getByRole('list', { name: 'Filaments to load' }).locator('li'),
  ).toHaveCount(5);
  await expect(
    dlg.getByRole('list', { name: 'Filaments to load' }),
  ).toContainText('Overture');
  await dlg.getByRole('button', { name: 'Studio settings' }).click();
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

  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg
      .getByRole('button', { name: 'Download 3MF: painted_cube_P3C.3mf' })
      .click(),
  ]);
  const path = await download.path();
  const out = execFileSync(
    'python3',
    [join(FIX, '..', '..', '..', '..', 'tools', 'check_3mf.py'), path],
    { encoding: 'utf8' },
  );
  expect(out).toMatch(/OK/);
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(dlg).toBeHidden();
});

test('layers: one see-through checkbox on a filament and on a part, kept over undo and reload', async ({ page }) => {
  await page.addInitScript((setup) => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem('p3c-recolor.setup.v1', setup);
    }
  }, CLEAR_SETUP);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?calphotons=100');
  await upload(page, 'unpainted_cube.3mf');
  // a second see-through filament, made with the checkbox
  await openSetup(page);
  await page.getByRole('button', { name: /^Slot 4:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Blue glass');
  await page.getByLabel('Filament colour', { exact: true }).fill('#2a6fd0');
  const own = page.getByRole('checkbox', { name: 'Filament transparent' });
  await own.check();
  await page
    .getByRole('dialog', { name: /^Filament for slot/ })
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await page.getByRole('button', { name: /^Slot 4: Blue glass/ }).click();
  await page.getByRole('button', { name: /^Custom filament/ }).click();
  await expect(own).not.toBeChecked();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  const rows = page.locator('.palette .row');
  await rows.first().locator('.rowhead').click();
  const box = page.getByRole('checkbox', { name: 'Transparent', exact: true });
  await box.check();
  const filament = page.getByLabel('Transparency filament');
  const added = page.getByLabel('Transparency added colour');
  const thickness = page.getByLabel('Transparency thickness in mm');
  await filament.selectOption('4');
  await thickness.fill('3');
  await added.selectOption('1');
  await expect(page.getByTestId('see-estimate')).toBeVisible();
  await box.uncheck();
  await expect(filament).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(box).toBeChecked();
  await expect(filament).toHaveValue('4');
  await expect(thickness).toHaveValue('3');
  await expect(added).toHaveValue('1');

  await page.waitForTimeout(1500); // the session is written after a pause
  await page.reload();
  // the selected row is part of the session: its controls are back without a click
  await expect(box).toBeChecked();
  await expect(filament).toHaveValue('4');
  await expect(thickness).toHaveValue('3');
  await expect(added).toHaveValue('1');
});

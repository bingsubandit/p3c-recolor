import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { openSetup, openSummary, oldSpools, setupReaches } from './helpers';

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
  await expect(page.getByLabel('Transparency in percent')).toHaveCount(0);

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

/** Set the selected part's transparency; leaving the field sends it on. */
async function transparency(page: Page, percent: number) {
  const field = page.getByLabel('Transparency in percent');
  await field.fill(String(percent));
  await field.blur();
}

test('layers: a see-through part without a clear filament says what to add and exports opaque', async ({ page }) => {
  await page.goto('/');
  await upload(page, 'unpainted_cube.3mf');
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(1);
  await rows.first().locator('.rowhead').click();
  await expect(page.getByText('solid part')).toBeVisible();
  await transparency(page, 80);
  await expect(
    page.getByText('Prints opaque: no transparent filament'),
  ).toBeVisible();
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
  v: 2,
});

test('layers: a transparent part is exported solid in a mix with the clear filament', async ({ page }) => {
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
  await transparency(page, 100);
  await expect(page.getByTestId('see-estimate')).toBeVisible();
  // the mix by hand: which one the match takes moves with the set's estimate, and this test is about the export
  await setupReaches(page, 'estimate');
  await expect(page.getByTestId('setup-chip')).not.toContainText('Updating');
  await page
    .getByLabel('Colour to match', { exact: true })
    .first()
    .fill('#f4f4f4');
  const bar = rows.first().locator('.rowhead .mixbar');
  await expect(bar).toHaveAttribute('aria-label', 'Clear 100 percent');
  await page.getByRole('slider', { name: 'Mix Cyan' }).fill('40');
  await expect(bar).toHaveAttribute(
    'aria-label',
    'Cyan 40 percent, Clear 60 percent',
  );
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  // The export first solves the set's colours ("Finishing colours"), real work that takes over 15 s on a loaded
  // machine: this wait has the test's 60 s, and the checks after it keep their 15 s.
  const asked = Date.now();
  await dlg.waitFor();
  console.log(
    `layers: the export dialog waited ${Date.now() - asked} ms for the colours`,
  );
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
  // the first mixed slot after the five physical ones
  expect(ms).toContain('key="extruder" value="6"');
  const ps = JSON.parse(
    await zip.file('Metadata/project_settings.config')!.async('string'),
  );
  // the mix in the file is the one set, clear on top
  expect(ps.filament_mixed_components[5]).toBe('1,5');
  expect(ps.filament_mixed_sublayer_ratios[5]).toBe('0.4000,0.6000');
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
  const field = page.getByLabel('Transparency in percent');
  await transparency(page, 80);
  await expect(page.getByTestId('see-estimate')).toBeVisible();
  await transparency(page, 0);
  await expect(page.getByTestId('see-estimate')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(field).toHaveValue('80');

  await page.waitForTimeout(1500); // the session is written after a pause
  await page.reload();
  // the selected row is part of the session: its controls are back without a click
  await expect(field).toHaveValue('80');
});

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openPrinter } from './helpers';
import JSZip from 'jszip';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
const fx = (n: string) => join(FIX, n);

const TEXTURED: Record<string, string[]> = {
  glb: ['textured_cube.glb'],
  gltf: [
    'textured_cube_gltf/cube.gltf',
    'textured_cube_gltf/cube.bin',
    'textured_cube_gltf/tex one.png',
  ],
  obj: [
    'textured_cube_obj/cube.obj',
    'textured_cube_obj/cube.mtl',
    'textured_cube_obj/tex.png',
  ],
  fbx: ['textured_cube_fbx/cube.fbx'],
  ply: ['cube_vertex_colors.ply'],
};

/** Fail the test on page errors and console errors (collected, asserted at the end). */
function watchErrors(page: Page): string[] {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push('console: ' + m.text());
  });
  return errs;
}

const upload = (page: Page, files: string[]) =>
  page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles(files.map(fx));

async function exportAndUnzip(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      // Export opens the stepper (Summary, Match in Studio, Download); its last step saves the file
      await page.getByRole('button', { name: /^Export 3MF/ }).click();
      await page.getByRole('button', { name: /^Next: settings/ }).click();
      await page.getByRole('button', { name: /^Next: download/ }).click();
      await page
        .getByRole('button', { name: /^Download .*_P3C\.3mf$/ })
        .click();
    })(),
  ]);
  const path = await download.path();
  // standing rule: every exported 3MF passes tools/check_3mf.py
  const out = execFileSync(
    'python3',
    [join(FIX, '..', '..', '..', '..', 'tools', 'check_3mf.py'), path],
    { encoding: 'utf8' },
  );
  expect(out).toMatch(/OK/);
  const zip = await JSZip.loadAsync(readFileSync(path));
  return { name: download.suggestedFilename(), zip };
}

test('empty state', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'P3C Recolor' }),
  ).toBeVisible();
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
  // the new shell keeps Export in the toolbar, but it cannot be used without a model
  await expect(page.getByRole('button', { name: 'Export 3MF' })).toBeDisabled();
  expect(errs).toEqual([]);
});

test('painted cube: colours listed, options work, export is a valid 3mf', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/');
  await upload(page, ['painted_cube.3mf']);
  await expect(page.getByRole('heading', { name: 'Palette' })).toBeVisible();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(page.locator('canvas')).toBeVisible();

  // black is an ordinary filament: no black-in-colours switch any more
  await page.getByRole('button', { name: 'Palette settings' }).click();
  await expect(
    page.getByRole('checkbox', { name: /Allow black in coloured mixes/ }),
  ).toHaveCount(0);
  await expect(page.getByText(/Max black in colours/)).toHaveCount(0);

  // view toggle
  await page.getByRole('button', { name: 'Painted', exact: true }).click();
  await page
    .getByRole('button', { name: 'Predicted print', exact: true })
    .click();

  // the strip dialog is gone: one project print, the swatch
  await expect(
    page.getByRole('button', { name: 'Print palette strip' }),
  ).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Calibrate' }).click();
  await expect(
    page.getByRole('menuitem', { name: /Print a swatch of this model/ }),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  // hand-set mix: raise a filament the row does not use; the row is kept (locked)
  await page.locator('.palette .row .rowhead').first().click();
  const sliders = page.locator('.custommix input[type="range"]');
  await expect(sliders).toHaveCount(5);
  let raised = -1;
  for (let i = 0; i < 5 && raised < 0; i++)
    if (
      (await sliders.nth(i).inputValue()) === '0' &&
      (await sliders.nth(i).isEnabled())
    )
      raised = i;
  expect(raised).toBeGreaterThanOrEqual(0);
  await sliders.nth(raised).fill('25');
  await expect(sliders.nth(raised)).toHaveValue('25');
  // a hand-set mix keeps itself: the lock is filled and the inspector says so
  await expect(
    page
      .locator('.palette .row')
      .first()
      .getByRole('button', { name: 'Keep this mix' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByText('Mix kept. Click the lock for automatic.'),
  ).toBeVisible();
  const mix: string[] = [];
  const slots: number[] = [];
  let total = 0;
  for (let i = 0; i < 5; i++) {
    const v = +(await sliders.nth(i).inputValue());
    total += v;
    if (v > 0) {
      slots.push(i + 1);
      mix.push((v / 100).toFixed(4));
    }
  }
  expect(total).toBe(100);

  const { name, zip } = await exportAndUnzip(page);
  expect(name).toBe('painted_cube_P3C.3mf');
  expect(zip.file('3D/3dmodel.model')).toBeTruthy();
  expect(zip.file('Metadata/project_settings.config')).toBeTruthy();
  const cfg = JSON.parse(
    await zip.file('Metadata/project_settings.config')!.async('string'),
  );
  expect(cfg.filament_colour.length).toBeGreaterThanOrEqual(5);
  // the export carries the hand-set mix exactly
  expect(cfg.filament_mixed_components).toContain(slots.join(','));
  expect(cfg.filament_mixed_sublayer_ratios).toContain(mix.join(','));
  expect(errs).toEqual([]);
});

test('?debug has no black switch or slider either', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/?debug');
  await upload(page, ['painted_cube.3mf']);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Palette settings' }).click();
  await expect(
    page.getByRole('checkbox', { name: /Allow black in coloured mixes/ }),
  ).toHaveCount(0);
  await expect(page.getByText(/Max black in colours/)).toHaveCount(0);
  expect(errs).toEqual([]);
});

test('Export is in the toolbar and the trust chip in the status bar, visible at 1440x900 without scrolling', async ({ page }) => {
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await upload(page, ['painted_cube.3mf']);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const exp = page.getByRole('button', { name: /^Export 3MF/ });
  await expect(exp).toBeInViewport();
  const box = await exp.boundingBox();
  expect(box!.y + box!.height).toBeLessThan(80);
  const chip = page.getByTestId('trust-chip');
  await expect(chip).toBeInViewport();
  await expect(chip).toContainText('Estimate only');
  await chip.getByRole('button').click();
  await expect(
    page.getByRole('dialog', { name: 'About the preview' }),
  ).toBeVisible();
  expect(errs).toEqual([]);
});

test('swatch dialog is the card format: paper rule, one photo per card, no roof photo, no plate choice, no opaque-black slot reminder', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/');
  await upload(page, ['painted_cube.3mf']);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await page.getByRole('menuitem', { name: 'Calibrate' }).click();
  await page
    .getByRole('menuitem', { name: /Photograph a printed swatch/ })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Calibrate' });
  await expect(dialog.getByTestId('black-slot-reminder')).toHaveCount(0);
  await expect(dialog).toContainText('white paper must be in the frame');
  // the swatch is a grid card like the calibration card: four corners, no nub plate, no roof photo
  await expect(dialog.getByTestId('swatch-description')).toContainText(
    'upright card',
  );
  await expect(dialog.getByTestId('card-photo-help')).toContainText(
    'four OUTER corners',
  );
  await expect(dialog.getByTestId('card-example')).toBeVisible();
  await expect(dialog.getByText(/Roofs/)).toHaveCount(0);
  await expect(dialog.getByText(/Plate photos/)).toHaveCount(0);
  await expect(dialog.getByRole('radio', { name: /Full plate/ })).toBeHidden();
  await expect(dialog.getByRole('radio', { name: /Quick start/ })).toBeHidden();
  // the photo path applies measured colors as corrections: no optics refit, no 10-cell minimum
  await expect(
    dialog.getByRole('button', { name: 'Apply measured colours' }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole('button', { name: /Fit and rebuild/ }),
  ).toHaveCount(0);
  expect(errs).toEqual([]);
});

// The swatch photo path: card photo -> automatic outline -> measured table -> Apply -> corrections recorded.
test('swatch photo: card photo -> automatic outline -> table -> apply measured colours', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/');
  await upload(page, ['painted_cube.3mf']);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await page.getByRole('menuitem', { name: 'Calibrate' }).click();
  await page
    .getByRole('menuitem', { name: /Photograph a printed swatch/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await dlg.getByLabel('Choose photo').setInputFiles(fx('synth_swatch.png'));
  // the card is found automatically (the four-click flow is covered by the calibration specs)
  await expect(
    dlg.getByText(/Drag a corner if the outline is off/),
  ).toBeVisible();
  const table = dlg.getByRole('table', { name: 'Swatch measurements' });
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(3);
  const apply = dlg.getByRole('button', { name: 'Apply measured colours' });
  // nothing was downloaded here: the user confirms the listed mixes first
  await expect(apply).toBeDisabled();
  await dlg.getByLabel(/matches the legend/).check();
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dlg.getByText(/3 measured colours recorded/)).toBeVisible();
  expect(errs).toEqual([]);
});

for (const [kind, files] of Object.entries(TEXTURED)) {
  test(`textured ${kind}: clusters shown and export works`, async ({ page }) => {
    const errs = watchErrors(page);
    await page.goto('/');
    await upload(page, files);
    await expect(
      page.getByRole('heading', { name: 'Textured model' }),
    ).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(() => page.locator('.palette .row').count())
      .toBeGreaterThanOrEqual(3);
    await expect(page.getByText(/painted facets/)).toBeVisible();
    const { zip } = await exportAndUnzip(page);
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    expect(zip.file('Metadata/project_settings.config')).toBeTruthy();
    expect(errs).toEqual([]);
  });
}

test('palette size slider re-clusters a textured model', async ({ page }) => {
  await page.goto('/');
  await upload(page, TEXTURED.glb);
  await expect(page.locator('.palette .row')).toHaveCount(4, {
    timeout: 30_000,
  });
  const slider = page.getByLabel(/Palette colours/);
  // two successive changes: the last one wins
  await slider.fill('3');
  await page.waitForTimeout(600);
  await slider.fill('2');
  await expect(page.locator('.palette .row')).toHaveCount(2, {
    timeout: 15_000,
  });
});

test('unsupported and corrupt files show an error and keep the app usable', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"]:not([accept*="json"])').setInputFiles({
    name: 'bad.3mf',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a zip'),
  });
  await expect(page.getByText(/Could not load model/)).toBeVisible();
  await upload(page, ['painted_cube.3mf']);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(page.getByText(/Could not load model/)).toHaveCount(0);
});

test('clear model returns to the drop zone', async ({ page }) => {
  await page.goto('/');
  await upload(page, ['painted_cube.3mf']);
  await page.getByRole('button', { name: 'Clear model' }).click();
  await expect(page.getByText(/Drop a model to start/)).toBeVisible();
});

// Regression: the first palette-size change after loading a textured model used to be swallowed.
test('first palette-size change after load re-clusters', async ({ page }) => {
  await page.goto('/');
  await upload(page, TEXTURED.glb);
  await expect(page.locator('.palette .row')).toHaveCount(4, {
    timeout: 30_000,
  });
  await page.getByLabel(/Palette colours/).fill('2');
  await expect(page.locator('.palette .row')).toHaveCount(2, {
    timeout: 3_000,
  });
});

test('switching to a CMY set: bake-free quick table, export uses mixed slots after the 5 physical ones', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/?calphotons=100'); // the export waits for the set's estimate: keep it quick
  const printer = await openPrinter(page);
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('menuitem', { name: /^CMY \(3\)/ }).click();
  await expect(
    page.getByRole('button', { name: /^Slot 3: Yellow/ }),
  ).toBeVisible();
  await printer.getByText('Advanced', { exact: true }).click();
  await expect(page.getByTestId('table-status')).toContainText(
    /instant estimate/,
  );
  await upload(page, ['painted_cube.3mf']);
  await expect(page.getByRole('heading', { name: 'Palette' })).toBeVisible();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  // the footer assumption chip is gone (the walls note moved to the export checklist); the trust chip says it
  await expect(page.getByTestId('trust-chip')).toContainText(/Estimate only/);
  const { name, zip } = await exportAndUnzip(page);
  expect(name).toBe('painted_cube_P3C.3mf');
  const cfg = JSON.parse(
    await zip.file('Metadata/project_settings.config')!.async('string'),
  ) as Record<string, string[]>;
  // CMY colors in the first three physical slots; every mixed slot comes after the 5 physical ones
  expect(cfg.filament_colour.slice(0, 3)).toEqual([
    '#0086D6',
    '#EC008C',
    '#F4EE2A',
  ]);
  const mixed = cfg.filament_mixed_components
    .map((c, i) => [c, i] as const)
    .filter(([c]) => c !== '');
  for (const [c, i] of mixed) {
    expect(i).toBeGreaterThanOrEqual(5);
    expect(c.split(',').every((s) => +s >= 1 && +s <= 3)).toBe(true);
  }
  expect(errs).toEqual([]);
});

test('the switch slider re-solves by itself, without Re-optimise all', async ({ page }) => {
  await page.goto('/');
  await upload(page, TEXTURED.glb);
  await expect(page.locator('.palette .row')).toHaveCount(4, {
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Palette settings' }).click();
  const cost = page.locator('.note.cost b');
  await expect(cost).toBeVisible();
  const before = await cost.textContent();
  await page.getByLabel(/Simpler mixes or closer colour/).fill('0');
  // never pressing "Re-optimise all": the summary follows the slider
  await expect(cost).not.toHaveText(before!, { timeout: 15_000 });
});

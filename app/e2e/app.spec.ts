import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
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
    page.getByRole('button', { name: /^Export .*_P3C\.3mf$/ }).click(),
  ]);
  const path = await download.path();
  const zip = await JSZip.loadAsync(readFileSync(path));
  return { name: download.suggestedFilename(), zip };
}

test('empty state', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'P3C Recolor' }),
  ).toBeVisible();
  await expect(page.getByText(/Drop a painted \.3mf/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export' })).toHaveCount(0);
  expect(errs).toEqual([]);
});

test('painted cube: colors listed, options work, export is a valid 3mf', async ({ page }) => {
  const errs = watchErrors(page);
  await page.goto('/');
  await upload(page, ['painted_cube.3mf']);
  await expect(page.getByRole('heading', { name: 'Colors' })).toBeVisible();
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await expect(page.locator('canvas')).toBeVisible();

  // black-in-colors option reveals the slider
  await page.getByText('Optimizer', { exact: true }).click();
  await page
    .getByRole('checkbox', { name: /Allow black in colored mixes/ })
    .check();
  await expect(page.getByText(/Max black in colors/)).toBeVisible();

  // view toggle
  await page.getByRole('button', { name: 'Painted colors' }).click();
  await page.getByRole('button', { name: 'Predicted print' }).click();

  // strip dialog
  await page.getByText('Print check', { exact: true }).click();
  await page.getByRole('button', { name: 'Print palette strip' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Palette strip legend' }),
  ).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const { name, zip } = await exportAndUnzip(page);
  expect(name).toBe('painted_cube_P3C.3mf');
  expect(zip.file('3D/3dmodel.model')).toBeTruthy();
  expect(zip.file('Metadata/project_settings.config')).toBeTruthy();
  const cfg = JSON.parse(
    await zip.file('Metadata/project_settings.config')!.async('string'),
  );
  expect(cfg.filament_colour.length).toBeGreaterThanOrEqual(5);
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
  const slider = page.getByLabel(/Palette colors/);
  // two changes: the first one after a load is currently swallowed (see tests/component/App.test.tsx)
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

test('close model returns to the drop zone', async ({ page }) => {
  await page.goto('/');
  await upload(page, ['painted_cube.3mf']);
  await page.getByText('Optimizer', { exact: true }).click();
  await page.getByRole('button', { name: 'Close model' }).click();
  await expect(page.getByText(/Drop a painted \.3mf/)).toBeVisible();
});

// BUG (App.tsx): the first palette-size change after loading a textured model is swallowed by the
// `firstTex` guard. Remove `test.fail` once fixed (then also drop the two-step workaround above).
test.fail(
  'first palette-size change after load re-clusters',
  async ({ page }) => {
    await page.goto('/');
    await upload(page, TEXTURED.glb);
    await expect(page.locator('.palette .row')).toHaveCount(4, {
      timeout: 30_000,
    });
    await page.getByLabel(/Palette colors/).fill('2');
    await expect(page.locator('.palette .row')).toHaveCount(2, {
      timeout: 3_000,
    });
  },
);

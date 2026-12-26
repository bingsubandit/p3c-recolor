import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { openSetup } from './helpers';
import { PNG } from 'pngjs';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
const SHOTS = process.env.SHOT_DIR;

test('6 filaments on the P3C: no head count is asked, the export declares 6', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?calphotons=100'); // a quick estimate: the test is about the count, not the colours
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'sphere_vertex_colors.ply'));
  await expect(page.locator('.palette .row').first()).toBeVisible();
  await openSetup(page);
  await expect(page.getByLabel('Print heads')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add filament' }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByText(/print heads/)).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'heads6.png') });

  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await expect(
    dlg.getByRole('list', { name: 'Filaments to load' }).locator('li'),
  ).toHaveCount(6);
  await dlg.getByRole('button', { name: 'Studio settings' }).click();
  await expect(dlg.getByLabel('Checks in Bambu Studio')).toContainText(
    'should show 6 filaments',
  );
  await expect(dlg.getByLabel('Checks in Bambu Studio')).not.toContainText(
    'your 5 spools',
  );
  await dlg.getByRole('button', { name: 'Studio settings' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: /^Download 3MF: sphere/ }).click(),
  ]);
  const path = await download.path();
  const out = execFileSync(
    'python3',
    [join(FIX, '..', '..', '..', '..', 'tools', 'check_3mf.py'), path],
    { encoding: 'utf8' },
  );
  expect(out).toMatch(/OK/);
  const zip = await JSZip.loadAsync(readFileSync(path));
  const ps = JSON.parse(
    await zip.file('Metadata/project_settings.config')!.async('string'),
  );
  expect(ps.extruder_nozzle_count).toEqual(['6']);
});

test('fit to view: a large sphere is fully in view; reset view restores it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'sphere_vertex_colors.ply'));
  await expect(page.locator('.palette .row').first()).toBeVisible();
  const canvas = page.locator('.viewer canvas');
  // the build plate reaches the border of the canvas: without it, only the model can
  await page.getByRole('button', { name: 'Build plate' }).click();
  await page.waitForTimeout(800);
  // the corners and edges of the canvas are background (the sphere does not touch the border)
  // screenshot of the canvas: true when its border pixels are all the background colour
  const edgeIsBackground = async () => {
    const png = PNG.sync.read(await canvas.screenshot());
    const px = (x: number, y: number) => {
      const o = (y * png.width + x) * 4;
      return [png.data[o], png.data[o + 1], png.data[o + 2]];
    };
    const bg = [0xda, 0xda, 0xda]; // the viewer's clear colour
    const same = (x: number, y: number) =>
      px(x, y).every((c, k) => Math.abs(c - bg[k]) < 6);
    for (let x = 0; x < png.width; x++)
      if (!same(x, 1) || !same(x, png.height - 2)) return false;
    for (let y = 0; y < png.height; y++)
      if (!same(1, y) || !same(png.width - 2, y)) return false;
    return true;
  };
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'sphere-fit.png') });
  expect(await edgeIsBackground()).toBe(true);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -2000);
  await page.waitForTimeout(400);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'sphere-zoomed.png') });
  expect(await edgeIsBackground()).toBe(false);
  await page.getByRole('button', { name: 'Fit view' }).click();
  await page.waitForTimeout(400);
  expect(await edgeIsBackground()).toBe(true);
});

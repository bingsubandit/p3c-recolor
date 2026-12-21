import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { openHeadsAdvanced, openPrinter } from './helpers';
import { PNG } from 'pngjs';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
const SHOTS = process.env.SHOT_DIR;

test('6 heads with 5 filaments: head 6 is not for colour, chips are clean, the export has 6 heads', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'sphere_vertex_colors.ply'));
  await expect(page.locator('.palette .row').first()).toBeVisible();
  await openPrinter(page);
  await page.getByLabel('Print heads').fill('6');
  await openHeadsAdvanced(page);
  const six = page.getByLabel('Slot 6 use for colours');
  await expect(six).toHaveAttribute('aria-pressed', 'false');
  await expect(six).toContainText('not for colour');
  await expect(page.getByLabel('Slot 5 use for colours')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('heads-note')).toBeVisible();
  // chips do not overlap: each starts after the previous one ends (or on a new row)
  const boxes = await page.locator('.slot-roles button').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    }),
  );
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i], boxes[j]];
      const overlap = a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      expect(overlap, `chips ${i + 1} and ${j + 1}`).toBe(false);
    }
  for (const [i, b] of boxes.entries()) {
    const btn = page.locator('.slot-roles button').nth(i);
    const fits = await btn.evaluate((e) => e.scrollWidth <= e.clientWidth + 1);
    expect(fits, `chip ${i + 1} text fits`).toBe(true);
    expect(b[2] - b[0]).toBeGreaterThan(20);
  }
  if (SHOTS) await page.waitForTimeout(500);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'heads6.png') });

  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  await dlg.getByRole('button', { name: /^Next: settings/ }).click();
  await expect(dlg.getByLabel('Checks in Bambu Studio')).toContainText(
    'should show 6 filaments (one per print head), of which slot 6 is not used for colour',
  );
  await expect(dlg.getByLabel('Checks in Bambu Studio')).not.toContainText(
    'your 5 spools',
  );
  await dlg.getByRole('button', { name: /^Next: download/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: /^Download sphere/ }).click(),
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
  await page.waitForTimeout(800);
  // the corners and edges of the canvas are background (the sphere does not touch the border)
  // screenshot of the canvas: true when its border pixels are all the background colour
  const edgeIsBackground = async () => {
    const png = PNG.sync.read(await canvas.screenshot());
    const px = (x: number, y: number) => {
      const o = (y * png.width + x) * 4;
      return [png.data[o], png.data[o + 1], png.data[o + 2]];
    };
    const bg = [0xf1, 0xf0, 0xec]; // the viewer's clear colour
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
  await page.getByRole('button', { name: 'Reset view' }).click();
  await page.waitForTimeout(400);
  expect(await edgeIsBackground()).toBe(true);
});

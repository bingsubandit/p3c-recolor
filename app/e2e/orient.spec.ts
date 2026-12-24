import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';
import { openOrientation } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
const CUBE = join(HERE, '..', 'tests', 'fixtures', 'files', 'painted_cube.3mf');
const CHECK = join(HERE, '..', '..', 'tools', 'check_3mf.py');
const SHOTS = process.env.SHOTS;
const NOTE =
  'Print in this orientation. Turning it on the bed is fine; tipping it onto another side changes how colours print.';

async function exportAndRead(page: Page) {
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  const note = dlg.getByTestId('cl-orientation');
  await expect(note).toHaveText(NOTE);
  await dlg.getByRole('button', { name: /^Next: settings/ }).click();
  await dlg.getByRole('button', { name: /^Next: download/ }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg.getByRole('button', { name: 'Download painted_cube_P3C.3mf' }).click(),
  ]);
  const path = (await download.path())!;
  expect(
    execFileSync('python3', [CHECK, path], { encoding: 'utf8' }),
  ).toContain('OK');
  const zip = await JSZip.loadAsync(readFileSync(path));
  const xml = await zip.file('3D/3dmodel.model')!.async('string');
  const t = /<item\b[^>]*transform="([^"]*)"/
    .exec(xml)![1]
    .split(/\s+/)
    .map(Number);
  return t;
}

test('tip the painted cube onto its side: the checklist says so and the export carries the rotation', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: SHOTS ? 2 : 1,
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await openOrientation(page);
  const bar = page.getByRole('group', { name: 'Print orientation' });
  await expect(
    bar.getByRole('button', { name: 'Reset orientation' }),
  ).toBeDisabled();
  // the note shows on every export, also for an unrotated model
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Export 3MF' })
      .getByTestId('cl-orientation'),
  ).toHaveText(NOTE);
  await page.keyboard.press('Escape');
  await bar.getByRole('button', { name: 'Tip forward' }).click();
  await expect(
    bar.getByRole('button', { name: 'Reset orientation' }),
  ).toBeEnabled();
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, 'orientation.png') });
  }
  const t = await exportAndRead(page);
  // quarter turn about x: (x, y, z) -> (x, -z, y), cube 100..120 in x and y, 0..20 in z, kept on the bed
  expect(t.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
    1, 0, 0, 0, 0, 1, 0, -1, 0, 100, 120, 0,
  ]);
  await ctx.close();
});

test('lay the painted cube on a face by clicking it', async ({ page }) => {
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await openOrientation(page);
  const bar = page.getByRole('group', { name: 'Print orientation' });
  const lay = bar.getByRole('button', {
    name: /^(Lay a face down|Click a face)$/,
  });
  await lay.click();
  await expect(lay).toHaveAttribute('aria-pressed', 'true');
  const box = (await page.locator('.stage canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(lay).toHaveAttribute('aria-pressed', 'false');
  await expect(
    bar.getByRole('button', { name: 'Reset orientation' }),
  ).toBeEnabled();
  const t = await exportAndRead(page);
  const r = t.slice(0, 9);
  // a proper rotation (cube: a permutation matrix with signs), not the identity, the cube still on the bed
  expect(
    r.every((v) => Math.abs(v) < 1e-6 || Math.abs(Math.abs(v) - 1) < 1e-6),
  ).toBe(true);
  expect(r).not.toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  expect(t[11]).toBeGreaterThanOrEqual(-1e-6);
});

test('clicking empty space deselects the colour; a drag or lay-on-face mode does not', async ({ page }) => {
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const box = (await page.locator('.stage canvas').boundingBox())!;
  const mid = [box.x + box.width / 2, box.y + box.height / 2] as const;
  const corner = [box.x + 12, box.y + box.height - 12] as const;
  const active = page.locator('.palette .row.active');
  await page.mouse.click(...mid);
  await expect(active).toHaveCount(1);
  // a drag that starts and ends on empty space orbits, it does not deselect
  await page.mouse.move(...corner);
  await page.mouse.down();
  await page.mouse.move(corner[0] + 40, corner[1] - 10, { steps: 4 });
  await page.mouse.up();
  await expect(active).toHaveCount(1);
  // lay-on-face mode: empty space keeps the selection and the mode
  await openOrientation(page);
  const lay = page
    .getByRole('group', { name: 'Print orientation' })
    .getByRole('button', { name: /^(Lay a face down|Click a face)$/ });
  await lay.click();
  await page.mouse.click(...corner);
  await expect(lay).toHaveAttribute('aria-pressed', 'true');
  await expect(active).toHaveCount(1);
  await lay.click();
  await page.mouse.click(...corner);
  await expect(active).toHaveCount(0);
});

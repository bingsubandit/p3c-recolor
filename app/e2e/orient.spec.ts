import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';
import { modelDrawn, openRotate, stagePoints, turnByKeys } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
const CUBE = join(HERE, '..', 'tests', 'fixtures', 'files', 'painted_cube.3mf');
const CHECK = join(HERE, '..', '..', 'tools', 'check_3mf.py');
const SHOTS = process.env.SHOTS;
const NOTE = 'Turning is fine; tipping changes colours';

async function exportAndRead(page: Page) {
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  const note = dlg.getByTestId('cl-orientation');
  await expect(note).toContainText(NOTE);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dlg
      .getByRole('button', { name: 'Download 3MF: painted_cube_P3C.3mf' })
      .click(),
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
  await openRotate(page);
  const reset = page.getByRole('button', { name: 'Reset orientation' });
  await expect(reset).toHaveCount(0);
  // the note shows on every export, also for an unrotated model
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Export 3MF' })
      .getByTestId('cl-orientation'),
  ).toContainText(NOTE);
  await page.keyboard.press('Escape');
  // a quarter turn about x, by six steps of the keyboard
  await turnByKeys(page, 'X', 'ArrowUp', 6);
  await expect(reset).toBeVisible();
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
  await modelDrawn(page);
  await openRotate(page);
  const box = (await page.locator('.stage canvas').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(
    page.getByRole('button', { name: 'Reset orientation' }),
  ).toBeVisible();
  const t = await exportAndRead(page);
  const r = t.slice(0, 9);
  // a proper rotation (cube: a permutation matrix with signs), not the identity, the cube still on the bed
  expect(
    r.every((v) => Math.abs(v) < 1e-6 || Math.abs(Math.abs(v) - 1) < 1e-6),
  ).toBe(true);
  expect(r).not.toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  expect(t[11]).toBeGreaterThanOrEqual(-1e-6);
});

test('clicking beside the model deselects the colour, a drag does not; with the rotate tool it leaves the tool', async ({ page }) => {
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await modelDrawn(page);
  const box = (await page.locator('.stage canvas').boundingBox())!;
  const mid = [box.x + box.width / 2, box.y + box.height / 2] as const;
  const corner = [box.x + 12, box.y + box.height - 12] as const;
  const active = page.locator('.palette .row.active');
  await page.mouse.click(...mid);
  await expect(active).toHaveCount(1);
  // a drag that starts and ends on empty space orbits, it does not deselect
  const drag = async () => {
    await page.mouse.move(...corner);
    await page.mouse.down();
    await page.mouse.move(corner[0] + 40, corner[1] - 10, { steps: 4 });
    await page.mouse.up();
  };
  await drag();
  await expect(active).toHaveCount(1);
  await openRotate(page);
  const tool = page.getByRole('button', { name: 'Rotate', exact: true });
  // the camera still orbits, and the tool stays
  await drag();
  await expect(tool).toHaveAttribute('aria-expanded', 'true');
  // a click beside the model leaves the tool and keeps the selection
  await page.mouse.click(...corner);
  await expect(tool).toHaveAttribute('aria-expanded', 'false');
  await expect(active).toHaveCount(1);
  await openRotate(page);
  await page.keyboard.press('Escape');
  await expect(tool).toHaveAttribute('aria-expanded', 'false');
  await page.mouse.click(...corner);
  await expect(active).toHaveCount(0);
});

/** The point of ring `axis` (0 x, 1 y, 2 z) and one a bit along it, for a drag. */
async function ringPoint(page: Page, axis: number) {
  const rings = await stagePoints(page, 'rings');
  return rings[axis];
}

const turnedDeg = (t: number[]) => (Math.atan2(t[1], t[0]) * 180) / Math.PI;

test('drag a ring: the angle snaps to 15 degrees and shows at the ring, Shift frees it, one undo step a drag', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await openRotate(page);
  const chip = page.locator('.anglechip');
  const reset = page.getByRole('button', { name: 'Reset orientation' });
  const undo = page.getByRole('button', { name: 'Undo' });
  const [x, y] = await ringPoint(page, 2);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 70, y + 8, { steps: 8 });
  await expect(chip).toHaveText(/^Z -?\d+°$/);
  const shown = Number(/-?\d+/.exec((await chip.textContent())!)![0]);
  expect(shown).not.toBe(0);
  expect(Math.abs(shown % 15)).toBe(0);
  // nothing is committed while the ring is held
  await expect(reset).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: join(SHOTS, '8-middrag.png') });
  await page.mouse.up();
  await expect(chip).toBeHidden();
  await expect(reset).toBeVisible();
  await expect(undo).toHaveAttribute('data-step', /^Rotate model/);
  const t = await exportAndRead(page);
  // a turn about the bed's vertical axis by exactly the angle shown, still flat on the bed
  expect(Math.abs(turnedDeg(t))).toBeCloseTo(Math.abs(shown), 4);
  expect(t.slice(6, 9).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
    0, 0, 1,
  ]);
  await page.keyboard.press('Escape');
  await undo.click();
  await expect(undo).toHaveAttribute('data-step', /^Open model/);
  // free while Shift is held
  await openRotate(page);
  const [fx, fy] = await ringPoint(page, 2);
  await page.mouse.move(fx, fy);
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(fx + 23, fy + 3, { steps: 3 });
  const free = Number(/-?\d+/.exec((await chip.textContent())!)![0]);
  expect(Math.abs(free % 15)).not.toBe(0);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(reset).toBeVisible();
});

test('laying on a face patch: the hovered face lights up, the export carries the turn', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await openRotate(page);
  const viewer = page.locator('.viewer');
  await expect(viewer).toHaveAttribute('data-standing', '6');
  // the side faces turned to the camera (the top is the first one that is not under the bed)
  const faces = await stagePoints(page, 'faces');
  expect(faces.length).toBe(3);
  for (const [x, y] of faces) {
    await page.mouse.move(x, y);
    await expect(viewer).toHaveAttribute('data-lit', /^face \d$/);
  }
  if (SHOTS) await page.screenshot({ path: join(SHOTS, '8-hover.png') });
  await page.mouse.click(...faces[0]);
  await expect(
    page.getByRole('button', { name: 'Reset orientation' }),
  ).toBeVisible();
  const r = (await exportAndRead(page)).slice(0, 9);
  expect(
    r.every((v) => Math.abs(v) < 1e-6 || Math.abs(Math.abs(v) - 1) < 1e-6),
  ).toBe(true);
});

test('touch: a finger drags a ring; the first tap shows a face, the second lays it', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await openRotate(page);
  const reset = page.getByRole('button', { name: 'Reset orientation' });
  const viewer = page.locator('.viewer');
  const faces = await stagePoints(page, 'faces');
  await page.touchscreen.tap(...faces[0]);
  await expect(viewer).toHaveAttribute('data-lit', /^face \d$/);
  await expect(reset).toHaveCount(0);
  await page.touchscreen.tap(...faces[0]);
  await expect(reset).toBeVisible();
  await reset.click();
  await expect(reset).toHaveCount(0);
  const [x, y] = await ringPoint(page, 2);
  // only Chromium can send a dragging finger (CDP); elsewhere the ring is dragged with the pointer
  const cdp =
    browser.browserType().name() === 'chromium'
      ? await ctx.newCDPSession(page)
      : null;
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', px?: number) =>
    cdp?.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: px === undefined ? [] : [{ x: px, y }],
    });
  if (cdp) await finger('touchStart', x);
  else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
  for (let i = 1; i <= 6; i++)
    if (cdp) await finger('touchMove', x + i * 10);
    else await page.mouse.move(x + i * 10, y);
  await expect(page.locator('.anglechip')).toHaveText(/^Z -?\d+°$/);
  if (cdp) await finger('touchEnd');
  else await page.mouse.up();
  await expect(reset).toBeVisible();
  await ctx.close();
});

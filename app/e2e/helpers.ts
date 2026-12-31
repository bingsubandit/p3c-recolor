import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  expect,
  test,
  type BrowserContext,
  type Locator,
  type Page,
} from '@playwright/test';
import type { SetupKind } from '../src/lib/setupStatus';
// the setup as the app stores it for a browser whose one set is the old built-in spools
import oldSpoolsSetup from './oldSpools.json' with { type: 'json' };

/** The historical owner fit (project/calibrations/) as a saved setup file: the e2e way to a calibrated set. */
export const OWNER_CALIBRATION = join(
  dirname(fileURLToPath(import.meta.url)),
  'ownerSetup.json',
);

/**
 * A browser that used the old built-in spools: they are its set "CMYKW" (id `cmykw`), with the shipped table. The
 * owner's calibration and the tests about these filaments start from it; a new visitor gets the unbranded set.
 */
export const oldSpools = (target: Page | BrowserContext) =>
  target.addInitScript((value) => {
    if (!localStorage.getItem('p3c-recolor.setup.v1'))
      localStorage.setItem('p3c-recolor.setup.v1', value);
  }, JSON.stringify(oldSpoolsSetup));

/** The top bar's setup chip: what is loaded. Its words say how far it can be trusted. */
export const setupState = (page: Page) => page.getByTestId('setup-state');

/**
 * Wait until the chip shows the state itself. After the filaments of a set change or lose a calibration their colours
 * are computed first (the chip says Updating), which takes as long as the machine needs: wait for the end of that
 * work, not for a fixed time.
 */
export const setupReaches = (page: Page, state: SetupKind) =>
  page.locator(`[data-testid="setup-chip"][data-state="${state}"]`).waitFor();

/** Open Setup from the chip (printer, filament set with its calibration state, setup file). */
export async function openSetup(page: Page) {
  const dlg = page.getByRole('dialog', { name: 'Setup' });
  if (!(await dlg.isVisible())) await page.getByTestId('setup-chip').click();
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Start a set of your own from a starting point (the Setup panel must be open). */
export async function newSet(page: Page, name: string) {
  await page.getByRole('button', { name: 'New set' }).click();
  await page
    .getByRole('list', { name: 'Start from' })
    .getByRole('button', { name, exact: true })
    .click();
}

/** The row that loads another set (the Setup panel must be open). */
export const setRow = (page: Page, name: string) =>
  page.locator('.setrow button.use').filter({
    has: page.getByText(name, { exact: true }),
  });

/** Pick an item of the loaded set's menu (the Setup panel must be open). */
export async function setOption(page: Page, item: string) {
  await page.getByRole('button', { name: 'Manage set' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Unfold the printer row of the open Setup panel. */
export async function openPrinterRow(page: Page) {
  const row = page.getByRole('button', { name: /^Printer:/ });
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
}

/** The spools of the loaded set in the open Setup panel. */
export const spools = (page: Page) => page.getByTestId('spool');

/** Remove the spool of a slot in its picker. */
export async function removeSpool(page: Page, slot: number) {
  await page
    .getByRole('button', { name: new RegExp(`^Slot ${slot}:`) })
    .click();
  await page.getByRole('button', { name: 'Remove this slot' }).click();
}

/** The full trust sentence, under the state in Setup. */
export async function expectTrust(page: Page, text: string) {
  const setup = await openSetup(page);
  const state = setup.getByTestId('setup-status');
  if ((await state.getAttribute('aria-expanded')) !== 'true')
    await state.click();
  await expect(setup.getByTestId('trust-detail')).toContainText(text);
  await setup.getByRole('button', { name: 'Close setup' }).click();
}

/** Open the calibration dialog from Setup. */
export async function openCalibrate(page: Page) {
  const setup = await openSetup(page);
  await setup.getByTestId('setup-calibrate').click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Pick an item of a menu of the menu bar; a phone has all of them behind one Menu button. */
export async function pickMenu(
  page: Page,
  menu: 'File' | 'Edit' | 'View' | 'Calibrate' | 'Help',
  item: string | RegExp,
) {
  const phone = page.getByRole('button', { name: 'Menu', exact: true });
  if (await phone.isVisible()) await phone.click();
  else
    await page
      .getByRole('menubar')
      .getByRole('menuitem', { name: menu, exact: true })
      .click();
  await page
    .getByRole('menu', { name: (await phone.isVisible()) ? 'Menu' : menu })
    .getByRole('menuitem', { name: item })
    .click();
}

/** Switch the rotate tool on. */
export async function openRotate(page: Page) {
  const button = page.getByRole('button', { name: 'Rotate', exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true')
    await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

/** A turn by one snap step of the keyboard: `keys` presses on the axis button. */
export async function turnByKeys(
  page: Page,
  axis: 'X' | 'Y' | 'Z',
  key: 'ArrowUp' | 'ArrowDown',
  times = 1,
) {
  await openRotate(page);
  const button = page.getByRole('button', { name: `${axis} axis` });
  for (let i = 0; i < times; i++) await button.press(key);
}

/**
 * Wait until the models are in the view, so that a click can hit one. The palette rows come first: the view's scene
 * is made after them. The build plate is added after the meshes, and `data-plate` comes with its first picture.
 */
export const modelDrawn = (page: Page) =>
  expect(page.locator('.viewer')).toHaveAttribute('data-plate', 'shown');

/** Screen positions the viewer reports while the rotate tool is on, in page coordinates. */
export async function stagePoints(page: Page, what: 'rings' | 'faces') {
  const viewer = page.locator('.viewer');
  await expect(viewer).toHaveAttribute('data-standing', /\d+/);
  const box = (await viewer.boundingBox())!;
  const points = JSON.parse((await viewer.getAttribute(`data-${what}`))!) as [
    number,
    number,
  ][];
  return points.map(([x, y]) => [box.x + x, box.y + y] as const);
}

/** Open the print summary from the facts line on the stage. */
export async function openSummary(page: Page) {
  await page.getByRole('button', { name: /^Print summary:/ }).click();
  await expect(page.getByTestId('print-summary')).toBeVisible();
}

/** Pick a lighting preset on the stage, then close the light panel. */
export async function pickLight(page: Page, label: string) {
  await page.getByRole('button', { name: /^Lighting:/ }).click();
  const panel = page.getByRole('group', { name: 'Lighting' });
  await panel.getByText(label, { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

/** Load the owner calibration file with Setup's Load (the public path), then close the panel. */
export async function importOwnerCalibration(page: Page) {
  const setup = await openSetup(page);
  await page
    .locator('input[aria-label="Load my setup file"]')
    .setInputFiles(OWNER_CALIBRATION);
  await expect(page.getByText(/Setup loaded:/)).toBeVisible();
  await page.getByRole('button', { name: 'Close setup' }).click();
  await expect(setup).toBeHidden();
}

const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'painted_cube.3mf',
);
const CHECK = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'tools',
  'check_3mf.py',
);

/** Open the app (low photon count for speed) and load the self-made painted cube. */
export async function loadCube(page: Page, url = '/?calphotons=100') {
  await page.goto(url);
  await page.locator('.stage input[type=file]').setInputFiles(CUBE);
  await expect(page.locator('.palette .row')).toHaveCount(3);
}

/** Export through the public dialog; returns the checker output and the downloaded file's path. */
export async function exportOk(page: Page) {
  await page.getByRole('button', { name: /^Export 3MF/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Export 3MF' });
  const button = dlg.getByRole('button', { name: /^Download 3MF/ });
  await expect(button).toBeEnabled({ timeout: 120_000 });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button.click(),
  ]);
  const path = (await download.path())!;
  const out = execFileSync('python3', [CHECK, path], { encoding: 'utf8' });
  expect(out).toContain('OK');
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(dlg).toBeHidden();
  return { out, path };
}

/** A small vertex-coloured UV sphere in OBJ (`v x y z r g b`): 8 colour regions, clustered into palette rows. */
export function sphereObj(W = 40, H = 24) {
  const REG = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [0, 255, 255],
    [255, 0, 255],
    [40, 40, 40],
    [230, 230, 230],
  ];
  const vid = (i: number, j: number) =>
    j === 0 ? 0 : j === H ? 1 : 2 + (j - 1) * W + (i % W);
  const L: string[] = [];
  const put = (v: number, j: number, i: number) => {
    const th = (Math.PI * j) / H,
      ph = (2 * Math.PI * i) / W;
    const c = REG[
      Math.min(7, Math.floor((i / W) * 4) + (j > H / 2 ? 4 : 0))
    ].map((x) => x / 255);
    L[
      v
    ] = `v ${50 * Math.sin(th) * Math.cos(ph)} ${50 * Math.cos(th)} ${50 * Math.sin(th) * Math.sin(ph)} ${c.join(' ')}`;
  };
  put(0, 0, 0);
  put(1, H, 0);
  for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) put(vid(i, j), j, i);
  const F = (a: number, b: number, c: number) =>
    L.push(`f ${a + 1} ${b + 1} ${c + 1}`);
  for (let i = 0; i < W; i++) {
    F(vid(i, 0), vid(i, 1), vid(i + 1, 1));
    F(vid(i, H), vid(i + 1, H - 1), vid(i, H - 1));
  }
  for (let j = 1; j < H - 1; j++)
    for (let i = 0; i < W; i++) {
      F(vid(i, j), vid(i, j + 1), vid(i + 1, j));
      F(vid(i + 1, j), vid(i, j + 1), vid(i + 1, j + 1));
    }
  return Buffer.from(L.join('\n') + '\n');
}

/** How long a card search may take: it is real work whose length depends on the machine (CI runs two tests on 2 cores). */
const SEARCH_BOUND_MS = 60_000;

/**
 * Do what puts a card photo in (or starts the search again) and wait until the search and reading have finished: the
 * progress text has appeared and is gone. What was read is for the caller to check. The observer starts before `put`,
 * so the wait cannot pass before the search begins. The time taken is printed, so a slowdown stays visible, and the
 * test's own timeout grows by the bound.
 */
export async function searchCard(dlg: Locator, put: () => Promise<unknown>) {
  const search = await dlg.evaluateHandle((root) => {
    const state: { ms: number | null } = { ms: null };
    let since: number | undefined;
    const observer = new MutationObserver(() => {
      if (root.textContent?.includes('Finding the card'))
        since ??= performance.now();
      else if (since !== undefined) {
        state.ms = Math.round(performance.now() - since);
        observer.disconnect();
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
    });
    return state;
  });
  test.setTimeout(test.info().timeout + SEARCH_BOUND_MS);
  await put();
  await expect
    .poll(() => search.evaluate((s) => s.ms), {
      message: 'the card search finishes',
      timeout: SEARCH_BOUND_MS,
    })
    .not.toBeNull();
  console.log(
    `card search ${await search.evaluate((s) => s.ms)} ms (${test.info().project.name}: ${test.info().title})`,
  );
}

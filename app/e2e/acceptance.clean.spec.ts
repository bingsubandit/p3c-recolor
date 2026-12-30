import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import {
  exportOk,
  loadCube as load,
  openSetup,
  openCalibrate,
  setupState,
  setRow,
  openPrinterRow,
  spools,
  removeSpool,
  oldSpools,
  setOption,
  setupReaches,
  searchCard,
} from './helpers';

test.beforeEach(({ context }) => oldSpools(context));

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, '..', 'tests', 'fixtures', 'files');

const card = (d: Locator) => d.getByLabel('Choose photo');

async function openCal(page: Page) {
  const dlg = await openCalibrate(page);
  // a downloaded card that waits for its photo opens on the photo step
  if (await dlg.getByRole('button', { name: 'Download card' }).isVisible())
    await dlg.getByRole('button', { name: 'Next', exact: true }).click();
  return dlg;
}

/** The public calibration path with the in-repo synthetic card photo as the test-only observation fixture. */
async function calibrate(page: Page) {
  const dlg = await openCal(page);
  // a set whose card design differs between versions asks which design the photo shows (nothing is picked silently)
  // the choice and the drop area are rendered in the same pass (both follow `resolved`), so once one of them is
  // visible the choice's presence is decided
  const newer = dlg.getByRole('radio', { name: /Newer card/ });
  await expect(
    newer.or(dlg.getByRole('button', { name: /Choose photo/ })).first(),
  ).toBeVisible();
  if (await newer.isVisible()) await dlg.getByText('Newer card').click();
  await searchCard(dlg, () =>
    card(dlg).setInputFiles(join(FIX, 'synth_card.png')),
  );
  await expect(dlg.getByText(/16 patches read/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dlg.getByText(/Calibration applied/)).toBeVisible({
    timeout: 240_000,
  });
  await dlg.getByRole('button', { name: /^Close$/ }).click();
  await expect(dlg).toBeHidden();
}

const rowsOf = (page: Page) =>
  page.locator('.palette .row').evaluateAll((r) => r.map((e) => e.innerHTML));

/** name -> sha1 of every entry of an exported 3MF (a zip), to tell two exports apart. */
function entryHashes(path: string): Record<string, string> {
  const py =
    'import sys,zipfile,hashlib,json;z=zipfile.ZipFile(sys.argv[1]);' +
    'print(json.dumps({n:hashlib.sha1(z.read(n)).hexdigest() for n in z.namelist()}))';
  return JSON.parse(
    execFileSync('python3', ['-I', '-c', py, path], { encoding: 'utf8' }),
  ) as Record<string, string>;
}
const differing = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys({ ...a, ...b }).filter((k) => a[k] !== b[k]);

const stored = (page: Page, key: string) =>
  page.evaluate((k) => localStorage.getItem(k) !== null, key);
const CAL_KEY = 'p3c-recolor.calibration.v1';

/** Forget the calibration of every spool of the loaded set that has one, each from its own menu. */
async function resetCal(page: Page) {
  const setup = await openSetup(page);
  const picker = page.getByRole('dialog', { name: /^Filament for slot/ });
  const forget = page.getByRole('menuitem', { name: 'Forget calibration' });
  const n = await setup.getByTestId('spool').count();
  for (let i = 1; i <= n; i++) {
    await setup
      .getByRole('button', { name: new RegExp(`^Slot ${i}:`) })
      .click();
    const menu = picker.getByRole('button', { name: /^Calibration of / });
    if (await menu.isVisible()) {
      await menu.click();
      if ((await forget.getAttribute('aria-disabled')) !== 'true') {
        await forget.click();
        await expect(picker).toBeHidden();
        continue;
      }
      await page.keyboard.press('Escape');
    }
    await picker.getByRole('button', { name: 'Close' }).click();
  }
  await setupReaches(page, 'estimate');
  await page.getByRole('button', { name: 'Close setup' }).click();
  await expect(setup).toBeHidden();
}

/** A second, synthetic 3-filament set made through the UI (three custom filaments, no shared identity with the starter). */
async function makeSetB(page: Page) {
  const dlg = await openSetup(page);
  await setOption(page, 'Duplicate');
  const fil: [string, string, string, string][] = [
    ['Synth Red', '#d02020', '3', '1'],
    ['Synth Green', '#20a040', '4', '2'],
    ['Synth Blue', '#2040d0', '2', '3'],
  ];
  for (const [i, [name, hex, td]] of fil.entries()) {
    await page
      .getByRole('button', { name: new RegExp(`^Slot ${i + 1}:`) })
      .click();
    await page.getByRole('button', { name: 'Custom filament…' }).click();
    await page.getByLabel('Filament name').fill(name);
    await page.getByLabel('Filament brand').fill('Synthetic');
    await page.getByLabel('Filament colour', { exact: true }).fill(hex);
    await page.getByLabel('Filament TD').fill(td);
    await page
      .getByRole('dialog', { name: /^Filament for slot/ })
      .getByRole('button', { name: 'Save', exact: true })
      .click();
  }
  await removeSpool(page, 5);
  await removeSpool(page, 4);
  await expect(spools(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Close setup' }).click();
  await expect(dlg).toBeHidden();
}

async function useStarter(page: Page) {
  const dlg = await openSetup(page);
  await setRow(page, 'CMYKW').click();
  await page.getByRole('button', { name: 'Close setup' }).click();
  await expect(dlg).toBeHidden();
}
test('starter set: uncalibrated export, calibrate through the dialog, export again, reload keeps it, reset returns to the estimate', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await load(page);
  await expect(setupState(page)).toHaveText('Estimate');
  expect(await stored(page, CAL_KEY)).toBe(false);
  const estimateRows = await rowsOf(page);
  const before = await exportOk(page);
  const hBefore = entryHashes(before.path);

  await calibrate(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  expect(await stored(page, CAL_KEY)).toBe(true);
  expect(await rowsOf(page)).not.toEqual(estimateRows);
  const after = await exportOk(page);
  const hAfter = entryHashes(after.path);
  expect(
    differing(hBefore, hAfter).filter((n) => /\.(config|model)$/.test(n)),
  ).not.toEqual([]);

  // reload: the calibration persists
  await page.reload();
  await expect(setupState(page)).toHaveText('Calibrated');
  expect(await stored(page, CAL_KEY)).toBe(true);

  // reset: back to the estimate, not the previous fit
  await resetCal(page);
  await expect(setupState(page)).toHaveText('Estimate');
  expect(await stored(page, CAL_KEY)).toBe(false);
  await expect.poll(() => rowsOf(page)).toEqual(estimateRows);
  await page.reload();
  await expect(setupState(page)).toHaveText('Estimate');
  expect(errors).toEqual([]);
});

test('a second synthetic set starts uncalibrated, never shows the first set\u2019s calibration, exports, and the first set is restored on return', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  // the fit itself (background refinement may still extend the stored table, so compare the fit, not the text)
  const fitA = (page: Page) =>
    page.evaluate((k) => {
      const j = JSON.parse(localStorage.getItem(k) ?? 'null');
      return JSON.stringify([j.meta.fittedAt, j.model]);
    }, CAL_KEY);
  const calA = await fitA(page);

  await makeSetB(page);
  await setupReaches(page, 'estimate');
  await expect(setupState(page)).toHaveText('Estimate');
  await openSetup(page);
  await expect(page.getByTestId('set-name')).not.toHaveText('CMYKW');
  for (const i of [1, 2, 3])
    await expect(
      page.getByRole('button', { name: new RegExp(`^Slot ${i}:.*estimate`) }),
    ).toBeVisible();
  await page.getByRole('button', { name: 'Close setup' }).click();
  // set B keeps only an estimate of its own (flagged uncalibrated), and set A's calibration is untouched
  const bSlots = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('p3c-recolor.calibration.v1.set.'))
      .map(
        (k) =>
          JSON.parse(localStorage.getItem(k) ?? 'null').meta as {
            uncalibrated?: boolean;
          },
      ),
  );
  // `every` passes on an empty list: set B must have stored exactly one calibration slot
  expect(bSlots).toHaveLength(1);
  expect(bSlots.every((m) => m.uncalibrated === true)).toBe(true);
  expect(await fitA(page)).toBe(calA);
  await exportOk(page);
  await page.reload();
  await expect(setupState(page)).toHaveText('Estimate');
  await openSetup(page);
  await expect(spools(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Close setup' }).click();

  await useStarter(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  await openSetup(page);
  await expect(spools(page)).toHaveCount(5);
});

// Calibrations follow the filament (Maia, Dec 21): Reset in a set removes the fits of its filaments in every set that holds
// them, and so do their stored tables (a cache of those fits). The starter keeps the fit of the filament only it has (the white).
test('a set that shares filaments with the starter: Reset in it resets the shared filaments in the starter too and keeps the starter\u2019s own white', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  const fitA = () =>
    page.evaluate((k) => {
      const j = JSON.parse(localStorage.getItem(k) ?? 'null');
      return JSON.stringify([j.meta.fittedAt, j.model]);
    }, CAL_KEY);
  const calA = await fitA();

  // set B: the starter's cyan, magenta, yellow and black with a custom white in slot 5 (a card of the same shape)
  await openSetup(page);
  await setOption(page, 'Duplicate');
  await page.getByRole('button', { name: /^Slot 5:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Other White');
  await page.getByLabel('Filament brand').fill('Synthetic');
  await page.getByLabel('Filament colour', { exact: true }).fill('#f0f0f0');
  await page.getByLabel('Filament TD').fill('5');
  await page
    .getByRole('dialog', { name: /^Filament for slot/ })
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await page.getByRole('button', { name: 'Close setup' }).click();
  // Forget is offered once the new set's colours are worked out
  await setupReaches(page, 'partial');
  await resetCal(page);
  await expect(setupState(page)).toHaveText('Estimate');

  // back on the starter set: the four shared filaments lost their fit, the white keeps its own and mixes with their
  // estimates, in a table baked anew
  const slotA = () => page.evaluate((k) => localStorage.getItem(k), CAL_KEY);
  const starterKeepsWhite = async () => {
    await setupReaches(page, 'partial');
    await expect(setupState(page)).toHaveText('1 of 5 calibrated');
    expect(JSON.parse((await slotA())!).meta.partial).toBe(true);
    expect(await fitA()).not.toBe(calA);
  };
  await useStarter(page);
  await starterKeepsWhite();
  await page.reload();
  await starterKeepsWhite();
});

test('calibrating in a set that shares filaments with the starter applies there too, and keeps the starter\u2019s own calibration stored', async ({ page }) => {
  test.setTimeout(600_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  // the one store: the starter's calibration, and nothing retired
  const store = () =>
    page.evaluate(
      (k) =>
        JSON.parse(localStorage.getItem(k) ?? 'null') as {
          records: unknown[];
          retired: unknown[];
        },
      'p3c-recolor.calibrations.v1',
    );
  const [own] = (await store()).records;
  expect(own).toBeTruthy();

  // set B: the starter's cyan, magenta, yellow and black with a custom white, calibrated on its own
  await openSetup(page);
  await setOption(page, 'Duplicate');
  await page.getByRole('button', { name: /^Slot 5:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Other White');
  await page.getByLabel('Filament brand').fill('Synthetic');
  await page.getByLabel('Filament colour', { exact: true }).fill('#f0f0f0');
  await page.getByLabel('Filament TD').fill('5');
  await page
    .getByRole('dialog', { name: /^Filament for slot/ })
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await page.getByRole('button', { name: 'Close setup' }).click();
  // B is a copy of the starter: the four kept filaments are calibrated, the white is an estimate.
  // Its table is baked anew in the background first
  await setupReaches(page, 'partial');
  await expect(setupState(page)).toHaveText('4 of 5 calibrated');
  await calibrate(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  expect((await store()).records).toContainEqual(own);
  expect((await store()).records).toHaveLength(2);
  expect((await store()).retired).toEqual([]);

  await page.reload();
  await expect(setupState(page)).toHaveText('Calibrated'); // B
  await useStarter(page);
  // the starter takes B's newer calibration of the four, says so, and its table is baked again from it
  await expect(
    page.getByText('Colours updated to your newest calibration'),
  ).toBeVisible();
  await expect(setupState(page)).toHaveText('Calibrated', { timeout: 180_000 });
  expect((await store()).records).toContainEqual(own);
  expect((await store()).records).toHaveLength(2);
});

test('storage failure: the app keeps working in the session and says plainly that nothing is saved', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await page.addInitScript(() => {
    const boom = () => {
      throw new DOMException(
        'The quota has been exceeded.',
        'QuotaExceededError',
      );
    };
    Storage.prototype.setItem = boom;
    IDBFactory.prototype.open = boom;
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await load(page);
  const rings = page.getByTestId('setup-chip').locator('.spool.dashed');
  await expect(setupState(page)).toHaveText('Not saved');
  await expect(rings).toHaveCount(5);
  await calibrate(page);
  await expect(setupState(page)).toHaveText('Not saved');
  await expect(rings).toHaveCount(0);
  await expect(page.getByTestId('storage-notice')).toContainText(
    /closing loses your work/,
  );
  await exportOk(page);
  expect(errors).toEqual([]);
});

test('blocked storage (cookies off): reading window.localStorage throws, the app keeps working and says nothing is saved', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await load(page);
  await calibrate(page);
  await expect(setupState(page)).toHaveText('Not saved');
  await expect(
    page.getByTestId('setup-chip').locator('.spool.solid'),
  ).toHaveCount(5);
  await expect(page.getByTestId('storage-notice')).toContainText(
    /closing loses your work/,
  );
  await exportOk(page);
  expect(errors).toEqual([]);
});

test('invalid photos: a non-image, an image without a card and a refused card photo each give a message and apply nothing', async ({ page }) => {
  page.setDefaultTimeout(60_000);
  await load(page);
  const dlg = await openCal(page);
  const confirmBtn = dlg.getByRole('button', {
    name: 'Next',
    exact: true,
  });
  const input = card(dlg);

  await input.setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a photo'),
  });
  await expect(
    dlg.getByText(/Couldn't read that file as a photo/),
  ).toBeVisible();
  await expect(confirmBtn).toBeDisabled();

  const noise = new PNG({ width: 600, height: 400 });
  for (let i = 0; i < noise.data.length; i += 4) {
    noise.data.fill(120 + ((i * 7919) % 17), i, i + 3);
    noise.data[i + 3] = 255;
  }
  await searchCard(dlg, () =>
    input.setInputFiles({
      name: 'blank.png',
      mimeType: 'image/png',
      buffer: PNG.sync.write(noise),
    }),
  );
  await expect(dlg.getByText(/^Card not found\./)).toBeVisible();
  await expect(confirmBtn).toBeDisabled();

  // a real card photo cut off at 60 %: found but refused
  const src = PNG.sync.read(readFileSync(join(FIX, 'synth_card.png')));
  const w = Math.floor(src.width * 0.6);
  const cut = new PNG({ width: w, height: src.height });
  PNG.bitblt(src, cut, 0, 0, w, src.height, 0, 0);
  await searchCard(dlg, () =>
    input.setInputFiles({
      name: 'cut.png',
      mimeType: 'image/png',
      buffer: PNG.sync.write(cut),
    }),
  );
  await expect(dlg.getByText(/^Card not completely visible\./)).toBeVisible();
  await expect(confirmBtn).toBeDisabled();
  await expect(dlg.getByText(/No patches read; \d+ needed/)).toBeVisible();

  await dlg.getByRole('button', { name: /^Close$/ }).click();
  await expect(setupState(page)).toHaveText('Estimate');
  expect(await stored(page, CAL_KEY)).toBe(false);
});

test('profile change: a calibration made on the P3C is flagged on another printer, never presented as calibrated for it', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(setupState(page)).toHaveText('Calibrated');
  await openSetup(page);
  await openPrinterRow(page);
  await page.getByLabel('Printer model').selectOption('bambu-x1-carbon');
  await expect(setupState(page)).toHaveText('Calibrated on a P3C');
  await page.getByLabel('Printer model').selectOption('bambu-p3c');
  await expect(setupState(page)).toHaveText('Calibrated');
  await page.getByRole('button', { name: 'Close setup' }).click();
});

test('no owner-fitted asset is requested or shipped in a clean build', async ({ page }) => {
  const urls: string[] = [];
  const bodies: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  page.on('response', async (r) => {
    const t = r.headers()['content-type'] ?? '';
    if (/javascript|html|json/.test(t))
      bodies.push(await r.text().catch(() => ''));
  });
  await load(page);
  await expect(setupState(page)).toHaveText('Estimate');
  await page.waitForLoadState('networkidle');
  expect(
    urls.filter((u) => /recipes\.json|model_cone\.json|owner/i.test(u)),
  ).toEqual([]);
  expect(bodies.length).toBeGreaterThan(0);
  for (const b of bodies) {
    expect(b).not.toContain('0.9349');
    expect(b).not.toMatch(/owner-p3c-2026-12-10/);
  }
});

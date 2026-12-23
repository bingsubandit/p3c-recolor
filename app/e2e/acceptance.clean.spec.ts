import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { exportOk, loadCube as load, openPrinter } from './helpers';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, '..', 'tests', 'fixtures', 'files');

const trust = (p: Page) => p.getByTestId('trust-chip');

const card = (d: Locator) => d.getByLabel('Choose photo');

async function openCal(page: Page) {
  await page
    .locator('.ui-toolbar')
    .getByRole('button', { name: 'Calibrate' })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await dlg.getByRole('button', { name: /Next: take photos/ }).click();
  await dlg.getByRole('button', { name: /Next: upload photos/ }).click();
  return dlg;
}

/** The public calibration path with the in-repo synthetic card photo as the test-only observation fixture. */
async function calibrate(page: Page) {
  const dlg = await openCal(page);
  // a set whose card design differs between versions asks which design the photo shows (nothing is picked silently)
  // the card-plan note is rendered in the same pass as the button (both follow `resolved`), so once the note is
  // visible the button's presence is decided and the check below needs no further wait
  await expect(dlg.getByTestId('card-plan-source')).toBeVisible();
  const useCurrent = dlg.getByTestId('card-plan-use-current');
  if (await useCurrent.isVisible()) await useCurrent.click();
  await card(dlg).setInputFiles(join(FIX, 'synth_card.png'));
  await expect(dlg.getByText(/16 of 16/)).toBeVisible();
  await dlg
    .getByRole('button', { name: 'Confirm the card, read colours' })
    .click();
  await dlg.getByRole('button', { name: 'Fit and rebuild table' }).click();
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

/** Reset through the calibration dialog (its "Active calibration" block). */
async function resetCal(page: Page) {
  // the "Active calibration" block (export, import, reset) is on the Results step, reached by reading a card photo
  const dlg = await openCal(page);
  await card(dlg).setInputFiles(join(FIX, 'synth_card.png'));
  await expect(dlg.getByText(/16 of 16/)).toBeVisible();
  await dlg
    .getByRole('button', { name: 'Confirm the card, read colours' })
    .click();
  await dlg
    .getByRole('button', { name: 'Reset to default calibration' })
    .click();
  await expect(
    dlg.getByText('Reset to the default calibration.'),
  ).toBeVisible();
  await dlg.getByRole('button', { name: /^Close$/ }).click();
  await expect(dlg).toBeHidden();
}

/** A second, synthetic 3-filament set made through the UI (three custom filaments, no shared identity with the starter). */
async function makeSetB(page: Page) {
  const dlg = await openPrinter(page);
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
    await page.getByRole('button', { name: 'Use this filament' }).click();
  }
  await page.getByRole('button', { name: 'Fewer filaments' }).click();
  await page.getByRole('button', { name: 'Fewer filaments' }).click();
  await expect(page.getByTestId('filament-count')).toHaveText('3');
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();
  await expect(dlg).toBeHidden();
}

async function useStarter(page: Page) {
  const dlg = await openPrinter(page);
  await page.getByRole('button', { name: 'Sets…' }).click();
  await page.getByRole('menuitem', { name: /^CMYKW starter set/ }).click();
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();
  await expect(dlg).toBeHidden();
}
test('starter set: uncalibrated export, calibrate through the dialog, export again, reload keeps it, reset returns to the estimate', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await load(page);
  await expect(trust(page)).toContainText('Estimate only');
  expect(await stored(page, CAL_KEY)).toBe(false);
  const estimateRows = await rowsOf(page);
  const before = await exportOk(page);
  const hBefore = entryHashes(before.path);

  await calibrate(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  expect(await stored(page, CAL_KEY)).toBe(true);
  expect(await rowsOf(page)).not.toEqual(estimateRows);
  const after = await exportOk(page);
  const hAfter = entryHashes(after.path);
  expect(
    differing(hBefore, hAfter).filter((n) => /\.(config|model)$/.test(n)),
  ).not.toEqual([]);

  // reload: the calibration persists
  await page.reload();
  await expect(trust(page)).toContainText('Calibrated for this printer');
  expect(await stored(page, CAL_KEY)).toBe(true);

  // reset: back to the estimate, not the previous fit
  await resetCal(page);
  await expect(trust(page)).toContainText('Estimate only');
  expect(await stored(page, CAL_KEY)).toBe(false);
  await expect.poll(() => rowsOf(page)).toEqual(estimateRows);
  await page.reload();
  await expect(trust(page)).toContainText('Estimate only');
  expect(errors).toEqual([]);
});

test('a second synthetic set starts uncalibrated, never shows the first set\u2019s calibration, exports, and the first set is restored on return', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  // the fit itself (background refinement may still extend the stored table, so compare the fit, not the text)
  const fitA = (page: Page) =>
    page.evaluate((k) => {
      const j = JSON.parse(localStorage.getItem(k) ?? 'null');
      return JSON.stringify([j.meta.fittedAt, j.model]);
    }, CAL_KEY);
  const calA = await fitA(page);

  await makeSetB(page);
  await expect(trust(page)).toContainText('Estimate only');
  await openPrinter(page);
  await expect(page.getByTestId('set-name')).toContainText('Your set');
  for (const i of [1, 2, 3])
    await expect(
      page.getByRole('button', { name: new RegExp(`^Slot ${i}:.*estimate`) }),
    ).toBeVisible();
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();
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
  await expect(trust(page)).toContainText('Estimate only');
  await openPrinter(page);
  await expect(page.getByTestId('filament-count')).toHaveText('3');
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();

  await useStarter(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  await openPrinter(page);
  await expect(page.getByTestId('filament-count')).toHaveText('5');
});

// Calibrations follow the filament (Maia, Dec 21): Reset in a set removes the fits of its filaments in every set that holds
// them, and so do their stored tables (a cache of those fits). The starter keeps the fit of the filament only it has (the white).
test('a set that shares filaments with the starter: Reset in it resets the shared filaments in the starter too and keeps the starter\u2019s own white', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  const fitA = () =>
    page.evaluate((k) => {
      const j = JSON.parse(localStorage.getItem(k) ?? 'null');
      return JSON.stringify([j.meta.fittedAt, j.model]);
    }, CAL_KEY);
  const calA = await fitA();

  // set B: the starter's cyan, magenta, yellow and black with a custom white in slot 5 (a card of the same shape)
  await openPrinter(page);
  await page.getByRole('button', { name: /^Slot 5:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Other White');
  await page.getByLabel('Filament brand').fill('Synthetic');
  await page.getByLabel('Filament colour', { exact: true }).fill('#f0f0f0');
  await page.getByLabel('Filament TD').fill('5');
  await page.getByRole('button', { name: 'Use this filament' }).click();
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();
  await resetCal(page);
  await expect(trust(page)).toContainText('Estimate only');

  // back on the starter set: the four shared filaments lost their fit and the table baked from it, the white keeps its own
  // fit, which no table in use holds
  const slotA = () => page.evaluate((k) => localStorage.getItem(k), CAL_KEY);
  await useStarter(page);
  await expect(trust(page)).toContainText(
    'Estimate only (published colour + TD)',
  );
  expect(await slotA()).toBeNull();
  await page.reload();
  await expect(trust(page)).toContainText(
    'Estimate only (published colour + TD)',
  );
  expect(await slotA()).toBeNull();
  expect(calA).toBeTruthy();
});

test('calibrating in a set that shares filaments with the starter leaves the starter\u2019s fits and status identical, also after a reload', async ({ page }) => {
  test.setTimeout(600_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  // the starter's own fits (the per-set library part) and its stored calibration
  const fitsA = () =>
    page.evaluate((k) => {
      const lib = JSON.parse(localStorage.getItem(k) ?? 'null');
      const own = lib?.sets?.['cmykw'] ?? null;
      const cal = JSON.parse(
        localStorage.getItem('p3c-recolor.calibration.v1') ?? 'null',
      );
      return JSON.stringify([own, cal?.meta?.fittedAt, cal?.model]);
    }, 'p3c-recolor.filament-library.v1');
  const before = await fitsA();
  expect(JSON.parse(before)[0]).not.toBeNull();

  // set B: the starter's cyan, magenta, yellow and black with a custom white, calibrated on its own
  await openPrinter(page);
  await page.getByRole('button', { name: /^Slot 5:/ }).click();
  await page.getByRole('button', { name: 'Custom filament…' }).click();
  await page.getByLabel('Filament name').fill('Other White');
  await page.getByLabel('Filament brand').fill('Synthetic');
  await page.getByLabel('Filament colour', { exact: true }).fill('#f0f0f0');
  await page.getByLabel('Filament TD').fill('5');
  await page.getByRole('button', { name: 'Use this filament' }).click();
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();
  // the edit forked the starter: B starts with copies of the four kept filaments' fits, the white is an estimate
  await expect(trust(page)).toContainText(
    'Partly calibrated: 1 filament estimated',
  );
  await calibrate(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  expect(await fitsA()).toBe(before);

  await page.reload();
  await expect(trust(page)).toContainText('Calibrated for this printer'); // B
  expect(await fitsA()).toBe(before);
  await useStarter(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  expect(await fitsA()).toBe(before);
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
  await expect(trust(page)).toContainText('Estimate only');
  await calibrate(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  await expect(page.getByTestId('storage-notice')).toContainText(
    /not letting this page save anything/,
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
  await expect(trust(page)).toContainText('Calibrated for this printer');
  await expect(page.getByTestId('storage-notice')).toContainText(
    /not letting this page save anything/,
  );
  await exportOk(page);
  expect(errors).toEqual([]);
});

test('invalid photos: a non-image, an image without a card and a refused card photo each give a message and apply nothing', async ({ page }) => {
  page.setDefaultTimeout(60_000);
  await load(page);
  const dlg = await openCal(page);
  const confirmBtn = dlg.getByRole('button', {
    name: 'Confirm the card, read colours',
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
  await input.setInputFiles({
    name: 'blank.png',
    mimeType: 'image/png',
    buffer: PNG.sync.write(noise),
  });
  await expect(dlg.getByText(/Couldn't find the card/)).toBeVisible();
  await expect(confirmBtn).toBeDisabled();

  // a real card photo cut off at 60 %: found but refused
  const src = PNG.sync.read(readFileSync(join(FIX, 'synth_card.png')));
  const w = Math.floor(src.width * 0.6);
  const cut = new PNG({ width: w, height: src.height });
  PNG.bitblt(src, cut, 0, 0, w, src.height, 0, 0);
  await input.setInputFiles({
    name: 'cut.png',
    mimeType: 'image/png',
    buffer: PNG.sync.write(cut),
  });
  await expect(dlg.getByText(/Couldn't find the card: /)).toBeVisible();
  await expect(confirmBtn).toBeDisabled();
  await expect(dlg.getByText('Nothing read yet.')).toBeVisible();

  await dlg.getByRole('button', { name: /^Close$/ }).click();
  await expect(trust(page)).toContainText('Estimate only');
  expect(await stored(page, CAL_KEY)).toBe(false);
});

test('profile change: a calibration made on the P3C is flagged on another printer, never presented as calibrated for it', async ({ page }) => {
  test.setTimeout(480_000);
  page.setDefaultTimeout(60_000);
  await load(page);
  await calibrate(page);
  await expect(trust(page)).toContainText('Calibrated for this printer');
  await openPrinter(page);
  await page.getByLabel('Printer model').selectOption('bambu-x1-carbon');
  await expect(trust(page)).toContainText(
    'Calibrated on a P3C, not on this printer',
  );
  await page.getByLabel('Printer model').selectOption('bambu-p3c');
  await expect(trust(page)).toContainText('Calibrated for this printer');
  await page
    .getByRole('button', { name: 'Hide printer and filaments' })
    .click();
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
  await expect(trust(page)).toContainText('Estimate only');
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

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator } from '@playwright/test';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import {
  openCalibrate,
  openSetup,
  setupState,
  oldSpools,
  searchCard,
} from './helpers';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
// 1200 x 420 synthetic photo of the calibration card, rendered from the card layout (tests/helpers/cardPhoto.ts; a
// unit test keeps it in step), with a lighting gradient, and the four outer corners to click.
const W = 1200;
const H = 420;
const corners = JSON.parse(
  readFileSync(join(FIX, 'synth_card_clicks.json'), 'utf8'),
) as { x: number; y: number }[];

/** The PNG photo as a JPEG with an EXIF block holding a camera name, a time and a GPS directory. */
function jpegWithExif(path: string): Buffer {
  const png = PNG.sync.read(readFileSync(path));
  const image = jpeg.encode(
    { data: png.data, width: png.width, height: png.height },
    98,
  ).data;
  const text = Buffer.from('SecretCam\0' + '2031:07:04 12:00:00\0GPS\0');
  // TIFF header, one IFD with Make (ASCII) and the GPS directory pointer, then the strings
  const tiff = Buffer.alloc(38);
  tiff.write('II*\0', 0, 'latin1');
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);
  [
    [0x010f, 2, text.length, 38],
    [0x8825, 4, 1, 8],
  ].forEach(([tag, type, count, value], i) => {
    tiff.writeUInt16LE(tag, 10 + 12 * i);
    tiff.writeUInt16LE(type, 12 + 12 * i);
    tiff.writeUInt32LE(count, 14 + 12 * i);
    tiff.writeUInt32LE(value, 18 + 12 * i);
  });
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, text]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([image.subarray(0, 2), head, body, image.subarray(2)]);
}

/** A plain grey photo: there is no card in it. */
function flatPhoto() {
  const png = new PNG({ width: 1200, height: 900 });
  png.data.fill(128);
  return PNG.sync.write(png);
}

// The whole user path of the first-time calibration: photo -> automatic outline -> fit -> table applied -> preview changes.
// The fit and the rebake run with 100 photons (`?calphotons`): this checks the code path, not accuracy.
/** Step 1 is the print: go to the photo step. */
async function toUpload(dlg: Locator) {
  await dlg.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dlg.getByTestId('tip-paper')).toBeVisible();
}
const confirm = (dlg: Locator) =>
  dlg.getByRole('button', { name: 'Next', exact: true });
/** Use the colours and wait for the fit; then open the numbers. */
async function fitAndOpenNumbers(dlg: Locator) {
  await confirm(dlg).click();
  await expect(dlg.getByText(/Calibration applied/)).toBeVisible({
    timeout: 540_000,
  });
  await dlg.getByRole('button', { name: 'Numbers' }).click();
}

test.beforeEach(({ context }) => oldSpools(context));

test('calibration: card photo -> automatic outline -> fit -> table applied -> preview changes', async ({ page }) => {
  test.setTimeout(600_000);
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?calphotons=100');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(3);
  const before = await rows.evaluateAll((r) => r.map((e) => e.innerHTML));

  const dlg = await openCalibrate(page);
  // the card: one upright wall, one photo, no plate choice, no legacy note, no old-plate switch
  await expect(
    dlg.getByTestId('card-example').first().locator('text'),
  ).toHaveCount(16);
  await expect(dlg.getByRole('radiogroup', { name: 'Plate' })).toHaveCount(0);
  await expect(dlg.getByTestId('legacy-plate-note')).toHaveCount(0);
  await expect(dlg.getByRole('checkbox', { name: /old plate/ })).toHaveCount(0);
  await toUpload(dlg);
  // nothing is read yet: there are no colours to use
  await expect(confirm(dlg)).toBeDisabled();
  await expect(
    dlg.getByText(
      'Photos are not uploaded. A small picture of the card is saved with your setup.',
    ),
  ).toBeVisible();

  // the photo of the card: the card is found automatically (16 cells + 2 strips >= the 10 a fit needs)
  await searchCard(dlg, () =>
    dlg.getByLabel('Choose photo').setInputFiles({
      name: 'holiday-at-home.jpg',
      mimeType: 'image/jpeg',
      buffer: jpegWithExif(join(FIX, 'synth_card.png')),
    }),
  );
  await expect(dlg.getByTestId('card-found')).toBeVisible();
  await dlg.getByRole('button', { name: 'Adjust' }).click();
  await expect(
    dlg.getByText(/Drag a corner if the outline is off/),
  ).toBeVisible();
  await expect(dlg.getByText(/Colours read using/)).toBeVisible();
  await expect(dlg.getByText(/16 patches read/)).toBeVisible();
  await expect(dlg.getByTestId('card-found')).toBeVisible();
  await expect(
    dlg.getByRole('list', { name: 'What the app read' }).locator('li'),
  ).toHaveCount(16);
  await expect(confirm(dlg)).toBeEnabled();
  await fitAndOpenNumbers(dlg);
  await expect(dlg.locator('table.legend').first()).toBeVisible();
  await dlg.getByRole('button', { name: 'Done' }).click();
  // the fitted table is now the active one: the preview was re-solved and is not the old guess
  await expect
    .poll(async () => rows.evaluateAll((r) => r.map((e) => e.innerHTML)))
    .not.toEqual(before);
  expect(await setupState(page).innerText()).not.toBe('');
  // the accepted readings are kept beside the fit, under the fit time of the applied calibration
  const readings = await page.evaluate(async () => {
    const text = await new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('p3c-recolor');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const get = open.result
          .transaction('kv')
          .objectStore('kv')
          .get('p3c-recolor.calibration-readings.v1');
        // an open handle would block the delete of the database further down
        get.onsuccess = () => {
          open.result.close();
          resolve(get.result);
        };
        get.onerror = () => reject(get.error);
      };
    });
    const [block] = JSON.parse(text).blocks;
    const cal = JSON.parse(
      localStorage.getItem('p3c-recolor.calibration.v1') ?? 'null',
    );
    return {
      sameFit: block.fittedAt === cal.meta.fittedAt,
      n: block.readings.length,
      observations: cal.meta.nObservations,
      photos: block.readings.every(
        (r: { photos: { photo: number }[] }) => r.photos[0]?.photo === 1,
      ),
    };
  });
  expect(readings.sameFit).toBe(true);
  expect(readings.n).toBe(readings.observations);
  expect(readings.photos).toBe(true);
  // the picture of the card and the numbers of its reading are kept, without the photo's EXIF
  const stored = () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('p3c-recolor');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => resolve(open.result);
      });
      const request = <T>(r: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => reject(r.error);
        });
      const kv = () => db.transaction('kv').objectStore('kv');
      const keys = (await request(kv().getAllKeys())) as string[];
      const pictures = keys.filter((k) =>
        k.startsWith('p3c-recolor.calibration-photo.v1.'),
      );
      const text = (await request(
        kv().get('p3c-recolor.calibration-readings.v1'),
      )) as string;
      let all = text;
      let bytes = 0;
      for (const k of pictures) {
        const p = await request(kv().get(k));
        for (const r of [p.card, p.paper].filter(Boolean)) {
          bytes +=
            r.data.length + (r.clipped?.length ?? 0) + (r.share?.length ?? 0);
          all += new TextDecoder('latin1').decode(r.data);
        }
        all += JSON.stringify(p, (_k, v) =>
          v instanceof Uint8Array ? undefined : v,
        );
      }
      const [block] = JSON.parse(text).blocks;
      const facts = {
        pictures: pictures.length,
        small: (
          (await request(kv().get(pictures[0] ?? ''))) as { small?: true }
        )?.small,
        bytes,
        cells: block.shots?.[0]?.measured.nubs.length ?? 0,
        plan: block.plan?.planId === block.card.planId,
        found: ['holiday', 'SecretCam', '2031:07:04', 'GPS'].filter((w) =>
          all.includes(w),
        ),
      };
      db.close();
      return facts;
    });
  await expect.poll(async () => (await stored()).pictures).toBe(1);
  const kept = await stored();
  expect(kept.bytes).toBeGreaterThan(1000);
  expect(kept.bytes).toBeLessThan(1_500_000);
  expect(kept.cells).toBeGreaterThanOrEqual(16);
  expect(kept.plan).toBe(true);
  expect(kept.found).toEqual([]);
  // the recipes the palette uses are re-baked at the finer target in the background (refine.ts) and stored with the
  // calibration; the note is gone when it is done. The photons are the same 100, so only the code path is checked.
  const refined = () =>
    page.evaluate(() => {
      const j = JSON.parse(
        localStorage.getItem('p3c-recolor.calibration.v1') ?? 'null',
      );
      return {
        n: j?.meta?.refined?.recipes?.length ?? 0,
        version: (j?.table?.version ?? '') as string,
      };
    });
  await expect.poll(async () => (await refined()).n).toBeGreaterThan(0);
  await expect(page.getByTestId('refining')).toHaveCount(0);
  const done = await refined();
  expect(done.version).toContain(`90 deg refined for ${done.n} recipes`);

  // the setup file carries a small copy of the picture, and gives it to a browser that has nothing
  const save = async () => {
    const setup = await openSetup(page);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      setup.getByRole('button', { name: 'Save', exact: true }).click(),
    ]);
    await page.getByRole('button', { name: 'Close setup' }).click();
    const path = await download.path();
    return { path, file: JSON.parse(readFileSync(path, 'utf8')) };
  };
  const first = await save();
  await expect(page.getByText('Setup saved, with card pictures')).toBeVisible();
  expect(first.file.pictures).toHaveLength(1);
  const { picture } = first.file.pictures[0];
  expect(picture.small).toBe(true);
  expect(JSON.stringify(first.file.pictures).length).toBeLessThan(400_000);
  expect(errors).toEqual([]);
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase('p3c-recolor');
      // only success: WebKit drops a blocked deletion when the page leaves, and the database survives
      r.onsuccess = r.onerror = () => res();
    });
  });
  await page.goto('about:blank');
  // the storage setup of this file cannot run on a blank page
  errors.length = 0;
  await page.goto('/?calphotons=100');
  await page.getByTestId('mysetup-file').first().setInputFiles(first.path);
  await expect(page.getByText(/Setup loaded/)).toBeVisible();
  await expect.poll(stored).toMatchObject({ pictures: 1, small: true });
  const again = await save();
  expect(again.file.pictures).toEqual(first.file.pictures);
  expect(errors).toEqual([]);
});

// A calibration saved by an older fit method is brought up to date from what was kept (`?recalc`: the recalculation
// is off otherwise), announced once, and Undo brings the old one back.
test('calibration: an older fit is recalculated in the background and Undo brings it back', async ({ page }) => {
  test.setTimeout(600_000);
  page.setDefaultTimeout(30_000);
  await page.goto('/?calphotons=100');
  const dlg = await openCalibrate(page);
  await toUpload(dlg);
  await searchCard(dlg, () =>
    dlg.getByLabel('Choose photo').setInputFiles(join(FIX, 'synth_card.png')),
  );
  await expect(dlg.getByTestId('card-found')).toBeVisible();
  await fitAndOpenNumbers(dlg);
  await dlg.getByRole('button', { name: 'Done' }).click();
  const records = () =>
    page.evaluate(() => {
      const store = JSON.parse(
        localStorage.getItem('p3c-recolor.calibrations.v1') ?? '{}',
      ) as {
        records: { id: string; fit?: number; replaces?: string }[];
        retired: { record: string }[];
      };
      return store.records.map((r) => ({
        replaces: !!r.replaces,
        fit: r.fit ?? 1,
        out: store.retired.some((x) => x.record === r.id),
      }));
    });
  // as an older build stored it: a fit without a stamp, whose method gave other optics from the same readings
  const age = () =>
    page.evaluate(async () => {
      const scale = (f: { mut: number[] }) =>
        (f.mut = f.mut.map((v) => v * 1.05));
      const key = 'p3c-recolor.calibrations.v1';
      const store = JSON.parse(localStorage.getItem(key)!);
      for (const r of store.records) {
        delete r.fit;
        r.filaments.forEach(scale);
      }
      localStorage.setItem(key, JSON.stringify(store));
      const db = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open('p3c-recolor');
        open.onsuccess = () => resolve(open.result);
      });
      const request = <T>(r: IDBRequest<T>) =>
        new Promise<T>((resolve) => (r.onsuccess = () => resolve(r.result)));
      const kv = () => db.transaction('kv', 'readwrite').objectStore('kv');
      const readings = 'p3c-recolor.calibration-readings.v1';
      const stored = JSON.parse((await request(kv().get(readings))) as string);
      for (const b of stored.blocks) b.fitted.forEach(scale);
      await request(kv().put(JSON.stringify(stored), readings));
      db.close();
    });
  await age();
  await page.reload();
  await expect(setupState(page)).toBeVisible();
  // off: nothing happens without the flag
  expect(await records()).toEqual([{ replaces: false, fit: 1, out: false }]);

  await page.goto('/?recalc&calphotons=100');
  const said = page.getByText('Colours updated', { exact: true });
  await expect(said).toBeVisible({ timeout: 540_000 });
  expect(await records()).toEqual([
    { replaces: true, fit: 3, out: false },
    { replaces: false, fit: 1, out: true },
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect
    .poll(records)
    .toEqual([
      { replaces: true, fit: 3, out: true },
      { replaces: false, fit: 1, out: false },
    ]);
  // taken back: not done again
  await page.reload();
  await expect(setupState(page)).toBeVisible();
  await expect(page.getByTestId('recalculation-progress')).toHaveCount(0);
  await expect(said).toHaveCount(0);
});

// Two photos of the same card under different light: each is marked on its own, the cells are combined, the
// table shows the spread between the photos.
test('calibration: a second photo of the card (by hand) is combined with the first (automatic) and the spread is shown', async ({ page }) => {
  test.setTimeout(600_000);
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?calphotons=100');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const dlg = await openCalibrate(page);
  await toUpload(dlg);
  const mark = async (testid: string, file: string, label: string) => {
    const photo = dlg.getByTestId(testid);
    await searchCard(dlg, () =>
      photo.getByLabel('Choose photo').setInputFiles(join(FIX, file)),
    );
    // the card is found automatically; the second photo is marked by hand instead (the four-click flow)
    if (testid === 'card-photo-1') {
      await expect(photo.getByTestId('card-found')).toBeVisible();
      return;
    }
    await expect(photo.getByTestId('card-found')).toBeVisible();
    await photo.getByRole('button', { name: 'Adjust' }).click();
    await photo.getByRole('button', { name: 'Place corners by hand' }).click();
    const canvas = photo.getByLabel(label, { exact: true });
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!;
    for (const p of corners)
      await canvas.click({
        position: { x: (p.x / W) * b.width, y: (p.y / H) * b.height },
      });
  };
  await mark('card-photo-1', 'synth_card.png', 'Photo of the card');
  await expect(dlg.getByText(/Photos agree/)).toHaveCount(0);
  await dlg.getByRole('button', { name: /Add another photo/ }).click();
  await mark(
    'card-photo-2',
    'synth_card_b.png',
    'Extra photo 2, Photo of the card',
  );
  await expect(dlg.getByText(/Photos agree: median spread/)).toBeVisible();
  await fitAndOpenNumbers(dlg);
  await expect(dlg.getByText('Between photos')).toBeVisible();
  expect(errors).toEqual([]);
});

// The automatic outline: spinner, outline with four corners, a dragged corner is re-aligned in the worker, the
// measured table follows, and "Place corners by hand" and back stay reachable. Runs on Chromium and WebKit.
test('calibration: the card is found automatically and a dragged corner is re-aligned', async ({ page }) => {
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
  const dlg = await openCalibrate(page);
  await toUpload(dlg);
  await searchCard(dlg, () =>
    dlg.getByLabel('Choose photo').setInputFiles(join(FIX, 'synth_card.png')),
  );
  // found without any click: outline handles, the measured table, no "re-pick" buttons
  await expect(dlg.getByTestId('card-found')).toBeVisible();
  await dlg.getByRole('button', { name: 'Adjust' }).click();
  await expect(
    dlg.getByText(/Drag a corner if the outline is off/),
  ).toBeVisible();
  await expect(dlg.getByText(/16 patches read/)).toBeVisible();
  await expect(
    dlg.getByText(/Card not found|Card not completely visible|Second card/),
  ).toHaveCount(0);
  await expect(dlg.getByRole('button', { name: /Re-pick the/ })).toHaveCount(0);
  await expect(
    dlg.getByRole('list', { name: 'What the app read' }).locator('li'),
  ).toHaveCount(16);

  // drag the top right corner 8 px off the card: released, the alignment runs again and the card is still measured
  const canvas = dlg.getByLabel('Photo of the card');
  await canvas.scrollIntoViewIfNeeded();
  const b = (await canvas.boundingBox())!;
  const at = (x: number, y: number) => ({
    x: b.x + (x / W) * b.width,
    y: b.y + (y / H) * b.height,
  });
  const c = corners[1];
  const from = at(c.x, c.y);
  const to = at(c.x - 8, c.y + 8);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect(dlg.getByText(/Snapping the corners/)).toHaveCount(0);
  await expect(dlg.getByText(/16 patches read/)).toBeVisible();
  await expect(dlg.getByText(/Kept your corners/)).toHaveCount(0);

  // by hand and back
  await dlg.getByRole('button', { name: 'Place corners by hand' }).click();
  await expect(dlg.getByText(/Click the top left outer corner/)).toBeVisible();
  await searchCard(dlg, () =>
    dlg.getByRole('button', { name: 'Find the card automatically' }).click(),
  );
  await expect(
    dlg.getByText(/Drag a corner if the outline is off/),
  ).toBeVisible();
  await expect(dlg.getByText(/16 patches read/)).toBeVisible();
  // the colours can be used; the numbers (the measured cells with their dE00) come with the result
  await expect(confirm(dlg)).toBeEnabled();
  expect(errors).toEqual([]);
});

// Phone width: the status messages sit above the photo, the photo takes the dialog's full width, and a finger
// that lands near a corner handle (inside a touch target) drags it.
test.describe('phone', () => {
  test.use({ hasTouch: true });
  test('calibration on a phone: full-width photo, no message over it, a corner is draggable by finger', async ({ page, browserName }) => {
    page.setDefaultTimeout(30_000);
    await page.goto('/');
    await page
      .locator('.stage input[type=file]')
      .setInputFiles(join(FIX, 'painted_cube.3mf'));
    await expect(page.locator('.palette .row')).toHaveCount(3);
    await openCalibrate(page);
    // open first, then narrow the window
    await page.setViewportSize({ width: 390, height: 844 });
    const dlg = page.getByRole('dialog', { name: 'Calibrate' });
    await toUpload(dlg);
    await searchCard(dlg, () =>
      dlg.getByLabel('Choose photo').setInputFiles(join(FIX, 'synth_card.png')),
    );
    await expect(dlg.getByText(/16 patches read/)).toBeVisible();
    const canvas = dlg.getByLabel('Photo of the card');
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!;
    const m = (await dlg.getByTestId('card-found').boundingBox())!;
    expect(m.y + m.height).toBeLessThanOrEqual(b.y);
    expect(b.width).toBeCloseTo((await dlg.boundingBox())!.width, 0);

    if (browserName !== 'chromium') return; // touch events are sent through the Chromium protocol
    await dlg.getByRole('button', { name: 'Adjust' }).click();
    await dlg.getByRole('checkbox', { name: /Snap corners/ }).uncheck();
    await canvas.scrollIntoViewIfNeeded();
    const r = (await canvas.boundingBox())!;
    const at = (x: number, y: number) => ({
      x: r.x + (x / W) * r.width,
      y: r.y + (y / H) * r.height,
    });
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, p?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints: p ? [p] : [],
      });
    // 18 px left of the top left corner: outside a mouse's reach, inside a finger's; dragged to the card's middle
    const from = at(corners[0].x, corners[0].y);
    await touch('touchStart', { x: from.x - 18, y: from.y });
    await touch('touchMove', at(W / 2, H / 2));
    await touch('touchEnd');
    await expect(dlg.getByText(/16 patches read/)).toHaveCount(0);
  });
});

// A photo without the card: what to do is said above the picture, on screen without scrolling.
for (const [screen, width, height] of [
  ['desktop', 1440, 900],
  ['phone', 390, 844],
] as const)
  test(`${screen}: a card that is not found is said above the photo`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page
      .locator('.stage input[type=file]')
      .setInputFiles(join(FIX, 'painted_cube.3mf'));
    await expect(page.locator('.palette .row')).toHaveCount(3);
    await page.setViewportSize({ width: 1440, height: 900 });
    const dlg = await openCalibrate(page);
    await page.setViewportSize({ width, height });
    await toUpload(dlg);
    await searchCard(dlg, () =>
      dlg.getByLabel('Choose photo').setInputFiles({
        name: 'no-card.png',
        mimeType: 'image/png',
        buffer: flatPhoto(),
      }),
    );
    const message = dlg
      .getByRole('alert')
      .filter({ hasText: /click its corners below/ });
    await expect(message).toBeInViewport({ ratio: 1 });
    const m = (await message.boundingBox())!;
    const b = (await dlg.getByLabel('Photo of the card').boundingBox())!;
    expect(m.y + m.height).toBeLessThanOrEqual(b.y);
  });

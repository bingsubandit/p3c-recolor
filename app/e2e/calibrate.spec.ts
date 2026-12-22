import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator } from '@playwright/test';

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

// The whole user path of the first-time calibration: photo -> automatic outline -> fit -> table applied -> preview changes.
// The fit and the rebake run with 100 photons (`?calphotons`): this checks the code path, not accuracy.
/** Steps 1 and 2 of the dialog are read-only: go to "Upload and confirm". */
async function toUpload(dlg: Locator) {
  await dlg.getByRole('button', { name: /Next: take photos/ }).click();
  await expect(dlg.getByTestId('tip-paper')).toBeVisible();
  await dlg.getByRole('button', { name: /Next: upload photos/ }).click();
}
const confirm = (dlg: Locator) =>
  dlg.getByRole('button', { name: 'Confirm the card, read colours' });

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

  await page
    .locator('.ui-toolbar')
    .getByRole('button', { name: 'Calibrate' })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  // the card: one upright wall, one photo, no plate choice, no legacy note, no old-plate switch
  await expect(dlg.getByTestId('card-description')).toContainText(
    '16 colour patches in 2 rows',
  );
  await expect(dlg.getByRole('radiogroup', { name: 'Plate' })).toHaveCount(0);
  await expect(dlg.getByTestId('legacy-plate-note')).toHaveCount(0);
  await expect(dlg.getByRole('checkbox', { name: /old plate/ })).toHaveCount(0);
  await toUpload(dlg);
  // nothing is read yet: the card cannot be confirmed and there is no fit button before the results step
  await expect(confirm(dlg)).toBeDisabled();
  await expect(
    dlg.getByRole('button', { name: 'Fit and rebuild table' }),
  ).toHaveCount(0);

  // the photo of the card: the card is found automatically (16 cells + 2 strips >= the 10 a fit needs)
  await dlg
    .getByLabel('Choose photo')
    .setInputFiles(join(FIX, 'synth_card.png'));
  await expect(
    dlg.getByText(/Drag a corner if the outline is off/),
  ).toBeVisible();
  await expect(dlg.getByText(/Colours read using/)).toBeVisible();
  await expect(dlg.getByText(/16 of 16/)).toBeVisible();
  await expect(dlg.getByTestId('card-found')).toBeVisible();
  await expect(
    dlg.getByRole('list', { name: 'What the app read' }).locator('li'),
  ).toHaveCount(16);
  await expect(confirm(dlg)).toBeEnabled();
  await confirm(dlg).click();
  await expect(dlg.locator('table.legend').first()).toBeVisible();
  const fit = dlg.getByRole('button', { name: 'Fit and rebuild table' });
  await expect(fit).toBeEnabled();

  await fit.click();
  await expect(dlg.getByText(/Calibration applied/)).toBeVisible({
    timeout: 540_000,
  });
  await dlg.getByRole('button', { name: /^Close$/ }).click();
  // the fitted table is now the active one: the preview was re-solved and is not the old guess
  await expect
    .poll(async () => rows.evaluateAll((r) => r.map((e) => e.innerHTML)))
    .not.toEqual(before);
  expect(await page.getByTestId('trust-chip').innerText()).not.toBe('');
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
        get.onsuccess = () => resolve(get.result);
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
  expect(errors).toEqual([]);
});

// Two photos of the same card under different light: each is marked on its own, the cells are combined, the
// table shows the spread between the photos.
test('calibration: a second photo of the card (by hand) is combined with the first (automatic) and the spread is shown', async ({ page }) => {
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'painted_cube.3mf'));
  await expect(page.locator('.palette .row')).toHaveCount(3);
  await page
    .locator('.ui-toolbar')
    .getByRole('button', { name: 'Calibrate' })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await toUpload(dlg);
  const mark = async (testid: string, file: string, label: string) => {
    const photo = dlg.getByTestId(testid);
    await photo.getByLabel('Choose photo').setInputFiles(join(FIX, file));
    // the card is found automatically; the second photo is marked by hand instead (the four-click flow)
    if (testid === 'card-photo-1') {
      await expect(photo.getByText(/Colours read using/)).toBeVisible();
      return;
    }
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
  await confirm(dlg).click();
  await expect(dlg.getByText(/Spread between photos/)).toHaveCount(0);
  await dlg.getByRole('button', { name: /Back/ }).click();
  await dlg.getByRole('button', { name: /Add another photo/ }).click();
  await mark(
    'card-photo-2',
    'synth_card_b.png',
    'Extra photo 2, Photo of the card',
  );
  await confirm(dlg).click();
  await expect(dlg.getByText('Spread between photos (dE00)')).toBeVisible();
  await expect(dlg.getByText(/Photos agree: median spread/)).toBeVisible();
  await expect(
    dlg.getByRole('button', { name: 'Fit and rebuild table' }),
  ).toBeEnabled();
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
  await page
    .locator('.ui-toolbar')
    .getByRole('button', { name: 'Calibrate' })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await toUpload(dlg);
  await dlg
    .getByLabel('Choose photo')
    .setInputFiles(join(FIX, 'synth_card.png'));
  // found without any click: outline handles, the measured table, no "re-pick" buttons
  await expect(
    dlg.getByText(/Drag a corner if the outline is off/),
  ).toBeVisible();
  await expect(dlg.getByText(/16 of 16/)).toBeVisible();
  await expect(dlg.getByText(/Couldn't find the card/)).toHaveCount(0);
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
  await expect(dlg.getByText(/16 of 16/)).toBeVisible();
  await expect(dlg.getByText(/Kept your corners/)).toHaveCount(0);

  // by hand and back
  await dlg.getByRole('button', { name: 'Place corners by hand' }).click();
  await expect(dlg.getByText(/Click the top left outer corner/)).toBeVisible();
  await dlg
    .getByRole('button', { name: 'Find the card automatically' })
    .click();
  await expect(
    dlg.getByText(/Drag a corner if the outline is off/),
  ).toBeVisible();
  await expect(dlg.getByText(/16 of 16/)).toBeVisible();
  // confirming reads the table: the measured cells with their dE00
  await confirm(dlg).click();
  await expect(dlg.locator('table.legend').first()).toBeVisible();
  expect(errors).toEqual([]);
});

// Phone width: the status messages sit outside the photo, the photo takes the dialog's full width, and a finger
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
    await page
      .locator('.ui-toolbar')
      .getByRole('button', { name: 'Calibrate' })
      .click();
    // the toolbar button is not shown on a phone: open first, then narrow the window
    await page.setViewportSize({ width: 390, height: 844 });
    const dlg = page.getByRole('dialog', { name: 'Calibrate' });
    await toUpload(dlg);
    await dlg
      .getByLabel('Choose photo')
      .setInputFiles(join(FIX, 'synth_card.png'));
    await expect(dlg.getByText(/16 of 16/)).toBeVisible();
    const canvas = dlg.getByLabel('Photo of the card');
    await canvas.scrollIntoViewIfNeeded();
    const b = (await canvas.boundingBox())!;
    const m = (await dlg.getByTestId('card-found').boundingBox())!;
    expect(m.y).toBeGreaterThanOrEqual(b.y + b.height);
    expect(b.width).toBeCloseTo((await dlg.boundingBox())!.width, 0);

    if (browserName !== 'chromium') return; // touch events are sent through the Chromium protocol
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
    await expect(dlg.getByText(/16 of 16/)).toHaveCount(0);
  });
});

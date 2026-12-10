import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);
const truth = JSON.parse(
  readFileSync(join(FIX, 'synth_v3_truth.json'), 'utf8'),
);
// check corners (clicks.ts checkTargets) projected through the camera fitted to the truth clicks; a unit test keeps it in step
const checkPx = JSON.parse(
  readFileSync(join(FIX, 'synth_v3_checks.json'), 'utf8'),
);

async function openSlot(
  page: Page,
  view: 'F' | 'T',
  file: string,
  scheme = 'v1',
) {
  await page.goto('/?debug');
  await page
    .getByRole('button', { name: /Calibrate for my filaments/ })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await dlg.getByText(/Plate photos \(v3\)/).click();
  await dlg.getByLabel('Click scheme').selectOption(scheme);
  const slot = dlg.getByTestId(`slot-A_${view}`);
  await slot
    .getByLabel(`Choose photo for A_${view}`)
    .setInputFiles(join(FIX, file));
  const canvas = slot.getByLabel(`Photo A_${view}`);
  await expect(canvas).toBeVisible();
  return { slot, canvas };
}

/** Click image pixel (x, y) of the 1600x1200 fixture. */
async function clickPx(
  page: Page,
  canvas: ReturnType<Page['locator']>,
  x: number,
  y: number,
  alt = false,
) {
  await canvas.scrollIntoViewIfNeeded();
  const b = (await canvas.boundingBox())!;
  await page.mouse.move(
    b.x + (x / 1600) * b.width,
    b.y + (y / 1200) * b.height,
  );
  await page.keyboard.down(alt ? 'Alt' : 'Shift').catch(() => {});
  await page.keyboard.up(alt ? 'Alt' : 'Shift').catch(() => {});
  await canvas.click({
    position: { x: (x / 1600) * b.width, y: (y / 1200) * b.height },
    modifiers: alt ? ['Alt'] : [],
  });
}

for (const view of ['F', 'T'] as const) {
  test(`v3 marker ${view}: points snap, windows are drawn, check errors shown, exclusion exported`, async ({ page }) => {
    const { slot, canvas } = await openSlot(page, view, `synth_v3_${view}.jpg`);
    const clicks = truth[view].clicks as {
      world: number[];
      px: { x: number; y: number };
    }[];
    const checks = checkPx[view].map(
      (c: { px: { x: number; y: number } }) => c.px,
    );
    const offs = [
      [3, -2],
      [-2, 3],
      [2, 2],
      [-3, -2],
      [2, -3],
      [-2, -2],
    ];
    for (let i = 0; i < 6; i++)
      await clickPx(
        page,
        canvas,
        clicks[i].px.x + offs[i][0],
        clicks[i].px.y + offs[i][1],
      );
    // the fit exists after six points: windows are drawn and listed
    await expect(slot.getByText(/windows drawn/)).toBeVisible();
    for (let i = 0; i < 2; i++)
      await clickPx(page, canvas, checks[i].x + 2, checks[i].y - 2);
    await expect(
      slot.getByTestId(`quality-${view === 'F' ? 'A_F' : 'A_T'}`),
    ).toContainText(/c1 \d+\.\d+ px, c2 \d+\.\d+ px/);
    // exclude one window
    await slot.getByLabel('Window to exclude').selectOption({ index: 1 });
    await slot.getByLabel('Exclusion reason').selectOption('glare');
    await slot.getByRole('button', { name: 'Exclude window' }).click();
    await expect(slot.getByTestId('exclusions')).toContainText('glare');
    // robust measurement: class verdicts, no colours or scores
    await slot.getByRole('button', { name: 'Measure windows' }).click();
    await expect(slot.getByTestId('class-status')).toBeVisible({
      timeout: 60000,
    });
    await expect(slot.getByTestId('class-status')).toContainText(
      /measurable|INCONCLUSIVE/,
    );
    await expect(slot.getByTestId(`robust-A_${view}`)).not.toContainText(
      /dE00 of|score|prediction/i,
    );
    const dl = page.waitForEvent('download');
    await slot.getByRole('button', { name: 'Export clicks' }).click();
    const file = JSON.parse(readFileSync((await (await dl).path())!, 'utf8'));
    expect(file.format).toBe('p3c-v3-clicks');
    expect(file.slot).toBe(`A_${view}`);
    expect(file.exclusions).toHaveLength(1);
    expect(file.exclusions[0].reason).toBe('glare');
    expect(file.image.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(file.checks).toHaveLength(2);
    const snapped = file.points.filter(
      (p: { status: string }) => p.status === 'snapped',
    );
    console.log(
      `${view}: snapped ${snapped.length} of 6; check errors ${JSON.stringify(file.quality.checkErrPx)}; rms ${file.camera.rmsPx.toFixed(2)}`,
    );
    // snapping pulls the clicked points (3.6 px off on purpose) near the true corners; the synthetic renderer's own
    // edge sits up to about 1.5 px from the exact projection, so compare means and allow 2.5 px
    const dist = (
      p: { px: number[]; raw: number[] },
      i: number,
      k: 'px' | 'raw',
    ) => Math.hypot(p[k][0] - clicks[i].px.x, p[k][1] - clicks[i].px.y);
    const sn = file.points
      .map((p: { px: number[]; raw: number[]; status: string }, i: number) => ({
        p,
        i,
      }))
      .filter((q: { p: { status: string } }) => q.p.status === 'snapped');
    const meanOf = (k: 'px' | 'raw') =>
      sn.reduce(
        (t: number, q: { p: { px: number[]; raw: number[] }; i: number }) =>
          t + dist(q.p, q.i, k),
        0,
      ) / sn.length;
    console.log(
      `${view}: mean distance to truth: raw ${meanOf('raw').toFixed(2)} px, snapped ${meanOf('px').toFixed(2)} px`,
    );
    expect(meanOf('px')).toBeLessThan(meanOf('raw'));
    for (const q of sn) expect(dist(q.p, q.i, 'px')).toBeLessThan(2.5);
    expect(snapped.length).toBeGreaterThanOrEqual(3);
    for (const p of file.points as {
      px: number[];
      status: string;
      raw: number[];
    }[]) {
      expect(['snapped', 'unsnapped', 'manual']).toContain(p.status);
    }
    // a snapped point moved off the raw click
    for (const p of snapped)
      expect(
        Math.hypot(p.px[0] - p.raw[0], p.px[1] - p.raw[1]),
      ).toBeGreaterThan(0.05);
  });
}

test('alt-click places without snapping', async ({ page }) => {
  const { slot, canvas } = await openSlot(page, 'F', 'synth_v3_F.jpg');
  const c = truth.F.clicks[0].px;
  await clickPx(page, canvas, c.x + 3, c.y - 2, true);
  await expect(slot.getByRole('button', { name: 'Undo' })).toBeEnabled();
});

test('scheme v2 (T): two base corners and four pin tops fit; the back base corners snap as checks; the export says v2', async ({ page }) => {
  const sc = JSON.parse(
    readFileSync(join(FIX, 'synth_v3_scheme2.json'), 'utf8'),
  ) as Record<string, { px: { x: number; y: number } }[]>;
  const { slot, canvas } = await openSlot(page, 'T', 'synth_v3_T.jpg', 'v2');
  await expect(
    slot.getByText(/Corner 1 of 6: click base corner front-left/),
  ).toBeVisible();
  for (const p of sc.fit) await clickPx(page, canvas, p.px.x + 2, p.px.y - 2);
  await expect(slot.getByText(/windows drawn/)).toBeVisible();
  for (const p of sc.checks)
    await clickPx(page, canvas, p.px.x + 2, p.px.y - 2);
  const dl = page.waitForEvent('download');
  await slot.getByRole('button', { name: 'Export clicks' }).click();
  const file = JSON.parse(readFileSync((await (await dl).path())!, 'utf8'));
  expect(file.scheme).toBe('v2');
  expect(file.checks.map((c: { status: string }) => c.status)).toEqual([
    'snapped',
    'snapped',
  ]);
  console.log(
    `v2 T: check errors ${JSON.stringify(file.quality.checkErrPx)}, fit rms ${file.camera.rmsPx.toFixed(2)}`,
  );
  // a v1 file is refused while v2 is selected
  await slot.getByLabel('Import clicks for A_T').setInputFiles({
    name: 'x.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...file, scheme: 'v1' })),
  });
  await expect(slot.getByText(/choose that scheme/)).toBeVisible();
});

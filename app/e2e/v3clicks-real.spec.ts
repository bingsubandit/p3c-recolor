import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DNG = join(ROOT, 'data', 'photos', 'APC_0011.dng');
const CLICKS = join(
  ROOT,
  'data',
  'measurements',
  'plate_v3_A',
  'clicks_D.json',
);
// the LFS photo is a pointer file (a few hundred bytes) when LFS content is not checked out
const have =
  existsSync(DNG) && statSync(DNG).size > 1_000_000 && existsSync(CLICKS);

test('real photo APC_0011 (piece A, T): snap versus the frozen set D clicks (information only)', async ({ page }) => {
  test.skip(!have, 'APC_0011.dng (LFS) or clicks_D.json absent');
  test.setTimeout(120_000);
  const frozen = (
    JSON.parse(readFileSync(CLICKS, 'utf8')) as {
      key: string;
      clicks: number[][];
    }[]
  ).find((e) => e.key === 'D11_T_A')!.clicks;
  await page.goto('/?debug');
  await page
    .locator('.ui-toolbar')
    .getByRole('button', { name: 'Calibrate' })
    .click();
  const dlg = page.getByRole('dialog', { name: 'Calibrate' });
  await dlg.getByText(/Plate photos \(v3\)/).click();
  const slot = dlg.getByTestId('slot-A_T');
  await slot.getByLabel('Choose photo for A_T').setInputFiles(DNG);
  const canvas = slot.getByLabel('Photo A_T');
  await expect(canvas).toBeVisible({ timeout: 60_000 });
  const [w, h] = await canvas.evaluate((c: HTMLCanvasElement) => [
    c.width,
    c.height,
  ]);
  await canvas.scrollIntoViewIfNeeded();
  const b = (await canvas.boundingBox())!;
  const offs = [
    [3, -2],
    [-2, 3],
    [2, 2],
    [-3, -2],
    [2, -3],
    [-2, -2],
  ];
  for (let i = 0; i < 6; i++) {
    const [x, y] = [frozen[i][0] + offs[i][0], frozen[i][1] + offs[i][1]];
    await canvas.click({
      position: { x: (x / w) * b.width, y: (y / h) * b.height },
    });
  }
  await expect(slot.getByText(/windows drawn/)).toBeVisible();
  const dl = page.waitForEvent('download');
  await slot.getByRole('button', { name: 'Export clicks' }).click();
  const f = JSON.parse(readFileSync((await (await dl).path())!, 'utf8'));
  const rows = f.points.map(
    (p: { px: number[]; status: string }, i: number) => {
      const d = Math.hypot(p.px[0] - frozen[i][0], p.px[1] - frozen[i][1]);
      return `${i + 1}:${p.status}:${d.toFixed(2)}px`;
    },
  );
  console.log(
    `APC_0011 A_T snap vs frozen set D (clicks were 2-4 px off): ${rows.join('  ')}; fit RMS ${f.camera.rmsPx.toFixed(2)} px`,
  );
  expect(f.points).toHaveLength(6);
});

import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The 8-corner marking of a tops photo (?dev, AMENDMENT4) on a synthetic picture made here: the flat tops and 20 degree
// roofs of piece 1 seen from above by a pinhole camera. No photo is used.

type V3 = [number, number, number];
const W = 1600,
  H = 1200;
const geom = JSON.parse(
  readFileSync(
    join(process.cwd(), 'src/lib/calibration/tops/topsGeometry.json'),
    'utf8',
  ),
) as Record<
  'units' | 'pins',
  { piece: number; faces: Record<string, { corners: V3[] }> }[]
>;
const y1 = 80.86869354863656,
  y0 = 70.86869354863656;
/** The 8 corners of slot P1_overhead in click order (AMENDMENT4). */
const CORNERS: V3[] = [
  [81.5, 85.86869354863656, 2.5],
  [81.5, y1, 7.5],
  [81.5, 64, 5],
  [107.5, y0, 7.5],
  [148.5, y0, 7.5],
  [174.5, y1, 7.5],
  [174.5, 85.86869354863656, 2.5],
  [174.5, 64, 5],
];
/** A camera 300 mm above the piece, tipped 0.12 towards the wall side. */
function project(p: V3) {
  const c: V3 = [128, 75, 4];
  const d = [p[0] - c[0], p[1] - (c[1] - 36), p[2] - (c[2] + 300)];
  const len = Math.hypot(36, 300);
  const z = [0, 36 / len, -300 / len];
  const x = [1, 0, 0];
  const y = [0, -300 / len, -36 / len];
  const dot = (a: number[]) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const f = 0.8 * W * (len / 105);
  return { x: W / 2 + (f * dot(x)) / dot(z), y: H / 2 + (f * dot(y)) / dot(z) };
}

async function syntheticPng(page: Page): Promise<Buffer> {
  const faces = [...geom.units, ...geom.pins]
    .filter((e) => e.piece === 1)
    .flatMap((e, i) =>
      ['wall', 'slope20', 'top', 'slope45'].map((f) => ({
        fill: `hsl(${(i * 47) % 360} 40% ${f === 'top' ? 60 : 45}%)`,
        quad: e.faces[f].corners.map(project),
      })),
    );
  const url = await page.evaluate(
    ({ faces, W, H }) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      g.fillStyle = '#333';
      g.fillRect(0, 0, W, H);
      for (const f of faces) {
        g.fillStyle = f.fill;
        g.beginPath();
        f.quad.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
        g.fill();
      }
      return c.toDataURL('image/png');
    },
    { faces, W, H },
  );
  return Buffer.from(url.split(',')[1], 'base64');
}

for (const size of [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
])
  test(`?dev: 8 clicks on a synthetic tops picture, the outlines, Looks right (${size.name})`, async ({ page }) => {
    await page.setViewportSize(size.viewport);
    await page.goto('/?dev');
    await page.getByLabel('Photo from this device').setInputFiles({
      name: 'P1_overhead_1.png',
      mimeType: 'image/png',
      buffer: await syntheticPng(page),
    });
    await page.getByLabel('Slot').selectOption('P1_overhead');
    await page
      .getByRole('button', { name: 'Open this photo (8 clicks)' })
      .click();
    const canvas = page.getByLabel('Photo P1_overhead');
    await expect
      .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width))
      .toBe(W);
    const panel = page.getByTestId('eight');
    await expect(panel).toContainText('Corner 1 of 8');
    for (let i = 0; i < CORNERS.length; i++) {
      await canvas.scrollIntoViewIfNeeded();
      const box = (await canvas.boundingBox())!;
      const p = project(CORNERS[i]);
      await page.mouse.click(
        box.x + (p.x * box.width) / W,
        box.y + (p.y * box.height) / H,
      );
      await expect(panel).toContainText(`${i + 1} of 8 corners clicked`);
      if (i === 4 && process.env.SHOTS)
        await page.screenshot({
          path: join(process.env.SHOTS, `mark-${size.name}.png`),
          fullPage: true,
        });
    }
    await expect(panel).toContainText(
      'Do the yellow lines sit on the edges in your photo?',
    );
    if (process.env.SHOTS)
      await page.screenshot({
        path: join(process.env.SHOTS, `check-${size.name}.png`),
        fullPage: true,
      });
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Looks right' }).click();
    const file = await (await download).path();
    const j = JSON.parse(readFileSync(file, 'utf8'));
    expect(j.scheme).toBe('resection8');
    expect(j.overlayConfirmed).toBe(true);
    expect(j.points).toHaveLength(8);
    await expect(panel).toContainText(
      'Saved tops_P1_overhead_1_8corners.clicks.json',
    );
  });

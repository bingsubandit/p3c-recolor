import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The flat tops marking (?dev) on a synthetic picture made here: the plate seen from above, turned half way round as the
// second photo of the print is. No photo is used.

const layout = JSON.parse(
  readFileSync(
    join(process.cwd(), 'src/lib/calibration/tops/flatLayout.json'),
    'utf8',
  ),
) as {
  size: [number, number];
  clicks: [number, number][];
  tiles: {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    recipe: [number, number][];
  }[];
  white: { x0: number; x1: number; y0: number; y1: number }[];
};
const S = 16,
  W = 1600,
  H = 1400;
/** photo pixel of a plate point, the print turned half way round */
const px = (x: number, y: number) => ({
  x: W / 2 - (x - layout.size[0] / 2) * S,
  y: H / 2 + (y - layout.size[1] / 2) * S,
});
/** the print's corners 1 to 4: corner 1 lies at the bottom right of this photo */
const corners = layout.clicks.map(([x, y]) => px(x, y));

async function picture(page: Page): Promise<Buffer> {
  const hex = ['#0086d6', '#ec008c', '#f4ee2a', '#101010', '#f0f0f0'];
  const rect = (
    r: { x0: number; x1: number; y0: number; y1: number },
    fill: string,
  ) => ({ fill, a: px(r.x0, r.y0), b: px(r.x1, r.y1) });
  const mix = (recipe: [number, number][]) => {
    const c = [1, 3, 5].map((i) =>
      Math.round(
        recipe.reduce(
          (s, [f, r]) => s + r * parseInt(hex[f - 1].slice(i, i + 2), 16),
          0,
        ),
      ),
    );
    return `rgb(${c.join(',')})`;
  };
  const rects = [
    rect({ x0: 0, x1: layout.size[0], y0: 0, y1: layout.size[1] }, '#141414'),
    ...layout.white.map((w) => rect(w, '#e8e8e8')),
    ...layout.tiles.map((t) => rect(t, mix(t.recipe))),
  ];
  const url = await page.evaluate(
    ({ rects, W, H }) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      g.fillStyle = '#d8d8d4';
      g.fillRect(0, 0, W, H);
      for (const r of rects) {
        g.fillStyle = r.fill;
        g.fillRect(r.a.x, r.a.y, r.b.x - r.a.x, r.b.y - r.a.y);
      }
      return c.toDataURL('image/png');
    },
    { rects, W, H },
  );
  return Buffer.from(url.split(',')[1], 'base64');
}

async function open(page: Page) {
  await page.goto('/?dev');
  await page.getByLabel('Photo from this device').setInputFiles({
    name: 'IMG_0001.png',
    mimeType: 'image/png',
    buffer: await picture(page),
  });
  const canvas = page.getByLabel('Photo flat');
  await expect
    .poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width))
    .toBe(W);
  return { canvas, panel: page.getByTestId('flat') };
}

async function click(page: Page, p: { x: number; y: number }, n: number) {
  const canvas = page.getByLabel('Photo flat');
  await canvas.scrollIntoViewIfNeeded();
  await canvas.evaluate((c, fy) => {
    const r = c.getBoundingClientRect();
    window.scrollBy(0, r.top + r.height * fy - window.innerHeight / 2);
  }, p.y / H);
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(
    box.x + (p.x * box.width) / W,
    box.y + (p.y * box.height) / H,
  );
  await expect(page.getByTestId('flat')).toContainText(`${n} of 8 clicks`);
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS)
    await page.screenshot({
      path: join(process.env.SHOTS, `${name}.png`),
      fullPage: true,
    });
};

for (const size of [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'phone', viewport: { width: 390, height: 844 } },
])
  test(`?dev: flat tops, two rounds of 4 corners, the outlines, one click file (${size.name})`, async ({ page }) => {
    await page.setViewportSize(size.viewport);
    const { panel } = await open(page);
    await page.getByRole('button', { name: 'Turn the drawing' }).click();
    await page.getByRole('button', { name: 'Turn the drawing' }).click();
    await expect(panel).toContainText('Corner 1 of 4, round 1 of 2');
    const all = [...corners, ...corners];
    for (let i = 0; i < all.length; i++) {
      await click(page, all[i], i + 1);
      if (i === 1) await shot(page, `mark-${size.name}`);
    }
    await expect(panel).toContainText('Do the yellow lines sit on the edges?');
    await shot(page, `mark-check-${size.name}`);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Looks right' }).click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe('flat_IMG_0001.clicks.json');
    const j = JSON.parse(readFileSync(await saved.path(), 'utf8'));
    expect(j.overlayConfirmed).toBe(true);
    expect(j.points).toHaveLength(8);
    await expect(panel).toContainText('Saved flat_IMG_0001.clicks.json');
  });

test('?dev: flat tops, a start a quarter turn off is refused at marking time', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { panel } = await open(page);
  const off = [...corners.slice(1), corners[0]];
  const all = [...off, ...off];
  for (let i = 0; i < all.length; i++) await click(page, all[i], i + 1);
  await expect(panel).toContainText('Wrong start corner');
  await expect(
    page.getByRole('button', { name: 'Looks right' }),
  ).not.toBeVisible();
  await shot(page, 'mark-wrong-desktop');
});

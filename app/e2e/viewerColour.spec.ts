import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { oldSpools } from './helpers';
import JSZip from 'jszip';

// From prediction to pixel (docs/generic-optics.md): a face toward the light shows its swatch's colour, a face
// turned from it only gets darker, by the same factor in every channel. Default light, both views.
const CUBE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
  'unpainted_cube.3mf',
);
const COLOURS = [
  '#FFFFFF',
  '#8C8A87',
  '#D9261C',
  '#3FA535',
  '#1F6FD1',
  '#6B3A1F',
  '#FFC21A',
  '#101010',
];
/**
 * The horizontal part of the camera's direction from the model in the fitted view (Viewer.tsx). Only a wall prints the
 * swatch's colour (a sloped face is predicted at its own angle), so the camera is brought level for a face to it.
 */
const VIEW = [1, -1.6, 0];
/** The fitted view's elevation above the horizon, as a share of the full turn that a drag over the canvas height is. */
const ELEVATION = Math.atan(1.1 / Math.hypot(1, 1.6)) / (2 * Math.PI);

/** The fixture cube in one colour; with `facing`, turned so that one face looks straight at the camera. */
async function cube(colour: string, facing: boolean): Promise<Buffer> {
  const zip = await JSZip.loadAsync(readFileSync(CUBE));
  const cfg = 'Metadata/project_settings.config';
  // the unpainted fixture has no filament colours of its own
  zip.file(cfg, JSON.stringify({ filament_colour: Array(5).fill(colour) }));
  if (facing) {
    // Rodrigues' rotation taking the front face's normal (0, -1, 0) to the view direction
    const len = Math.hypot(...VIEW);
    const d = VIEW.map((v) => v / len);
    const k = [-d[2], 0, d[0]];
    const s = Math.hypot(...k);
    const u = k.map((v) => v / s);
    const c = -d[1];
    const turn = (p: number[]) => {
      const dot = u[0] * p[0] + u[1] * p[1] + u[2] * p[2];
      const x = [
        u[1] * p[2] - u[2] * p[1],
        u[2] * p[0] - u[0] * p[2],
        u[0] * p[1] - u[1] * p[0],
      ];
      return p.map((v, i) => v * c + x[i] * s + u[i] * dot * (1 - c));
    };
    const name = '3D/3dmodel.model';
    const xml = await zip.file(name)!.async('string');
    zip.file(
      name,
      xml.replace(
        /<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g,
        (_, x, y, z) => {
          const [a, b, e] = turn([+x, +y, +z]);
          return `<vertex x="${a}" y="${b}" z="${e}"`;
        },
      ),
    );
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function load(page: Page, colour: string, facing: boolean) {
  await page.goto('/');
  await page
    .locator('input[type="file"]:not([accept*="json"])')
    .setInputFiles({
      name: 'cube.3mf',
      mimeType: 'model/3mf',
      buffer: await cube(colour, facing),
    });
  await expect(page.locator('.palette .row')).toHaveCount(1);
  if (!facing) return;
  const box = (await page.locator('canvas').first().boundingBox())!;
  const x = box.x + box.width * 0.1;
  const y = box.y + box.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - box.height * ELEVATION, { steps: 8 });
  await page.mouse.up();
}

/**
 * The points, given as fractions of a view with nothing over it, in the view as framed: in the part the tool rail and
 * the facts bar leave free (Viewer.tsx). The fitted distance follows the free height, the narrower side here.
 */
async function framed(page: Page, at: number[][]): Promise<number[][]> {
  const view = (await page.locator('canvas').first().boundingBox())!;
  const rail = (await page.locator('.rail').boundingBox())!;
  const bar = (await page.locator('.factsline').boundingBox())!;
  const right = (view.x + view.width - rail.x) / view.width;
  const bottom = (view.y + view.height - bar.y) / view.height;
  return at.map(([x, y]) => [
    0.5 - right / 2 + (x - 0.5) * (1 - bottom),
    0.5 - bottom / 2 + (y - 0.5) * (1 - bottom),
  ]);
}

/** sRGB bytes of the canvas at points given as fractions of its size. */
async function pixels(page: Page, at: number[][]): Promise<number[][]> {
  await page.waitForTimeout(500);
  const png = (await page.locator('canvas').first().screenshot()).toString(
    'base64',
  );
  return page.evaluate(
    async ([data, points]) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const img = await createImageBitmap(new Blob([bytes]));
      const cv = new OffscreenCanvas(img.width, img.height);
      const g = cv.getContext('2d')!;
      g.drawImage(img, 0, 0);
      return points.map(([x, y]) => [
        ...g
          .getImageData(
            Math.round(x * img.width),
            Math.round(y * img.height),
            1,
            1,
          )
          .data.slice(0, 3),
      ]);
    },
    [png, at] as const,
  );
}

const bytes = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (v: number) =>
  v <= 10.31 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
/** The colour the row says will print. */
const swatch = async (page: Page) =>
  (await page
    .locator('.palette .row [aria-label^="Will print"]')
    .getAttribute('aria-label'))!.slice(-7);

for (const colour of COLOURS)
  test(`a face toward the light shows the swatch, ${colour}`, async ({ page }) => {
    await load(page, colour, true);
    for (const [view, want] of [
      ['Print', await swatch(page)],
      ['Model', colour],
    ]) {
      await page.getByRole('button', { name: view, exact: true }).click();
      const [seen] = await pixels(page, [[0.5, 0.5]]);
      bytes(want).forEach((v, i) =>
        expect(Math.abs(seen[i] - v)).toBeLessThanOrEqual(2),
      );
    }
  });

for (const colour of ['#FFFFFF', '#D9261C', '#3FA535', '#8C8A87'])
  test(`shaded walls keep the swatch's chromaticity, ${colour}`, async ({ page }) => {
    await load(page, colour, false);
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    const want = bytes(await swatch(page)).map(lin);
    // the two walls seen in the fitted view
    const seen = await pixels(
      page,
      await framed(page, [
        [0.37, 0.6],
        [0.67, 0.58],
      ]),
    );
    for (const face of seen) {
      const got = face.map(lin);
      // one shading factor for all channels, never above the swatch
      const shade = got.reduce((a, b) => a + b) / want.reduce((a, b) => a + b);
      expect(shade).toBeLessThan(1);
      got.forEach((v, i) =>
        expect(Math.abs(v - shade * want[i])).toBeLessThan(0.012),
      );
    }
  });

test('white is printed white on every face as far as predicted, and is not out of reach', async ({ page }) => {
  await oldSpools(page);
  await load(page, '#FFFFFF', false);
  await page.locator('.palette .row .rowhead').first().click();
  await expect(page.getByTestId('out-of-reach')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  // top, front left and right side
  const at = await framed(page, [
    [0.5, 0.29],
    [0.37, 0.6],
    [0.67, 0.58],
  ]);
  const print = await pixels(page, at);
  await page.getByRole('button', { name: 'Model', exact: true }).click();
  const model = await pixels(page, at);
  // the generic estimate over the white level: the flat top (layer model, above the white level so shown as white),
  // then the walls
  const predicted = [
    [1, 1, 1],
    [0.938, 0.942, 0.959],
    [0.938, 0.942, 0.959],
  ];
  predicted.forEach((face, f) =>
    face.forEach((v, i) =>
      expect(Math.abs(lin(print[f][i]) / lin(model[f][i]) - v)).toBeLessThan(
        0.03,
      ),
    ),
  );
});

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { exportOk, loadCube, openOrientation } from './helpers';

// Browser smoke tests of two release-plan stage 6 routes: the top recipe (`?toprecipe`) and a see-through part.
const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);

interface Tri {
  paint: string;
  /** z of the world-space face normal (the item transform applied) */
  nz: number;
}

/** Triangles of the export's first model: paint string and world up-component of the normal. */
async function readTriangles(path: string): Promise<Tri[]> {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const xml = await zip.file('3D/3dmodel.model')!.async('string');
  const t = /<item\b[^>]*transform="([^"]*)"/
    .exec(xml)![1]
    .split(/\s+/)
    .map(Number);
  const verts = [
    ...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g),
  ].map((m) => [+m[1], +m[2], +m[3]]);
  const w = (v: number[]) => [
    v[0] * t[0] + v[1] * t[3] + v[2] * t[6],
    v[0] * t[1] + v[1] * t[4] + v[2] * t[7],
    v[0] * t[2] + v[1] * t[5] + v[2] * t[8],
  ];
  const tris: Tri[] = [];
  for (const m of xml.matchAll(/<triangle\b([^>]*)\/>/g)) {
    const a = (k: string) => +new RegExp(`\\b${k}="(\\d+)"`).exec(m[1])![1];
    const p = [a('v1'), a('v2'), a('v3')].map((i) => w(verts[i]));
    const e1 = p[1].map((x, i) => x - p[0][i]);
    const e2 = p[2].map((x, i) => x - p[0][i]);
    tris.push({
      paint: /paint_color="([^"]*)"/.exec(m[1])?.[1] ?? '',
      nz: e1[0] * e2[1] - e1[1] * e2[0],
    });
  }
  return tris;
}

/** Load the cube (optionally tipped about X), export, return the triangles. */
async function cubeExport(page: Page, url: string, tip: boolean) {
  await loadCube(page, url);
  await expect(page.locator('.stage canvas')).toBeVisible();
  if (tip) {
    await openOrientation(page);
    await page
      .getByRole('group', { name: 'Print orientation' })
      .getByRole('button', { name: 'Tip forward' })
      .click();
  }
  const { path } = await exportOk(page);
  return readTriangles(path);
}

/** Indices of the triangles the top recipe repainted (paint differs from the plain export). */
const changed = (top: Tri[], plain: Tri[]) =>
  top.flatMap((t, i) => (t.paint !== plain[i].paint ? [i] : []));

test('top recipe: only upward faces are repainted, and tipping the cube changes which', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const plain = await cubeExport(page, '/?calphotons=100', false);
  const top = await cubeExport(page, '/?calphotons=100&toprecipe', false);
  const topTipped = await cubeExport(page, '/?calphotons=100&toprecipe', true);
  const plainTipped = await cubeExport(page, '/?calphotons=100', true);
  expect(top).toHaveLength(plain.length);
  const up = changed(top, plain);
  expect(up.length).toBeGreaterThan(0);
  for (const i of up) expect(top[i].nz).toBeGreaterThan(0);
  const upTipped = changed(topTipped, plainTipped);
  expect(upTipped.length).toBeGreaterThan(0);
  for (const i of upTipped) expect(topTipped[i].nz).toBeGreaterThan(0);
  expect(upTipped).not.toEqual(up);
});

const CLEAR_SETUP = JSON.stringify({
  printers: [],
  sets: [
    {
      id: 'e2e-clear',
      name: 'CMYK + clear',
      filaments: [
        ['Cyan', '#0086D6', 3],
        ['Magenta', '#EC008C', 3],
        ['Yellow', '#F4EE2A', 3],
        ['Black', '#111111', 0.5],
        ['Clear', '#F4F4F4', 80],
      ].map(([name, hex, td], i) => ({
        slot: i + 1,
        name,
        hex,
        td,
        ...(i === 4
          ? { transparency: { kind: 'clear', attenuationMm: 20 } }
          : {}),
      })),
    },
  ],
  printerId: 'bambu-p3c',
  setId: 'e2e-clear',
});

test('see-through part: preview renders and the export carries the clear part settings', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((setup) => {
    if (!localStorage.getItem('seeded')) {
      localStorage.setItem('seeded', '1');
      localStorage.setItem('p3c-recolor.setup.v1', setup);
    }
  }, CLEAR_SETUP);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?calphotons=100');
  await page
    .locator('.stage input[type=file]')
    .setInputFiles(join(FIX, 'unpainted_cube.3mf'));
  const rows = page.locator('.palette .row');
  await expect(rows).toHaveCount(1);
  await rows.first().locator('.rowhead').click();
  await page.getByLabel('See-through', { exact: true }).selectOption('clear');
  await expect(page.getByText('see-through (estimate)')).toBeVisible();
  await expect(page.locator('.stage canvas')).toBeVisible();
  const { path } = await exportOk(page);
  const zip = await JSZip.loadAsync(readFileSync(path));
  const ms = await zip.file('Metadata/model_settings.config')!.async('string');
  expect(ms).toContain('key="sparse_infill_density" value="100%"');
  expect(ms).toContain('key="sparse_infill_pattern" value="zig-zag"');
  expect(ms).toContain('key="top_shell_layers" value="999"');
  expect(ms).toContain('key="bottom_shell_layers" value="999"');
  expect(ms).toContain('key="extruder" value="5"');
  expect(errors).toEqual([]);
});

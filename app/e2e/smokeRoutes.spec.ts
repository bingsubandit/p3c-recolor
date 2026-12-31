import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { decodePaint, expandPaint } from '../src/lib/threemf/paint';
import { exportOk, loadCube, turnByKeys } from './helpers';

// Browser smoke tests of two release-plan stage 6 routes: the top recipe of upward faces and a see-through part.
const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'files',
);

interface Tri {
  /** paint state of each leaf of the triangle's paint tree, 0 resolved to the object's extruder */
  leaves: number[];
  /** angle of the face to the bed, degrees, when it looks up; undefined for a face that does not */
  up: number | undefined;
}

/** Triangles of a 3MF's first model, in file order (the item transform applied). */
async function readTriangles(path: string): Promise<Tri[]> {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const xml = await zip.file('3D/3dmodel.model')!.async('string');
  const config = await zip
    .file('Metadata/model_settings.config')!
    .async('string');
  const extruder = +/key="extruder" value="(\d+)"/.exec(config)![1];
  const t = /<item\b[^>]*transform="([^"]*)"/
    .exec(xml)![1]
    .split(/\s+/)
    .map(Number);
  const verts = [
    ...xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g),
  ].map((m) => [+m[1], +m[2], +m[3]]);
  const w = (v: number[]) =>
    [0, 1, 2].map((i) => v[0] * t[i] + v[1] * t[3 + i] + v[2] * t[6 + i]);
  const tris: Tri[] = [];
  for (const m of xml.matchAll(/<triangle\b([^>]*)\/>/g)) {
    const a = (k: string) => +new RegExp(`\\b${k}="(\\d+)"`).exec(m[1])![1];
    const p = [a('v1'), a('v2'), a('v3')].map((i) => w(verts[i]));
    const e1 = p[1].map((x, i) => x - p[0][i]);
    const e2 = p[2].map((x, i) => x - p[0][i]);
    const n = [
      e1[1] * e2[2] - e1[2] * e2[1],
      e1[2] * e2[0] - e1[0] * e2[2],
      e1[0] * e2[1] - e1[1] * e2[0],
    ];
    const paint = /paint_color="([^"]*)"/.exec(m[1])?.[1];
    const leaves: number[] = [];
    const tree = paint ? decodePaint(paint, 'bambu') : { state: 0 };
    expandPaint(tree, p as Parameters<typeof expandPaint>[1], (_, s) =>
      leaves.push(s || extruder),
    );
    const deg = (Math.acos(n[2] / Math.hypot(...n)) * 180) / Math.PI;
    tris.push({ leaves, up: deg < 90 ? deg : undefined });
  }
  return tris;
}

/**
 * The export paints exactly the faces that look up under 45 degrees in the top recipe: there is one slot per source
 * colour for those faces (S) and one for all others (R), and they differ for at least one colour.
 */
function expectTopPaint(source: Tri[], out: Tri[]) {
  expect(out).toHaveLength(source.length);
  const top = new Map<number, number>();
  const rest = new Map<number, number>();
  out.forEach((t, i) => {
    expect(t.leaves).toHaveLength(source[i].leaves.length);
    const map = t.up !== undefined && t.up < 45 - 0.1 ? top : rest;
    source[i].leaves.forEach((colour, k) => {
      const slot = map.get(colour) ?? t.leaves[k];
      map.set(colour, slot);
      expect(t.leaves[k], `triangle ${i}, face at ${t.up}`).toBe(slot);
    });
  });
  const split = [...top].filter(([c, s]) => rest.has(c) && rest.get(c) !== s);
  expect(split.length).toBeGreaterThan(0);
}

/** Load the cube (optionally tipped about X), export, return the triangles. */
async function cubeExport(page: Page, url: string, tip: boolean) {
  await loadCube(page, url);
  await expect(page.locator('.stage canvas')).toBeVisible();
  if (tip) await turnByKeys(page, 'X', 'ArrowUp', 6);
  const { path } = await exportOk(page);
  return readTriangles(path);
}

test('top recipe: the paint follows the faces that look up', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const source = await readTriangles(join(FIX, 'painted_cube.3mf'));
  const upright = await cubeExport(page, '/?calphotons=100', false);
  expectTopPaint(source, upright);
  const tipped = await cubeExport(page, '/?calphotons=100', true);
  expectTopPaint(source, tipped);
  // the two orientations paint different faces
  expect(tipped.map((t) => t.leaves)).not.toEqual(upright.map((t) => t.leaves));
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
  v: 2,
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
  const field = page.getByLabel('Transparency in percent');
  await field.fill('100');
  await field.blur();
  await expect(page.getByTestId('see-estimate')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.locator('.stage canvas')).toBeVisible();
  const { path } = await exportOk(page);
  const zip = await JSZip.loadAsync(readFileSync(path));
  const ms = await zip.file('Metadata/model_settings.config')!.async('string');
  expect(ms).toContain('key="sparse_infill_density" value="100%"');
  expect(ms).toContain('key="sparse_infill_pattern" value="zig-zag"');
  expect(ms).toContain('key="top_shell_layers" value="999"');
  expect(ms).toContain('key="bottom_shell_layers" value="999"');
  // the part takes the clear filament or a mix with it (ids after the four other spools)
  expect(
    Number(/key="extruder" value="(\d+)"/.exec(ms)![1]),
  ).toBeGreaterThanOrEqual(5);
  expect(errors).toEqual([]);
});

// The bundled lighthouse (project/design/lighthouse/make_lighthouse.py writes it): the app reads its eight colours,
// it is one printable solid without overhangs beyond 45 degrees, and its export passes the 3mf gate.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { check3mf, hasPython, meshProblems } from '../../../tests/check3mf';
import { paintedSlice, TOP_THIN, topFaceDecision } from '../topFaceRule';
import type { LoadedModel } from '../types';
import { exportP3C } from './export';
import { isClosedMesh, load, parseModelXml, type Mesh } from './load';

const bytes = new Uint8Array(
  readFileSync(
    fileURLToPath(
      new URL('../../../public/examples/lighthouse.3mf', import.meta.url),
    ),
  ),
);

/** red, blue, green, brown, white, grey, sand, yellow */
const COLOURS = [
  '#D9261C',
  '#1F6FD1',
  '#3FA535',
  '#6B3A1F',
  '#F5F4EF',
  '#8C8A87',
  '#EBC57C',
  '#FFC21A',
];

let model: LoadedModel;
let mesh: Mesh;
const corners = (t: number) =>
  [0, 1, 2].map((k) => {
    const v = mesh.tris[t * 3 + k];
    return [mesh.verts[v * 3], mesh.verts[v * 3 + 1], mesh.verts[v * 3 + 2]];
  });

beforeAll(async () => {
  model = await load(bytes);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('3D/3dmodel.model')!.async('string');
  mesh = parseModelXml(xml).objects.get('1')!.mesh!;
});

describe('bundled lighthouse', () => {
  it('has eight painted colours and stays light for a web page', () => {
    expect(model.sourcePalette).toEqual(COLOURS);
    expect(model.usedExtruders).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(Object.values(model.groupKinds!)).toEqual(Array(8).fill('paint'));
    // every triangle is painted whole: colour borders run along mesh edges
    expect(model.states.length).toBe(mesh.tris.length / 3);
    expect(model.states.length).toBeLessThan(40000);
    expect(bytes.length).toBeLessThan(1.5e6);
  });

  it('is one closed solid within 80 mm wide and 90 mm high, standing flat', () => {
    expect(isClosedMesh(mesh)).toBe(true);
    const root = Array.from({ length: mesh.verts.length / 3 }, (_, i) => i);
    const find = (i: number): number =>
      root[i] === i ? i : (root[i] = find(root[i]));
    let volume = 0;
    let base = 0;
    for (let t = 0; t < mesh.tris.length / 3; t++) {
      const [a, b, c] = mesh.tris.slice(t * 3, t * 3 + 3);
      root[find(a)] = find(b);
      root[find(b)] = find(c);
      const [p, q, r] = corners(t);
      volume +=
        (p[0] * (q[1] * r[2] - q[2] * r[1]) +
          p[1] * (q[2] * r[0] - q[0] * r[2]) +
          p[2] * (q[0] * r[1] - q[1] * r[0])) /
        6;
      if (p[2] === 0 && q[2] === 0 && r[2] === 0)
        base +=
          Math.abs(
            (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]),
          ) / 2;
    }
    expect(new Set(root.map((_, i) => find(i))).size).toBe(1);
    expect(volume).toBeGreaterThan(0);
    // the flat base is the whole sea disc (radius 38.4 mm)
    expect(base).toBeGreaterThan(4600);
    const span = (axis: number) => {
      const v = mesh.verts.filter((_, i) => i % 3 === axis);
      return [
        v.reduce((a, b) => Math.min(a, b)),
        v.reduce((a, b) => Math.max(a, b)),
      ];
    };
    for (const axis of [0, 1])
      expect(span(axis)[1] - span(axis)[0]).toBeLessThanOrEqual(80);
    expect(span(2)[0]).toBe(0);
    expect(span(2)[1]).toBeLessThanOrEqual(90);
  });

  it('needs no support: nothing but the base faces down beyond 45 degrees', () => {
    const bad: number[][][] = [];
    for (let t = 0; t < mesh.tris.length / 3; t++) {
      const [p, q, r] = corners(t);
      if (p[2] === 0 && q[2] === 0 && r[2] === 0) continue;
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      // cos 45 degrees, with room for the file's 4-decimal coordinates
      if (n[2] / Math.hypot(...n) < -0.71) bad.push([p, q, r]);
    }
    expect(bad).toEqual([]);
  });

  it('paints the slopes between 45 and 67.5 degrees: their lower corners on rims do not count as thin', () => {
    const d = topFaceDecision(model.positions, {
      layerHeight: 0.2,
      firstLayerHeight: 0.2,
      topColourLayers: 5,
    });
    const p = model.positions;
    const area = { mid: 0, thin: 0 };
    for (let t = 0; t < d.length; t++) {
      const o = t * 9;
      const u = [0, 1, 2].map((c) => p[o + 3 + c] - p[o + c]);
      const v = [0, 1, 2].map((c) => p[o + 6 + c] - p[o + c]);
      const n = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      const twice = Math.hypot(...n);
      const angle = (Math.acos(n[2] / twice) * 180) / Math.PI;
      if (angle < 45 || angle >= 67.4) continue;
      if (paintedSlice(d[t]) !== undefined) area.mid += twice / 2;
      if (d[t] === TOP_THIN) area.thin += twice / 2;
    }
    expect(area.mid).toBeGreaterThan(1000);
    // two slivers really have less than the top shell under their centroid (0.1 mm2); judged at seven points it was
    // 45 % of this area
    expect(area.thin / (area.mid + area.thin)).toBeLessThan(0.001);
  });

  it('exports to a 3mf that passes the gate', async () => {
    const out = await exportP3C(
      model,
      model.usedExtruders.map((e, i) => ({
        sourceExtruder: e,
        recipe: { slots: [(i % 5) + 1], ratios: [1] },
        previewHex: '#808080',
      })),
    );
    expect(await meshProblems(out)).toEqual([]);
    if (hasPython()) expect(check3mf(out)).toMatch(/OK/);
  }, 30000);
});

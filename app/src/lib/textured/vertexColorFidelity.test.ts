import { beforeAll, describe, expect, it } from 'vitest';
import { deltaE00, hexToLab, linToLab, srgbToLinear } from '../color';
import { convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';

beforeAll(() => installNodeImageDecoder());

type RGB = [number, number, number];

/**
 * A cartoon-like vertex-colored strip: flat sRGB regions, shaded variants of three of them
 * (x0.95 and x0.88), and the one-cell blend between neighbours that interpolation makes.
 * Columns are the area weights (rows are all the same height, so area is proportional).
 */
const FLATS: { name: string; rgb: RGB; cols: number }[] = [
  { name: 'white', rgb: [255, 255, 255], cols: 50 },
  { name: 'near white', rgb: [254, 254, 254], cols: 6 },
  { name: 'pink', rgb: [240, 156, 174], cols: 40 },
  { name: 'yellow', rgb: [248, 234, 100], cols: 30 },
  { name: 'light blue', rgb: [150, 200, 240], cols: 14 },
  { name: 'mid blue', rgb: [60, 110, 200], cols: 10 },
  { name: 'red', rgb: [220, 30, 40], cols: 8 },
  { name: 'black', rgb: [10, 10, 12], cols: 8 },
];
const shade = (c: RGB, f: number): RGB => [
  Math.round(c[0] * f),
  Math.round(c[1] * f),
  Math.round(c[2] * f),
];
/** column order: flats with their shaded variants next to them. */
const COLUMNS: RGB[] = (() => {
  const out: RGB[] = [];
  const rep = (c: RGB, n: number) => {
    for (let i = 0; i < n; i++) out.push(c);
  };
  for (const f of FLATS) {
    rep(f.rgb, f.cols);
    if (['white', 'pink', 'yellow'].includes(f.name)) {
      rep(shade(f.rgb, 0.95), 6);
      rep(shade(f.rgb, 0.88), 4);
    }
  }
  return out;
})();
const NC = COLUMNS.length;
const ROWS = 3;
const vcol = (i: number): RGB => COLUMNS[Math.min(i, NC - 1)];
const sRGBflats = FLATS.filter((f) => f.name !== 'near white');

/** vertices (NC+1) x (ROWS+1), z up plane in x,y (Z-up formats) */
function grid() {
  const pos: number[] = [],
    col: RGB[] = [],
    idx: number[] = [];
  for (let j = 0; j <= ROWS; j++)
    for (let i = 0; i <= NC; i++) {
      pos.push(i, j * 2, 0);
      col.push(vcol(i));
    }
  const W = NC + 1;
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < NC; i++) {
      const a = j * W + i,
        b = a + 1,
        c = a + W,
        d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  return { pos, col, idx };
}

const enc = (s: string) => new TextEncoder().encode(s);

function makeObj(): { name: string; data: Uint8Array }[] {
  const g = grid();
  const L: string[] = [];
  for (let i = 0; i < g.pos.length / 3; i++)
    L.push(
      `v ${g.pos[i * 3]} ${g.pos[i * 3 + 1]} ${g.pos[i * 3 + 2]} ${g.col[i].map((x) => x / 255).join(' ')}`,
    );
  for (let t = 0; t < g.idx.length / 3; t++)
    L.push(
      `f ${g.idx[t * 3] + 1} ${g.idx[t * 3 + 1] + 1} ${g.idx[t * 3 + 2] + 1}`,
    );
  return [{ name: 'strip.obj', data: enc(L.join('\n')) }];
}

function makePly(
  kind: 'uchar' | 'float',
): { name: string; data: Uint8Array }[] {
  const g = grid();
  const n = g.pos.length / 3;
  const L = [
    'ply',
    'format ascii 1.0',
    `element vertex ${n}`,
    'property float x',
    'property float y',
    'property float z',
    ...['red', 'green', 'blue'].map((c) => `property ${kind} ${c}`),
    `element face ${g.idx.length / 3}`,
    'property list uchar int vertex_indices',
    'end_header',
  ];
  for (let i = 0; i < n; i++)
    L.push(
      `${g.pos[i * 3]} ${g.pos[i * 3 + 1]} ${g.pos[i * 3 + 2]} ${g.col[i]
        .map((x) => (kind === 'uchar' ? x : x / 255))
        .join(' ')}`,
    );
  for (let t = 0; t < g.idx.length / 3; t++)
    L.push(`3 ${g.idx[t * 3]} ${g.idx[t * 3 + 1]} ${g.idx[t * 3 + 2]}`);
  return [{ name: 'strip.ply', data: enc(L.join('\n')) }];
}

/** glTF: COLOR_0 is LINEAR. */
function makeGltf(): { name: string; data: Uint8Array }[] {
  const g = grid();
  const n = g.pos.length / 3;
  const pos = new Float32Array(g.pos);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++)
      col[i * 3 + k] = srgbToLinear(g.col[i][k] / 255);
  const idx = new Uint32Array(g.idx);
  const bin = new Uint8Array(pos.byteLength + col.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(col.buffer), pos.byteLength);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength + col.byteLength);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, COLOR_0: 1 }, indices: 2, material: 0 },
        ],
      },
    ],
    materials: [{ pbrMetallicRoughness: { metallicFactor: 0 } }],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: n,
        type: 'VEC3',
        min: [0, 0, 0],
        max: [NC, ROWS * 2, 0],
      },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5125, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
      { buffer: 0, byteOffset: pos.byteLength, byteLength: col.byteLength },
      {
        buffer: 0,
        byteOffset: pos.byteLength + col.byteLength,
        byteLength: idx.byteLength,
      },
    ],
    buffers: [
      {
        byteLength: bin.length,
        uri:
          'data:application/octet-stream;base64,' +
          Buffer.from(bin).toString('base64'),
      },
    ],
  };
  return [{ name: 'strip.gltf', data: enc(JSON.stringify(json)) }];
}

const FORMATS: [string, () => { name: string; data: Uint8Array }[]][] = [
  ['obj', makeObj],
  ['ply (uchar)', () => makePly('uchar')],
  ['ply (float)', () => makePly('float')],
  ['gltf', makeGltf],
];

/** worst dE00 over the flats of: palette colour nearest to the flat. */
function worst(hex: string[], flats = sRGBflats) {
  let w = 0;
  const per: Record<string, number> = {};
  for (const f of flats) {
    const lab = linToLab(f.rgb.map((x) => srgbToLinear(x / 255)) as RGB);
    const d = Math.min(...hex.map((h) => deltaE00(lab, hexToLab(h))));
    per[f.name] = +d.toFixed(2);
    w = Math.max(w, d);
  }
  return { w, per };
}

describe('vertex-color palette fidelity', () => {
  for (const [name, make] of FORMATS) {
    describe(name, () => {
      it('reads vertex colours back as the sRGB source (round trip)', async () => {
        const src = await loadSource(make());
        // one vertex per flat column: its linear value must match the file's sRGB
        // (OBJ is un-indexed by the loader: find the vertex by position)
        const g = grid();
        for (const i of [0, 60, 120]) {
          const want = g.col[i].map((x) => srgbToLinear(x / 255));
          let v = 0;
          while (src.pos[v * 3] !== i || src.pos[v * 3 + 1] !== 0) v++;
          const got = [0, 1, 2].map((k) => src.color![v * 3 + k]);
          for (let k = 0; k < 3; k++)
            expect(got[k]).toBeCloseTo(want[k], name === 'ply (uchar)' ? 2 : 4);
        }
      });
      it('palette at N = number of flats reproduces the flats (dE00 <= 2)', async () => {
        const src = await loadSource(make());
        const r = convertSource(src, {
          sizeMm: 80,
          paletteSize: sRGBflats.length,
        });
        const { w, per } = worst(r.palette.hex);

        expect(w, JSON.stringify(per)).toBeLessThanOrEqual(2);
      });
      it('the large flats stay close as N shrinks', async () => {
        const src = await loadSource(make());
        const big = sRGBflats.filter((f) =>
          ['white', 'pink', 'yellow'].includes(f.name),
        );
        for (const n of [5, 4, 3]) {
          const r = convertSource(src, { sizeMm: 80, paletteSize: n });
          const { w, per } = worst(r.palette.hex, big);
          expect(w, `N=${n} ${JSON.stringify(per)}`).toBeLessThanOrEqual(2);
        }
      });
    });
  }
});

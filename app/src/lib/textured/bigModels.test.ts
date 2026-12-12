// Big-model regression: a model of over 1.1M triangles must go through load -> recolour (palette
// solve) -> export for every input format without a stack overflow ("Maximum call stack size
// exceeded" came from spreading a multi-million-line array into push()). Runs in the normal suite,
// so CI runs it on every push.
import { beforeAll, describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import { DEFAULT_PARAMS } from '../optimizer';
import { emptyState, solve, surfaceAreas } from '../palette';
import { exportP3C } from '../threemf/export';
import { load } from '../threemf/load';
import type { ColorAssignment, LoadedModel } from '../types';
import { buildTexturedPackage } from './export3mf';
import { convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';
import { makePng } from './testAssets';
import type { TexturedRaw } from './types';

beforeAll(() => installNodeImageDecoder());

const BIG = { W: 1000, H: 565 }; // 1 128 000 triangles
const SMALL = { W: 60, H: 34 };

const REGION_RGB = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 0],
  [0, 255, 255],
  [255, 0, 255],
  [40, 40, 40],
  [230, 230, 230],
];

/** Closed UV sphere (radius 50); each vertex belongs to one of 8 colour regions. */
function sphere(W: number, H: number) {
  const nv = 2 + (H - 1) * W;
  const pos = new Float32Array(nv * 3);
  const region = new Uint8Array(nv);
  const vid = (i: number, j: number) =>
    j === 0 ? 0 : j === H ? 1 : 2 + (j - 1) * W + (i % W);
  const put = (v: number, x: number, y: number, z: number, r: number) => {
    pos.set([x, y, z], v * 3);
    region[v] = r;
  };
  put(0, 0, 0, 50, 0);
  put(1, 0, 0, -50, 4);
  for (let j = 1; j < H; j++)
    for (let i = 0; i < W; i++) {
      const th = (Math.PI * j) / H,
        ph = (2 * Math.PI * i) / W;
      put(
        vid(i, j),
        50 * Math.sin(th) * Math.cos(ph),
        50 * Math.sin(th) * Math.sin(ph),
        50 * Math.cos(th),
        (Math.floor((i * 4) / W) + (j * 2 >= H ? 4 : 0)) % 8,
      );
    }
  const idx = new Uint32Array(2 * W * (H - 1) * 3);
  let n = 0;
  const f = (a: number, b: number, c: number) => {
    idx[n++] = a;
    idx[n++] = b;
    idx[n++] = c;
  };
  for (let i = 0; i < W; i++) {
    f(vid(i, 0), vid(i, 1), vid(i + 1, 1));
    f(vid(i, H), vid(i + 1, H - 1), vid(i, H - 1));
  }
  for (let j = 1; j < H - 1; j++)
    for (let i = 0; i < W; i++) {
      f(vid(i, j), vid(i, j + 1), vid(i + 1, j));
      f(vid(i + 1, j), vid(i, j + 1), vid(i + 1, j + 1));
    }
  return { nv, pos, region, idx };
}

const enc = (s: string) => new TextEncoder().encode(s);

function makeObj(W: number, H: number): Uint8Array {
  const g = sphere(W, H);
  const L: string[] = [];
  for (let v = 0; v < g.nv; v++) {
    const c = REGION_RGB[g.region[v]].map((x) => x / 255);
    L.push(
      `v ${g.pos[v * 3]} ${g.pos[v * 3 + 1]} ${g.pos[v * 3 + 2]} ${c[0]} ${c[1]} ${c[2]}`,
    );
  }
  for (let t = 0; t < g.idx.length; t += 3)
    L.push(`f ${g.idx[t] + 1} ${g.idx[t + 1] + 1} ${g.idx[t + 2] + 1}`);
  return enc(L.join('\n') + '\n');
}

/** Binary little-endian PLY with uchar vertex colours. */
function makePly(W: number, H: number): Uint8Array {
  const g = sphere(W, H);
  const nt = g.idx.length / 3;
  const head = enc(
    `ply\nformat binary_little_endian 1.0\nelement vertex ${g.nv}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face ${nt}\nproperty list uchar int vertex_indices\nend_header\n`,
  );
  const out = new Uint8Array(head.length + g.nv * 15 + nt * 13);
  out.set(head);
  const dv = new DataView(out.buffer);
  let o = head.length;
  for (let v = 0; v < g.nv; v++) {
    for (let k = 0; k < 3; k++)
      dv.setFloat32(o + 4 * k, g.pos[v * 3 + k], true);
    o += 12;
    for (let k = 0; k < 3; k++) out[o++] = REGION_RGB[g.region[v]][k];
  }
  for (let t = 0; t < nt; t++) {
    out[o++] = 3;
    for (let k = 0; k < 3; k++) {
      dv.setInt32(o, g.idx[t * 3 + k], true);
      o += 4;
    }
  }
  return out;
}

/** Textured GLB: one 8x1 texture strip, each vertex samples the centre of its region's texel. */
function makeGlb(W: number, H: number): Uint8Array {
  const g = sphere(W, H);
  const png = makePng(8, 1, (x) => REGION_RGB[x] as [number, number, number]);
  const uv = new Float32Array(g.nv * 2);
  for (let v = 0; v < g.nv; v++) {
    uv[v * 2] = (g.region[v] + 0.5) / 8;
    uv[v * 2 + 1] = 0.5;
  }
  const pad = (n: number) => (4 - (n % 4)) % 4;
  const chunks = [
    new Uint8Array(g.pos.buffer),
    new Uint8Array(uv.buffer),
    new Uint8Array(g.idx.buffer),
    png,
  ];
  const views: object[] = [];
  let off = 0;
  const offs: number[] = [];
  chunks.forEach((c, i) => {
    offs.push(off);
    views.push({
      buffer: 0,
      byteOffset: off,
      byteLength: c.length,
      ...(i === 2 ? { target: 34963 } : i < 2 ? { target: 34962 } : {}),
    });
    off += c.length + pad(c.length);
  });
  const bin = new Uint8Array(off);
  chunks.forEach((c, i) => bin.set(c, offs[i]));
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, TEXCOORD_0: 1 },
            indices: 2,
            material: 0,
          },
        ],
      },
    ],
    materials: [
      {
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicFactor: 0,
        },
      },
    ],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9728, minFilter: 9728 }],
    images: [{ bufferView: 3, mimeType: 'image/png' }],
    buffers: [{ byteLength: off }],
    bufferViews: views,
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: g.nv,
        type: 'VEC3',
        min: [-50, -50, -50],
        max: [50, 50, 50],
      },
      { bufferView: 1, componentType: 5126, count: g.nv, type: 'VEC2' },
      {
        bufferView: 2,
        componentType: 5125,
        count: g.idx.length,
        type: 'SCALAR',
      },
    ],
  };
  let js = enc(JSON.stringify(json));
  const jpad = pad(js.length);
  if (jpad) js = enc(JSON.stringify(json) + ' '.repeat(jpad));
  const total = 12 + 8 + js.length + 8 + bin.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(js, 20);
  dv.setUint32(20 + js.length, bin.length, true);
  dv.setUint32(24 + js.length, 0x004e4942, true);
  out.set(bin, 28 + js.length);
  return out;
}

const time = async <T>(label: string, f: () => Promise<T> | T): Promise<T> => {
  const t = performance.now();
  const r = await f();
  console.log(`${label}: ${Math.round(performance.now() - t)} ms`);
  return r;
};

/** The app's recolour step: palette state, solve recipes (App.tsx initPalette), one assignment per colour. */
function recolour(m: LoadedModel): ColorAssignment[] {
  const targets: Record<number, string> = {};
  for (const e of m.usedExtruders)
    targets[e] = m.sourcePalette[e - 1] ?? '#808080';
  const base = emptyState(m.usedExtruders, targets);
  const areas = surfaceAreas(m.positions, m.states, m.usedExtruders[0] ?? 1);
  const sol = solve(base, areas, DEFAULT_PARAMS, { force: true });
  return m.usedExtruders.map((e) => ({
    sourceExtruder: e,
    recipe: sol.recipes[e] ?? { slots: [1], ratios: [1] },
    previewHex: targets[e],
  }));
}

async function pipeline(
  label: string,
  model: LoadedModel,
  triangles: number,
): Promise<Uint8Array> {
  expect(model.states.length).toBeGreaterThanOrEqual(triangles);
  expect(model.usedExtruders.length).toBeGreaterThan(1);
  const a = await time(`${label} recolour`, () => recolour(model));
  const out = await time(`${label} export`, () => exportP3C(model, a));
  expect(out.length).toBeGreaterThan(1000);
  return out;
}

const FORMATS: [string, string, (W: number, H: number) => Uint8Array][] = [
  ['vertex-coloured obj', 'big.obj', makeObj],
  ['vertex-coloured ply', 'big.ply', makePly],
  ['textured glb', 'big.glb', makeGlb],
];

describe('big models: load -> recolour -> export', () => {
  for (const [label, name, make] of FORMATS)
    it(`${label}, over 1.1M triangles`, async () => {
      const data = make(BIG.W, BIG.H);
      const src = await time(`${label} load`, () =>
        loadSource([{ name, data }]),
      );
      const { model } = await time(`${label} convert`, () =>
        convertSource(src, { sizeMm: 80, paletteSize: 8 }),
      );
      await pipeline(label, model, 1_100_000);
    }, 300_000);

  it('painted 3mf, over 1.1M triangles', async () => {
    const src = await loadSource([
      { name: 'big.obj', data: makeObj(BIG.W, BIG.H) },
    ]);
    const { model } = convertSource(src, { sizeMm: 80, paletteSize: 8 });
    const first = await pipeline('3mf source', model, 1_100_000);
    const re = await time('3mf load', () => load(first));
    await pipeline('painted 3mf', re, 1_100_000);
  }, 300_000);
});

describe('small synthetic exports pass tools/check_3mf.py', () => {
  for (const [label, name, make] of FORMATS)
    it.skipIf(!hasPython())(label, async () => {
      const src = await loadSource([{ name, data: make(SMALL.W, SMALL.H) }]);
      const { model } = convertSource(src, { sizeMm: 80, paletteSize: 8 });
      const out = await exportP3C(model, recolour(model));
      expect(check3mf(out)).toContain('OK');
    });
});

describe('buildTexturedPackage with arrays over 200k elements', () => {
  const nt = 250_000;
  const raw = (): TexturedRaw => {
    const verts = new Float32Array(nt * 9);
    const tris = new Uint32Array(nt * 3);
    for (let t = 0; t < nt; t++) {
      verts.set([t, 0, 0, t, 1, 0, t, 0, 1], t * 9);
      tris.set([t * 3, t * 3 + 1, t * 3 + 2], t * 3);
    }
    return {
      kind: 'textured',
      verts,
      tris,
      paint: Array.from({ length: nt }, () => '4'),
      nSource: 1,
      dominantState: 1,
    };
  };
  it('single painted mesh', () => {
    const z = buildTexturedPackage(raw(), (s) => s, 'test');
    expect(z.file('3D/Objects/object_1.model')).not.toBeNull();
  });
  it('parts', () => {
    const r = raw();
    r.parts = [{ name: 'a', state: 1, first: 0, count: nt }];
    const z = buildTexturedPackage(r, (s) => s, 'test');
    expect(z.file('3D/Objects/object_1.model')).not.toBeNull();
  });
});

// Test/script helpers: build tiny GLB/glTF/OBJ fixtures in memory. Not imported by the app.
import { PNG } from 'pngjs';

export type RGB = [number, number, number];

export function makePng(
  w: number,
  h: number,
  colorAt: (x: number, y: number) => RGB,
): Uint8Array {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = colorAt(x, y);
      const i = (y * w + x) * 4;
      png.data[i] = c[0];
      png.data[i + 1] = c[1];
      png.data[i + 2] = c[2];
      png.data[i + 3] = 255;
    }
  return new Uint8Array(PNG.sync.write(png));
}

export const RED: RGB = [220, 30, 30],
  GREEN: RGB = [30, 180, 60],
  BLUE: RGB = [30, 60, 220],
  YELLOW: RGB = [240, 220, 30];
/** red 50%, green 25%, blue 12.5%, yellow 12.5% of the texture; image row 0 = top. */
export function layoutColor(x: number, y: number, size: number): RGB {
  const u = x / size,
    v = y / size;
  if (u < 0.5) return RED;
  if (v < 0.5) return GREEN;
  return u < 0.75 ? BLUE : YELLOW;
}
export const LAYOUT_FRAC = [0.5, 0.25, 0.125, 0.125];
export const LAYOUT_COLORS = [RED, GREEN, BLUE, YELLOW];

/** Cube [-1,1]^3 with 24 vertices; every face maps the full 0..1 uv square. */
export function cubeGeometry(): {
  pos: Float32Array;
  uv: Float32Array;
  idx: Uint16Array;
} {
  const faces: [number[], number[], number[]][] = [
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ],
    [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    ],
  ];
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  faces.forEach(([n, a, b], f) => {
    for (const [s, t] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      pos.push(
        n[0] + a[0] * s + b[0] * t,
        n[1] + a[1] * s + b[1] * t,
        n[2] + a[2] * s + b[2] * t,
      );
      uv.push((s + 1) / 2, (t + 1) / 2);
    }
    const o = f * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  return {
    pos: new Float32Array(pos),
    uv: new Float32Array(uv),
    idx: new Uint16Array(idx),
  };
}

const pad4 = (n: number) => (n + 3) & ~3;

/** Build a GLB (embedded) or glTF+files (external bin/png) cube. A node transform checks transform baking. */
export function makeCubeGltf(
  png: Uint8Array,
  mode: 'glb' | 'gltf',
): { files: { name: string; data: Uint8Array }[] } {
  const g = cubeGeometry();
  const parts: Uint8Array[] = [
    new Uint8Array(g.pos.buffer),
    new Uint8Array(g.uv.buffer),
    new Uint8Array(g.idx.buffer),
  ];
  const bufferViews: object[] = [];
  const accessors = [
    {
      bufferView: 0,
      componentType: 5126,
      count: 24,
      type: 'VEC3',
      min: [-1, -1, -1],
      max: [1, 1, 1],
    },
    { bufferView: 1, componentType: 5126, count: 24, type: 'VEC2' },
    { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
  ];
  let off = 0;
  const chunks: Uint8Array[] = [];
  const addView = (d: Uint8Array, target?: number) => {
    bufferViews.push({
      buffer: 0,
      byteOffset: off,
      byteLength: d.length,
      ...(target ? { target } : {}),
    });
    const p = new Uint8Array(pad4(d.length));
    p.set(d);
    chunks.push(p);
    off += p.length;
  };
  addView(parts[0], 34962);
  addView(parts[1], 34962);
  addView(parts[2], 34963);
  const embed = mode === 'glb';
  if (embed) addView(png);
  const bin = new Uint8Array(off);
  let o = 0;
  for (const c of chunks) {
    bin.set(c, o);
    o += c.length;
  }
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    // parent translates+scales, child rotates: result must be baked into the vertices
    nodes: [
      { children: [1], translation: [10, 2, -3], scale: [0.01, 0.01, 0.01] },
      { mesh: 0, rotation: [0.2, 0.3, 0.1, 0.927] },
    ],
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
    samplers: [
      { magFilter: 9728, minFilter: 9728, wrapS: 33071, wrapT: 33071 },
    ],
    images: [
      embed
        ? { bufferView: 3, mimeType: 'image/png' }
        : { uri: 'tex%20one.png' },
    ],
    accessors,
    bufferViews,
    buffers: [
      embed
        ? { byteLength: bin.length }
        : { byteLength: bin.length, uri: 'cube.bin' },
    ],
  };
  if (!embed)
    return {
      files: [
        {
          name: 'cube.gltf',
          data: new TextEncoder().encode(JSON.stringify(json)),
        },
        { name: 'cube.bin', data: bin },
        { name: 'tex one.png', data: png },
      ],
    };
  let js = new TextEncoder().encode(JSON.stringify(json));
  const jp = new Uint8Array(pad4(js.length)).fill(0x20);
  jp.set(js);
  js = jp;
  const total = 12 + 8 + js.length + 8 + bin.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(js, 20);
  const bo = 20 + js.length;
  dv.setUint32(bo, bin.length, true);
  dv.setUint32(bo + 4, 0x004e4942, true);
  out.set(bin, bo + 8);
  return { files: [{ name: 'cube.glb', data: out }] };
}

/** OBJ cube (Y-up) + MTL + texture, v up convention. */
export function makeCubeObj(
  png: Uint8Array,
): { name: string; data: Uint8Array }[] {
  const g = cubeGeometry();
  const L: string[] = ['mtllib cube.mtl', 'usemtl tex'];
  for (let i = 0; i < 24; i++)
    L.push(`v ${g.pos[i * 3]} ${g.pos[i * 3 + 1]} ${g.pos[i * 3 + 2]}`);
  // OBJ v is up: image row 0 = top = v 1, so flip our (glTF-style) uv
  for (let i = 0; i < 24; i++)
    L.push(`vt ${g.uv[i * 2]} ${1 - g.uv[i * 2 + 1]}`);
  for (let t = 0; t < 12; t++) {
    const a = g.idx[t * 3] + 1,
      b = g.idx[t * 3 + 1] + 1,
      c = g.idx[t * 3 + 2] + 1;
    L.push(`f ${a}/${a} ${b}/${b} ${c}/${c}`);
  }
  const enc = (s: string) => new TextEncoder().encode(s);
  return [
    { name: 'cube.obj', data: enc(L.join('\n')) },
    { name: 'cube.mtl', data: enc('newmtl tex\nKd 1 1 1\nmap_Kd tex.png\n') },
    { name: 'tex.png', data: png },
  ];
}

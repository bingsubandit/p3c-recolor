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

export interface CubeFbxOptions {
  /** 'embedded': Video Content (base64); 'external': file name only plus the png as a sidecar; none: flat colour. */
  texture?: 'embedded' | 'external' | 'none';
  /** Phong DiffuseColor (sRGB 0..1), default white with a texture, mid gray without. */
  diffuse?: [number, number, number];
  /** Per-vertex colours (sRGB 0..1), one per cube vertex (24). */
  vertexColors?: [number, number, number][];
  /** GlobalSettings UnitScaleFactor: centimetres per file unit (1 = cm, 0.1 = mm). */
  unitScale?: number;
  /** FBXVersion, default 7400. */
  version?: number;
  /** Texture file name (default tex.png). */
  textureName?: string;
}

/** ASCII FBX 7.x cube (same geometry and uv convention as the OBJ cube: v up). */
export function makeCubeFbx(
  png: Uint8Array,
  o: CubeFbxOptions = {},
): { name: string; data: Uint8Array }[] {
  const g = cubeGeometry();
  const tex = o.texture ?? 'embedded';
  const texName = o.textureName ?? 'tex.png';
  const d = o.diffuse ?? (tex === 'none' ? [0.5, 0.5, 0.5] : [1, 1, 1]);
  const poly = Array.from(g.idx, (v, i) => (i % 3 === 2 ? -v - 1 : v));
  const uvv: number[] = [];
  for (let i = 0; i < 24; i++) uvv.push(g.uv[i * 2], 1 - g.uv[i * 2 + 1]);
  const L: string[] = [
    '; FBX 7.4.0 project file',
    'FBXHeaderExtension:  {',
    '\tFBXHeaderVersion: 1003',
    `\tFBXVersion: ${o.version ?? 7400}`,
    '}',
    'GlobalSettings:  {',
    '\tVersion: 1000',
    '\tProperties70:  {',
    `\t\tP: "UnitScaleFactor", "double", "Number", "",${o.unitScale ?? 1}`,
    '\t}',
    '}',
    'Objects:  {',
    '\tGeometry: 100, "Geometry::cube", "Mesh" {',
    `\t\tVertices: *72 {\n\t\t\ta: ${Array.from(g.pos).join(',')}\n\t\t}`,
    `\t\tPolygonVertexIndex: *36 {\n\t\t\ta: ${poly.join(',')}\n\t\t}`,
    '\t\tGeometryVersion: 124',
    '\t\tLayerElementUV: 0 {',
    '\t\t\tVersion: 101',
    '\t\t\tName: "UVMap"',
    '\t\t\tMappingInformationType: "ByPolygonVertex"',
    '\t\t\tReferenceInformationType: "IndexToDirect"',
    `\t\t\tUV: *48 {\n\t\t\t\ta: ${uvv.join(',')}\n\t\t\t}`,
    `\t\t\tUVIndex: *36 {\n\t\t\t\ta: ${Array.from(g.idx).join(',')}\n\t\t\t}`,
    '\t\t}',
  ];
  if (o.vertexColors)
    L.push(
      '\t\tLayerElementColor: 0 {',
      '\t\t\tVersion: 101',
      '\t\t\tName: "Col"',
      '\t\t\tMappingInformationType: "ByPolygonVertex"',
      '\t\t\tReferenceInformationType: "IndexToDirect"',
      `\t\t\tColors: *96 {\n\t\t\t\ta: ${o.vertexColors.map((c) => `${c[0]},${c[1]},${c[2]},1`).join(',')}\n\t\t\t}`,
      `\t\t\tColorIndex: *36 {\n\t\t\t\ta: ${Array.from(g.idx).join(',')}\n\t\t\t}`,
      '\t\t}',
    );
  L.push(
    '\t\tLayerElementMaterial: 0 {',
    '\t\t\tVersion: 101',
    '\t\t\tName: ""',
    '\t\t\tMappingInformationType: "AllSame"',
    '\t\t\tReferenceInformationType: "IndexToDirect"',
    '\t\t\tMaterials: *1 {\n\t\t\t\ta: 0\n\t\t\t}',
    '\t\t}',
    '\t\tLayer: 0 {',
    '\t\t\tVersion: 100',
    '\t\t\tLayerElement:  {\n\t\t\t\tType: "LayerElementMaterial"\n\t\t\t\tTypedIndex: 0\n\t\t\t}',
    '\t\t\tLayerElement:  {\n\t\t\t\tType: "LayerElementUV"\n\t\t\t\tTypedIndex: 0\n\t\t\t}',
    ...(o.vertexColors
      ? [
          '\t\t\tLayerElement:  {\n\t\t\t\tType: "LayerElementColor"\n\t\t\t\tTypedIndex: 0\n\t\t\t}',
        ]
      : []),
    '\t\t}',
    '\t}',
    '\tModel: 200, "Model::cube", "Mesh" {',
    '\t\tVersion: 232',
    '\t\tProperties70:  {\n\t\t}',
    '\t}',
    '\tMaterial: 300, "Material::mat", "" {',
    '\t\tVersion: 102',
    '\t\tShadingModel: "phong"',
    `\t\tProperties70:  {\n\t\t\tP: "DiffuseColor", "Color", "", "A",${d.join(',')}\n\t\t}`,
    '\t}',
  );
  if (tex !== 'none') {
    L.push(
      '\tTexture: 400, "Texture::tex", "" {',
      '\t\tType: "TextureVideoClip"',
      '\t\tVersion: 202',
      `\t\tFileName: "${texName}"`,
      `\t\tRelativeFilename: "${texName}"`,
      '\t}',
      '\tVideo: 500, "Video::tex", "Clip" {',
      '\t\tType: "Clip"',
      `\t\tFileName: "${texName}"`,
      `\t\tRelativeFilename: "${texName}"`,
    );
    if (tex === 'embedded') {
      let s = '';
      for (let i = 0; i < png.length; i += 0x8000)
        s += String.fromCharCode(...png.subarray(i, i + 0x8000));
      L.push(`\t\tContent: "${btoa(s)}"`);
    }
    L.push('\t}');
  }
  L.push(
    '}',
    'Connections:  {',
    '\tC: "OO",200,0',
    '\tC: "OO",100,200',
    '\tC: "OO",300,200',
  );
  if (tex !== 'none')
    L.push('\tC: "OP",400,300, "DiffuseColor"', '\tC: "OO",500,400');
  L.push('}');
  const out: { name: string; data: Uint8Array }[] = [
    { name: 'cube.fbx', data: new TextEncoder().encode(L.join('\n') + '\n') },
  ];
  if (tex === 'external') out.push({ name: texName, data: png });
  return out;
}

type BinProp =
  | { t: 'I'; v: number }
  | { t: 'L'; v: number }
  | { t: 'D'; v: number }
  | { t: 'S'; v: string }
  | { t: 'R'; v: Uint8Array }
  | { t: 'd'; v: number[] }
  | { t: 'i'; v: number[] };
interface BinNode {
  name: string;
  props?: BinProp[];
  kids?: BinNode[];
}

/** Minimal binary FBX 7.4 writer (uncompressed arrays), enough for the cube below. */
function writeBinaryFbx(roots: BinNode[], version: number): Uint8Array {
  const enc = new TextEncoder();
  const out: number[] = [];
  const u32 = (v: number) =>
    out.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  const f64 = (v: number) => {
    const b = new Uint8Array(new Float64Array([v]).buffer);
    out.push(...b);
  };
  out.push(...enc.encode('Kaydara FBX Binary  '), 0, 0x1a, 0);
  u32(version);
  const node = (n: BinNode | null) => {
    if (!n) {
      for (let i = 0; i < 13; i++) out.push(0);
      return;
    }
    const start = out.length;
    u32(0); // end offset, patched below
    u32(n.props?.length ?? 0);
    const lenAt = out.length;
    u32(0); // property list length, patched below
    const nm = enc.encode(n.name);
    out.push(nm.length, ...nm);
    const propStart = out.length;
    for (const p of n.props ?? []) {
      out.push(p.t.charCodeAt(0));
      if (p.t === 'I') u32(p.v);
      else if (p.t === 'L') {
        u32(p.v);
        u32(0);
      } else if (p.t === 'D') f64(p.v);
      else if (p.t === 'S') {
        const b = enc.encode(p.v);
        u32(b.length);
        out.push(...b);
      } else if (p.t === 'R') {
        u32(p.v.length);
        for (let i = 0; i < p.v.length; i++) out.push(p.v[i]);
      } else {
        u32(p.v.length);
        u32(0);
        u32(p.v.length * (p.t === 'd' ? 8 : 4));
        for (const x of p.v) {
          if (p.t === 'd') f64(x);
          else u32(x);
        }
      }
    }
    const plen = out.length - propStart;
    out[lenAt] = plen & 255;
    out[lenAt + 1] = (plen >> 8) & 255;
    out[lenAt + 2] = (plen >> 16) & 255;
    out[lenAt + 3] = (plen >>> 24) & 255;
    if (n.kids?.length) {
      for (const k of n.kids) node(k);
      node(null);
    }
    const end = out.length;
    out[start] = end & 255;
    out[start + 1] = (end >> 8) & 255;
    out[start + 2] = (end >> 16) & 255;
    out[start + 3] = (end >>> 24) & 255;
  };
  for (const r of roots) node(r);
  node(null);
  return new Uint8Array(out);
}

/** Binary FBX 7.4 cube with an embedded raw PNG (Video Content), the layout of makeCubeFbx. */
export function makeCubeFbxBinary(
  png: Uint8Array,
  unitScale = 1,
): { name: string; data: Uint8Array }[] {
  const g = cubeGeometry();
  const S = (v: string): BinProp => ({ t: 'S', v });
  const L = (v: number): BinProp => ({ t: 'L', v });
  const poly = Array.from(g.idx, (v, i) => (i % 3 === 2 ? -v - 1 : v));
  const uvv: number[] = [];
  for (let i = 0; i < 24; i++) uvv.push(g.uv[i * 2], 1 - g.uv[i * 2 + 1]);
  const P = (name: string, type: string, ...v: number[]): BinNode => ({
    name: 'P',
    props: [
      S(name),
      S(type),
      S(''),
      S('A'),
      ...v.map((x): BinProp => ({ t: 'D', v: x })),
    ],
  });
  const roots: BinNode[] = [
    {
      name: 'FBXHeaderExtension',
      kids: [{ name: 'FBXVersion', props: [{ t: 'I', v: 7400 }] }],
    },
    {
      name: 'GlobalSettings',
      kids: [
        {
          name: 'Properties70',
          kids: [
            {
              name: 'P',
              props: [
                S('UnitScaleFactor'),
                S('double'),
                S('Number'),
                S(''),
                { t: 'D', v: unitScale },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'Objects',
      kids: [
        {
          name: 'Geometry',
          props: [L(100), S('Geometry::cube'), S('Mesh')],
          kids: [
            { name: 'Vertices', props: [{ t: 'd', v: Array.from(g.pos) }] },
            { name: 'PolygonVertexIndex', props: [{ t: 'i', v: poly }] },
            {
              name: 'LayerElementUV',
              props: [{ t: 'I', v: 0 }],
              kids: [
                {
                  name: 'MappingInformationType',
                  props: [S('ByPolygonVertex')],
                },
                {
                  name: 'ReferenceInformationType',
                  props: [S('IndexToDirect')],
                },
                { name: 'UV', props: [{ t: 'd', v: uvv }] },
                { name: 'UVIndex', props: [{ t: 'i', v: Array.from(g.idx) }] },
              ],
            },
            {
              name: 'LayerElementMaterial',
              props: [{ t: 'I', v: 0 }],
              kids: [
                { name: 'MappingInformationType', props: [S('AllSame')] },
                {
                  name: 'ReferenceInformationType',
                  props: [S('IndexToDirect')],
                },
                { name: 'Materials', props: [{ t: 'i', v: [0] }] },
              ],
            },
          ],
        },
        {
          name: 'Model',
          props: [L(200), S('Model::cube'), S('Mesh')],
          kids: [{ name: 'Version', props: [{ t: 'I', v: 232 }] }],
        },
        {
          name: 'Material',
          props: [L(300), S('Material::mat'), S('')],
          kids: [
            { name: 'ShadingModel', props: [S('phong')] },
            {
              name: 'Properties70',
              kids: [P('DiffuseColor', 'Color', 1, 1, 1)],
            },
          ],
        },
        {
          name: 'Texture',
          props: [L(400), S('Texture::tex'), S('')],
          kids: [
            { name: 'Type', props: [S('TextureVideoClip')] },
            { name: 'FileName', props: [S('tex.png')] },
            { name: 'RelativeFilename', props: [S('tex.png')] },
          ],
        },
        {
          name: 'Video',
          props: [L(500), S('Video::tex'), S('Clip')],
          kids: [
            { name: 'Type', props: [S('Clip')] },
            { name: 'FileName', props: [S('tex.png')] },
            { name: 'RelativeFilename', props: [S('tex.png')] },
            { name: 'Content', props: [{ t: 'R', v: png }] },
          ],
        },
      ],
    },
    {
      name: 'Connections',
      kids: [
        { name: 'C', props: [S('OO'), L(200), L(0)] },
        { name: 'C', props: [S('OO'), L(100), L(200)] },
        { name: 'C', props: [S('OO'), L(300), L(200)] },
        { name: 'C', props: [S('OP'), L(400), L(300), S('DiffuseColor')] },
        { name: 'C', props: [S('OO'), L(500), L(400)] },
      ],
    },
  ];
  return [{ name: 'cube.fbx', data: writeBinaryFbx(roots, 7400) }];
}

import JSZip from 'jszip';
import type { GroupKind, LoadedModel, LoadFn } from '../types';
import {
  decodePaint,
  expandPaint,
  type PaintDialect,
  type PaintNode,
  type Vec3,
} from './paint';

/** Handle stored in LoadedModel.raw and consumed by export.ts. */
export interface RawModel {
  zip: JSZip;
  /** Source filament count (length of filament_colour). */
  nSource: number;
}

export interface Mesh {
  verts: Float64Array; // xyz
  tris: Int32Array; // 3 per triangle
  paint: (string | undefined)[];
  /** attribute dialect of `paint`: Bambu `paint_color` or PrusaSlicer `slic3rpe:mmu_segmentation` */
  dialect: PaintDialect;
}
interface Component {
  path?: string;
  objectId: string;
  m: number[];
}
interface ObjDef {
  id: string;
  mesh?: Mesh;
  comps?: Component[];
}
interface BuildItem {
  objectId: string;
  m: number[];
}
interface ParsedModel {
  objects: Map<string, ObjDef>;
  items: BuildItem[];
}

const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

function parseTransform(s: string | undefined): number[] {
  if (!s) return IDENT;
  const t = s.trim().split(/\s+/).map(Number);
  return t.length === 12 && t.every(Number.isFinite) ? t : IDENT;
}

/** Transform that applies a first, then b (3MF row-vector convention, 12 numbers). */
function mulT(a: number[], b: number[]): number[] {
  const r = new Array<number>(12);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      let s = i === 3 ? b[9 + j] : 0;
      for (let k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j];
      r[i * 3 + j] = s;
    }
  }
  return r;
}

/** Value of attribute `name` inside the tag text between [from, to), or undefined. */
function attr(
  text: string,
  from: number,
  to: number,
  name: string,
): string | undefined {
  const tag = text.slice(from, to);
  const key = ' ' + name + '="';
  const i = tag.indexOf(key);
  if (i < 0) return undefined;
  const s = i + key.length;
  return tag.slice(s, tag.indexOf('"', s));
}

function parseMesh(text: string, from: number, to: number): Mesh {
  const vs = text.indexOf('<vertices', from);
  const ts = text.indexOf('<triangles', from);
  const vert: number[] = [];
  let p = vs;
  while (vs >= 0) {
    p = text.indexOf('<vertex ', p);
    if (p < 0 || p >= ts || p >= to) break;
    const e = text.indexOf('>', p);
    vert.push(
      parseFloat(attr(text, p, e, 'x')!),
      parseFloat(attr(text, p, e, 'y')!),
      parseFloat(attr(text, p, e, 'z')!),
    );
    p = e;
  }
  const tri: number[] = [];
  const paint: (string | undefined)[] = [];
  let dialect: PaintDialect = 'bambu';
  p = ts;
  while (ts >= 0) {
    p = text.indexOf('<triangle ', p);
    if (p < 0 || p >= to) break;
    const e = text.indexOf('>', p);
    tri.push(
      parseInt(attr(text, p, e, 'v1')!, 10),
      parseInt(attr(text, p, e, 'v2')!, 10),
      parseInt(attr(text, p, e, 'v3')!, 10),
    );
    const bambu = attr(text, p, e, 'paint_color');
    if (bambu !== undefined) paint.push(bambu);
    else {
      const prusa = attr(text, p, e, 'slic3rpe:mmu_segmentation');
      if (prusa !== undefined) dialect = 'prusa';
      paint.push(prusa);
    }
    p = e;
  }
  return {
    verts: Float64Array.from(vert),
    tris: Int32Array.from(tri),
    paint,
    dialect,
  };
}

export function parseModelXml(text: string): ParsedModel {
  const objects = new Map<string, ObjDef>();
  let p = 0;
  for (;;) {
    p = text.indexOf('<object ', p);
    if (p < 0) break;
    const tagEnd = text.indexOf('>', p);
    const end = text.indexOf('</object>', tagEnd);
    const id = attr(text, p, tagEnd, 'id')!;
    const def: ObjDef = { id };
    const meshAt = text.indexOf('<mesh', tagEnd);
    if (meshAt >= 0 && meshAt < end) {
      def.mesh = parseMesh(text, meshAt, end);
    } else {
      def.comps = [];
      let c = tagEnd;
      for (;;) {
        c = text.indexOf('<component ', c);
        if (c < 0 || c >= end) break;
        const ce = text.indexOf('>', c);
        def.comps.push({
          path: attr(text, c, ce, 'p:path'),
          objectId: attr(text, c, ce, 'objectid')!,
          m: parseTransform(attr(text, c, ce, 'transform')),
        });
        c = ce;
      }
    }
    objects.set(id, def);
    p = end;
  }
  const items: BuildItem[] = [];
  const b = text.indexOf('<build');
  if (b >= 0) {
    let q = b;
    for (;;) {
      q = text.indexOf('<item ', q);
      if (q < 0) break;
      const e = text.indexOf('>', q);
      items.push({
        objectId: attr(text, q, e, 'objectid')!,
        m: parseTransform(attr(text, q, e, 'transform')),
      });
      q = e;
    }
  }
  return { objects, items };
}

interface ObjSettings {
  objExtruder: number;
  partExtruders: (number | undefined)[]; // by part order
}

/** Parse Metadata/model_settings.config: extruder per object and per part (in file order). */
export function parseModelSettings(
  text: string | undefined,
): Map<string, ObjSettings> {
  const out = new Map<string, ObjSettings>();
  if (!text) return out;
  const re = /<object id="([^"]*)">([\s\S]*?)<\/object>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const body = m[2];
    const firstPart = body.indexOf('<part ');
    const head = firstPart < 0 ? body : body.slice(0, firstPart);
    const em = /<metadata key="extruder" value="(\d+)"/.exec(head);
    const parts: (number | undefined)[] = [];
    const pre = /<part\b[^>]*\/>|<part\b[^>]*[^/]>[\s\S]*?<\/part>/g;
    let pm: RegExpExecArray | null;
    while ((pm = pre.exec(body))) {
      const pe = /<metadata key="extruder" value="(\d+)"/.exec(pm[0]);
      parts.push(pe ? parseInt(pe[1], 10) : undefined);
    }
    out.set(m[1], {
      objExtruder: em ? parseInt(em[1], 10) : 1,
      partExtruders: parts,
    });
  }
  return out;
}

/**
 * True when the mesh is a closed solid: after welding coincident vertices every edge is used by exactly two
 * triangles, once in each direction (so also consistently oriented). Degenerate or empty meshes are open.
 */
export function isClosedMesh(mesh: Mesh): boolean {
  const hit = closedCache.get(mesh);
  if (hit !== undefined) return hit;
  const r = closedMeshUncached(mesh);
  closedCache.set(mesh, r);
  return r;
}
const closedCache = new WeakMap<Mesh, boolean>();
function closedMeshUncached(mesh: Mesh): boolean {
  const nt = mesh.tris.length / 3;
  if (nt < 4) return false;
  const weld = new Map<string, number>();
  const nv = mesh.verts.length / 3;
  const id = new Int32Array(nv);
  const q = (x: number) => Math.round(x * 1e4);
  for (let i = 0; i < nv; i++) {
    const k = `${q(mesh.verts[i * 3])},${q(mesh.verts[i * 3 + 1])},${q(mesh.verts[i * 3 + 2])}`;
    let w = weld.get(k);
    if (w === undefined) {
      w = weld.size;
      weld.set(k, w);
    }
    id[i] = w;
  }
  // net[min*N+max] = +1 for the forward direction, -1 for the reverse; count tracks the uses.
  const net = new Map<number, number>();
  const cnt = new Map<number, number>();
  const N = weld.size + 1;
  for (let t = 0; t < nt; t++) {
    const v = [
      id[mesh.tris[t * 3]],
      id[mesh.tris[t * 3 + 1]],
      id[mesh.tris[t * 3 + 2]],
    ];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) return false;
    for (let k = 0; k < 3; k++) {
      const a = v[k],
        b = v[(k + 1) % 3];
      const key = Math.min(a, b) * N + Math.max(a, b);
      net.set(key, (net.get(key) ?? 0) + (a < b ? 1 : -1));
      cnt.set(key, (cnt.get(key) ?? 0) + 1);
    }
  }
  for (const [key, c] of cnt) if (c !== 2 || net.get(key) !== 0) return false;
  return true;
}

/** Volume subtypes Bambu Studio does not print as solid model (Model.cpp ModelVolume::type_from_string). */
const NON_PRINTED = new Set([
  'negative_part',
  'modifier_part',
  'support_blocker',
  'support_enforcer',
]);

/** True for a `subtype` string that is not a normal (printed) part. Unknown strings are normal parts in Bambu. */
export const isNonPrintedSubtype = (subtype: string | undefined): boolean =>
  subtype !== undefined && NON_PRINTED.has(subtype);

/**
 * Part subtypes from Metadata/model_settings.config: object id -> part id -> subtype. Bambu matches a part to
 * its component by part id == component object id (bbs_3mf.cpp 5695-5700); a part without a matching id is a
 * normal part. A part with no subtype attribute is absent from the inner map.
 */
export function parsePartSubtypes(
  text: string | undefined,
): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  if (!text) return out;
  const re = /<object id="([^"]*)">([\s\S]*?)<\/object>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const inner = new Map<string, string>();
    for (const pm of m[2].matchAll(/<part\b([^>]*)>/g)) {
      const id = /\bid="([^"]*)"/.exec(pm[1])?.[1];
      const sub = /\bsubtype="([^"]*)"/.exec(pm[1])?.[1];
      if (id !== undefined && sub !== undefined) inner.set(id, sub);
    }
    out.set(m[1], inner);
  }
  return out;
}

const DEFAULT_PALETTE = ['#0086D6', '#EC008C', '#F4EE2A', '#000000', '#FFFFFF'];

function normPath(p: string): string {
  return p.replace(/^\/+/, '');
}

/** Filament colours of a PrusaSlicer `Metadata/Slic3r_PE.config` ("; filament_colour = "#RRGGBB";"#..."), if any. */
export function prusaColours(text: string): string[] | undefined {
  for (const key of ['filament_colour', 'extruder_colour']) {
    const m = new RegExp('^; ' + key + ' = (.*)$', 'm').exec(text);
    const cols = m
      ? [...m[1].matchAll(/#[0-9A-Fa-f]{6}/g)].map((x) => x[0])
      : [];
    if (cols.length) return cols;
  }
  return undefined;
}

export const load: LoadFn = async (bytes) => {
  const zip = await JSZip.loadAsync(bytes);
  const getText = async (name: string): Promise<string | undefined> => {
    const f = zip.file(name);
    return f ? f.async('string') : undefined;
  };

  const rootPath = '3D/3dmodel.model';
  const rootText = await getText(rootPath);
  if (!rootText) throw new Error('3mf has no 3D/3dmodel.model');
  const files = new Map<string, ParsedModel>();
  files.set(rootPath, parseModelXml(rootText));
  const getFile = async (path: string): Promise<ParsedModel> => {
    const key = normPath(path);
    let f = files.get(key);
    if (!f) {
      const t = await getText(key);
      if (!t) throw new Error('3mf is missing referenced model file ' + key);
      f = parseModelXml(t);
      files.set(key, f);
    }
    return f;
  };
  // Preload referenced files.
  for (const o of files.get(rootPath)!.objects.values())
    for (const c of o.comps ?? []) if (c.path) await getFile(c.path);

  const msText = await getText('Metadata/model_settings.config');
  const settings = parseModelSettings(msText);
  const subtypes = parsePartSubtypes(msText);

  let sourcePalette = DEFAULT_PALETTE;
  const ps = await getText('Metadata/project_settings.config');
  if (ps) {
    try {
      const j = JSON.parse(ps);
      if (Array.isArray(j.filament_colour) && j.filament_colour.length)
        sourcePalette = j.filament_colour.map(String);
    } catch {
      /* keep default */
    }
  }

  if (!ps) {
    // PrusaSlicer keeps its config as "; key = value" lines
    const pe = await getText('Metadata/Slic3r_PE.config');
    const cols = pe && prusaColours(pe);
    if (cols) sourcePalette = cols;
  }

  let cap = 1 << 20;
  let pos = new Float32Array(cap * 9);
  let st = new Uint16Array(cap);
  let pid = new Uint32Array(cap);
  let n = 0;
  let curPart = 0;
  let nextPart = 0;
  // extruder -> false once any triangle of it is not from a closed, unpainted mesh
  const solid = new Map<number, boolean>();
  const used = new Set<number>();
  const treeCache = new Map<string, PaintNode>();
  const prusaCache = new Map<string, PaintNode>();

  let curSolid = false;
  const push = (a: Vec3, b: Vec3, c: Vec3, s: number) => {
    if (n === cap) {
      cap *= 2;
      const np = new Float32Array(cap * 9);
      np.set(pos);
      pos = np;
      const ns = new Uint16Array(cap);
      ns.set(st);
      st = ns;
      const nq = new Uint32Array(cap);
      nq.set(pid);
      pid = nq;
    }
    const o = n * 9;
    pos[o] = a[0];
    pos[o + 1] = a[1];
    pos[o + 2] = a[2];
    pos[o + 3] = b[0];
    pos[o + 4] = b[1];
    pos[o + 5] = b[2];
    pos[o + 6] = c[0];
    pos[o + 7] = c[1];
    pos[o + 8] = c[2];
    pid[n] = curPart;
    st[n++] = s;
    used.add(s);
    if (!curSolid) solid.set(s, false);
    else if (!solid.has(s)) solid.set(s, true);
  };

  const emitMesh = (mesh: Mesh, m: number[], ext: number) => {
    const det =
      m[0] * (m[4] * m[8] - m[5] * m[7]) -
      m[1] * (m[3] * m[8] - m[5] * m[6]) +
      m[2] * (m[3] * m[7] - m[4] * m[6]);
    const flip = det < 0;
    curPart = nextPart++;
    curSolid = !mesh.paint.some(Boolean) && isClosedMesh(mesh);
    const nv = mesh.verts.length / 3;
    const wv = new Float64Array(nv * 3);
    for (let i = 0; i < nv; i++) {
      const x = mesh.verts[i * 3],
        y = mesh.verts[i * 3 + 1],
        z = mesh.verts[i * 3 + 2];
      wv[i * 3] = x * m[0] + y * m[3] + z * m[6] + m[9];
      wv[i * 3 + 1] = x * m[1] + y * m[4] + z * m[7] + m[10];
      wv[i * 3 + 2] = x * m[2] + y * m[5] + z * m[8] + m[11];
    }
    const nt = mesh.tris.length / 3;
    const vtx = (i: number): Vec3 => [wv[i * 3], wv[i * 3 + 1], wv[i * 3 + 2]];
    for (let t = 0; t < nt; t++) {
      const a = vtx(mesh.tris[t * 3]);
      let b = vtx(mesh.tris[t * 3 + 1]);
      let c = vtx(mesh.tris[t * 3 + 2]);
      if (flip) [b, c] = [c, b];
      const ps = mesh.paint[t];
      if (!ps) {
        push(a, b, c, ext);
        continue;
      }
      const cache = mesh.dialect === 'prusa' ? prusaCache : treeCache;
      let tree = cache.get(ps);
      if (!tree) {
        tree = decodePaint(ps, mesh.dialect);
        cache.set(ps, tree);
      }
      expandPaint(tree, [a, b, c], (tv, s) =>
        push(tv[0], tv[1], tv[2], s === 0 ? ext : s),
      );
    }
  };

  const emitObject = async (
    file: ParsedModel,
    id: string,
    m: number[],
    ext: number,
    top: ObjSettings | undefined,
    depth: number,
    topId?: string,
  ) => {
    const def = file.objects.get(id);
    if (!def || depth > 8)
      throw new Error('3mf references missing object ' + id);
    if (def.mesh) {
      emitMesh(def.mesh, m, ext);
      return;
    }
    const comps = def.comps ?? [];
    for (let k = 0; k < comps.length; k++) {
      const c = comps[k];
      // negative parts, modifiers and support volumes are not printed solid: keep them out of the preview,
      // the colour clusters and the palette (the export passes them through untouched)
      if (
        topId !== undefined &&
        isNonPrintedSubtype(subtypes.get(topId)?.get(c.objectId))
      )
        continue;
      const cf = c.path ? await getFile(c.path) : file;
      const cext = top?.partExtruders[k] ?? ext;
      await emitObject(
        cf,
        c.objectId,
        mulT(c.m, m),
        cext,
        undefined,
        depth + 1,
      );
    }
  };

  const root = files.get(rootPath)!;
  for (const item of root.items) {
    const s = settings.get(item.objectId);
    await emitObject(
      root,
      item.objectId,
      item.m,
      s?.objExtruder ?? 1,
      s,
      0,
      item.objectId,
    );
  }

  const groupKinds: Record<number, GroupKind> = {};
  for (const e of used) groupKinds[e] = solid.get(e) ? 'part' : 'paint';

  return {
    positions: pos.slice(0, n * 9),
    states: st.slice(0, n),
    partIds: pid.slice(0, n),
    groupKinds,
    sourcePalette,
    usedExtruders: [...used].sort((a, b) => a - b),
    raw: { zip, nSource: sourcePalette.length } satisfies RawModel,
  } satisfies LoadedModel;
};

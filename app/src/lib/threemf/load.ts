import JSZip from 'jszip';
import type {
  GroupKind,
  LoadedModel,
  LoadFn,
  ModelItem,
  Placement,
  RepeatedMesh,
} from '../types';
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
  name?: string;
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
export function mulT(a: number[], b: number[]): number[] {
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

/** XML whitespace (S production): space, tab, CR, LF. */
const isS = (c: number): boolean =>
  c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a;
const isNameEnd = (c: number): boolean => isS(c) || c === 0x2f || c === 0x3e; // S / >

export interface Tag {
  name: string;
  /** index of the opening `<` */
  start: number;
  /** true for `</name>` */
  closing: boolean;
  selfClose: boolean;
  attrs: Record<string, string>;
  /** index just after the closing `>` */
  end: number;
}

function decodeEntities(v: string): string {
  return v.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (_, e) => {
      if (e[0] === '#')
        return String.fromCodePoint(
          e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
        );
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e as 'amp']!;
    },
  );
}

function malformed(text: string, at: number, why: string): never {
  throw new Error(
    `3mf model XML is malformed (${why}) near "${text.slice(at, at + 40).replace(/\s+/g, ' ')}"`,
  );
}

/**
 * Read the next element tag at or after `from` (comments, processing instructions, CDATA and the doctype
 * are skipped). Names end at XML whitespace (space, tab, CR, LF), `/` or `>`; attributes are
 * `S+ name S* = S* "value"|'value'`. Returns undefined at the end of the text.
 */
export function nextTag(text: string, from: number): Tag | undefined {
  let p = from;
  for (;;) {
    p = text.indexOf('<', p);
    if (p < 0) return undefined;
    const c1 = text.charCodeAt(p + 1);
    if (c1 === 0x21 /* ! */ || c1 === 0x3f /* ? */) {
      const close = text.startsWith('<!--', p)
        ? '-->'
        : text.startsWith('<![CDATA[', p)
          ? ']]>'
          : c1 === 0x3f
            ? '?>'
            : '>';
      const e = text.indexOf(close, p + 2);
      if (e < 0) malformed(text, p, 'unterminated markup');
      p = e + close.length;
      continue;
    }
    break;
  }
  const start = p;
  p++;
  const closing = text.charCodeAt(p) === 0x2f;
  if (closing) p++;
  const ns = p;
  while (p < text.length && !isNameEnd(text.charCodeAt(p))) {
    if (text.charCodeAt(p) === 0x3c || text.charCodeAt(p) === 0x3d)
      malformed(text, start, 'bad element name');
    p++;
  }
  if (p === ns) malformed(text, start, 'missing element name');
  const name = text.slice(ns, p);
  const attrs: Record<string, string> = { __proto__: null } as never;
  for (;;) {
    const sp = p;
    while (p < text.length && isS(text.charCodeAt(p))) p++;
    const c = text.charCodeAt(p);
    if (Number.isNaN(c)) malformed(text, start, 'unterminated tag');
    if (c === 0x3e)
      return { name, start, closing, selfClose: false, attrs, end: p + 1 };
    if (c === 0x2f) {
      if (closing || text.charCodeAt(p + 1) !== 0x3e)
        malformed(text, start, 'stray "/"');
      return { name, start, closing, selfClose: true, attrs, end: p + 2 };
    }
    if (closing || p === sp) malformed(text, start, 'bad attribute');
    const as = p;
    while (
      p < text.length &&
      !isS(text.charCodeAt(p)) &&
      text.charCodeAt(p) !== 0x3d &&
      text.charCodeAt(p) !== 0x3e &&
      text.charCodeAt(p) !== 0x2f &&
      text.charCodeAt(p) !== 0x3c
    )
      p++;
    const an = text.slice(as, p);
    while (isS(text.charCodeAt(p))) p++;
    if (!an || text.charCodeAt(p) !== 0x3d)
      malformed(text, start, 'attribute without "="');
    p++;
    while (isS(text.charCodeAt(p))) p++;
    const q = text.charCodeAt(p);
    if (q !== 0x22 && q !== 0x27)
      malformed(text, start, 'attribute value is not quoted');
    const ve = text.indexOf(q === 0x22 ? '"' : "'", p + 1);
    if (ve < 0) malformed(text, start, 'unterminated attribute value');
    const raw = text.slice(p + 1, ve);
    attrs[an] = raw.includes('&') ? decodeEntities(raw) : raw;
    p = ve + 1;
  }
}

function num(tag: Tag, key: string, text: string, at: number): number {
  const v = tag.attrs[key];
  const x = v === undefined ? NaN : Number(v);
  if (!Number.isFinite(x))
    malformed(text, at, `<${tag.name}> needs a numeric ${key}`);
  return x;
}

interface MeshBuilder {
  vert: number[];
  tri: number[];
  paint: (string | undefined)[];
  dialect: PaintDialect;
}

function finishMesh(id: string, b: MeshBuilder): Mesh {
  const nv = b.vert.length / 3;
  const nt = b.tri.length / 3;
  if (nt === 0)
    throw new Error(
      nv > 0
        ? `3mf object ${id} has ${nv} vertices but no triangles`
        : `3mf object ${id} has an empty mesh (no vertices, no triangles)`,
    );
  for (let i = 0; i < b.tri.length; i++) {
    const v = b.tri[i];
    if (!Number.isInteger(v) || v < 0 || v >= nv)
      throw new Error(
        `3mf object ${id}: triangle ${Math.floor(i / 3)} uses vertex index ${v}, outside 0..${nv - 1}`,
      );
  }
  return {
    verts: Float64Array.from(b.vert),
    tris: Int32Array.from(b.tri),
    paint: b.paint,
    dialect: b.dialect,
  };
}

/** Single-pass tokenising parse of one 3dmodel.model: objects (mesh or components) and build items. */
export function parseModelXml(text: string): ParsedModel {
  const objects = new Map<string, ObjDef>();
  const items: BuildItem[] = [];
  let cur: ObjDef | undefined;
  let mesh: MeshBuilder | undefined;
  let inBuild = false;
  let p = 0;
  for (;;) {
    const at = p;
    const t = nextTag(text, p);
    if (!t) break;
    p = t.end;
    const a = t.attrs;
    if (t.closing) {
      if (t.name === 'object' && cur) {
        if (mesh) cur.mesh = finishMesh(cur.id, mesh);
        objects.set(cur.id, cur);
        cur = undefined;
        mesh = undefined;
      } else if (t.name === 'build') inBuild = false;
      continue;
    }
    switch (t.name) {
      case 'object': {
        if (cur) malformed(text, at, 'nested <object>');
        if (a.id === undefined) malformed(text, at, '<object> without id');
        cur = { id: a.id, name: a.name, comps: [] };
        if (t.selfClose) {
          objects.set(cur.id, cur);
          cur = undefined;
        }
        break;
      }
      case 'mesh':
        if (!cur) malformed(text, at, '<mesh> outside an object');
        if (!t.selfClose) {
          mesh = { vert: [], tri: [], paint: [], dialect: 'bambu' };
          cur.comps = undefined;
        } else
          cur.mesh = finishMesh(cur.id, {
            vert: [],
            tri: [],
            paint: [],
            dialect: 'bambu',
          });
        break;
      case 'vertex':
        if (mesh)
          mesh.vert.push(
            num(t, 'x', text, at),
            num(t, 'y', text, at),
            num(t, 'z', text, at),
          );
        break;
      case 'triangle':
        if (mesh) {
          mesh.tri.push(
            num(t, 'v1', text, at),
            num(t, 'v2', text, at),
            num(t, 'v3', text, at),
          );
          const bambu = a.paint_color;
          if (bambu !== undefined) mesh.paint.push(bambu);
          else {
            const prusa = a['slic3rpe:mmu_segmentation'];
            if (prusa !== undefined) mesh.dialect = 'prusa';
            mesh.paint.push(prusa);
          }
        }
        break;
      case 'component':
        if (cur?.comps) {
          if (a.objectid === undefined)
            malformed(text, at, '<component> without objectid');
          cur.comps.push({
            path: a['p:path'],
            objectId: a.objectid,
            m: parseTransform(a.transform),
          });
        }
        break;
      case 'build':
        inBuild = !t.selfClose;
        break;
      case 'item':
        if (inBuild) {
          if (a.objectid === undefined)
            malformed(text, at, '<item> without objectid');
          items.push({ objectId: a.objectid, m: parseTransform(a.transform) });
        }
        break;
    }
  }
  if (cur) malformed(text, text.length, `<object ${cur.id}> is never closed`);
  return { objects, items };
}

/** A `<part>` of a Metadata/model_settings.config object; offsets index the config text. */
export interface CfgPart {
  attrs: Record<string, string>;
  start: number;
  /** just after the opening tag's `>` */
  openEnd: number;
  /** index of `</part>` (= openEnd for a self-closing part) */
  closeStart: number;
  end: number;
  selfClose: boolean;
}
/** An `<object>` of a Metadata/model_settings.config with its parts, found with the tolerant tokenizer. */
export interface CfgObject {
  id: string;
  start: number;
  openEnd: number;
  closeStart: number;
  end: number;
  parts: CfgPart[];
}

/**
 * Objects and parts of a model_settings.config, read with the same XML tokenizer as the model files (any S
 * whitespace, single or double quotes, other attributes, comments). Unclosed objects and parts are dropped.
 */
export function scanConfigObjects(text: string): CfgObject[] {
  const out: CfgObject[] = [];
  let obj: CfgObject | undefined;
  let part: CfgPart | undefined;
  let p = 0;
  for (;;) {
    const t = nextTag(text, p);
    if (!t) break;
    p = t.end;
    if (t.closing) {
      if (t.name === 'part' && obj && part) {
        part.closeStart = t.start;
        part.end = t.end;
        obj.parts.push(part);
        part = undefined;
      } else if (t.name === 'object' && obj) {
        obj.closeStart = t.start;
        obj.end = t.end;
        if (!part) out.push(obj);
        obj = undefined;
        part = undefined;
      }
    } else if (t.name === 'object' && !obj && t.attrs.id !== undefined) {
      obj = {
        id: t.attrs.id,
        start: t.start,
        openEnd: t.end,
        closeStart: t.end,
        end: t.end,
        parts: [],
      };
      if (t.selfClose) {
        out.push(obj);
        obj = undefined;
      }
    } else if (t.name === 'part' && obj && !part) {
      part = {
        attrs: t.attrs,
        start: t.start,
        openEnd: t.end,
        closeStart: t.end,
        end: t.end,
        selfClose: t.selfClose,
      };
      if (t.selfClose) {
        obj.parts.push(part);
        part = undefined;
      }
    }
  }
  return out;
}

/** The `<metadata .../>` tags of a config fragment, with their attributes and offsets. */
export function configMetadata(
  text: string,
): { start: number; end: number; attrs: Record<string, string> }[] {
  const out = [];
  let p = 0;
  for (;;) {
    const t = nextTag(text, p);
    if (!t) break;
    p = t.end;
    if (!t.closing && t.name === 'metadata')
      out.push({ start: t.start, end: t.end, attrs: t.attrs });
  }
  return out;
}

/** The integer `value` of the first `<metadata key="extruder" .../>` in a config fragment. */
export function extruderOf(fragment: string): number | undefined {
  const m = configMetadata(fragment).find((t) => t.attrs.key === 'extruder');
  const v = m && /^\s*(\d+)/.exec(m.attrs.value ?? '');
  return v ? parseInt(v[1], 10) : undefined;
}

interface ObjSettings {
  name?: string;
  objExtruder: number;
  partExtruders: (number | undefined)[]; // by part order
}

/** Parse Metadata/model_settings.config: extruder per object and per part (in file order). */
export function parseModelSettings(
  text: string | undefined,
): Map<string, ObjSettings> {
  const out = new Map<string, ObjSettings>();
  if (!text) return out;
  for (const o of scanConfigObjects(text)) {
    const firstPart = o.parts.length ? o.parts[0].start : o.closeStart;
    const em = extruderOf(text.slice(o.openEnd, firstPart));
    out.set(o.id, {
      name: configMetadata(text.slice(o.openEnd, firstPart)).find(
        (t) => t.attrs.key === 'name',
      )?.attrs.value,
      objExtruder: em ?? 1,
      partExtruders: o.parts.map((pt) =>
        pt.selfClose
          ? undefined
          : extruderOf(text.slice(pt.openEnd, pt.closeStart)),
      ),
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
  for (const o of scanConfigObjects(text)) {
    const inner = new Map<string, string>();
    for (const pt of o.parts) {
      const id = pt.attrs.id;
      const sub = pt.attrs.subtype;
      if (id !== undefined && sub !== undefined) inner.set(id, sub);
    }
    out.set(o.id, inner);
  }
  return out;
}

const DEFAULT_PALETTE = ['#0086D6', '#EC008C', '#F4EE2A', '#000000', '#FFFFFF'];

export function normPath(p: string): string {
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

const kindsOf = (
  solid: ReadonlyMap<number, boolean>,
): Record<number, GroupKind> =>
  Object.fromEntries(
    [...solid].map(([e, isSolid]) => [e, isSolid ? 'part' : 'paint']),
  );

/** The meshes placed more than once among these instances. */
export function repeatsOf(placements: readonly Placement[]): RepeatedMesh[] {
  const byMesh = new Map<number, Placement[]>();
  for (const p of placements) {
    const of = byMesh.get(p.mesh);
    if (of) of.push(p);
    else byMesh.set(p.mesh, [p]);
  }
  return [...byMesh.values()]
    .filter((ps) => ps.length > 1)
    .map((ps) => ({
      ranges: ps.map((p) => p.range),
      exts: ps.map((p) => p.ext),
      turned: ps.some((p) =>
        p.m.some((v, i) => Math.abs(v - ps[0].m[i]) >= 1e-9),
      ),
    }));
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
  // every used extruder -> false once any triangle of it is not from a closed, unpainted mesh
  const solid = new Map<number, boolean>();
  const treeCache = new Map<string, PaintNode>();
  const prusaCache = new Map<string, PaintNode>();

  let curSolid = false;
  const meshIds = new Map<Mesh, number>();
  const placements: Placement[] = [];
  // of the item being read
  let itemUsed = new Map<number, boolean>();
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
    itemUsed.set(s, curSolid && (itemUsed.get(s) ?? true));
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
      const first = n;
      emitMesh(def.mesh, m, ext);
      let mesh = meshIds.get(def.mesh);
      if (mesh === undefined) meshIds.set(def.mesh, (mesh = meshIds.size));
      placements.push({ mesh, m: m.slice(0, 9), ext, range: [first, n] });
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
  const allObjs = [...files.values()].flatMap((f) => [...f.objects.values()]);
  if (allObjs.length > 0 && !allObjs.some((o) => o.mesh))
    throw new Error('3mf has objects but none contains a mesh');
  const items: ModelItem[] = [];
  for (const [index, item] of root.items.entries()) {
    const s = settings.get(item.objectId);
    const first = n;
    const from = placements.length;
    itemUsed = new Map();
    await emitObject(
      root,
      item.objectId,
      item.m,
      s?.objExtruder ?? 1,
      s,
      0,
      item.objectId,
    );
    if (n === first) continue;
    const def = root.objects.get(item.objectId);
    const name = s?.name || def?.name;
    items.push({
      item: index,
      end: n,
      ...(name ? { name } : {}),
      usedExtruders: [...itemUsed.keys()].sort((a, b) => a - b),
      groupKinds: kindsOf(itemUsed),
      placements: placements.slice(from).map((p) => ({
        ...p,
        range: [p.range[0] - first, p.range[1] - first],
      })),
    });
    for (const [e, isSolid] of itemUsed)
      solid.set(e, isSolid && (solid.get(e) ?? true));
  }

  const groupKinds = kindsOf(solid);
  const repeats = repeatsOf(placements);

  return {
    ...(repeats.length ? { repeats } : {}),
    ...(items.length > 1 ? { items } : {}),
    positions: pos.slice(0, n * 9),
    states: st.slice(0, n),
    partIds: pid.slice(0, n),
    groupKinds,
    sourcePalette,
    usedExtruders: [...solid.keys()].sort((a, b) => a - b),
    raw: { zip, nSource: sourcePalette.length } satisfies RawModel,
  } satisfies LoadedModel;
};

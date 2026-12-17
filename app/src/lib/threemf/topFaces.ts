// Stage 3B export (flag `?toprecipe`, off by default): paint the faces flatter than 30 degrees in the top recipe.
// Design and slice facts: project/research/s3b-tops-design-2026-12-17.md (sections 2, 3 row B, 7 items 4 and 5).
//   - Bambu carries painted colour down `top_color_penetration_layers` (5 layers = 1.0 mm), so a paint_color on the
//     triangles of a top gives the top recipe the visible top layers; the walls and the faces steeper than 30 degrees
//     keep the wall recipe. The paint route leaves a one-layer rim on the outer loop of the wall's top layer (slice
//     U8); the 1.26 mm inset of the spec belongs to the modifier-slab route (B+), which is not used here.
//   - The face angle is the world-up one: the item and component transforms are applied, a mirrored item is flipped.
//   - Thin-roof fallback: a top with less than the top shell (5 layers) of material under it (downward ray to the next
//     surface) keeps the wall recipe. The spec's depth-aware choice of S is not implemented: keeping R is its safe end
//     (reported in `TopFaceReport.thin`).
//   - A mesh placed twice with different rotations or extruders is left alone (`shared`).
import type JSZip from 'jszip';
import type { Mesh } from './load';
import {
  isNonPrintedSubtype,
  mulT,
  normPath,
  parseModelSettings,
  parseModelXml,
  parsePartSubtypes,
} from './load';
import { TOP_FACE_DEG } from '../optimizer';
import { decodePaint, encodePaint, mapPaintStates } from './paint';

export interface TopFaceReport {
  /** triangles painted in a top recipe */
  repainted: number;
  /** upward triangles flatter than 30 degrees (candidates) */
  candidates: number;
  /** candidates left in the wall recipe because less than the top shell lies under them */
  thin: number;
  /** candidates of meshes placed more than once with different rotation or extruder (left alone) */
  shared: number;
}

interface Placement {
  file: string;
  objectId: string;
  mesh: Mesh;
  m: number[];
  ext: number;
}

const DEPTH_EPS = 1e-3;

/**
 * Rewrite the model files of `zip` (paint strings already in the export's slots): every triangle flatter than 30
 * degrees facing up gets the slot `topOf` gives for its current slot (leaf by leaf of a painted tree, the part's
 * extruder for unpainted ones). `topDepthMm` is the top shell thickness for the thin-roof fallback.
 */
export async function paintTopFaces(
  zip: JSZip,
  topOf: ReadonlyMap<number, number>,
  topDepthMm: number,
): Promise<TopFaceReport> {
  const report: TopFaceReport = {
    repainted: 0,
    candidates: 0,
    thin: 0,
    shared: 0,
  };
  const text = async (name: string) => zip.file(name)?.async('string');
  const rootPath = '3D/3dmodel.model';
  const rootText = await text(rootPath);
  if (!rootText) return report;
  const parsed = new Map([[rootPath, parseModelXml(rootText)]]);
  const fileText = new Map([[rootPath, rootText]]);
  const getFile = async (path: string) => {
    const key = normPath(path);
    let f = parsed.get(key);
    if (!f) {
      const t = await text(key);
      if (t === undefined) return undefined;
      fileText.set(key, t);
      f = parseModelXml(t);
      parsed.set(key, f);
    }
    return f;
  };
  const ms = await text('Metadata/model_settings.config');
  const settings = parseModelSettings(ms);
  const subtypes = parsePartSubtypes(ms);

  const placed: Placement[] = [];
  const walk = async (
    file: string,
    id: string,
    m: number[],
    ext: number,
    top: ReturnType<typeof settings.get>,
    depth: number,
    topId?: string,
  ): Promise<void> => {
    const def = (await getFile(file))?.objects.get(id);
    if (!def || depth > 8) return;
    if (def.mesh) {
      placed.push({ file, objectId: id, mesh: def.mesh, m, ext });
      return;
    }
    const comps = def.comps ?? [];
    for (let k = 0; k < comps.length; k++) {
      const c = comps[k];
      if (
        topId !== undefined &&
        isNonPrintedSubtype(subtypes.get(topId)?.get(c.objectId))
      )
        continue;
      await walk(
        c.path ? normPath(c.path) : file,
        c.objectId,
        mulT(c.m, m),
        top?.partExtruders[k] ?? ext,
        undefined,
        depth + 1,
      );
    }
  };
  for (const item of parsed.get(rootPath)!.items) {
    const s = settings.get(item.objectId);
    await walk(
      rootPath,
      item.objectId,
      item.m,
      s?.objExtruder ?? 1,
      s,
      0,
      item.objectId,
    );
  }

  // world triangles of every printed placement (for the thin-roof ray) and the candidate list
  const world: Float64Array[] = [];
  for (const p of placed) world.push(worldVerts(p.mesh, p.m));
  const scene = buildScene(placed, world);

  // meshes placed more than once differently are not rewritten
  const groups = new Map<string, Placement[]>();
  for (const p of placed) {
    const k = p.file + '#' + p.objectId;
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  }
  const same = (a: Placement, b: Placement) =>
    a.ext === b.ext &&
    a.m.slice(0, 9).every((v, i) => Math.abs(v - b.m[i]) < 1e-9);

  const edits = new Map<string, Map<string, Map<number, string>>>();
  for (let pi = 0; pi < placed.length; pi++) {
    const p = placed[pi];
    const g = groups.get(p.file + '#' + p.objectId)!;
    if (g[0] !== p) continue; // identical repeats share the edit of the first
    const wv = world[pi];
    const det =
      p.m[0] * (p.m[4] * p.m[8] - p.m[5] * p.m[7]) -
      p.m[1] * (p.m[3] * p.m[8] - p.m[5] * p.m[6]) +
      p.m[2] * (p.m[3] * p.m[7] - p.m[4] * p.m[6]);
    const nt = p.mesh.tris.length / 3;
    const cosLim = Math.cos((TOP_FACE_DEG * Math.PI) / 180);
    const ok = g.every((q) => same(p, q));
    const tri = new Map<number, string>();
    for (let t = 0; t < nt; t++) {
      const i0 = p.mesh.tris[t * 3] * 3;
      const i1 = p.mesh.tris[t * 3 + 1] * 3;
      const i2 = p.mesh.tris[t * 3 + 2] * 3;
      const e1 = [
        wv[i1] - wv[i0],
        wv[i1 + 1] - wv[i0 + 1],
        wv[i1 + 2] - wv[i0 + 2],
      ];
      const e2 = [
        wv[i2] - wv[i0],
        wv[i2 + 1] - wv[i0 + 1],
        wv[i2 + 2] - wv[i0 + 2],
      ];
      let nz = e1[0] * e2[1] - e1[1] * e2[0];
      const nx = e1[1] * e2[2] - e1[2] * e2[1];
      const ny = e1[2] * e2[0] - e1[0] * e2[2];
      if (det < 0) nz = -nz;
      const len = Math.hypot(nx, ny, nz);
      if (!(len > 0) || nz / len <= cosLim) continue;
      report.candidates += g.length;
      if (!ok) {
        report.shared += g.length;
        continue;
      }
      const cx = (wv[i0] + wv[i1] + wv[i2]) / 3;
      const cy = (wv[i0 + 1] + wv[i1 + 1] + wv[i2 + 1]) / 3;
      const cz = (wv[i0 + 2] + wv[i1 + 2] + wv[i2 + 2]) / 3;
      const d = depthBelow(scene, cx, cy, cz);
      if (d !== undefined && d < topDepthMm - DEPTH_EPS) {
        report.thin += g.length;
        continue;
      }
      const ps = p.mesh.paint[t];
      const tree = ps ? decodePaint(ps, 'bambu') : { state: 0 };
      const next = mapPaintStates(tree, (s) => {
        const slot = s === 0 ? p.ext : s;
        return topOf.get(slot) ?? s;
      });
      const enc = encodePaint(next, 'bambu');
      if (enc === (ps ?? '')) continue;
      tri.set(t, enc);
      report.repainted += g.length;
    }
    if (tri.size) {
      let byObj = edits.get(p.file);
      if (!byObj) edits.set(p.file, (byObj = new Map()));
      byObj.set(p.objectId, tri);
    }
  }

  for (const [file, byObj] of edits)
    zip.file(file, rewriteTriangles(fileText.get(file)!, byObj));
  return report;
}

function worldVerts(mesh: Mesh, m: number[]): Float64Array {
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
  return wv;
}

/** Replace the paint of the listed triangles (by order within their object) in a model file's text. */
function rewriteTriangles(
  text: string,
  byObj: ReadonlyMap<string, ReadonlyMap<number, string>>,
): string {
  let cur: string | undefined;
  let k = 0;
  return text.replace(
    /<object\b[^>]*>|<\/object\s*>|<triangle\b[^>]*>/g,
    (tag) => {
      if (tag.startsWith('<object')) {
        cur = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/
          .exec(tag)
          ?.slice(1)
          .find(Boolean);
        k = 0;
        return tag;
      }
      if (tag.startsWith('</object')) {
        cur = undefined;
        return tag;
      }
      const idx = k++;
      const enc = cur === undefined ? undefined : byObj.get(cur)?.get(idx);
      if (enc === undefined) return tag;
      const self = tag.endsWith('/>');
      let t = tag
        .replace(
          /\s(?:paint_color|slic3rpe:mmu_segmentation)\s*=\s*(?:"[^"]*"|'[^']*')/g,
          '',
        )
        .replace(/\s*\/?>$/, '');
      if (enc) t += ` paint_color="${enc}"`;
      return t + (self ? '/>' : '>');
    },
  );
}

// ---- thin-roof ray: distance straight down from a point to the next surface of any printed part ------------------

interface Scene {
  v: Float64Array; // 9 per triangle
  n: number;
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  grid: Int32Array[][];
}

function buildScene(placed: Placement[], world: Float64Array[]): Scene {
  const v: number[] = [];
  placed.forEach((p, pi) => {
    const wv = world[pi];
    for (let t = 0; t < p.mesh.tris.length / 3; t++)
      for (let j = 0; j < 3; j++) {
        const i = p.mesh.tris[t * 3 + j] * 3;
        v.push(wv[i], wv[i + 1], wv[i + 2]);
      }
  });
  const n = v.length / 9;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < n * 3; i++) {
    x0 = Math.min(x0, v[i * 3]);
    x1 = Math.max(x1, v[i * 3]);
    y0 = Math.min(y0, v[i * 3 + 1]);
    y1 = Math.max(y1, v[i * 3 + 1]);
  }
  const span = Math.max(x1 - x0, y1 - y0, 1e-6);
  const cell = span / 64;
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell));
  const ny = Math.max(1, Math.ceil((y1 - y0) / cell));
  const lists: number[][][] = Array.from({ length: nx }, () =>
    Array.from({ length: ny }, () => [] as number[]),
  );
  for (let t = 0; t < n; t++) {
    let a0 = Infinity,
      b0 = Infinity,
      a1 = -Infinity,
      b1 = -Infinity;
    for (let j = 0; j < 3; j++) {
      a0 = Math.min(a0, v[t * 9 + j * 3]);
      a1 = Math.max(a1, v[t * 9 + j * 3]);
      b0 = Math.min(b0, v[t * 9 + j * 3 + 1]);
      b1 = Math.max(b1, v[t * 9 + j * 3 + 1]);
    }
    const i0 = Math.min(nx - 1, Math.floor((a0 - x0) / cell));
    const i1 = Math.min(nx - 1, Math.floor((a1 - x0) / cell));
    const j0 = Math.min(ny - 1, Math.floor((b0 - y0) / cell));
    const j1 = Math.min(ny - 1, Math.floor((b1 - y0) / cell));
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) lists[i][j].push(t);
  }
  return {
    v: Float64Array.from(v),
    n,
    x0,
    y0,
    cell,
    nx,
    ny,
    grid: lists.map((col) => col.map((l) => Int32Array.from(l))),
  };
}

/** Distance from (x, y, z) straight down to the nearest surface below it; undefined when there is none. */
function depthBelow(
  s: Scene,
  x: number,
  y: number,
  z: number,
): number | undefined {
  const i = Math.min(s.nx - 1, Math.max(0, Math.floor((x - s.x0) / s.cell)));
  const j = Math.min(s.ny - 1, Math.max(0, Math.floor((y - s.y0) / s.cell)));
  let best: number | undefined;
  for (const t of s.grid[i][j]) {
    const o = t * 9;
    const ax = s.v[o],
      ay = s.v[o + 1],
      az = s.v[o + 2];
    const bx = s.v[o + 3] - ax,
      by = s.v[o + 4] - ay,
      bz = s.v[o + 5] - az;
    const cx = s.v[o + 6] - ax,
      cy = s.v[o + 7] - ay,
      cz = s.v[o + 8] - az;
    const det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-12) continue; // vertical triangle
    const px = x - ax,
      py = y - ay;
    const u = (px * cy - py * cx) / det;
    const w = (bx * py - by * px) / det;
    if (u < -1e-9 || w < -1e-9 || u + w > 1 + 1e-9) continue;
    const zh = az + u * bz + w * cz;
    if (zh >= z - 1e-4) continue; // the face itself and anything above
    if (best === undefined || zh > best) best = zh;
  }
  return best === undefined ? undefined : z - best;
}

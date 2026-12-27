// Stage 3B export: paint the upward faces below the wall band (topFaceRule.ts) in the mix of their band.
// Design and slice facts: project/research/s3b-tops-design-2026-12-17.md (sections 2, 3 row B, 7 items 4 and 5).
//   - Bambu carries painted colour down `top_color_penetration_layers` (5 layers = 1.0 mm), so a paint_color on the
//     triangles of a top gives the top recipe the visible top layers; the walls and the faces of the R band
//     keep the wall recipe. The paint route leaves a one-layer rim on the outer loop of the wall's top layer (slice
//     U8); the 1.26 mm inset of the spec belongs to the modifier-slab route (B+), which is not used here.
//   - The face angle is the world-up one: the item and component transforms are applied, a mirrored item is flipped.
//   - Thin-roof fallback: a top with fewer than `top_color_penetration_layers` layer midplanes between its underside
//     (a downward ray to the next surface, judged as in topFaceRule.ts) and the face keeps the wall recipe.
//     The spec's depth-aware choice of S is not implemented: keeping R is its safe end (reported in
//     `TopFaceReport.thin`). The decision itself is `topFaceDecision` (lib/topFaceRule.ts), shared with the preview.
//   - Information only: the cap depth of the repainted faces (capDepth.ts), in `TopFaceReport.capCounts`.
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
import {
  bandOfSlice,
  PAINT_BANDS,
  PAINT_SLICES,
  paintedSlice,
  TOP_NONE,
  TOP_THIN,
  topFaceDecision,
  type TopRuleProcess,
} from '../topFaceRule';
import { capDepthAt, topLayerOf } from './capDepth';
import { decodePaint, encodePaint, mapPaintStates } from './paint';

export interface TopFaceReport {
  /** triangles painted in a mix of their band */
  repainted: number;
  /** `repainted` by band */
  bands: number[];
  /** upward triangles below the wall band (candidates) */
  candidates: number;
  /** candidates left in the wall recipe because less than the top shell lies under them */
  thin: number;
  /** candidates of meshes placed more than once with different rotation or extruder (left alone) */
  shared: number;
  /** repainted triangles by cap depth k (index k, 1..N): the layers of the top recipe under their centroid;
   * information only, and empty unless asked for (it slices and rasters the whole model once per top layer) */
  capCounts: number[];
}

/** The print process the top rule reads (printEstimate.Process has these fields). */
export type TopProcess = TopRuleProcess & { outerWidth: number };

interface Placement {
  file: string;
  objectId: string;
  mesh: Mesh;
  m: number[];
  ext: number;
}

/** The slots the painted faces of each slice (topFaceRule.sliceOf) hold before the repaint. */
export type BandSlots = Set<number>[];

/**
 * Rewrite the model files of `zip` (paint strings already in the export's slots): every upward triangle below the wall
 * band gets the slot of its slice's map for its current slot (leaf by leaf of a painted tree, the part's extruder for
 * unpainted ones). `plan` is asked for the maps once, with the slots that are on such faces, so that no slot is made for
 * a mix no face takes. `proc` gives the layer grid and the penetration depth for the thin-roof fallback.
 */
export type BandMaps = readonly ReadonlyMap<number, number>[];

export async function paintTopFaces(
  zip: JSZip,
  plan: (used: BandSlots) => BandMaps,
  proc: TopProcess,
  withCapCounts = false,
): Promise<TopFaceReport> {
  const t = await prepareTopFaces(zip, proc, withCapCounts);
  return t ? t.apply(plan(t.used)) : noTopFaces();
}

export const noTopFaces = (): TopFaceReport => ({
  repainted: 0,
  bands: new Array<number>(PAINT_BANDS).fill(0),
  candidates: 0,
  thin: 0,
  shared: 0,
  capCounts: [],
});

/**
 * `paintTopFaces` in two steps, for a file of several sources that share one plan: the slots on the faces of each
 * band first, then the repaint with the maps made from all of them. Undefined: the package has no root model.
 */
export async function prepareTopFaces(
  zip: JSZip,
  proc: TopProcess,
  withCapCounts = false,
): Promise<
  | { used: BandSlots; apply: (maps: BandMaps) => Promise<TopFaceReport> }
  | undefined
> {
  const report = noTopFaces();
  const text = async (name: string) => zip.file(name)?.async('string');
  const rootPath = '3D/3dmodel.model';
  const rootText = await text(rootPath);
  if (!rootText) return undefined;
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

  // world soup of every printed placement (counter-clockwise from outside: a mirrored placement is flipped) and
  // the shared decision for all of it
  const world: Float64Array[] = [];
  for (const p of placed) world.push(worldVerts(p.mesh, p.m));
  const dets = placed.map((p) => detOf(p.m));
  const offs: number[] = [];
  let ntri = 0;
  for (const p of placed) {
    offs.push(ntri);
    ntri += p.mesh.tris.length / 3;
  }
  const soup = new Float64Array(ntri * 9);
  placed.forEach((p, pi) => {
    const wv = world[pi];
    for (let t = 0; t < p.mesh.tris.length / 3; t++) {
      const ix = [
        p.mesh.tris[t * 3],
        p.mesh.tris[t * 3 + 1],
        p.mesh.tris[t * 3 + 2],
      ];
      if (dets[pi] < 0) ix.reverse();
      for (let j = 0; j < 3; j++)
        for (let c = 0; c < 3; c++)
          soup[(offs[pi] + t) * 9 + j * 3 + c] = wv[ix[j] * 3 + c];
    }
  });
  const decision = topFaceDecision(soup, proc);
  const capXY: number[] = [];
  const capZ: number[] = [];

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

  const used: BandSlots = Array.from(
    { length: PAINT_SLICES },
    () => new Set<number>(),
  );
  for (let pi = 0; pi < placed.length; pi++) {
    const p = placed[pi];
    const g = groups.get(p.file + '#' + p.objectId)!;
    if (g[0] !== p || !g.every((q) => same(p, q))) continue;
    for (let t = 0; t < p.mesh.tris.length / 3; t++) {
      const slice = paintedSlice(decision[offs[pi] + t]);
      if (slice === undefined) continue;
      const ps = p.mesh.paint[t];
      const tree = ps ? decodePaint(ps, 'bambu') : { state: 0 };
      mapPaintStates(tree, (s) => {
        used[slice].add(s === 0 ? p.ext : s);
        return s;
      });
    }
  }
  const apply = async (slotOf: BandMaps): Promise<TopFaceReport> => {
    const edits = new Map<string, Map<string, Map<number, string>>>();
    for (let pi = 0; pi < placed.length; pi++) {
      const p = placed[pi];
      const g = groups.get(p.file + '#' + p.objectId)!;
      if (g[0] !== p) continue; // identical repeats share the edit of the first
      const nt = p.mesh.tris.length / 3;
      const ok = g.every((q) => same(p, q));
      const tri = new Map<number, string>();
      for (let t = 0; t < nt; t++) {
        const dec = decision[offs[pi] + t];
        if (dec === TOP_NONE) continue;
        report.candidates += g.length;
        if (!ok) {
          report.shared += g.length;
          continue;
        }
        if (dec === TOP_THIN) {
          report.thin += g.length;
          continue;
        }
        const ps = p.mesh.paint[t];
        const tree = ps ? decodePaint(ps, 'bambu') : { state: 0 };
        const slice = paintedSlice(dec)!;
        const of = slotOf[slice];
        const next = mapPaintStates(tree, (s) => {
          const slot = s === 0 ? p.ext : s;
          return of.get(slot) ?? s;
        });
        const enc = encodePaint(next, 'bambu');
        if (enc === (ps ?? '')) continue;
        tri.set(t, enc);
        report.repainted += g.length;
        report.bands[bandOfSlice(slice)] += g.length;
        if (!withCapCounts) continue;
        const o = (offs[pi] + t) * 9;
        capXY.push(
          (soup[o] + soup[o + 3] + soup[o + 6]) / 3,
          (soup[o + 1] + soup[o + 4] + soup[o + 7]) / 3,
        );
        capZ.push((soup[o + 2] + soup[o + 5] + soup[o + 8]) / 3);
      }
      if (tri.size) {
        let byObj = edits.get(p.file);
        if (!byObj) edits.set(p.file, (byObj = new Map()));
        byObj.set(p.objectId, tri);
      }
    }

    // cap depth of the repainted faces (information only), one pass per top layer
    const byLayer = new Map<number, number[]>();
    capZ.forEach((z, i) => {
      const l = topLayerOf(z, proc.layerHeight, proc.firstLayerHeight);
      const a = byLayer.get(l);
      if (a) a.push(i);
      else byLayer.set(l, [i]);
    });
    const nCap = Math.max(1, Math.round(proc.topColourLayers));
    if (withCapCounts) report.capCounts = new Array<number>(nCap + 1).fill(0);
    for (const idx of byLayer.values()) {
      const xy = idx.flatMap((i) => [capXY[i * 2], capXY[i * 2 + 1]]);
      const k = capDepthAt(soup, xy, capZ[idx[0]], proc);
      for (const v of k) report.capCounts[v]++;
    }

    for (const [file, byObj] of edits)
      zip.file(file, rewriteTriangles(fileText.get(file)!, byObj));
    return report;
  };
  return { used, apply };
}

function detOf(m: number[]): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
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

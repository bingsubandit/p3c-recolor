// Measures photos of plate v3 geometry A' with the app's own pipeline (measureV3, pair path) from corner clicks.
// Input CLICKS=<json [{key,file,view:'F'|'T',piece,clicks:[[x,y]*6],paper?:[[x,y]*4]}]> (px in the decoded, upright image
// of readDngFile(file, 2400)), OUT=<dir>. Per entry writes OUT/<key>.json: camera fit, readings (n set to 0 for readings
// that fail the registered readability gate: < 30 px or a pixel centre < 2 px inside its own part), paper-strip cells,
// the projected boxes (for overlays) and the quality issues. No scoring and no model here.
// PAPER_RULE=1: the paper strips are NOT the clicked quads but the registered-erratum rule (predictions.md, "Erratum
// of Dec 6"): plate mm at z = 0, x from the centre of the first pin to the centre of the last pin, y from 8 to 14 mm
// in front of the base front edge, 8 cells, projected with the fitted camera; a cell within 2 mm of any piece's
// projected base outline (pieces of the same file, each with its own camera) is dropped.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  parseClicksFile,
  toMeasureEntry,
} from '../src/lib/calibration/v3/clicks';
import { readDngFile } from '../src/lib/calibration/raw/file';
import { clickTargets, layoutBoxes } from '../src/lib/calibration/v3/layout';
import {
  fitCamera,
  project,
  projectQuad,
  unprojectToZ,
} from '../src/lib/calibration/v3/camera';
import { qualityV3 } from '../src/lib/calibration/v3/quality';
import { statOf } from '../src/lib/calibration/v3/sample';
import {
  PAPER_CLIP_MAX,
  readPaperStrip,
  type PaperCell,
} from '../src/lib/calibration/v3/paper';
import { quadPixels } from '../src/lib/calibration/v3/sample';
import { coreHalves, pinPlace } from '../src/lib/calibration/v3/pins';
import { wedgeY0 } from '../src/lib/calibration/v3/wedge';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import type { FeatureBox, V3, V3Photo } from '../src/lib/calibration/v3/types';

type Quad = [V3, V3, V3, V3];
const plan = cmykwPlan();
const g = plan.geometry;
const vert = (
  x0: number,
  x1: number,
  y: number,
  z0: number,
  z1: number,
): Quad => [
  [x0, y, z0],
  [x1, y, z0],
  [x1, y, z1],
  [x0, y, z1],
];
const flat = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
): Quad => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];
const roof = (x0: number, x1: number, y: number): Quad => [
  [x0, y, g.zRF],
  [x1, y, g.zRF],
  [x1, y + 4, g.zTop],
  [x0, y + 4, g.zTop],
];

/** The whole part (face) a window belongs to, as a 3D quad (the registered "own part"). */
function partOf(f: FeatureBox & { id: string }): Quad {
  const k = f.unit ?? 0;
  const isPin = f.feature.startsWith('pin');
  const pl = isPin ? pinPlace(plan, k) : undefined;
  const u = isPin ? undefined : plan.units[k];
  const x0 = pl ? pl.x0 : u!.x0;
  const x1 = pl ? pl.x0 + pl.w : u!.x0 + g.uw;
  const y = pl ? pl.y0 : u!.y0;
  switch (f.feature) {
    case 'wall':
    case 'pinMid':
      return vert(x0, x1, y, g.zW1, g.zRF);
    case 'pinLow':
      return vert(x0, x1, y, g.zK0, g.zK1);
    case 'skinK':
    case 'skinW': {
      const h = coreHalves(plan, k);
      const [a, b] = f.feature === 'skinK' ? h.K : h.W;
      return vert(a, b, y, g.zK0, g.zK1);
    }
    case 'roofF':
    case 'roofT':
    case 'pinRoofF':
    case 'pinRoofT':
      return roof(x0, x1, y);
    case 'top':
    case 'pinTop':
      return flat(x0, x1, y + 4, y + g.ud, g.zTop);
    case 'wedgeK':
    case 'wedgeW': {
      const grp = plan.wedge[f.group!];
      const y0 = wedgeY0(plan, grp.row);
      const edge = y0 + g.sd / 2;
      const a = grp.x0 + f.tile! * g.tile;
      const z = g.sbase + grp.tiles[f.tile!];
      return f.feature === 'wedgeK'
        ? flat(a, a + g.tile, y0, edge, z)
        : flat(a, a + g.tile, edge, y0 + g.sd, z);
    }
    default:
      throw new Error('no part for ' + f.feature);
  }
}

/** Distance (px) of a point inside a convex quad to its nearest edge (negative outside). */
function inset(q: { x: number; y: number }[], px: number, py: number): number {
  const area = q.reduce(
    (s, p, i) => s + (p.x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * p.y),
    0,
  );
  const sgn = area >= 0 ? 1 : -1;
  let m = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    m = Math.min(
      m,
      (sgn * ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x))) / len,
    );
  }
  return m;
}

// ---- the paper-strip rule (erratum of Dec 6)
type P2 = [number, number];
const hull = (pts: P2[]): P2[] => {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [],
    up: P2[] = [];
  for (const q of p) {
    while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0)
      lo.pop();
    lo.push(q);
  }
  for (const q of p.slice().reverse()) {
    while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0)
      up.pop();
    up.push(q);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
};
const inConvex = (poly: P2[], q: P2): boolean =>
  poly.every((a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0;
  });
const segDist = (p: P2, a: P2, b: P2): number => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** distance between two convex polygons (CCW), 0 when they overlap */
function polyDist(a: P2[], b: P2[]): number {
  if (a.some((q) => inConvex(b, q)) || b.some((q) => inConvex(a, q))) return 0;
  let m = Infinity;
  for (const [u, v] of [
    [a, b],
    [b, a],
  ] as const)
    for (const q of u)
      for (let i = 0; i < v.length; i++)
        m = Math.min(m, segDist(q, v[i], v[(i + 1) % v.length]));
  // crossing edges without a vertex inside (a plus shape)
  const cross = (p1: P2, p2: P2, p3: P2, p4: P2) => {
    const d =
      (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
    if (!d) return false;
    const t =
      ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) /
      d;
    const u =
      ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) /
      d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  };
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++)
      if (cross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]))
        return 0;
  return m;
}
const PAPER_Y_NEAR = 8;
const PAPER_Y_FAR = 14;
const PAPER_CLEARANCE_MM = 2;

/** x of the first and last pin centre of a piece; the wedge piece has no pins: its base extent (68 to 188 mm, the pin range of A and B) */
function stripX(piece: number): [number, number] {
  const pc = plan.pieces[piece];
  if (!pc.pinCount) return [pc.base.x0, pc.base.x1];
  const a = pinPlace(plan, pc.pinFirst),
    b = pinPlace(plan, pc.pinFirst + pc.pinCount - 1);
  return [a.x0 + a.w / 2, b.x0 + b.w / 2];
}

interface RuleCell {
  x: number;
  quad: [number, number][];
  dropped?: string;
  reading?: PaperCell['reading'];
}
function ruleStrip(
  image: Parameters<typeof quadPixels>[0],
  piece: number,
  camera: ReturnType<typeof fitCamera>,
  cams: { piece: number; camera: ReturnType<typeof fitCamera> }[],
): RuleCell[] {
  const [xa, xb] = stripX(piece);
  const yF = plan.pieces[piece].base.y0;
  const toPlane = (p: { x: number; y: number }): P2 => {
    const w = unprojectToZ(camera, p, 0);
    return [w[0], w[1]];
  };
  // every piece's base footprint (z = 0) as seen through its own camera, in this piece's z = 0 plane, mm
  const outlines = cams.map((o) => {
    const b = plan.pieces[o.piece].base;
    const pts: P2[] = [];
    for (const [x, y] of [
      [b.x0, b.y0],
      [b.x1, b.y0],
      [b.x1, b.y1],
      [b.x0, b.y1],
    ])
      pts.push(toPlane(project(o.camera, [x, y, 0])));
    return { piece: o.piece, poly: hull(pts) };
  });
  const n = 8;
  const cells: RuleCell[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = xa + ((xb - xa) * i) / n,
      x1 = xa + ((xb - xa) * (i + 1)) / n;
    const y0 = yF - PAPER_Y_FAR,
      y1 = yF - PAPER_Y_NEAR;
    const rect: P2[] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
    const quad = rect.map(([x, y]) => {
      const p = project(camera, [x, y, 0]);
      return [p.x, p.y] as P2;
    });
    const cell: RuleCell = { x: (x0 + x1) / 2, quad };
    const near = outlines.find(
      (o) => polyDist(rect, o.poly) < PAPER_CLEARANCE_MM,
    );
    if (near)
      cell.dropped = `${polyDist(rect, near.poly).toFixed(1)} mm from the base of piece ${near.piece}`;
    else {
      const q = quad.map(([x, y]) => ({ x, y }));
      const px = quadPixels(image, q);
      if (!px.n) cell.dropped = 'no pixels';
      else {
        const st = statOf(px, 'median');
        if (st.clipFrac > PAPER_CLIP_MAX) cell.dropped = 'clipped';
        else
          cell.reading = {
            id: `paper:${i}`,
            lin: st.lin,
            n: st.n,
            clipFrac: st.clipFrac,
            crushFrac: st.crushFrac,
            spread: st.spread,
          };
      }
    }
    cells.push(cell);
  }
  return cells;
}

it('measure', async () => {
  type Entry = {
    key: string;
    file: string;
    view: 'F' | 'T';
    piece: number;
    clicks: [number, number][];
    /** click noise per point, px (clicks.ts clickSigma) */
    sigmas?: number[];
    paper?: [number, number][];
    exclusions?: { id: string; reason: string; text?: string }[];
    /** click scheme and the plate points the clicks belong to (clicks JSON); absent: clickTargets (scheme v1) */
    scheme?: string;
    worlds?: [number, number, number][];
  };
  // an entry is the old click record, or {clicksFile, file?}: a clicks JSON exported by the app's v3 photo marker
  // (lib/calibration/v3/clicks.ts: points, exclusions); `file` overrides the image path (the JSON holds the name)
  const entries = (
    JSON.parse(readFileSync(process.env.CLICKS!, 'utf8')) as (
      Entry | { clicksFile: string; file?: string; key?: string }
    )[]
  ).map((e): Entry => {
    if (!('clicksFile' in e)) return e;
    const f = parseClicksFile(readFileSync(e.clicksFile, 'utf8'));
    return { ...toMeasureEntry(f, e.file), key: e.key ?? f.slot } as Entry;
  });
  const out = process.env.OUT ?? 'scratch_tmp';
  mkdirSync(out, { recursive: true });
  const cache = new Map<string, Awaited<ReturnType<typeof readDngFile>>>();
  for (const e of entries) {
    let dec = cache.get(e.file);
    if (!dec) {
      cache.clear();
      dec = await readDngFile(
        new Blob([
          new Uint8Array(
            readFileSync(
              e.file.startsWith('/')
                ? e.file
                : join(process.env.ROOT ?? '..', e.file),
            ),
          ),
        ]),
        2400,
      );
      cache.set(e.file, dec);
    }
    const image = dec.image;
    const targets = e.worlds ?? clickTargets(plan, e.view, e.piece);
    const photo: V3Photo = {
      id: e.view,
      piece: e.piece,
      image,
      raw: true,
      clicks: e.clicks.map((c, i) => ({
        px: { x: c[0], y: c[1] },
        world: targets[i],
        sigma: e.sigmas?.[i],
      })),
    };
    // measureV3's body (v3/measure.ts), with the principal point either the image centre (the app's default) or the
    // centre of the active sensor area (CAMERA=active: the decoder keeps the masked sensor border, 1512x2016 of 1512x2112)
    const principal =
      process.env.CAMERA === 'active'
        ? {
            x: e.view === 'T' ? image.width / 2 : 1008,
            y: e.view === 'T' ? 1008 : image.height / 2,
          }
        : { x: image.width / 2, y: image.height / 2 };
    const camera = fitCamera(photo.clicks, { principal });
    const feats = layoutBoxes(plan, photo.id, camera, photo.piece);
    const rd = feats.map((f) => {
      const s = statOf(
        quadPixels(image, projectQuad(camera, f.corners3d)),
        f.stat,
        true,
      );
      return {
        id: f.id,
        lin: s.lin,
        n: s.n,
        clipFrac: s.clipFrac,
        crushFrac: s.crushFrac,
        spread: s.spread,
      };
    });
    const m = {
      piece: photo.piece,
      camera,
      readings: rd,
      features: feats,
      issues: qualityV3(plan, photo, camera, feats, rd),
      raw: true as const,
    };
    const gate: { id: string; reason: string }[] = [];
    const readings = m.readings.map((r, i) => {
      const f = feats[i];
      const win = projectQuad(m.camera, f.corners3d);
      const part = projectQuad(m.camera, partOf(f));
      const px = quadPixels(image, win);
      let minIn = Infinity;
      // pixel centres of the window: re-enumerate the pixels' centres inside the window quad
      const xs = win.map((p) => p.x),
        ys = win.map((p) => p.y);
      for (
        let y = Math.floor(Math.min(...ys));
        y <= Math.ceil(Math.max(...ys));
        y++
      )
        for (
          let x = Math.floor(Math.min(...xs));
          x <= Math.ceil(Math.max(...xs));
          x++
        )
          if (inset(win, x + 0.5, y + 0.5) >= 0)
            minIn = Math.min(minIn, inset(part, x + 0.5, y + 0.5));
      const ex = e.exclusions?.find((x) => x.id === r.id);
      const why = ex
        ? `excluded: ${ex.reason}${ex.text ? ` (${ex.text})` : ''}`
        : px.n < 30
          ? `${px.n} px`
          : minIn < 2
            ? `pixel ${minIn.toFixed(1)} px inside its part`
            : '';
      if (why) gate.push({ id: r.id, reason: why });
      return why
        ? { ...r, n: 0, nRaw: r.n, gate: why }
        : {
            ...r,
            minInsetPx: Number.isFinite(minIn) ? +minIn.toFixed(1) : null,
          };
    });
    let ruleCells: RuleCell[] | undefined;
    if (process.env.PAPER_RULE) {
      // pieces of the same file, each with its own camera (the same principal-point choice)
      const sibs = entries
        .filter((o) => o.file === e.file)
        .map((o) => ({
          piece: o.piece,
          camera:
            o === e
              ? camera
              : fitCamera(
                  o.clicks.map((c, i) => ({
                    px: { x: c[0], y: c[1] },
                    world: clickTargets(plan, o.view, o.piece)[i],
                  })),
                  { principal },
                ),
        }));
      ruleCells = ruleStrip(image, e.piece, m.camera, sibs);
    }
    const paper = ruleCells
      ? ruleCells
          .filter((c) => c.reading)
          .map((c) => ({ x: c.x, reading: c.reading! }))
      : e.paper
        ? readPaperStrip(
            image,
            { quad: e.paper.map(([x, y]) => ({ x, y })) as never },
            m.camera,
          )
        : undefined;
    const proj = (q: V3[]) =>
      projectQuad(m.camera, q).map((p) => [+p.x.toFixed(1), +p.y.toFixed(1)]);
    writeFileSync(
      join(out, e.key + '.json'),
      JSON.stringify({
        key: e.key,
        file: e.file,
        view: e.view,
        piece: e.piece,
        clicks: e.clicks,
        rmsPx: (m.camera as { rmsPx: number }).rmsPx,
        camera: m.camera,
        readings,
        gate,
        exclusions: e.exclusions ?? [],
        issues: m.issues,
        paper,
        paperRule: ruleCells,
        features: feats,
        overlay: feats.map((f) => ({
          id: f.id,
          win: proj(f.corners3d),
          part: proj(partOf(f)),
        })),
        clickReproj: targets.map((t) => {
          const p = project(m.camera, t);
          return [+p.x.toFixed(1), +p.y.toFixed(1)];
        }),
        size: [image.width, image.height],
      }),
    );
    console.log(
      'MEASURED',
      e.key,
      'rmsPx',
      (m.camera as { rmsPx: number }).rmsPx.toFixed(2),
      'gate',
      gate.length,
      'issues',
      m.issues.length,
    );
  }
}, 21_600_000);

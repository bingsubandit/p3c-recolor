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
import { pinPlace } from '../src/lib/calibration/v3/pins';
import {
  checkRegistration,
  partOf,
} from '../src/lib/calibration/v3/registration';
import { windowGuards } from '../src/lib/calibration/v3/windowGuards';
import { statOf } from '../src/lib/calibration/v3/sample';
import {
  PAPER_CLIP_MAX,
  readPaperStrip,
  type PaperCell,
} from '../src/lib/calibration/v3/paper';
import { quadPixels } from '../src/lib/calibration/v3/sample';
import { wedgeY0 } from '../src/lib/calibration/v3/wedge';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';
import type { V3, V3Photo } from '../src/lib/calibration/v3/types';

const plan = cmykwPlan();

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
    /** held-out check corners (clicks JSON): px, plate points and click sigmas */
    checks?: [number, number][];
    checkWorlds?: [number, number, number][];
    checkSigmas?: number[];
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
    // registration acceptance (Amendment 5): G1 to G3 first; a photo that fails them is not measured at all
    const registration = checkRegistration(plan, {
      view: e.view,
      piece: e.piece,
      clicks: photo.clicks,
      checks: (e.checks ?? []).map((c, i) => ({
        px: { x: c[0], y: c[1] },
        world: e.checkWorlds![i],
        sigma: e.checkSigmas?.[i],
      })),
      camera,
    });
    if (!registration.accepted) {
      const { windows, ...g3 } = registration.g3;
      writeFileSync(
        join(out, e.key + '.json'),
        JSON.stringify({
          key: e.key,
          file: e.file,
          view: e.view,
          piece: e.piece,
          refused: true,
          reasons: registration.reasons,
          g1: registration.g1,
          g2: registration.g2,
          g3: { ...g3, failed: windows.filter((w) => !w.pass) },
        }),
      );
      console.log('REFUSED', e.key, registration.reasons.join('; '));
      continue;
    }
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
      const px = quadPixels(image, win);
      const ex = e.exclusions?.find((x) => x.id === r.id);
      // G4 and G5 of Amendment 5 (windows that straddle an edge or are clipped are unreadable); the old
      // "2 px inside its part" gate is now G3 of the registration, with the corner uncertainty
      const wpx = quadPixels(image, win, true);
      const wg = windowGuards(wpx, win, feats.length);
      const why = ex
        ? `excluded: ${ex.reason}${ex.text ? ` (${ex.text})` : ''}`
        : px.n < 30
          ? `${px.n} px`
          : !wg.g4.pass
            ? `straddles an edge (G4: t ${wg.g4.t.toFixed(1)} > ${wg.g4.z.toFixed(1)})`
            : !wg.g5.pass
              ? `clipped (G5: ${(100 * wg.g5.clipFrac).toFixed(0)} % > ${(100 * wg.g5.limit).toFixed(0)} %)`
              : '';
      if (why) gate.push({ id: r.id, reason: why });
      return why ? { ...r, n: 0, nRaw: r.n, gate: why } : { ...r };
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
          part: proj(partOf(plan, f)),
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

// Second validation of AMENDMENT4 (READOUT-FREEZE.md): the stage 3B tops photos marked with 8 clicked corners.
// The first one (commit f95693c5, run 51411815811) failed rule 4: the amended window ended under 0.0001 px short of G3.
// Cases and rules are unchanged, the seeds are new, and a photo now counts as accepted only when G3 also holds on every
// window. A second failure ends the idea: marking stays as registered, with no third attempt.
// Synthetic cameras and a synthetic print only; no photo or click file is read and no colour is involved. The production
// code (topsResection.resect, topsReadout.checkResection) sees only the simulated clicks.
//
// Seeds, cases and pass rule are fixed in this file BEFORE its first run. PASS only if all of:
//  1. in every case, the one-sided upper 95 % Clopper-Pearson bound on the share of accepted photos with a window corner
//     outside its true face is at most GUARD_ALPHA = 0.05 (a case with no accepted photo has no such photo and meets it);
//  2. no unit-window corner is outside its true face in any accepted photo of any case;
//  3. upside-down overhead photos meet rule 1 as a case of their own;
//  4. rehearsal worlds A and B with 8-corner files give the planted decisions with every window read
//     (s3b_tops_rehearsal.sim.ts, seeds 935_011 and 935_012; run separately).
// Rejection rates are reported and are not part of the rule.
//
//   cd app && CASE=0 npx vitest run -c sims/vitest.sims.config.ts sims/s3b_tops_resection.sim.ts     (one case)
//   sim.yml: variants ["CASE=0", ... "CASE=8"]
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { cardHomography, project } from '../src/lib/calibration/cardMeasure';
import { GUARD_ALPHA, insetPx } from '../src/lib/calibration/guards';
import type { Pt } from '../src/lib/calibration/measure';
import type { V3 } from '../src/lib/calibration/tops/topsGeometry';
import {
  checkResection,
  windowQuad,
  type ViewId,
} from '../src/lib/calibration/tops/topsReadout';
import {
  resect,
  resectionPoints,
} from '../src/lib/calibration/tops/topsResection';
import {
  lookAt,
  projectCam,
  rng,
  type Cam,
} from '../src/lib/calibration/tops/topsSynth';
import {
  TOPS_GEOMETRY as geom,
  topsElements,
  topsViewCamera,
} from '../src/lib/devTops';

const W = 2016,
  H = 1512; // the decode grid
const FOCAL = 1640; // px
const TRIALS = 200; // x 2 pieces x 3 photos = 1200 per case
const SEED = 934_000; // first validation: 932_000 (spent)

interface Case {
  name: string;
  click: number; // px per axis
  print: number; // mm per axis, per element and per corner
  k1: number; // radial distortion, radius in half diagonals
  fill: number; // share of the image width the piece covers
  wrong?: boolean; // one clicked corner 1 mm off
  turned?: boolean; // overhead photo upside down
}
const base = { click: 1.5, print: 0.058, k1: 0, fill: 0.75 };
const CASES: Case[] = [
  { ...base, name: 'click 1.5, print 0.058' },
  { ...base, name: 'click 3, print 0.058', click: 3 },
  { ...base, name: 'click 1.5, print 0.15', print: 0.15 },
  { ...base, name: 'click 1.5, distortion 2 %', k1: -0.02 },
  { ...base, name: 'click 3, distortion 2 %', click: 3, k1: -0.02 },
  { ...base, name: 'click 1.5, piece fills 50 %', fill: 0.5 },
  { ...base, name: 'one corner 1 mm wrong, click 1.5', wrong: true },
  { ...base, name: 'one corner 1 mm wrong, click 3', wrong: true, click: 3 },
  { ...base, name: 'upside-down overhead, click 1.5', turned: true },
];

const VIEWS: ViewId[] = ['overhead', 'frontal', 'perp45'];

/** A camera of the view with a varied pose (direction about 10 degrees, aim 4 mm, roll 5 degrees) and focal length (3 %). */
function camera(
  piece: number,
  view: ViewId,
  fill: number,
  rnd: () => number,
): Cam {
  const nominal = topsViewCamera(geom, piece, view, W, H);
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (const e of topsElements(geom, piece))
    for (const f of Object.values(e.faces))
      for (const c of f.corners)
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], c[k]);
          hi[k] = Math.max(hi[k], c[k]);
        }
  const j = () => (rnd() - 0.5) * 2;
  const f = FOCAL * (1 + 0.03 * j());
  const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2) as V3;
  const dir = [0, 1, 2].map((k) => nominal.pos[k] - c[k]);
  const dn = Math.hypot(...dir);
  const dist = (f * (hi[0] - lo[0])) / (fill * W);
  const pos = [0, 1, 2].map(
    (k) => c[k] + dist * (dir[k] / dn + 0.17 * j()),
  ) as V3;
  const aim = c.map((v) => v + 4 * j()) as V3;
  const up: V3 = view === 'overhead' ? [0.09 * j(), 1, 0] : [0.09 * j(), 0, 1];
  return lookAt(pos, aim, up, f, W, H);
}

function distorted(cam: Cam, k1: number, X: V3): Pt {
  const p = projectCam(cam, X);
  const half = Math.hypot(W, H) / 2;
  const u = (p.x - cam.cx) / half,
    v = (p.y - cam.cy) / half;
  const g = 1 + k1 * (u * u + v * v);
  return { x: cam.cx + half * u * g, y: cam.cy + half * v * g };
}

/** The corner seen at the target's place when the photo is upside down: mirrored along x and along the side profile. */
function turnedCorner(piece: number, X: V3): V3 {
  const els = topsElements(geom, piece);
  const x0 = els[0].faces.wall.corners[0][0],
    x1 = els[els.length - 1].faces.wall.corners[1][0];
  const front = els[0].faces.wall.corners[0][1];
  const top = els[0].faces.top.corners,
    back = els[0].faces.slope45.corners[2];
  const profile = [
    [0, els[0].faces.wall.corners[2][2]],
    [top[0][1] - front, top[0][2]],
    [top[3][1] - front, top[3][2]],
    [back[1] - front, back[2]],
  ];
  const i = profile.findIndex((l) => Math.abs(l[0] - (X[1] - front)) < 1e-3);
  if (i < 0) throw new Error('corner not on the side profile');
  const [dy, z] = profile[3 - i];
  return [x0 + x1 - X[0], front + dy, z];
}

interface Count {
  photos: number;
  rejected: number;
  g3Failures: number; // amended windows that miss G3 (their photo is rejected)
  escaped: number; // accepted photos with a window corner outside its true face
  unitEscapes: number; // unit windows outside, in accepted photos
  errPx: number[];
  errMm: number[];
  kWidth: number[];
}

function run(o: Case, seed: number, trials: number): Count {
  const rnd = rng(seed);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
    Math.cos(2 * Math.PI * rnd());
  const out: Count = {
    photos: 0,
    rejected: 0,
    g3Failures: 0,
    escaped: 0,
    unitEscapes: 0,
    errPx: [],
    errMm: [],
    kWidth: [],
  };
  const kPins = new Set(
    geom.pins.filter((p) => p.material === 'K').map((p) => p.id),
  );
  const unitIds = new Set(geom.units.map((u) => u.id));
  for (let t = 0; t < trials; t++)
    for (const piece of [1, 2])
      for (const shot of [0, 1, 2]) {
        const view = o.turned ? 'overhead' : VIEWS[shot];
        const cam = camera(piece, view, o.fill, rnd);
        // print error: one shift per element and one per corner
        const shift = new Map<string, V3>();
        const noise = (key: string): V3 => {
          let s = shift.get(key);
          if (!s)
            shift.set(
              key,
              (s = [o.print * gauss(), o.print * gauss(), o.print * gauss()]),
            );
          return s;
        };
        const seen = (el: string, X: V3): Pt => {
          const a = noise(el),
            b = noise(el + X.map((v) => v.toFixed(3)).join());
          const q = distorted(cam, o.k1, [
            X[0] + a[0] + b[0],
            X[1] + a[1] + b[1],
            X[2] + a[2] + b[2],
          ]);
          // an upside-down photo: the whole image rotated by 180 degrees
          return o.turned ? { x: W - q.x, y: H - q.y } : q;
        };
        const points = resectionPoints(geom, `P${piece}_${view}`);
        const wrong = o.wrong ? Math.floor(rnd() * points.length) : -1;
        const obs = points.map((p, i) => {
          let X = p.world;
          if (i === wrong) {
            const el = topsElements(geom, piece).find(
              (e) => e.id === p.element,
            )!;
            const mid =
              (el.faces.wall.corners[0][0] + el.faces.wall.corners[1][0]) / 2;
            X = [X[0] + (X[0] > mid ? 1 : -1), X[1], X[2]];
          }
          if (o.turned) X = turnedCorner(piece, X);
          const q = seen(p.element, X);
          // as the clicks file holds them
          return {
            world: p.world,
            px: {
              x: +(q.x + o.click * gauss()).toFixed(3),
              y: +(q.y + o.click * gauss()).toFixed(3),
            },
          };
        });
        out.photos++;
        let check: ReturnType<typeof checkResection>;
        try {
          check = checkResection(
            geom,
            view,
            resect(piece, obs, { width: W, height: H }),
          );
        } catch {
          out.rejected++;
          continue;
        }
        // the whole acceptance path: every window keeps area and meets G3
        out.g3Failures += check.windows.filter(
          (x) => x.amended && !x.g3,
        ).length;
        if (!check.pass) {
          out.rejected++;
          continue;
        }
        const els = new Map(topsElements(geom, piece).map((e) => [e.id, e]));
        let escaped = false;
        for (const { window: w, amended, fit } of check.windows) {
          const face = els.get(w.element)!.faces[w.face];
          const truth = face.corners.map((c) => seen(w.element, c));
          const Ht = cardHomography(face.uLen, face.vLen, truth as never)!;
          const r = amended!;
          const quad = windowQuad(fit!, r);
          const uv = [
            [r.u0, r.v0],
            [r.u1, r.v0],
            [r.u1, r.v1],
            [r.u0, r.v1],
          ];
          const pxPerMm =
            Math.hypot(truth[1].x - truth[0].x, truth[1].y - truth[0].y) /
            face.uLen;
          const err = Math.max(
            ...quad.map((c, k) => {
              const h = project(Ht, uv[k][0], uv[k][1]);
              return Math.hypot(h.x - c.x, h.y - c.y);
            }),
          );
          out.errPx.push(err);
          out.errMm.push(err / pxPerMm);
          if (kPins.has(w.element)) out.kWidth.push(r.u1 - r.u0);
          if (quad.some((c) => insetPx(truth as never, c) < 0)) {
            escaped = true;
            if (unitIds.has(w.element)) out.unitEscapes++;
          }
        }
        if (escaped) out.escaped++;
      }
  expect(out.photos).toBe(trials * 6);
  return out;
}

/** One-sided upper Clopper-Pearson bound at level 1 - alpha for k of n. */
function upperBound(k: number, n: number, alpha: number): number {
  if (k >= n) return 1;
  const cdf = (p: number) => {
    let term = n * Math.log1p(-p),
      sum = Math.exp(term);
    for (let i = 1; i <= k; i++) {
      term += Math.log(((n - i + 1) / i) * (p / (1 - p)));
      sum += Math.exp(term);
    }
    return sum;
  };
  let lo = 0,
    hi = 1;
  for (let it = 0; it < 60; it++) {
    const mid = (lo + hi) / 2;
    if (cdf(mid) > alpha) lo = mid;
    else hi = mid;
  }
  return hi;
}

const q = (a: number[], p: number) => {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN;
};

it('resection validation', () => {
  const only = process.env.CASE;
  // DEBUG runs the whole path on other seeds; it is not the validation
  const debug = !!process.env.DEBUG;
  for (const [i, c] of CASES.entries()) {
    if (only !== undefined && Number(only) !== i) continue;
    const n = run(c, debug ? 7000 + i : SEED + i, TRIALS);
    const accepted = n.photos - n.rejected;
    const bound = accepted
      ? upperBound(n.escaped, accepted, GUARD_ALPHA)
      : null;
    const rule1 = bound === null || bound <= GUARD_ALPHA;
    const rule2 = n.unitEscapes === 0;
    const res = {
      case: i,
      name: c.name,
      seed: debug ? 'debug' : SEED + i,
      photos: n.photos,
      rejected: n.rejected,
      g3Failures: n.g3Failures,
      rejectedShare: n.rejected / n.photos,
      accepted,
      acceptedWithEscape: n.escaped,
      upper95: bound,
      unitWindowEscapes: n.unitEscapes,
      windowErrorPx: { median: q(n.errPx, 0.5), p99: q(n.errPx, 0.99) },
      windowErrorMm: { p99: q(n.errMm, 0.99), max: q(n.errMm, 1) },
      kWindowWidthMm: { median: q(n.kWidth, 0.5) },
      rule1,
      rule2,
    };
    console.log(
      `CASE ${i} [${c.name}] photos ${res.photos}, rejected ${res.rejected} (${(100 * res.rejectedShare).toFixed(1)} %), G3 failures ${res.g3Failures}, accepted with escape ${res.acceptedWithEscape} of ${accepted}, upper95 ${bound === null ? 'n/a (none accepted)' : bound.toFixed(4)}, unit escapes ${res.unitWindowEscapes}, err px med ${res.windowErrorPx.median.toFixed(2)} p99 ${res.windowErrorPx.p99.toFixed(2)}, mm p99 ${res.windowErrorMm.p99.toFixed(3)} max ${res.windowErrorMm.max.toFixed(3)}, K width mm med ${res.kWindowWidthMm.median.toFixed(2)}, rule1 ${rule1 ? 'PASS' : 'FAIL'}, rule2 ${rule2 ? 'PASS' : 'FAIL'}`,
    );
    if (process.env.SIM_OUT)
      writeFileSync(
        join(process.env.SIM_OUT, `case${i}.json`),
        `${JSON.stringify(res, null, 2)}\n`,
      );
  }
}, 21_000_000);

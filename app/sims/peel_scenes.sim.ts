// The composition of the peeled view (lib/peelCompose.ts) on 3D Monte Carlo scenes that played no part in choosing
// the rule. Scenes and limit: project/research/transparent-preview-2026-12.md, "Test of the composition", fixed and
// pushed before the first run. SMOKE=1 runs one scene of the research (not one of these) to check the script.
import { writeFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { genericShared } from '../src/lib/genericOptics';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import {
  computeSlabTable,
  type SlabOptics,
} from '../src/lib/lightmodel/v2/slabTable';
import { transparentOptics } from '../src/lib/lightmodel/v2/transparent';
import {
  composeRay,
  type PeelLayer,
  type PeelRow,
} from '../src/lib/peelCompose';
import { previewOptics } from '../src/lib/previewOptics';

const NN = 1.459;
const RW = 0.85;
const RK = 0.022;
const WALL = 1.2;
const INFILL = 0.05;
const PHOTONS = 120_000;
/** the limit, fixed before the run */
const LIMIT_MEAN = 5;
const LIMIT_SCENE = 12;

type Vec = [number, number, number];
const tint = (hex: string, mm: number) =>
  transparentOptics({ kind: 'tinted', attenuationMm: mm }, hex);
const O: Record<string, { mut: ArrayLike<number>; alb: ArrayLike<number> }> = {
  teal: tint('#00857A', 4),
  orange: tint('#FF6A13', 8),
  purple: tint('#6B3FA0', 6),
  green: tint('#3A9A3A', 3),
  red: tint('#C8102E', 7),
  clear: transparentOptics({ kind: 'clear' }),
  magenta: tint('#EC008C', 5),
};

/** an axis-parallel box part: `lo` corner, size, material, solid (100 % infill) or walled */
interface Part {
  lo: Vec;
  size: Vec;
  m: string;
  solid: boolean;
}
interface Scene {
  name: string;
  /** later parts replace earlier ones where they overlap */
  parts: Part[];
  floor: number;
  /** view direction and the points the three rays pass through */
  dir: Vec;
  through: Vec[];
}

const cube = (
  x: number,
  y: number,
  z: number,
  s: number,
  m: string,
  solid = false,
): Part => ({ lo: [x, y, z], size: [s, s, s], m, solid });
const box = (lo: Vec, size: Vec, m: string, solid: boolean): Part => ({
  lo,
  size,
  m,
  solid,
});
/** `from` azimuth and `down` elevation of the view, degrees */
const view = (from: number, down: number): Vec => {
  const a = (from * Math.PI) / 180;
  const e = (down * Math.PI) / 180;
  return [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), -Math.sin(e)];
};

const SCENES: Scene[] = [
  {
    name: 'small solid orange cube on white, 50 down',
    parts: [cube(-3, -3, 0, 6, 'orange', true)],
    floor: RW,
    dir: view(10, 50),
    through: [
      [0, 0, 3],
      [-1, 1.5, 4],
      [1, -1.5, 2],
    ],
  },
  {
    name: 'hollow teal cube 14 on white, 25 down',
    parts: [cube(-7, -7, 0, 14, 'teal')],
    floor: RW,
    dir: view(33, 25),
    through: [
      [0, 0, 7],
      [-2, 2, 10],
      [2, -3, 4],
    ],
  },
  {
    name: 'hollow purple cube 30 on black, 40 down',
    parts: [cube(-15, -15, 0, 30, 'purple')],
    floor: RK,
    dir: view(-20, 40),
    through: [
      [0, 0, 15],
      [-5, 6, 20],
      [4, -7, 9],
    ],
  },
  {
    name: 'thin solid green wall 2 mm on white, 20 down',
    parts: [box([-1, -12, 0], [2, 24, 24], 'green', true)],
    floor: RW,
    dir: view(35, 20),
    through: [
      [0, 0, 12],
      [0, 5, 18],
      [0, -6, 6],
    ],
  },
  {
    name: 'hollow orange cube before a solid purple cube, 15 down',
    parts: [cube(-18, -6, 0, 12, 'orange'), cube(6, -6, 0, 12, 'purple', true)],
    floor: RW,
    dir: view(2, 15),
    through: [
      [0, 0, 5],
      [0, 3, 6],
      [0, -3, 4],
    ],
  },
  {
    name: 'solid teal cube inside a hollow clear cube on white, 30 down',
    parts: [cube(-10, -10, 0, 20, 'clear'), cube(-4, -4, 6, 8, 'teal', true)],
    floor: RW,
    dir: view(25, 30),
    through: [
      [0, 0, 10],
      [1, 2, 12],
      [-1, -2, 8],
    ],
  },
  {
    name: 'hollow orange cube inside a hollow red cube on white, 45 down',
    parts: [cube(-12, -12, 0, 24, 'red'), cube(-6, -6, 6, 12, 'orange')],
    floor: RW,
    dir: view(-35, 45),
    through: [
      [0, 0, 12],
      [2, 2, 14],
      [-2, -3, 10],
    ],
  },
  {
    name: 'touching hollow teal and orange cubes, seen through both, 25 down',
    parts: [cube(-12, -6, 0, 12, 'teal'), cube(0, -6, 0, 12, 'orange')],
    floor: RW,
    dir: view(12, 25),
    through: [
      [0, 0, 6],
      [0, 2, 8],
      [0, -2, 4],
    ],
  },
  {
    name: 'three solid 1 mm sheets red, green, purple in a row, 10 down',
    parts: [
      box([-9, -10, 0], [1, 20, 20], 'red', true),
      box([-0.5, -10, 0], [1, 20, 20], 'green', true),
      box([8, -10, 0], [1, 20, 20], 'purple', true),
    ],
    floor: RW,
    dir: view(8, 10),
    through: [
      [0, 0, 8],
      [0, 4, 11],
      [0, -4, 6],
    ],
  },
  {
    name: 'hollow green cube 16, 40 mm over a black floor, 30 down',
    parts: [cube(-8, -8, 40, 16, 'green')],
    floor: RK,
    dir: view(40, 30),
    through: [
      [0, 0, 48],
      [2, 3, 52],
      [-3, -2, 44],
    ],
  },
  {
    name: 'narrow hollow magenta box 4 mm thick on white, 20 down',
    parts: [box([-2, -20, 0], [4, 40, 20], 'magenta', false)],
    floor: RW,
    dir: view(15, 20),
    through: [
      [0, 0, 10],
      [0, 8, 14],
      [0, -9, 6],
    ],
  },
  {
    name: 'overlapping hollow orange and solid teal boxes on white, 35 down',
    parts: [cube(-12, -8, 0, 16, 'orange'), cube(-2, -4, 0, 14, 'teal', true)],
    floor: RW,
    dir: view(70, 35),
    through: [
      [0, 0, 7],
      [2, 2, 9],
      [6, 0, 10],
    ],
  },
];

const SMOKE: Scene = {
  name: 'smoke: magenta solid 10 mm cube of the research',
  parts: [cube(-5, -5, 0, 10, 'magenta', true)],
  floor: RW,
  dir: view(11, 35),
  through: [[0.1, 0.2, 5]],
};

// ---- the reference: a 3D Monte Carlo backwards from the camera (even light, refraction at every surface)
type Box = { lo: Vec; hi: Vec; m: string; rho: number };
const boxes = (parts: Part[]): Box[] =>
  parts.flatMap((p) => {
    const hi = p.lo.map((v, i) => v + p.size[i]) as Vec;
    const whole: Box = { lo: p.lo, hi, m: p.m, rho: 1 };
    if (p.solid || p.size.some((s) => s <= 2 * WALL)) return [whole];
    return [
      whole,
      {
        lo: p.lo.map((v) => v + WALL) as Vec,
        hi: hi.map((v) => v - WALL) as Vec,
        m: p.m,
        rho: INFILL,
      },
    ];
  });
let seed = 1;
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  let z = seed;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
};
const at = (b: Box[], p: number[]) => {
  for (let i = b.length - 1; i >= 0; i--) {
    const q = b[i];
    if (p.every((v, k) => v > q.lo[k] && v < q.hi[k])) return q;
  }
  return null;
};
const solidAt = (b: Box | null) => !!b && b.rho === 1;

function mc(
  b: Box[],
  floor: number,
  cam: number[],
  dir: number[],
  ch: number,
): number {
  let sum = 0;
  for (let k = 0; k < PHOTONS; k++) {
    let p = [...cam];
    let d = [...dir];
    let w = 1;
    let cur = at(b, p);
    let first = true;
    for (let it = 0; it < 4000; it++) {
      let t = Infinity;
      let ax = -1;
      for (const q of b)
        for (let a = 0; a < 3; a++) {
          if (Math.abs(d[a]) < 1e-12) continue;
          for (const v of [q.lo[a], q.hi[a]]) {
            const tt = (v - p[a]) / d[a];
            if (tt <= 1e-7 || tt >= t) continue;
            let ok = true;
            for (let j = 0; j < 3; j++) {
              const u = p[j] + d[j] * tt;
              if (j !== a && (u < q.lo[j] - 1e-9 || u > q.hi[j] + 1e-9))
                ok = false;
            }
            if (ok) {
              t = tt;
              ax = a;
            }
          }
        }
      const tf = d[2] < 0 ? -p[2] / d[2] : Infinity;
      const o = cur ? O[cur.m] : null;
      const mu = o ? o.mut[ch] * cur!.rho : 0;
      const tc = mu > 0 ? -Math.log(1 - rnd()) / mu : Infinity;
      const tm = Math.min(t, tf, tc);
      if (tm === Infinity) {
        sum += w;
        break;
      }
      p = p.map((x, i) => x + d[i] * tm);
      if (tm === tc) {
        w *= o!.alb[ch];
        const z = 2 * rnd() - 1;
        const f = 2 * Math.PI * rnd();
        const r = Math.sqrt(1 - z * z);
        d = [r * Math.cos(f), r * Math.sin(f), z];
      } else if (tm === tf) {
        w *= floor;
        const u = rnd();
        const f = 2 * Math.PI * rnd();
        const r = Math.sqrt(u);
        d = [r * Math.cos(f), r * Math.sin(f), Math.sqrt(1 - u)];
        p[2] = 1e-6;
        cur = at(b, p);
      } else {
        const q = [...p];
        q[ax] += Math.sign(d[ax]) * 1e-5;
        const nx = at(b, q);
        const s1 = solidAt(cur);
        const s2 = solidAt(nx);
        // touching solids: no air between them, no reflection
        if (s1 === s2) cur = nx;
        else {
          const n1 = s1 ? NN : 1;
          const n2 = s2 ? NN : 1;
          const ci = Math.abs(d[ax]);
          const st2 = (n1 / n2) ** 2 * (1 - ci * ci);
          let R = 1;
          let ct = 0;
          if (st2 < 1) {
            ct = Math.sqrt(1 - st2);
            const rs = (n1 * ci - n2 * ct) / (n1 * ci + n2 * ct);
            const rp = (n1 * ct - n2 * ci) / (n1 * ct + n2 * ci);
            R = (rs * rs + rp * rp) / 2;
          }
          if (rnd() < R) {
            // gloss off the outside of the first surface: not counted, as in the walls' tables and the opaque view
            if (!cur && first) break;
            d[ax] = -d[ax];
          } else {
            d = d.map((v, i) => (i === ax ? Math.sign(v) * ct : (v * n1) / n2));
            cur = nx;
            first = false;
          }
        }
      }
      if (w < 0.02) {
        if (rnd() < 0.5) break;
        w *= 2;
      }
    }
  }
  return sum / PHOTONS;
}

// ---- the view's composition
const rows = new Map<string, PeelRow>();
function row(m: string): PeelRow {
  let r = rows.get(m);
  if (!r) {
    const o: SlabOptics = {
      mut: Array.from(O[m].mut) as RGB,
      alb: Array.from(O[m].alb) as RGB,
      n: NN,
      ri: genericShared().ri,
    };
    r = {
      table: computeSlabTable(o),
      mua: o.mut.map((v, c) => v * (1 - o.alb[c])) as RGB,
      n: NN,
    };
    rows.set(m, r);
  }
  return r;
}

/** Entry and exit of a ray through a box. */
function slabs(p: Part, cam: number[], d: number[]) {
  let t0 = -Infinity;
  let t1 = Infinity;
  let a0 = 0;
  let a1 = 0;
  for (let a = 0; a < 3; a++) {
    const x = (p.lo[a] - cam[a]) / d[a];
    const y = (p.lo[a] + p.size[a] - cam[a]) / d[a];
    if (Math.min(x, y) > t0) [t0, a0] = [Math.min(x, y), a];
    if (Math.max(x, y) < t1) [t1, a1] = [Math.max(x, y), a];
  }
  return t1 > t0 ? { t0, t1, a0, a1 } : null;
}

function view3d(s: Scene, cam: number[], d: number[], B: number): RGB {
  const layers: PeelLayer[] = [];
  s.parts.forEach((p, i) => {
    const h = slabs(p, cam, d);
    if (!h) return;
    const r = row(p.m);
    const l = (dist: number, front: boolean, a: number): PeelLayer => ({
      dist,
      part: i,
      front,
      cos: Math.abs(d[a]),
      row: r,
    });
    layers.push(l(h.t0, true, h.a0), l(h.t1, false, h.a1));
  });
  layers.sort(
    (a, b) => a.dist - b.dist || a.part * 2 + +a.front - b.part * 2 - +b.front,
  );
  const got = composeRay(
    layers.slice(0, 8),
    s.parts.map((p) => ({ solid: p.solid, closed: true })),
    { wall: WALL, infill: INFILL },
  );
  return got.color.map((v, c) => v + got.through[c] * B) as RGB;
}

/** For comparison: absorption and the two surfaces only; and today's three.js parameters (front face). */
function baselines(s: Scene, cam: number[], d: number[], B: number) {
  const hits = s.parts
    .map((p) => ({ p, h: slabs(p, cam, d) }))
    .filter((x) => x.h)
    .sort((a, b) => a.h!.t0 - b.h!.t0);
  const F0 = ((NN - 1) / (NN + 1)) ** 2;
  const plain = [0, 1, 2].map((c) =>
    hits.reduce((v, { p, h }) => {
      const o = O[p.m];
      const chord = h!.t1 - h!.t0;
      const walls = p.solid ? chord : Math.min(2 * WALL, chord);
      const mm = walls + (chord - walls) * INFILL;
      const faces = p.solid ? 2 : 4;
      return v * Math.exp(-o.mut[c] * (1 - o.alb[c]) * mm) * (1 - F0) ** faces;
    }, B),
  ) as RGB;
  let today: RGB = [B, B, B];
  if (hits.length) {
    const m = hits[0].p.m;
    const o = {
      mut: Array.from(O[m].mut) as RGB,
      alb: Array.from(O[m].alb) as RGB,
    };
    const T = previewOptics(
      { slots: [1], ratios: [1] },
      { filaments: [o] },
      WALL,
    ).transmittance;
    const tm = (T[0] + T[1] + T[2]) / 3;
    const body = [0, 1, 2].map(
      (c) =>
        adValue({
          geometry: {
            mode: 'face',
            theta: 90,
            psi: 0,
            depth: WALL,
            layer: 0.2,
            backing: { kind: 'mirror', r: genericShared().ri },
          },
          stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
          materials: {
            mut: Float64Array.of(o.mut[c]),
            alb: Float64Array.of(o.alb[c]),
            g: Float64Array.of(0),
          },
          ri: genericShared().ri,
          photons: 1,
          seed: 1,
        }).value,
    );
    today = [0, 1, 2].map((c) => tm * T[c] * B + (1 - tm) * body[c]) as RGB;
  }
  return { plain, today };
}

const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);

it('composition against the Monte Carlo', () => {
  const smoke = !!process.env.SMOKE;
  const scenes = smoke ? [SMOKE] : SCENES;
  const out: unknown[] = [];
  const all: Record<string, number[]> = { view: [], plain: [], today: [] };
  const perScene: number[] = [];
  for (const [i, s] of scenes.entries()) {
    const b = boxes(s.parts);
    const des: number[] = [];
    for (const [j, p] of s.through.entries()) {
      const cam = p.map((x, k) => x - s.dir[k] * 120);
      // no axis-parallel ray components
      const d = s.dir;
      const down = d[2] < 0 ? -cam[2] / d[2] : Infinity;
      const B = Number.isFinite(down) ? s.floor : 1;
      const ref = [0, 1, 2].map((c) => {
        seed = 1000 * i + 10 * j + c + 7;
        return mc(b, s.floor, cam, d, c);
      }) as RGB;
      const base = baselines(s, cam, d, B);
      const got = { view: view3d(s, cam, d, B), ...base };
      const de = Object.fromEntries(
        Object.entries(got).map(([k, v]) => [k, deltaE00(lab(ref), lab(v))]),
      );
      for (const k of Object.keys(all)) all[k].push(de[k]);
      des.push(de.view);
      out.push({ scene: s.name, ray: j, ref, ...got, de });
      console.log(
        `${s.name} ray ${j}: dE00 view ${de.view.toFixed(1)} plain ${de.plain.toFixed(1)} today ${de.today.toFixed(1)}`,
      );
    }
    const m = des.reduce((a, v) => a + v, 0) / des.length;
    perScene.push(m);
    console.log(`scene mean ${m.toFixed(2)}: ${s.name}`);
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const summary = {
    mean: mean(all.view),
    worstScene: Math.max(...perScene),
    plain: mean(all.plain),
    today: mean(all.today),
  };
  console.log(JSON.stringify(summary));
  const dir = process.env.SIM_OUT;
  if (dir)
    writeFileSync(
      `${dir}/peel_scenes.json`,
      JSON.stringify({ summary, perScene, rays: out }, null, 1),
    );
  if (smoke) return;
  expect(summary.mean).toBeLessThanOrEqual(LIMIT_MEAN);
  expect(summary.worstScene).toBeLessThanOrEqual(LIMIT_SCENE);
  expect(summary.mean).toBeLessThan(Math.min(summary.plain, summary.today));
}, 3_600_000);

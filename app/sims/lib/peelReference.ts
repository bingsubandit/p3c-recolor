// Reference scenes and 3D Monte Carlo of the see-through 3D view (project/research/transparent-preview-2026-12.md):
// backwards from the camera, even light from everywhere, refraction at every surface. Taken from peel_scenes.sim.ts,
// with switches; that script stays as it was run.
import { transparentOptics } from '../../src/lib/lightmodel/v2/transparent';

export const NN = 1.459;
export const RW = 0.85;
export const RK = 0.022;
export const WALL = 1.2;
export const INFILL = 0.05;

export type Vec = [number, number, number];
export const tint = (hex: string, mm: number) =>
  transparentOptics({ kind: 'tinted', attenuationMm: mm }, hex);
export const O: Record<
  string,
  { mut: ArrayLike<number>; alb: ArrayLike<number> }
> = {
  teal: tint('#00857A', 4),
  orange: tint('#FF6A13', 8),
  purple: tint('#6B3FA0', 6),
  green: tint('#3A9A3A', 3),
  red: tint('#C8102E', 7),
  clear: transparentOptics({ kind: 'clear' }),
  magenta: tint('#EC008C', 5),
};

/** an axis-parallel box part: `lo` corner, size, material, solid (100 % infill) or walled */
export interface Part {
  lo: Vec;
  size: Vec;
  m: string;
  solid: boolean;
}
export interface Scene {
  name: string;
  /** later parts replace earlier ones where they overlap */
  parts: Part[];
  floor: number;
  /** view direction and the points the three rays pass through */
  dir: Vec;
  through: Vec[];
}

export const cube = (
  x: number,
  y: number,
  z: number,
  s: number,
  m: string,
  solid = false,
): Part => ({ lo: [x, y, z], size: [s, s, s], m, solid });
export const box = (lo: Vec, size: Vec, m: string, solid: boolean): Part => ({
  lo,
  size,
  m,
  solid,
});
/** `from` azimuth and `down` elevation of the view, degrees */
export const view = (from: number, down: number): Vec => {
  const a = (from * Math.PI) / 180;
  const e = (down * Math.PI) / 180;
  return [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), -Math.sin(e)];
};

export const SEEN_12: Scene[] = [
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

export const SMOKE: Scene = {
  name: 'smoke: magenta solid 10 mm cube of the research',
  parts: [cube(-5, -5, 0, 10, 'magenta', true)],
  floor: RW,
  dir: view(11, 35),
  through: [[0.1, 0.2, 5]],
};

// ---- the reference: a 3D Monte Carlo backwards from the camera (even light, refraction at every surface)
type Box = { lo: Vec; hi: Vec; m: string; rho: number };
export const boxes = (parts: Part[]): Box[] =>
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
export const reseed = (s: number) => {
  seed = s;
};
/** Switches of the reference, for finding what a rule leaves out. */
export interface McOptions {
  photons: number;
  /** air between the floor and a part standing on it, mm; 0 (the first runs) glues the two */
  gap: number;
  /** index of the plastic */
  n?: number;
  /** scale of the scattering coefficient */
  scatter?: number;
  /** share of the infill medium kept */
  infill?: number;
  /** drop every reflection off the outside of a part on the unscattered way from the camera, not only the first */
  noGloss?: boolean;
}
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

export function mc(
  b: Box[],
  floor: number,
  cam: number[],
  dir: number[],
  ch: number,
  opt: McOptions,
): number {
  const NI = opt.n ?? NN;
  const PHOTONS = opt.photons;
  let sum = 0;
  for (let k = 0; k < PHOTONS; k++) {
    let p = [...cam];
    let d = [...dir];
    let w = 1;
    let cur = at(b, p);
    let first = true;
    let direct = true;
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
      const tf = d[2] < 0 ? -(p[2] + opt.gap) / d[2] : Infinity;
      const o = cur ? O[cur.m] : null;
      const dens = cur ? (cur.rho === 1 ? 1 : cur.rho * (opt.infill ?? 1)) : 0;
      const mus = o ? o.mut[ch] * o.alb[ch] * (opt.scatter ?? 1) : 0;
      const mu1 = o ? o.mut[ch] * (1 - o.alb[ch]) + mus : 0;
      const mu = mu1 * dens;
      const tc = mu > 0 ? -Math.log(1 - rnd()) / mu : Infinity;
      const tm = Math.min(t, tf, tc);
      if (tm === Infinity) {
        sum += w;
        break;
      }
      p = p.map((x, i) => x + d[i] * tm);
      if (tm === tc) {
        w *= mus / mu1;
        direct = false;
        const z = 2 * rnd() - 1;
        const f = 2 * Math.PI * rnd();
        const r = Math.sqrt(1 - z * z);
        d = [r * Math.cos(f), r * Math.sin(f), z];
      } else if (tm === tf) {
        w *= floor;
        direct = false;
        const u = rnd();
        const f = 2 * Math.PI * rnd();
        const r = Math.sqrt(u);
        d = [r * Math.cos(f), r * Math.sin(f), Math.sqrt(1 - u)];
        p[2] = -opt.gap + 1e-6;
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
          const n1 = s1 ? NI : 1;
          const n2 = s2 ? NI : 1;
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
            if (!s1 && (first || (opt.noGloss && direct))) break;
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

const L1 = (hex: string) => tint(hex, 5);
O.M5 = L1('#EC008C');
O.C5 = L1('#0086D6');
O.Y5 = L1('#F4EE2A');
const unit = (v: number[]): Vec => {
  const l = Math.hypot(...v);
  return v.map((x) => x / l) as Vec;
};
const flat = (z: number, t: number, m: string): Part =>
  box([-200, -200, z], [400, 400, t], m, true);
const D35 = unit([0.8, 0.15, -0.57]);
/** The scenes the rule R + T B was picked on. */
export const SEEN_7: Scene[] = [
  {
    name: 'S magenta solid 10',
    parts: [cube(-5, -5, 0, 10, 'M5', true)],
    floor: RW,
    dir: D35,
    through: [[0.1, 0.2, 5]],
  },
  {
    name: 'S magenta hollow 20',
    parts: [cube(-10, -10, 0, 20, 'M5')],
    floor: RW,
    dir: D35,
    through: [[0.1, 0.2, 10]],
  },
  {
    name: 'S magenta hollow 20 on black',
    parts: [cube(-10, -10, 0, 20, 'M5')],
    floor: RK,
    dir: D35,
    through: [[0.1, 0.2, 10]],
  },
  {
    name: 'S yellow hollow before cyan hollow',
    parts: [cube(-22, -10, 0, 20, 'Y5'), cube(2, -10, 0, 20, 'C5')],
    floor: RW,
    dir: unit([0.93, 0.05, -0.34]),
    through: [[0, 0.2, 9]],
  },
  {
    name: 'S cyan hollow raised 60',
    parts: [cube(-10, -10, 60, 20, 'C5')],
    floor: RW,
    dir: D35,
    through: [[0.1, 0.2, 70]],
  },
  {
    name: 'S magenta hollow panel',
    parts: [box([-3, -40, 0], [6, 80, 40], 'M5', false)],
    floor: RW,
    dir: D35,
    through: [[0, 0.2, 20]],
  },
  {
    name: 'S clear hollow 20',
    parts: [cube(-10, -10, 0, 20, 'clear')],
    floor: RW,
    dir: D35,
    through: [[0.1, 0.2, 10]],
  },
];
/** Wide flat sheets: adding-doubling gives the answer. */
export const FLAT: Scene[] = [
  {
    name: 'flat magenta 3 on white',
    parts: [flat(0, 3, 'M5')],
    floor: RW,
    dir: unit([0.001, 0.001, -1]),
    through: [[0, 0, 0]],
  },
  {
    name: 'flat magenta 3 on black',
    parts: [flat(0, 3, 'M5')],
    floor: RK,
    dir: unit([0.001, 0.001, -1]),
    through: [[0, 0, 0]],
  },
  {
    name: 'flat purple 12 on white',
    parts: [flat(0, 12, 'purple')],
    floor: RW,
    dir: unit([0.001, 0.001, -1]),
    through: [[0, 0, 0]],
  },
];

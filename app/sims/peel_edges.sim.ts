// Test of the edges of see-through parts, and of opaque surfaces in them, for the peeled 3D view: `composeLit` with
// the ways of `peelTrace.ts` against the Monte Carlo of peelShapes.ts, on 14 scenes nobody has run. Registered before
// the run; one run; no tuning after it. Limits, those of the earlier tests: mean dE00 at most 5 and no scene above 12,
// for the edge rays and for the face rays separately. Rays are chosen by the geometry alone:
// edge: 0.1, 0.5 and 1 mm inside the silhouette (left, right, top) and 0.5 mm to both sides of an edge between two
// visible faces; face: a 3 x 3 grid over the silhouette, where 1.5 mm around is the same face.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { O, RK, RW, tint, type Vec, view } from './lib/peelReference';
import { predict } from './lib/peelShapeRules';
import {
  type Body,
  boxShape,
  cylinderShape,
  prismShape,
  render,
  reseedShapes,
  type Shape,
  sphereShape,
  type World,
} from './lib/peelShapes';
const LIMIT_MEAN = 5;
const LIMIT_SCENE = 12;
Object.assign(O, {
  violet: tint('#7A3FE0', 5),
  honey: tint('#E8A020', 5),
  mint: tint('#40D0A0', 5),
  coral: tint('#FF5A45', 4),
  sky: tint('#50A8F0', 6),
  olive: tint('#8A9020', 5),
});
const see = (shape: Shape, m: string, solid = true): Body => ({
  shape,
  m,
  solid,
});
const opaque = (shape: Shape, paint: RGB, touch?: number): Body => ({
  shape,
  paint,
  touch,
});
interface Scene extends World {
  name: string;
  dir: Vec;
  /** middle of the part looked at (body `of`, default 0) */
  mid: Vec;
  of?: number;
}
const S: Scene[] = [
  {
    name: 'solid violet box',
    bodies: [see(boxShape([-8, -6, 0], [16, 12, 22], 20), 'violet')],
    floor: RW,
    dir: view(50, 30),
    mid: [0, 0, 11],
  },
  {
    name: 'hollow violet box',
    bodies: [see(boxShape([-8, -6, 0], [16, 12, 22], 20), 'violet', false)],
    floor: RW,
    dir: view(50, 30),
    mid: [0, 0, 11],
  },
  {
    name: 'solid clear box on black',
    bodies: [see(boxShape([-9, -9, 0], [18, 18, 12], 10), 'clear')],
    floor: RK,
    dir: view(40, 40),
    mid: [0, 0, 6],
  },
  {
    name: 'hollow clear box on black',
    bodies: [see(boxShape([-9, -9, 0], [18, 18, 12], 10), 'clear', false)],
    floor: RK,
    dir: view(40, 40),
    mid: [0, 0, 6],
  },
  {
    name: 'solid honey cylinder',
    bodies: [see(cylinderShape([0, 0, 0], 7, 24), 'honey')],
    floor: RW,
    dir: view(0, 20),
    mid: [0, 0, 12],
  },
  {
    name: 'hollow honey cylinder',
    bodies: [see(cylinderShape([0, 0, 0], 12, 18), 'honey', false)],
    floor: RW,
    dir: view(0, 35),
    mid: [0, 0, 9],
  },
  {
    name: 'solid mint sphere on black',
    bodies: [see(sphereShape([0, 0, 12], 9), 'mint')],
    floor: RK,
    dir: view(0, 30),
    mid: [0, 0, 12],
  },
  {
    name: 'solid coral five-sided prism',
    bodies: [see(prismShape([0, 0, 0], 9, 16, 5, 7), 'coral')],
    floor: RW,
    dir: view(25, 25),
    mid: [0, 0, 8],
  },
  {
    name: 'hollow sky eight-sided prism',
    bodies: [see(prismShape([0, 0, 0], 11, 20, 8, 5), 'sky', false)],
    floor: RW,
    dir: view(25, 25),
    mid: [0, 0, 10],
  },
  {
    name: 'solid sky box with an opaque red core',
    bodies: [
      see(boxShape([-10, -10, 0], [20, 20, 20], 15), 'sky'),
      opaque(boxShape([-4, -4, 5], [8, 8, 9], 15), [0.6, 0.08, 0.05]),
    ],
    floor: RW,
    dir: view(50, 28),
    mid: [0, 0, 10],
  },
  {
    name: 'solid clear cylinder with an opaque green core',
    bodies: [
      see(cylinderShape([0, 0, 0], 11, 22), 'clear'),
      opaque(cylinderShape([0, 0, 6], 5, 10), [0.1, 0.5, 0.15]),
    ],
    floor: RW,
    dir: view(10, 20),
    mid: [0, 0, 11],
  },
  {
    name: 'solid coral box on an opaque white base',
    bodies: [
      see(boxShape([-9, -9, 5], [18, 18, 10], 25), 'coral'),
      opaque(boxShape([-9, -9, 0], [18, 18, 5], 25), [0.8, 0.8, 0.78], 324),
    ],
    floor: RK,
    dir: view(60, 35),
    mid: [0, 0, 10],
  },
  {
    name: 'hollow mint box with an opaque orange core',
    bodies: [
      see(boxShape([-11, -11, 0], [22, 22, 22], 12), 'mint', false),
      opaque(cylinderShape([0, 0, 2], 5, 14), [0.8, 0.3, 0.05]),
    ],
    floor: RW,
    dir: view(45, 25),
    mid: [0, 0, 11],
  },
  {
    name: 'solid olive box past the layer limit, behind three clear sheets in a hollow clear box',
    bodies: [
      see(boxShape([-22, -14, 0], [44, 28, 24]), 'clear', false),
      ...[0, 1, 2].map((i) =>
        see(boxShape([-18 + 4 * i, -9, 3], [1, 18, 18]), 'clear'),
      ),
      see(boxShape([-5, -9, 3], [15, 18, 18]), 'olive'),
    ],
    floor: RW,
    dir: view(12, 12),
    mid: [2, 0, 12],
    of: 4,
  },
];
const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Rays of a scene as points on the screen, by geometry alone. */
function rays(s: Scene) {
  const { dir } = s;
  const h = Math.hypot(dir[0], dir[1]);
  const a: Vec = [-dir[1] / h, dir[0] / h, 0];
  const up: Vec = [(-dir[2] * dir[0]) / h, (-dir[2] * dir[1]) / h, h];
  const shape = s.bodies[s.of ?? 0].shape;
  const cam = (u: number, v: number) =>
    s.mid.map((x, k) => x + a[k] * u + up[k] * v - dir[k] * 120) as Vec;
  const n = (u: number, v: number) => shape.span(cam(u, v), dir)?.n0;
  const reach = (du: number, dv: number) => {
    let lo = 0;
    let hi = 80;
    for (let k = 0; k < 40; k++) {
      const m = (lo + hi) / 2;
      if (n(du * m, dv * m)) lo = m;
      else hi = m;
    }
    return lo;
  };
  const same = (p?: Vec, q?: Vec) =>
    !!p &&
    !!q &&
    p[0] * q[0] + p[1] * q[1] + p[2] * q[2] > Math.cos((20 * Math.PI) / 180);
  const edge: [number, number][] = [];
  const face: [number, number][] = [];
  const [l, r, t, b] = [reach(-1, 0), reach(1, 0), reach(0, 1), reach(0, -1)];
  for (const e of [0.1, 0.5, 1]) edge.push([-l + e, 0], [r - e, 0], [0, t - e]);
  for (let u = -l + 1.5; u < r - 1.5; u += 0.05)
    if (!same(n(u, 0), n(u + 0.05, 0))) {
      edge.push([u - 0.5, 0], [u + 0.5, 0]);
      break;
    }
  for (const x of [0.25, 0.5, 0.75])
    for (const y of [0.25, 0.5, 0.75]) {
      const u = -l + x * (l + r);
      const v = -b + y * (t + b);
      const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k * Math.PI) / 4);
      if (
        ring.every((w) =>
          same(n(u, v), n(u + 1.5 * Math.cos(w), v + 1.5 * Math.sin(w))),
        )
      )
        face.push([u, v]);
    }
  return { edge, face, cam };
}
it('edges and opaque surfaces on new scenes', () => {
  const check = process.env.CHECK === '1';
  const out: {
    name: string;
    kind: string;
    rule: number;
    before: number;
    n: number;
  }[] = [];
  const all: object[] = [];
  S.forEach((s, i) => {
    const q = rays(s);
    for (const kind of ['edge', 'face'] as const) {
      const rule: number[] = [];
      const before: number[] = [];
      q[kind].forEach(([u, v], j) => {
        const cam = q.cam(u, v);
        const p = predict(s, cam, s.dir, true).rgb;
        if (check) {
          if (p.some((x) => !Number.isFinite(x))) throw new Error('no number');
          return;
        }
        const ref = [0, 1, 2].map((c) => {
          reseedShapes(
            900000 + 1000 * i + 100 * (kind === 'edge' ? 0 : 1) + 3 * j + c,
          );
          return render(s, cam, s.dir, c, 40_000);
        }) as RGB;
        const old = predict(s, cam, s.dir, false).rgb;
        rule.push(deltaE00(lab(ref), lab(p)));
        before.push(deltaE00(lab(ref), lab(old)));
        all.push({
          scene: s.name,
          kind,
          u,
          v,
          ref,
          rule: p,
          before: old,
          de: [rule.at(-1), before.at(-1)],
        });
      });
      if (check) console.log(kind, q[kind].length, s.name);
      else
        out.push({
          name: s.name,
          kind,
          rule: mean(rule),
          before: mean(before),
          n: rule.length,
        });
    }
  });
  if (check) return;
  const sum = Object.fromEntries(
    ['edge', 'face'].map((k) => {
      const v = out.filter((o) => o.kind === k && o.n);
      return [
        k,
        {
          mean: mean(v.map((o) => o.rule)),
          worst: Math.max(...v.map((o) => o.rule)),
          beforeMean: mean(v.map((o) => o.before)),
          beforeWorst: Math.max(...v.map((o) => o.before)),
        },
      ];
    }),
  );
  for (const o of out)
    console.log(
      'scene',
      o.kind,
      o.rule.toFixed(2),
      'before',
      o.before.toFixed(2),
      `n${o.n}`,
      o.name,
    );
  console.log('SUMMARY', JSON.stringify(sum));
  const dir = process.env.SIM_OUT ?? 'sims/out';
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    `${dir}/peel_edges.json`,
    JSON.stringify({ sum, out, all }, null, 1),
  );
  for (const k of ['edge', 'face']) {
    expect(sum[k].mean).toBeLessThanOrEqual(LIMIT_MEAN);
    expect(sum[k].worst).toBeLessThanOrEqual(LIMIT_SCENE);
  }
}, 21_600_000);

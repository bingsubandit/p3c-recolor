// The test of the edge rule on a list of scenes: rays chosen by the geometry alone, edges and faces scored apart
// (peel_edges.sim.ts, peel_edges2.sim.ts).
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';
import { RW, type Vec } from './peelReference';
import { predict } from './peelShapeRules';
import {
  type Body,
  render,
  reseedShapes,
  type Shape,
  type World,
} from './peelShapes';

const LIMIT_MEAN = 5;
const LIMIT_SCENE = 12;
export const see = (shape: Shape, m: string, solid = true): Body => ({
  shape,
  m,
  solid,
});
export const opaque = (shape: Shape, paint: RGB, touch?: number): Body => ({
  shape,
  paint,
  touch,
});
export interface EdgeScene extends World {
  name: string;
  dir: Vec;
  /** middle of the part looked at (body `of`, default 0) */
  mid: Vec;
  of?: number;
}
const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Rays of a scene as points on the screen, by geometry alone. */
function rays(s: EdgeScene, bottom: boolean) {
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
  if (bottom) for (const e of [0.1, 0.5, 1]) edge.push([0, -b + e]);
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
/** One run: scores, writes `$SIM_OUT/<name>.json` and holds the limits. CHECK=1 only counts the rays. */
export function edgeTest(
  S: EdgeScene[],
  name: string,
  base: number,
  bottom: boolean,
) {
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
    const q = rays(s, bottom);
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
            base + 1000 * i + 100 * (kind === 'edge' ? 0 : 1) + 3 * j + c,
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
    `${dir}/${name}.json`,
    JSON.stringify({ sum, out, all }, null, 1),
  );
  for (const k of ['edge', 'face']) {
    expect(sum[k].mean).toBeLessThanOrEqual(LIMIT_MEAN);
    expect(sum[k].worst).toBeLessThanOrEqual(LIMIT_SCENE);
  }
}

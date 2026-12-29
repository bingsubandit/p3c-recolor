// The two composition rules on a reference scene: `ray` gives what each predicts for one camera ray.
import { type RGB } from '../../src/lib/color';
import { genericShared } from '../../src/lib/genericOptics';
import {
  adDiffuseTransmittance,
  adValue,
} from '../../src/lib/lightmodel/v2/ad';
import { computeContactTable } from '../../src/lib/lightmodel/v2/contactTable';
import {
  computeSlabTable,
  slabInput,
} from '../../src/lib/lightmodel/v2/slabTable';
import { composeRay } from '../../src/lib/peelCompose';
import {
  composeLit,
  type LightCrossing,
  type LightRow,
} from '../../src/lib/peelLight';
import { INFILL, NN, O, type Part, type Scene, WALL } from './peelReference';
const ri = genericShared().ri;
const rows = new Map<string, LightRow>();
export const rowOf = (m: string) => {
  let r = rows.get(m);
  if (!r) {
    const o = {
      mut: Array.from(O[m].mut) as RGB,
      alb: Array.from(O[m].alb) as RGB,
      n: NN,
      ri,
    };
    const g = (f: (c: number) => number) => [0, 1, 2].map(f) as RGB;
    r = {
      ...o,
      table: computeSlabTable(o),
      contact: computeContactTable(o),
      td: g((c) =>
        adDiffuseTransmittance({
          ...slabInput(o, WALL, c, 't'),
          geometry: {
            ...slabInput(o, WALL, c, 't').geometry,
            backing: { kind: 'escape' },
          },
        }),
      ),
      rd: g((c) => adValue(slabInput(o, WALL, c, 't')).diffuser!.rs),
    };
    rows.set(m, r);
  }
  return r;
};
function hit(p: Part, cam: number[], d: number[]) {
  let t0 = -Infinity,
    t1 = Infinity,
    a0 = 0,
    a1 = 0;
  for (let a = 0; a < 3; a++) {
    const x = (p.lo[a] - cam[a]) / d[a],
      y = (p.lo[a] + p.size[a] - cam[a]) / d[a];
    if (Math.min(x, y) > t0) [t0, a0] = [Math.min(x, y), a];
    if (Math.max(x, y) < t1) [t1, a1] = [Math.max(x, y), a];
  }
  return t1 > t0 ? { t0, t1, a0, a1 } : null;
}
export function rules(s: Scene, cam: number[]) {
  const d = s.dir;
  const x: (LightCrossing & { row: any })[] = [];
  const E = (n: number) => {
    const v = (1 + n) / 2 + ((1 - n) / 2) * s.floor;
    return [v, v, v] as RGB;
  };
  s.parts.forEach((q, i) => {
    const h = hit(q, cam, d);
    if (!h) return;
    const nz = (ax: number, front: boolean) =>
      ax === 2 ? (front ? -Math.sign(d[2]) : Math.sign(d[2])) : 0;
    x.push(
      {
        dist: h.t0,
        part: i,
        front: true,
        cos: Math.abs(d[h.a0]),
        light: E(nz(h.a0, true)),
        row: {
          ...rowOf(q.m),
          mua: rowOf(q.m).mut.map((v, c) => v * (1 - rowOf(q.m).alb[c])),
        },
      },
      {
        dist: h.t1,
        part: i,
        front: false,
        cos: Math.abs(d[h.a1]),
        light: E(nz(h.a1, false)),
        row: {
          ...rowOf(q.m),
          mua: rowOf(q.m).mut.map((v, c) => v * (1 - rowOf(q.m).alb[c])),
        },
      },
    );
  });
  x.sort(
    (u, v) => u.dist - v.dist || u.part * 2 + +u.front - v.part * 2 - +v.front,
  );
  const B = d[2] < 0 ? s.floor : 1;
  const old = composeRay(
    x,
    s.parts.map((q) => ({ solid: q.solid, closed: true })),
    { wall: WALL, infill: INFILL },
  );
  const parts = s.parts.map((q) => ({
    solid: q.solid,
    closed: true,
    row: rowOf(q.m),
    chord:
      (2 * q.size[0] * q.size[1] * q.size[2]) /
      (q.size[0] * q.size[1] + q.size[1] * q.size[2] + q.size[0] * q.size[2]),
  }));
  const nw = composeLit(x, parts, { wall: WALL, infill: INFILL, around: E(0) });
  const f = (g: { color: RGB; through: RGB }) =>
    g.color.map((v, c) => v + g.through[c] * B);
  return { crossings: x.length, old: f(old), lit: f(nw) };
}

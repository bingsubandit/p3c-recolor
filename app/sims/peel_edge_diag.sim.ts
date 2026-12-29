// The rule without and with the traced edges on the scenes it was made on, ray by ray from the silhouette inwards.
import { it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { RW, type Vec, view } from './lib/peelReference';
import {
  boxShape,
  cylinderShape,
  prismShape,
  render,
  reseedShapes,
  sphereShape,
  type World,
} from './lib/peelShapes';
import { predict, reads } from './lib/peelShapeRules';
const f3 = (v: number[]) => v.map((x) => x.toFixed(3)).join(' ');
const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);
const RD: number[] = [];
it('edges', () => {
  const dir = view(30, 25);
  const side = [-0.5, Math.cos(Math.PI / 6), 0];
  const box = boxShape([-10, -10, 0], [20, 20, 20]);
  const cyl = cylinderShape([0, 0, 0], 10, 20);
  const S: [string, World, number][] = [];
  for (const m of ['M5', 'clear', 'teal'])
    for (const solid of [true, false]) {
      S.push([
        `box ${m} ${solid}`,
        { bodies: [{ shape: box, m, solid }], floor: RW },
        13.66,
      ]);
      S.push([
        `cyl ${m} ${solid}`,
        { bodies: [{ shape: cyl, m, solid }], floor: RW },
        10,
      ]);
    }
  S.push([
    'sphere M5 solid',
    {
      bodies: [{ shape: sphereShape([0, 0, 10], 10), m: 'M5', solid: true }],
      floor: RW,
    },
    10,
  ]);
  S.push([
    'hex M5 solid',
    {
      bodies: [
        { shape: prismShape([0, 0, 0], 9, 20, 6, 10), m: 'M5', solid: true },
      ],
      floor: RW,
    },
    9,
  ]);
  const K = (c: number[], paint = [0.7, 0.1, 0.1]) => ({
    shape: boxShape(c.slice(0, 3) as Vec, c.slice(3) as Vec),
    paint: paint as RGB,
  });
  for (const m of ['M5', 'clear', 'teal']) {
    const b = { shape: box, m, solid: true };
    S.push([
      `core ${m}`,
      { bodies: [b, K([-5, -5, 5, 10, 10, 10], [0.8, 0.6, 0.1])], floor: RW },
      13.66,
    ]);
    S.push([
      `base ${m}`,
      {
        bodies: [
          { shape: boxShape([-10, -10, 6], [20, 20, 8]), m, solid: true },
          { ...K([-10, -10, 0, 20, 20, 6], [0.1, 0.3, 0.7]), touch: 400 },
        ],
        floor: RW,
      },
      13.66,
    ]);
    S.push([
      `hollow core ${m}`,
      {
        bodies: [
          { shape: box, m, solid: false },
          K([-5, -5, 5, 10, 10, 10], [0.8, 0.6, 0.1]),
        ],
        floor: RW,
      },
      13.66,
    ]);
    S.push([
      `check ${m}`,
      { bodies: [b], floor: RW, check: 6, dark: 0.45 },
      13.66,
    ]);
  }
  S.push([
    'limit',
    {
      bodies: [
        {
          shape: boxShape([-20, -14, 0], [40, 28, 26]),
          m: 'clear',
          solid: false,
        },
        ...[0, 1, 2].map((i) => ({
          shape: boxShape([-17 + 3 * i, -10, 3], [1, 20, 20]),
          m: 'clear',
          solid: true,
        })),
        { shape: boxShape([-6, -10, 3], [16, 20, 18]), m: 'M5', solid: true },
      ],
      floor: RW,
    },
    8,
  ]);
  const tot: Record<string, number[]> = {
    edgeOld: [],
    edgeNew: [],
    faceOld: [],
    faceNew: [],
  };
  for (const [name, w, edge] of S) {
    console.log('---', name);
    for (const e of [0.1, 0.4, 0.9, 1.6, 3, 6, 10, 13.2, 13.9, 14.6, 17]) {
      const u = edge - e;
      if (u < -edge) continue;
      const cam = [side[0] * u, side[1] * u, 10].map(
        (x, k) => x - dir[k] * 100,
      ) as Vec;
      const r = [0, 1, 2].map((c) => {
        reseedShapes(40 + c);
        return render(w, cam, dir, c, 8000);
      });
      const o = predict(w, cam, dir, false).rgb;
      reads.n = 0;
      const n = predict(w, cam, dir, true);
      RD.push(reads.n);
      const p = n.list[0]?.path;
      const a = deltaE00(lab(r), lab(o)),
        b = deltaE00(lab(r), lab(n.rgb));
      (e < 1.3 ? tot.edgeOld : tot.faceOld).push(a);
      (e < 1.3 ? tot.edgeNew : tot.faceNew).push(b);
      console.log(
        String(e).padEnd(5),
        'ref',
        f3(r),
        '| old',
        f3(o),
        a.toFixed(1),
        '| new',
        f3(n.rgb),
        b.toFixed(1),
        p
          ? `${p.mm.toFixed(1)}mm f${p.f.toFixed(2)} ${p.bent ? 'bent' : ''} ${p.opaque ? 'opaque' : ''}`
          : '',
      );
    }
  }
  console.log(
    'readsNew mean',
    RD.reduce((x, y) => x + y) / RD.length,
    'max',
    Math.max(...RD),
  );
  for (const k of Object.keys(tot))
    console.log(
      k,
      (tot[k].reduce((x, y) => x + y, 0) / tot[k].length).toFixed(2),
      Math.max(...tot[k]).toFixed(1),
    );
}, 3600000);

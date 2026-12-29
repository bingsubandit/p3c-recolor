import { it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { genericShared } from '../src/lib/genericOptics';
import { slabAt } from '../src/lib/lightmodel/v2/slabTable';
import {
  boxes,
  FLAT,
  mc,
  NN,
  O,
  reseed,
  RW,
  SEEN_12,
  type McOptions,
  type Scene,
} from './lib/peelReference';
const f3 = (v: ArrayLike<number>) =>
  Array.from(v, (x) => x.toFixed(3)).join(' ');
const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);
const run = (s: Scene, j: number, o: Partial<McOptions>) => {
  const p = s.through[j];
  const cam = p.map((x, k) => x - s.dir[k] * 120);
  return [0, 1, 2].map((c) => {
    reseed(500 + c);
    return mc(boxes(s.parts), s.floor, cam, s.dir, c, {
      photons: 60000,
      gap: 0.01,
      ...o,
    });
  }) as RGB;
};
const ri = genericShared().ri;
const opt = (m: string) => ({
  mut: Array.from(O[m].mut) as RGB,
  alb: Array.from(O[m].alb) as RGB,
  n: NN,
  ri,
});
it('diag', () => {
  console.log('--- flat sheets: known answer');
  for (const s of FLAT) {
    const p = s.parts[0];
    const o = opt(p.m);
    const ad = [0, 1, 2].map(
      (c) =>
        adValue({
          geometry: {
            mode: 'top',
            theta: 0,
            psi: 0,
            depth: p.size[2],
            layer: p.size[2],
            backing: { kind: 'air', then: { kind: 'lambert', r: s.floor } },
          },
          stack: { mat: Int32Array.of(0), zend: Float64Array.of(p.size[2]) },
          materials: {
            mut: Float64Array.of(o.mut[c]),
            alb: Float64Array.of(o.alb[c]),
            g: Float64Array.of(0),
          },
          ri,
          photons: 1,
          seed: 1,
          lambertWeight: true,
          surface: { n: NN },
        }).value,
    ) as RGB;
    for (const gap of [0, 0.01]) {
      const v = run(s, 0, { gap });
      console.log(
        s.name,
        'gap',
        gap,
        'mc',
        f3(v),
        'ad',
        f3(ad),
        'dE',
        deltaE00(lab(v), lab(ad)).toFixed(2),
      );
    }
  }
  console.log(
    '--- slab values',
    ...['clear', 'teal', 'orange', 'purple'].map((m) => {
      const a = slabAt(opt(m), 1.2);
      const b = slabAt(opt(m), 12);
      return `\n${m} 1.2: R ${f3(a.r)} T ${f3(a.t)}; 12: R ${f3(b.r)} T ${f3(b.t)} mua ${f3([0, 1, 2].map((c) => opt(m).mut[c] * (1 - opt(m).alb[c])))}`;
    }),
  );
  const V: [string, Partial<McOptions>][] = [
    ['glued (as run)', { gap: 0 }],
    ['gap', {}],
    ['no gloss', { noGloss: true }],
    ['no scatter', { scatter: 0 }],
    ['no scatter, no gloss', { scatter: 0, noGloss: true }],
    ['no infill', { infill: 0 }],
    ['no gloss, no infill', { noGloss: true, infill: 0 }],
    ['no surfaces (n 1)', { n: 1 }],
    ['no surfaces, no scatter', { n: 1, scatter: 0 }],
  ];
  for (const i of [4, 5, 11, 7, 3, 0]) {
    const s = SEEN_12[i];
    console.log('---', s.name);
    for (const [n, o] of V) console.log('  ', n.padEnd(24), f3(run(s, 0, o)));
    s.parts.forEach((p) =>
      console.log(
        '   alone',
        p.m,
        f3(run({ ...s, parts: [p] }, 0, {})),
        'no gloss',
        f3(run({ ...s, parts: [p] }, 0, { noGloss: true })),
      ),
    );
  }
}, 3_600_000);

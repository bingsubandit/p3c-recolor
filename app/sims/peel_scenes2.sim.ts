// The second and last test of a composition rule for the peeled 3D view: `composeLit` (src/lib/peelLight.ts) on 12
// scenes nobody has run, registered before the run with the limits of the first test. The rule was chosen on the 19
// scenes of peelReference.ts. The absorption-only and three.js arms were added after that run, on the same rule,
// scenes and seeds. Reference: a 0.01 mm air gap under standing parts (the first test glued them to the
// floor, which darkens a wide sheet by up to 5.8 dE00 against adding-doubling). One run; no tuning after it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import {
  box,
  boxes,
  cube,
  mc,
  O,
  reseed,
  RK,
  RW,
  type Scene,
  tint,
  view,
} from './lib/peelReference';
import { baselines } from './lib/peelBaselines';
import { rules } from './lib/peelRules';
const LIMIT_MEAN = 5;
const LIMIT_SCENE = 12;
Object.assign(O, {
  blue: tint('#2850E0', 5),
  amber: tint('#FFB000', 5),
  rose: tint('#FF6FA0', 8),
  lime: tint('#9BE000', 5),
  smoke: tint('#808080', 5),
  dred: tint('#C01020', 2.5),
});
const NEW: Scene[] = [
  {
    name: 'solid blue cube 12 on white',
    parts: [cube(-6, -6, 0, 12, 'blue', true)],
    floor: RW,
    dir: view(20, 40),
    through: [
      [0, 0, 6],
      [2, -1, 5],
      [-1, 2, 7],
    ],
  },
  {
    name: 'solid lime block 24x8x14 on black',
    parts: [box([-12, -4, 0], [24, 8, 14], 'lime', true)],
    floor: RK,
    dir: view(70, 25),
    through: [
      [0, 0, 7],
      [4, 0, 6],
      [-5, 1, 8],
    ],
  },
  {
    name: 'solid rose cube in a hollow amber cube on white',
    parts: [cube(-12, -12, 0, 24, 'amber'), cube(-5, -5, 6, 10, 'rose', true)],
    floor: RW,
    dir: view(15, 35),
    through: [
      [0, 0, 11],
      [1, 2, 10],
      [-1, -2, 12],
    ],
  },
  {
    name: 'solid dark red cube in a hollow clear cube on black',
    parts: [cube(-13, -13, 0, 26, 'clear'), cube(-4, -4, 8, 8, 'dred', true)],
    floor: RK,
    dir: view(25, 20),
    through: [
      [0, 0, 12],
      [1, 1, 11],
      [-1, -1, 13],
    ],
  },
  {
    name: 'solid amber cube before a hollow blue cube',
    parts: [cube(-14, -5, 0, 10, 'amber', true), cube(2, -8, 0, 16, 'blue')],
    floor: RW,
    dir: view(5, 12),
    through: [
      [-3, 0, 6],
      [-3, 2, 5],
      [-3, -2, 7],
    ],
  },
  {
    name: 'hollow smoke cube before a solid lime cube',
    parts: [cube(-20, -8, 0, 16, 'smoke'), cube(4, -6, 0, 12, 'lime', true)],
    floor: RW,
    dir: view(8, 18),
    through: [
      [0, 0, 7],
      [0, 2, 7],
      [0, -2, 8],
    ],
  },
  {
    name: 'clear shell, amber shell, blue core',
    parts: [
      cube(-18, -18, 0, 36, 'clear'),
      cube(-11, -11, 7, 22, 'amber'),
      cube(-4, -4, 14, 8, 'blue', true),
    ],
    floor: RW,
    dir: view(35, 30),
    through: [
      [0, 0, 18],
      [1, -1, 17],
      [-1, 1, 19],
    ],
  },
  {
    name: 'overlapping hollow rose and hollow blue cubes',
    parts: [cube(-14, -8, 0, 16, 'rose'), cube(-4, -7, 0, 14, 'blue')],
    floor: RW,
    dir: view(12, 28),
    through: [
      [0, 0, 7],
      [0, 2, 8],
      [0, -2, 6],
    ],
  },
  {
    name: 'solid clear cube with a solid dark red core on white',
    parts: [
      cube(-10, -10, 0, 20, 'clear', true),
      cube(-4, -4, 6, 8, 'dred', true),
    ],
    floor: RW,
    dir: view(22, 33),
    through: [
      [0, 0, 10],
      [1, 1, 9],
      [-1, -1, 11],
    ],
  },
  {
    name: 'hollow lime cube seen from below against the sky',
    parts: [cube(-9, -9, 50, 18, 'lime')],
    floor: RW,
    dir: view(20, -30),
    through: [
      [0, 0, 59],
      [2, 1, 58],
      [-2, -1, 60],
    ],
  },
  {
    name: 'solid rose plate 4 mm standing on black',
    parts: [box([-2, -25, 0], [4, 50, 30], 'rose', true)],
    floor: RK,
    dir: view(15, 22),
    through: [
      [0, 0, 15],
      [0, 5, 14],
      [0, -6, 16],
    ],
  },
  {
    name: 'three hollow cubes amber, rose, smoke in a row',
    parts: [
      cube(-24, -7, 0, 14, 'amber'),
      cube(-7, -7, 0, 14, 'rose'),
      cube(10, -7, 0, 14, 'smoke'),
    ],
    floor: RW,
    dir: view(6, 10),
    through: [
      [0, 0, 7],
      [0, 1, 6.5],
      [0, -1, 7.5],
    ],
  },
];
const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
it('surrounding-light rule on new scenes', () => {
  const rays: object[] = [];
  const scenes = NEW.map((s, i) => {
    const old: number[] = [];
    const lit: number[] = [];
    const plain: number[] = [];
    const today: number[] = [];
    s.through.forEach((p, j) => {
      const cam = p.map((x, k) => x - s.dir[k] * 120);
      const v = rules(s, cam);
      if (process.env.CHECK === '1') {
        console.log(s.name, j, 'crossings', v.crossings);
        return;
      }
      const ref = [0, 1, 2].map((c) => {
        reseed(70000 + 1000 * i + 10 * j + c);
        return mc(boxes(s.parts), s.floor, cam, s.dir, c, {
          photons: 120_000,
          gap: 0.01,
        });
      }) as RGB;
      const B = s.dir[2] < 0 ? s.floor : 1;
      const base = baselines(s, cam, s.dir, B);
      plain.push(deltaE00(lab(ref), lab(base.plain)));
      today.push(deltaE00(lab(ref), lab(base.today)));
      old.push(deltaE00(lab(ref), lab(v.old)));
      lit.push(deltaE00(lab(ref), lab(v.lit)));
      rays.push({
        scene: s.name,
        ray: j,
        ref,
        old: v.old,
        lit: v.lit,
        ...base,
        de: {
          old: old.at(-1),
          lit: lit.at(-1),
          plain: plain.at(-1),
          today: today.at(-1),
        },
      });
      console.log(
        s.name,
        j,
        'ref',
        ref.map((x) => x.toFixed(3)).join(' '),
        'lit',
        v.lit.map((x) => x.toFixed(3)).join(' '),
        'dE00 lit',
        lit.at(-1)!.toFixed(2),
        'R+TB',
        old.at(-1)!.toFixed(2),
        'plain',
        plain.at(-1)!.toFixed(2),
        'today',
        today.at(-1)!.toFixed(2),
      );
    });
    return {
      name: s.name,
      old: mean(old),
      lit: mean(lit),
      plain: mean(plain),
      today: mean(today),
    };
  });
  if (process.env.CHECK === '1') return;
  const summary = {
    mean: mean(scenes.map((s) => s.lit)),
    worst: Math.max(...scenes.map((s) => s.lit)),
    oldMean: mean(scenes.map((s) => s.old)),
    oldWorst: Math.max(...scenes.map((s) => s.old)),
    plain: mean(scenes.map((s) => s.plain)),
    today: mean(scenes.map((s) => s.today)),
  };
  for (const s of scenes)
    console.log(
      'scene',
      s.lit.toFixed(2),
      s.old.toFixed(2),
      s.plain.toFixed(2),
      s.today.toFixed(2),
      s.name,
    );
  console.log('SUMMARY', JSON.stringify(summary));
  const out = process.env.SIM_OUT ?? 'sims/out';
  mkdirSync(out, { recursive: true });
  writeFileSync(
    `${out}/peel_scenes2.json`,
    JSON.stringify({ summary, scenes, rays }, null, 1),
  );
  expect(summary.mean).toBeLessThanOrEqual(LIMIT_MEAN);
  expect(summary.worst).toBeLessThanOrEqual(LIMIT_SCENE);
  // registered with the limits: better than both
  expect(summary.mean).toBeLessThan(Math.min(summary.plain, summary.today));
}, 21_600_000);

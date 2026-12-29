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
import { NEW } from './lib/peelScenes2';
const LIMIT_MEAN = 5;
const LIMIT_SCENE = 12;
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

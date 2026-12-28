import { it } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import {
  boxes,
  FLAT,
  mc,
  reseed,
  RW,
  SEEN_12,
  SEEN_7,
} from './lib/peelReference';
import { rules } from './lib/peelRules';
const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);
const CACHE = `${process.env.SIM_OUT ?? '.'}/peel_seen_ref.json`;
it('seen', () => {
  const cache: Record<string, RGB> = existsSync(CACHE)
    ? JSON.parse(readFileSync(CACHE, 'utf8'))
    : {};
  const m: Record<string, number[]> = { old: [], new: [] };
  const scenes: string[] = [];
  for (const s of [...SEEN_12, ...SEEN_7, ...FLAT]) {
    const a: number[] = [],
      b: number[] = [];
    s.through.forEach((p, j) => {
      const d = s.dir,
        cam = p.map((x, k) => x - d[k] * 120);
      const key = s.name + j;
      const ref = (cache[key] ??= [0, 1, 2].map((c) => {
        reseed(900 + 10 * j + c);
        return mc(boxes(s.parts), s.floor, cam, d, c, {
          photons: 60000,
          gap: 0.01,
        });
      }) as RGB);
      const { old: vo, lit: vn } = rules(s, cam);
      a.push(deltaE00(lab(ref), lab(vo)));
      b.push(deltaE00(lab(ref), lab(vn)));
      console.log(
        s.name.slice(0, 30).padEnd(30),
        j,
        ref.map((v) => v.toFixed(3)).join(' '),
        '| old',
        vo.map((v) => v.toFixed(3)).join(' '),
        '| new',
        vn.map((v) => v.toFixed(3)).join(' '),
        deltaE00(lab(ref), lab(vn)).toFixed(1),
      );
    });
    const mean = (v: number[]) => v.reduce((p, q) => p + q, 0) / v.length;
    m.old.push(mean(a));
    m.new.push(mean(b));
    scenes.push(
      `${s.name.slice(0, 48).padEnd(48)} old ${mean(a).toFixed(2)} new ${mean(b).toFixed(2)}`,
    );
  }
  writeFileSync(CACHE, JSON.stringify(cache));
  console.log(scenes.join('\n'));
  for (const k of ['old', 'new']) {
    const v = m[k].slice(0, 19);
    console.log(
      k,
      'mean of the 19 body scenes',
      (v.reduce((p, q) => p + q, 0) / v.length).toFixed(2),
      'worst',
      Math.max(...v).toFixed(2),
    );
  }
}, 3_600_000);

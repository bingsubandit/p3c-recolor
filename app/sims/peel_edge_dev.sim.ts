// The edge rule on scenes already seen: the 31 of peelReference.ts and peelScenes2.ts.
import { it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { RW, SEEN_12, SEEN_7 } from './lib/peelReference';
import { NEW } from './lib/peelScenes2';
import { predict } from './lib/peelShapeRules';
import { boxShape, render, reseedShapes, type World } from './lib/peelShapes';
const lab = (v: ArrayLike<number>) =>
  linToLab([0, 1, 2].map((c) => Math.min(1, Math.max(0, v[c] / RW))) as RGB);
it('dev', () => {
  const file = `${process.env.SIM_OUT ?? 'sims/out'}/dev_ref.json`;
  const cache: Record<string, RGB> = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : {};
  const all: number[][] = [[], []];
  for (const s of [...SEEN_12, ...SEEN_7, ...NEW]) {
    const w: World = {
      bodies: s.parts.map((q) => ({
        shape: boxShape(q.lo, q.size),
        m: q.m,
        solid: q.solid,
      })),
      floor: s.floor,
    };
    const m = [0, 0];
    s.through.forEach((p, j) => {
      const cam = p.map((x, k) => x - s.dir[k] * 120) as unknown as [
        number,
        number,
        number,
      ];
      const r = (cache[s.name + j] ??= [0, 1, 2].map((c) => {
        reseedShapes(7 + c + 10 * j);
        return render(w, cam, s.dir, c, 25000);
      }) as RGB);
      [false, true].forEach((e, i) => {
        const de = deltaE00(lab(r), lab(predict(w, cam, s.dir, e).rgb));
        m[i] += de / s.through.length;
        if (e && de > 8)
          console.log(
            '   ray',
            j,
            de.toFixed(1),
            r.map((x) => x.toFixed(3)).join(' '),
            predict(w, cam, s.dir, e)
              .rgb.map((x) => x.toFixed(3))
              .join(' '),
          );
      });
    });
    all[0].push(m[0]);
    all[1].push(m[1]);
    console.log(m.map((x) => x.toFixed(2)).join('  '), s.name);
  }
  writeFileSync(file, JSON.stringify(cache));
  for (const a of all)
    console.log(
      'MEAN',
      (a.reduce((x, y) => x + y) / a.length).toFixed(2),
      'WORST',
      Math.max(...a).toFixed(2),
    );
}, 3600000);

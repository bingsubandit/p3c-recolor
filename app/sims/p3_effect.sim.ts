// Direct effect of the Display P3 -> sRGB primary correction on the stored IMG_2751 medians (no fit):
// dE00 between the stored values (read as sRGB) and the corrected ones, raw and after white normalisation.
// Run: npx vitest run -c sims/vitest.sims.config.ts sims/p3_effect.sim.ts (seconds; no fit)
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, linToLab, srgbToLinear, type RGB } from '../src/lib/color';
import {
  identity,
  loadSwatches,
  observations,
  p3Decode,
  quantile,
} from './robustnessLib';

it('p3 effect', () => {
  const out: string[] = [];
  const say = (s: string) => out.push(s);
  const sw = loadSwatches();
  const lin = (v: RGB) => v.map((x) => srgbToLinear(x / 255)) as RGB;
  const chroma = (v: RGB) =>
    Math.hypot(linToLab(lin(v))[1], linToLab(lin(v))[2]);
  const raw = sw.map((s) => ({
    s,
    de: deltaE00(linToLab(lin(s.srgb)), linToLab(lin(p3Decode(s.srgb)))),
    cBefore: chroma(s.srgb),
    cAfter: chroma(p3Decode(s.srgb)),
  }));
  const f = (x: number) => x.toFixed(2);
  const report = (name: string, xs: number[]) =>
    say(
      `${name}: n=${xs.length} median ${f(quantile(xs, 0.5))} p90 ${f(quantile(xs, 0.9))} max ${f(Math.max(...xs))}`,
    );
  report(
    'raw, all 39 swatches (no normalisation) dE00',
    raw.map((r) => r.de),
  );
  const chromatic = raw.filter((r) => r.cBefore > 20);
  report(
    'raw, swatches with chroma > 20 (stored)',
    chromatic.map((r) => r.de),
  );
  say(
    `median chroma stored ${f(quantile(chromatic.map((r) => r.cBefore), 0.5))} -> corrected ${f(quantile(chromatic.map((r) => r.cAfter), 0.5))} (chroma change > 0 = stored value undercounts chroma: ${chromatic.filter((r) => r.cAfter > r.cBefore).length}/${chromatic.length} swatches)`,
  );
  const a = observations(sw, identity, 'white');
  const b = observations(sw, p3Decode, 'white');
  const dn = a.map((o, i) =>
    deltaE00(linToLab(o.measuredLin), linToLab(b[i].measuredLin)),
  );
  report('after white normalisation, the 28 fit observations dE00', dn);
  const ca = a.map((o) =>
    Math.hypot(linToLab(o.measuredLin)[1], linToLab(o.measuredLin)[2]),
  );
  const cb = b.map((o) =>
    Math.hypot(linToLab(o.measuredLin)[1], linToLab(o.measuredLin)[2]),
  );
  say(
    `normalised chroma median ${f(quantile(ca, 0.5))} -> ${f(quantile(cb, 0.5))}; chroma up for ${cb.filter((x, i) => x > ca[i]).length}/28`,
  );

  const dir = process.env.SIM_OUT ?? 'sims-out';
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/p3_effect.txt`, out.join('\n') + '\n');
});

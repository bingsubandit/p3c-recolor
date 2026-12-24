import { it } from 'vitest';
import modelJson from '../../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import {
  modelFromJson,
  cloneModel,
  type ModelJson,
} from '../../src/lib/lightmodel/model';
import {
  engineModel,
  engineObs,
  engineChannel,
} from '../../src/lib/lightmodel/engine';
// Common random numbers: the spread across seeds of a value against that of the difference between two nearby
// parameter values evaluated on the same seed.
it('crn', () => {
  const base = modelFromJson(modelJson as unknown as ModelJson);
  const up = cloneModel(base);
  for (const f of up.filaments) f.mut = f.mut.map((x) => x * 1.1) as any;
  const m0 = engineModel(base),
    m1 = engineModel(up);
  const sd = (v: number[]) => {
    const m = v.reduce((a, b) => a + b) / v.length;
    return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
  };
  for (const [slots, ratios] of [
    [[0], [1]],
    [
      [0, 3],
      [0.85, 0.15],
    ],
    [
      [0, 1, 2],
      [0.35, 0.35, 0.3],
    ],
    [
      [1, 2, 4],
      [0.3, 0.3, 0.4],
    ],
  ] as [number[], number[]][]) {
    const o0 = engineObs(m0, slots, ratios),
      o1 = engineObs(m1, slots, ratios);
    for (const ch of [0, 2]) {
      const a: number[] = [],
        d: number[] = [];
      for (let s = 0; s < 12; s++) {
        const v0 = engineChannel(m0, o0, ch, 4000, 50 + 13 * s).value,
          v1 = engineChannel(m1, o1, ch, 4000, 50 + 13 * s).value;
        a.push(v0);
        d.push(v1 - v0);
      }
      console.log(
        slots.join(''),
        'ch',
        ch,
        'sd(value)',
        sd(a).toExponential(2),
        'sd(difference, same seed)',
        sd(d).toExponential(2),
        'ratio',
        (sd(d) / sd(a)).toFixed(2),
        'mean diff',
        (d.reduce((x, y) => x + y) / d.length).toExponential(2),
      );
    }
  }
});

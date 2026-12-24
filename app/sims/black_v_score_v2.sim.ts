// Print V, V2 scoring (post-V1/README.md): one pass. v_meas = RK + q_meas (RW - RK) with the prediction's own
// reference colours and q_meas from measured-V2.json (pair normalisation, gamma 1), v_pred = prediction sample.lin;
// dE00 in Lab (the fit's observation function, fitv2/obsfn.ts). Reads only committed predictions and measured-V2.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';

const dir = '../project/test-prints/black-V/post-V1/';
it('score V2', () => {
  const meas = JSON.parse(
    readFileSync(dir + 'measured-V2.json', 'utf8'),
  ).readings as Record<string, number[]>;
  const out: Record<string, unknown> = {};
  for (const v of ['P0r', 'G0', 'G1', 'G2']) {
    const p = JSON.parse(readFileSync(`${dir}predictions-${v}.json`, 'utf8'));
    const rows: unknown[] = [];
    for (const o of p.observations) {
      if (!meas[o.id] || !meas[o.refs.k] || !meas[o.refs.w]) continue;
      const x = meas[o.id],
        k = meas[o.refs.k],
        w = meas[o.refs.w];
      const q = [0, 1, 2].map((c) => (x[c] - k[c]) / (w[c] - k[c]));
      const vm = [0, 1, 2].map(
        (c) => o.refK[c] + q[c] * (o.refW[c] - o.refK[c]),
      );
      rows.push({
        id: o.id,
        unit: o.label,
        backing: o.backing,
        depthMm: o.depthMm,
        view: o.id[0],
        q,
        dE00: deltaE00(
          linToLab(o.sample.lin),
          linToLab(vm as [number, number, number]),
        ),
        labPred: linToLab(o.sample.lin),
        labMeas: linToLab(vm as [number, number, number]),
      });
    }
    out[v] = rows;
  }
  writeFileSync('../scratch_tmp/score_v2.json', JSON.stringify(out, null, 1));
});

// Runtime of the card detector on a 12 MP photo, as a measured number (median of 5 runs, also written to the
// job summary). Run by the CI bench job (`npm run bench:card`); not a pass/fail test, because wall clock on a
// shared runner is not a correctness test. Accuracy on the same photo: cardDetect.slow.test.ts.
import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { planCard } from './card';
import { detectCard } from './cardDetect';
import { renderScene, upscale } from '../../../tests/helpers/cardScene';

const plan = planCard();
const sc = renderScene(plan, {
  width: 2000,
  height: 1500,
  roll: 17,
  yaw: 12,
  size: 0.6,
  background: 'table',
  noise: 2,
  seed: 4,
});
const big = upscale(sc.image, 2);

it('reports the detectCard runtime on a 12 MP photo', () => {
  detectCard(sc.image, plan); // warm-up (JIT)
  const runs: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    detectCard(big, plan);
    runs.push(performance.now() - t);
  }
  runs.sort((a, b) => a - b);
  const line = `card detection, ${big.width}x${big.height} (${((big.width * big.height) / 1e6).toFixed(1)} MP): median ${runs[2].toFixed(0)} ms, min ${runs[0].toFixed(0)} ms, max ${runs[4].toFixed(0)} ms (5 runs)`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n');
});

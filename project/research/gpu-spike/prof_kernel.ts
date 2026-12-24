import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { cases, input } from './common';
const N = 20000;
const all = {
  mut: true,
  alb: true,
  g: true,
  ri: true,
  rback: true,
  lambert: true,
};
// warm up
for (const c of cases) runKernel(input(c, 2000, 1));
console.log(
  'case | photons/s value-only | steps/photon | photons/s grad | grad/value time | value | sd(value) at 4000 from kernel variance',
);
for (const c of cases) {
  let t = performance.now();
  const o = runKernel(input(c, N, 11));
  const dv = performance.now() - t;
  t = performance.now();
  runKernel(input(c, N, 11, { grad: all }));
  const dg = performance.now() - t;
  const sd4000 = Math.sqrt((o.variance! * N) / 4000);
  console.log(
    [
      c.name,
      ((N / dv) * 1000).toFixed(0),
      (o.steps / N).toFixed(1),
      ((N / dg) * 1000).toFixed(0),
      (dg / dv).toFixed(2),
      o.value.toFixed(4),
      sd4000.toFixed(5),
    ].join(' | '),
  );
}

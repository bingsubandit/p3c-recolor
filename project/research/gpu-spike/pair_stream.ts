// The shipped f64 kernel and the f32 emulation on the WGSL's random stream (24-bit uniforms, 32-bit base), same
// seeds as run_spike.mjs. From app/, after make_f32_kernel.mjs: CASES=skin_over_W,skin_over_K npx tsx gpuscratch/pair_stream.ts
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
// @ts-expect-error generated JS without types
import { runKernel as runKernel32 } from './gen/kernel32.mjs';
import { cases, input } from './common';

const g = globalThis as Record<string, unknown>;
const fr = Math.fround;
const N = Number(process.env.N ?? 400000);
for (const name of (process.env.CASES ?? 'skin_over_W').split(',')) {
  const c = cases.find((x) => x.name === name)!;
  const row: string[] = [];
  for (const mode of ['shipped f64', 'f64 + 24-bit RNG', 'f32 + 24-bit RNG']) {
    g.__BASE32 = true;
    g.__F32_EPS = 1e-5;
    g.__F32_ACC = 'f64';
    g.__F32_OFF = mode !== 'f32 + 24-bit RNG';
    let m = 0;
    for (let s = 0; s < 4; s++) {
      const i = input(c, N, 7000 + s);
      if (mode === 'f32 + 24-bit RNG') {
        i.materials = {
          mut: Float64Array.from(i.materials.mut, fr),
          alb: Float64Array.from(i.materials.alb, fr),
          g: Float64Array.from(i.materials.g, fr),
        };
        i.ri = fr(i.ri);
        i.stack.zend = Float64Array.from(i.stack.zend, fr);
      }
      m += (mode === 'shipped f64' ? runKernel(i) : runKernel32(i)).value / 4;
    }
    row.push(`${mode} ${m.toFixed(5)}`);
  }
  console.log(
    `${name}, 4 x ${N} photons: ${row.join(', ')}, ref ${c.ref.value.toFixed(5)}`,
  );
}

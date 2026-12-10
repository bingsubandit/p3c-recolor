// Same-runner A/B timing of the photon loop: the TypeScript kernel before ac72d5f (sims/kernelTsOld.ts, a copy of
// kernel.ts at 51e8fc2) against the shipped Rust/WebAssembly runKernel, in one process on one runner.
// Inputs: the class rows of tests/fixtures/kernel-parity.json (geometry classes of the model), photons overridden.
// Env: PHOTONS (default 20000), GRADS=1|0 (all score-function gradients on as in the fixture, or value only), REPS (3).
// Output: $SIM_OUT/kernel_ab_<GRADS>.txt and .json. Parity: steps identical, value within MC noise (and in fact ~1e-9).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { cpus, availableParallelism } from 'node:os';
import { execSync } from 'node:child_process';
import { it } from 'vitest';
import { decodeInput } from '../tests/helpers/kernelParity';
import { runKernel as wasmKernel } from '../src/lib/lightmodel/v2/kernel';
import { runKernel as tsKernel } from './kernelTsOld';

const PHOTONS = Number(process.env.PHOTONS ?? 20000);
const GRADS = (process.env.GRADS ?? '1') === '1';
const REPS = Number(process.env.REPS ?? 3);
const out = process.env.SIM_OUT ?? '/tmp/kernel_ab';
const klass = (id: string) =>
  /F:(wall|skin)/.test(id)
    ? 'wall/skin (face)'
    : /roof/.test(id)
      ? 'roof'
      : 'top/wedge (flat)';

it('kernel A/B', () => {
  mkdirSync(out, { recursive: true });
  const fx = JSON.parse(
    readFileSync('tests/fixtures/kernel-parity.json', 'utf8'),
  );
  const rows: { id: string; input: any }[] = (fx.classes as [string, unknown][])
    .filter(([id]) => id.startsWith('class ') && id.endsWith('ch1'))
    .map(([id, j]) => {
      const input = decodeInput(j);
      input.photons = PHOTONS;
      if (!GRADS) delete input.grad;
      return { id, input };
    });
  const lines: string[] = [];
  const log = (s: string) => {
    lines.push(s);
    console.log(s);
  };
  let cpu = '';
  try {
    cpu = execSync(
      "lscpu | grep -E 'Model name|^CPU\\(s\\)|Thread|MHz|L3'",
    ).toString();
  } catch {}
  log(
    `cpu: ${cpus()[0]?.model}; availableParallelism ${availableParallelism()}; node ${process.version}\n${cpu}`,
  );
  log(
    `PHOTONS=${PHOTONS} GRADS=${GRADS ? 1 : 0} REPS=${REPS}, rows ${rows.length} (channel 1 of each class)`,
  );
  // warm-up (JIT, wasm instantiation)
  for (const r of rows.slice(0, 3)) {
    tsKernel({ ...r.input, seed: 999 });
    wasmKernel({ ...r.input, seed: 999 });
  }
  const per: Record<
    string,
    { ts: number; wasm: number; sTs?: number; sW?: number }
  > = {};
  const res: any[] = [];
  let worstZ = 0;
  let worstRel = 0;
  let stepsDiff = 0;
  for (const r of rows) {
    let tsMs = 0;
    let stepsTs = 0;
    let stepsW = 0;
    let wMs = 0;
    for (let k = 0; k < REPS; k++) {
      const inp = { ...r.input, seed: 1000 + k };
      // alternate the order to cancel drift
      let a: any, b: any, ta: number, tb: number;
      if (k % 2 === 0) {
        let t = performance.now();
        a = tsKernel(inp);
        ta = performance.now() - t;
        t = performance.now();
        b = wasmKernel(inp);
        tb = performance.now() - t;
      } else {
        let t = performance.now();
        b = wasmKernel(inp);
        tb = performance.now() - t;
        t = performance.now();
        a = tsKernel(inp);
        ta = performance.now() - t;
      }
      tsMs += ta;
      wMs += tb;
      stepsTs += a.steps;
      stepsW += b.steps;
      // roof rows: the TS copy predates the roof fix (3857c1f, aff4e5c: different physics, more steps), so no parity
      if (/roof/.test(r.id)) continue;
      const sd = Math.sqrt(a.variance ?? 0) || 1e-30;
      worstZ = Math.max(worstZ, Math.abs(a.value - b.value) / sd);
      worstRel = Math.max(
        worstRel,
        Math.abs(a.value - b.value) / Math.max(Math.abs(a.value), 1e-300),
      );
      if (a.steps !== b.steps) stepsDiff++;
    }
    const c = klass(r.id);
    per[c] ??= { ts: 0, wasm: 0 };
    per[c].ts += tsMs;
    per[c].wasm += wMs;
    res.push({
      id: r.id,
      tsMs: tsMs / REPS,
      wasmMs: wMs / REPS,
      speedup: tsMs / wMs,
      stepsTs,
      stepsW,
    });
    per[c].sTs = (per[c].sTs ?? 0) + stepsTs;
    per[c].sW = (per[c].sW ?? 0) + stepsW;
    log(
      `${r.id.padEnd(24)} ts ${(tsMs / REPS).toFixed(0).padStart(6)} ms  wasm ${(wMs / REPS).toFixed(0).padStart(6)} ms  x${(tsMs / wMs).toFixed(2)}  steps ts ${stepsTs} wasm ${stepsW}`,
    );
  }
  for (const [c, v] of Object.entries(per))
    log(
      `CLASS ${c.padEnd(20)} ts ${v.ts.toFixed(0)} ms  wasm ${v.wasm.toFixed(0)} ms  speed-up x${(v.ts / v.wasm).toFixed(2)}  ns/step ts ${((v.ts * 1e6) / v.sTs!).toFixed(1)} wasm ${((v.wasm * 1e6) / v.sW!).toFixed(1)}  per-step speed-up x${(v.ts / v.sTs! / (v.wasm / v.sW!)).toFixed(2)}`,
    );
  const T = Object.values(per).reduce((s, v) => s + v.ts, 0);
  const W = Object.values(per).reduce((s, v) => s + v.wasm, 0);
  log(
    `TOTAL ts ${T.toFixed(0)} ms  wasm ${W.toFixed(0)} ms  speed-up x${(T / W).toFixed(2)}`,
  );
  log(
    `PARITY (non-roof rows): worst |ts-wasm|/sd_MC ${worstZ.toExponential(2)}; worst relative diff ${worstRel.toExponential(2)}; rows with different steps ${stepsDiff}`,
  );
  const tag = GRADS ? 'grads' : 'value';
  writeFileSync(`${out}/kernel_ab_${tag}.txt`, lines.join('\n') + '\n');
  writeFileSync(
    `${out}/kernel_ab_${tag}.json`,
    JSON.stringify({ cpu, per, res, worstZ, worstRel, stepsDiff }, null, 1),
  );
});

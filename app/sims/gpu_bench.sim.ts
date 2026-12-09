// Speed of the photon kernel on GPU (WebGPU), native Rust and WebAssembly, on the
// representative configurations of tests/helpers/gpuEquiv.ts, and the time of one cost evaluation (a pass of all the
// kernel runs of the v3 plate, gradients on) at 64k and 1M photons.
// Env: BENCH_MODE=throughput|v1|sweep (default throughput), GPU_PHOTONS (1000000), CPU_PHOTONS (200000), REPS (3),
//      V1_PHOTONS (65536), V1_STRIDE (1: every k-th run of the pass is timed on the CPU backends and scaled by k),
//      V1_GRAD (1), NATIVE (path of the kernel_native binary, built from wasm/native/main.rs).
// Needs a WebGPU adapter. Prints a table; with SIM_OUT also writes bench_<MODE>.json.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  kernelRecorder,
  prepareKernel,
  runKernel,
} from '../src/lib/lightmodel/v2/kernel';
import { createGpuKernel } from '../src/lib/lightmodel/v2/gpu/kernelGpu';
import { nodeGpu } from '../src/lib/lightmodel/v2/gpu/gpuNode';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type { KernelInput } from '../src/lib/lightmodel/v2/types';
import { equivConfigs } from '../tests/helpers/gpuEquiv';
import {
  priorModel,
  simulateObs,
  drawTruth,
  anchorWhite,
} from '../tests/helpers/simObsV3';

const MODE = process.env.BENCH_MODE ?? 'throughput';
const REPS = Number(process.env.REPS ?? 3);
const NATIVE = process.env.NATIVE ?? '';

const now = () => performance.now();
const median = (a: number[]) =>
  [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

/** Writes the inputs in the format of wasm/native/main.rs and returns [best ns per run] from the native binary. */
function nativeTimes(inputs: Float64Array[], reps: number): number[] {
  if (!NATIVE) return inputs.map(() => NaN);
  const dir = mkdtempSync(join(tmpdir(), 'kn-'));
  const file = join(dir, 'in.bin');
  const parts: Buffer[] = [];
  const u64 = (n: number) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(n));
    return b;
  };
  parts.push(u64(inputs.length));
  for (const a of inputs) {
    parts.push(
      u64(a.length),
      Buffer.from(a.buffer, a.byteOffset, a.byteLength),
    );
  }
  writeFileSync(file, Buffer.concat(parts));
  const r = spawnSync(NATIVE, [file, String(reps)], { encoding: 'utf8' });
  return r.stdout
    .trim()
    .split('\n')
    .map((l) => Number(l.split(' ')[2]) / 1e6);
}

async function setup() {
  const api = await nodeGpu();
  if (!api) throw new Error('no WebGPU adapter');
  const gpu = (await createGpuKernel(api))!;
  return gpu;
}

it('gpu bench', async () => {
  const gpu = await setup();
  const rows: Record<string, unknown>[] = [];
  const log = (s: string) => console.log(s);
  log(`adapter ${gpu.adapterInfo}; MODE=${MODE}`);
  if (MODE === 'throughput' || MODE === 'sweep') {
    const gpuN = Number(process.env.GPU_PHOTONS ?? 1_000_000);
    const cpuN = Number(process.env.CPU_PHOTONS ?? 200_000);
    const only = process.env.ONLY
      ? new RegExp(process.env.ONLY)
      : /^(F:wall solo|F:roofF solo|F:skinK mix|F:skinW solo|T:top mix|T:wedgeW solo|F:wall mix \+planes \+anchor|F:skinK solo \+tail)$/;
    const cfgs = equivConfigs(gpuN, 3, only);
    if (MODE === 'sweep') {
      for (const c of cfgs.slice(0, 3)) {
        for (const per of [1, 2, 4, 8, 16, 32, 64, 128]) {
          const threads = Math.floor(gpuN / per);
          const input = prepareKernel({ ...c.input, seed: 5 }).input;
          await gpu.tallies(input, threads);
          const ts: number[] = [];
          for (let r = 0; r < REPS; r++) {
            const t0 = now();
            await gpu.tallies(input, threads);
            ts.push(now() - t0);
          }
          log(
            `${c.name.padEnd(28)} ${String(per).padStart(4)} photons/thread (${threads} threads): ${median(ts).toFixed(1)} ms = ${(gpuN / median(ts) / 1000).toFixed(2)} M photons/s`,
          );
        }
      }
      gpu.destroy();
      return;
    }
    log(
      `${'config'.padEnd(28)} ${'GPU'.padStart(9)} ${'native'.padStart(9)} ${'WASM'.padStart(9)}   M photons/s (GPU ${gpuN}, CPU ${cpuN} photons)`,
    );
    for (const c of cfgs) {
      const gIn = prepareKernel({ ...c.input, seed: 5 }).input;
      await gpu.tallies(gIn); // warm-up: pipeline compile
      const gt: number[] = [];
      for (let r = 0; r < REPS; r++) {
        const t0 = now();
        await gpu.tallies(gIn);
        gt.push(now() - t0);
      }
      const gps = gpuN / median(gt) / 1000;
      const cIn: KernelInput = { ...c.input, photons: cpuN, seed: 5 };
      runKernel({ ...cIn, photons: 2000 });
      const wt: number[] = [];
      for (let r = 0; r < REPS; r++) {
        const t0 = now();
        runKernel(cIn);
        wt.push(now() - t0);
      }
      const wps = cpuN / median(wt) / 1000;
      const nt = nativeTimes([prepareKernel(cIn).input], REPS)[0];
      const nps = cpuN / nt / 1000;
      rows.push({ config: c.name, gpuMps: gps, nativeMps: nps, wasmMps: wps });
      log(
        `${c.name.padEnd(28)} ${gps.toFixed(2).padStart(9)} ${nps.toFixed(3).padStart(9)} ${wps.toFixed(3).padStart(9)}`,
      );
    }
  }
  if (MODE === 'v1') {
    const P = Number(process.env.V1_PHOTONS ?? 65536);
    const stride = Number(process.env.V1_STRIDE ?? 1);
    const grad = (process.env.V1_GRAD ?? '1') === '1';
    const prior = priorModel();
    const truth = anchorWhite(drawTruth(prior, 91));
    const sim = simulateObs({ truth, photons: 200, noise: 0.004 });
    const seen = new Set<string>();
    const items = sim.obs.filter((o) => {
      const k = JSON.stringify([o.recipe, o.geometry]);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const recorded: KernelInput[] = [];
    kernelRecorder.sink = (i) => recorded.push({ ...i, photons: P });
    items.forEach((o, i) =>
      predictObs(prior, o.recipe, o.geometry, {
        photons: 20,
        seed: 100 + i,
        grad,
      }),
    );
    kernelRecorder.sink = undefined;
    log(
      `one cost evaluation = ${items.length} predictions = ${recorded.length} kernel runs of ${P} photons (gradients ${grad ? 'on' : 'off'}), ${((recorded.length * P) / 1e6).toFixed(1)} M photons`,
    );
    // GPU: every run, one after the other
    const inputs = recorded.map((r) => prepareKernel(r).input);
    await gpu.tallies(inputs[0]);
    const g0 = now();
    for (const a of inputs) await gpu.tallies(a);
    const gSeq = now() - g0;
    let gPipe = NaN;
    if (P <= 262144) {
      const p0 = now();
      await Promise.all(inputs.map((a) => gpu.tallies(a)));
      gPipe = now() - p0;
    }
    // CPU backends: every stride-th run, scaled
    const sub = inputs.filter((_, i) => i % stride === 0);
    const subIn = recorded.filter((_, i) => i % stride === 0);
    const w0 = now();
    for (const r of subIn) runKernel(r);
    const wasm = (now() - w0) * stride;
    const nat = nativeTimes(sub, 1).reduce((a, b) => a + b, 0) * stride;
    log(
      `GPU sequential ${(gSeq / 1000).toFixed(2)} s${Number.isNaN(gPipe) ? '' : `, GPU pipelined ${(gPipe / 1000).toFixed(2)} s`}; native Rust (1 thread) ${(nat / 1000).toFixed(2)} s; WASM (1 thread) ${(wasm / 1000).toFixed(2)} s${stride > 1 ? ` (every ${stride}th run timed, scaled)` : ''}`,
    );
    rows.push({
      P,
      runs: recorded.length,
      gpuSeqS: gSeq / 1000,
      gpuPipeS: gPipe / 1000,
      nativeS: nat / 1000,
      wasmS: wasm / 1000,
      stride,
    });
  }
  if (process.env.SIM_OUT) {
    mkdirSync(process.env.SIM_OUT, { recursive: true });
    writeFileSync(
      join(process.env.SIM_OUT, `bench_${MODE}.json`),
      JSON.stringify(rows, null, 1),
    );
  }
  gpu.destroy();
}, 7_200_000);

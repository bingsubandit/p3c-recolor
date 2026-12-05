# GPU spike (research only, not shipped)

Evidence for `project/research/gpu-acceleration.md`. Nothing here is imported by the app.

## WebGPU kernel

- `kernel1d.wgsl`: value-only WGSL port of `runKernel` (one channel, one geometry). Face, top and transmit modes and the backing chain are ported; windows, z-cores and gradients are not.
- `host.js`: browser host (buffers, dispatch, f64 final sums).
- `run_spike.mjs`: runs it in headless Chromium on the SwiftShader (CPU) adapter against `app/tests/fixtures/kernel_v2_ref.json`. From `app/`: `node ../project/research/gpu-spike/run_spike.mjs 400000 4`. SwiftShader timings say nothing about a real GPU.

## f32 emulation of the CPU kernel

- `make_f32_kernel.mjs` writes a copy of `kernel.ts` in which every float result is rounded with `Math.fround`; integer RNG and seed arithmetic is untouched. `rng32.mjs` is its RNG (24-bit uniforms, as the WGSL). From `app/`: `node ../project/research/gpu-spike/make_f32_kernel.mjs gpuscratch/gen/kernel32.mjs`.
- `make_instr_kernel.mjs` writes a copy that records steps per photon: `node ../project/research/gpu-spike/make_instr_kernel.mjs gpuscratch/gen/kernelInstr.ts`.

## Measurement scripts

Copy `*.sim.ts`, `common.ts` and `vitest.config.ts` into `app/gpuscratch/` (gitignore it or delete it after), generate the two kernels above, then from `app/`: `SIM_OUT=/some/dir npx vitest run -c gpuscratch/vitest.config.ts gpuscratch/<name>.sim.ts`.

| Script                                                          | Measures                                                                                | Time on the 4-core box |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------- |
| `prof_kernel.ts` (run with `npx tsx gpuscratch/prof_kernel.ts`) | kernel photons/s and steps/photon on the reference cases                                | 0.5 min                |
| `prof_fit.sim.ts`                                               | one fit pass: kernel vs overhead (`BM=patch` or `BM=physical`)                          | 1.5 min / 3 min        |
| `fullfit.sim.ts`                                                | a whole v2 fit on 4 worker threads                                                      | 3 min                  |
| `noise.sim.ts`                                                  | Monte Carlo noise in dE00 at several photon counts                                      | 2 min                  |
| `diverge.sim.ts`                                                | steps per photon and SIMT lane efficiency of three GPU schedules                        | 0.5 min                |
| `pair_stream.ts` (`npx tsx`)                                    | shipped f64 vs f32 emulation on the WGSL's random stream, same seeds as `run_spike.mjs` | 2 min per case         |
| `f32.sim.ts`                                                    | f32 vs f64: values against the reference, paired runs, gradients                        | about 15 min           |

Raw outputs of the runs quoted in `gpu-acceleration.md` are in `results/` (`spike_400k_before_normalize.txt` is the WGSL run without the direction renormalisation).

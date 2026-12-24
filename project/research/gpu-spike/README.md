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

## Benchmark page for Maia (M1)

`app/bench/gpu.html` with `app/src/bench/` (`gpu.ts` page logic, `gpuHost.ts` WebGPU host, `kernel1d.wgsl` the benchmark's own copy of the spike kernel with EPS 1e-5 mm as a uniform, `cpu.worker.ts` the shipped `runKernel`). Built as its own single-file page by `app/vite.bench.config.ts` after the app (`npm run build`), so Pages serves it at `<site>/bench/gpu.html`; the app does not link to it. Locally: `npm run dev` in `app/`, open `/bench/gpu.html`.

One button. It reports the WebGPU adapter (or says plainly that WebGPU is missing and then measures the CPU only), runs the 9 ported reference cases of `kernel_v2_ref.json` (windows and z-cores are not ported) x 4 seeds at an auto-sized photon count (about 60 s on the CPU pool of `navigator.hardwareConcurrency` workers, each GPU variant capped at 0.9x that) on the CPU and on both GPU variants, and prints a plain-language block (copy button) plus a JSON download. Parity: z = (GPU mean - CPU mean) / combined standard error over the seeds, pass when every |z| < 4; z against the reference is in the JSON. A last step runs one large dispatch per variant for the GPU's peak photons/s. No network requests. Query parameters for tests: `?photons=N&seeds=S&budget=seconds&qlane=N`.

Two kernel variants share the photon code (`start_photon`, `step`) in `kernel1d.wgsl`: `main` (one photon per thread; a lane runs its photons one after another) and `main_queue` (shared queue: a workgroup owns `per_thread x 64` consecutive photons and a lane that finishes takes the next from an `atomic<u32>` in workgroup memory; at least `qlane` = 32 photons per lane, so few photons launch fewer lanes). Same per-photon random stream, so both see the same photons. Step counters: each lane counts its steps, a workgroup atomic sums them (`counts`, 2 u32 per workgroup, summed in f64 on the CPU), giving steps/s next to photons/s, and `64 x longest lane` per workgroup, giving lane use = steps / slots. Optional `record` writes the steps of every photon; `laneModel.ts` turns them into modelled lane use of both schedules (needs no real GPU; unit test `laneModel.test.ts`). The CPU/GPU speed ratio uses photons/s over the same jobs.

Headless SwiftShader (Chromium 159, 4 cores, `?photons=40000&seeds=1`): parity PASS for both variants (max |z| 0.0 to 0.1). Modelled lane use 30 % one photon per thread (the in-kernel count also reads 30 %, which validates the model) and 93 % shared queue. The in-kernel count of the queue reads 6 % on SwiftShader: it runs the lanes of a workgroup one batch after another, so the first batch drains the queue; that figure is an artifact of the software adapter and only means something on a real GPU. SwiftShader speeds are not GPU speeds.
Headless check: build, then serve `app/dist/bench/gpu.html` on localhost with Playwright Chromium flags `--no-sandbox --enable-unsafe-webgpu --use-webgpu-adapter=swiftshader`.

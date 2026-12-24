# GPU (WebGPU) acceleration of the light-model kernel

Dec 5, 2026. Question from Maia: should the Monte Carlo kernel of the v2 light model run on the GPU in the browser? Scripts, the WGSL spike and raw outputs: `gpu-spike/`. Nothing in the app, tests or fitted constants was changed.

## Conclusion: measure first, then go

The kernel ports to WebGPU, and f32 is not a blocker. An f32 emulation of the full kernel (values and every gradient) matches the f64 kernel and the Python reference within Monte Carlo noise, with one change: the boundary nudge `EPS` goes from 1e-9 mm (below f32 resolution) to 1e-5 mm. A WGSL port of the value path runs on a software WebGPU adapter (SwiftShader) in this container and reproduces the 9 reference cases it covers within noise, and the shipped CPU kernel on the same random numbers, once the photon direction is renormalised after each scatter (without that, a white skin read 0.2 % low: GPU `sin` and `cos` are loose).

What cannot be known here is the speed on a real GPU, and that decides the case. My estimate for a laptop or desktop GPU is 5-50x the browser's CPU worker pool, from a back-of-envelope model, not a measurement. So the next steps are two measurements: a 5-minute benchmark page Maia runs on her own machine (spec below), and a photon-scaling run of the fit on GitHub Actions. Then go or no-go against a rule set now: go if the batched GPU path is at least 10x her CPU pool on the fit-pass batch with parity, and the fit's seed spread falls with photons.

Why it is worth it if the speed is there:

- Time: almost all of the cost is the kernel (99.4 % of a fit pass); worker messaging, copies and allocation are below 1 %. The fit takes about 2 min and a v2 table bake about 2.5 min, so the kernel is the only lever.
- Accuracy: Monte Carlo noise at the shipped photon counts is 0.7-0.9 dE00 median, 2.0-2.2 p90, per prediction. This is small next to the model error (calibrated check print: 3.7 median). The larger effect is likely in the fit: at 4000 photons the fitted model moves 2.7-6.5 dE00 between seeds (handoff of Dec 4), and the benchmark's own fits were "a seed lottery" until photons went up. More photons at the same wall time should shrink that (to be measured), and the box kernel of the backlog (1.5-2x the cost) becomes affordable.

## 1. Where the time goes today

All numbers are from this 4-core box, Node 22 (V8), one thread unless stated. Scripts in `gpu-spike/`.

### Kernel throughput (reference cases)

Single thread, 20 000 photons, value only and with all gradient flags (`gpu-spike/prof_kernel.ts`; the cases of `kernel_v2_ref.json`, default majorant):

| Case               | photons/s, value | steps/photon | photons/s, gradients | gradient/value time |
| ------------------ | ---------------- | ------------ | -------------------- | ------------------- |
| wall90_cavity      | 338 942          | 33.3         | 240 267              | 1.41                |
| wall90_mirror      | 357 304          | 33.3         | 367 232              | 0.97                |
| skin_over_K        | 160 883          | 110.3        | 150 265              | 1.07                |
| skin_over_W        | 42 219           | 369.1        | 40 693               | 1.04                |
| skin_zcore         | 76 556           | 220.2        | 71 537               | 1.07                |
| roof45_psi30       | 364 299          | 29.4         | 344 463              | 1.06                |
| roof45_psi0_mirror | 298 487          | 24.6         | 392 309              | 0.76                |
| top_cavity_1mm     | 574 930          | 17.2         | 341 425              | 1.68                |
| top_psi45_lambert  | 381 975          | 15.0         | 388 807              | 0.98                |
| top_transmit       | 173 909          | 111.6        | 194 895              | 0.89                |
| wedge_t0.2_K       | 364 286          | 52.9         | 352 739              | 1.03                |
| wedge_t0.2_W       | 69 802           | 279.6        | 67 099               | 1.04                |
| wedge_t1.6_K       | 52 647           | 446.5        | 51 206               | 1.03                |
| wedge_t1.6_W       | 31 331           | 692.0        | 30 529               | 1.03                |

The cost is per step, 11-22 M steps/s; photons/s only reflects how far photons wander (white and thick translucent stacks are slow). The score-function gradients are almost free (median ratio 1.04). Timings of single runs carry some JIT noise.

### One fit pass

Synthetic full plate v3 (`simObsV3`, all units and wedge groups: 128 observations, 140 unique predictions, 420 kernel runs), prior model, 4000 photons, gradients on, in-thread `evalRequest` (`prof_fit.sim.ts`):

| Item                                                   | patch black model  | physical black model |
| ------------------------------------------------------ | ------------------ | -------------------- |
| pass wall time, 1 thread                               | 22.0 s             | 102.1 s              |
| photon steps                                           | 3.14e8             | 1.45e9               |
| steps/s                                                | 14.3 M             | 14.2 M               |
| of which the 420 likelihood-ratio kernel runs          | 21.87 s (99.4 %)   | 23.6 s (23 %)        |
| finite-difference runs (dK, dC, hW, hC, 8 per channel) | 0                  | about 78 s (77 %)    |
| building kernel inputs (materials, layouts)            | 0.019 s            | 0.014 s              |
| `structuredClone` of request / results (worker copy)   | 0.36 ms / 0.67 ms  | 0.36 ms / 0.84 ms    |
| request + results as JSON                              | 195 KB             | 207 KB               |
| residuals and Jacobian in the engine                   | 19 ms              | 33 ms                |
| per prediction (RGB), median / p90 / max               | 61 / 538 / 1066 ms | 80 / 536 / 1075 ms   |

Overhead outside the kernel (allocation, input building, worker messaging, Float64Array copies, the engine) is under 1 % of a pass. The physical black model costs 4.6x per pass because its four stack-geometry derivatives are central finite differences (two extra runs each, per channel, for every mixed recipe).

### A whole fit

`runFitV2` on 4 Node worker threads (`fullfit.sim.ts`, patch, same synthetic plate, defaults: 4000 photons, max 12 iterations, rescore at 3x):

- 127.5 s wall, 15 passes (13 fit, 2 rescore at 12 000 photons), 5.67e9 photon steps (44 M steps/s on 4 workers, 11 M per worker). Every pass evaluates values and gradients: 15 x 140 predictions x 3 channels = 6300 kernel runs.
- 4 accepted iterations; then 8 rejected trials in a row at a cost of 123.6 until `maxReject` (8) stopped the loop. Those 8 passes are about 50 s, 40 % of the wall time. At 4000 photons the gradient is too noisy for a descent near the optimum. This is a fit-design question, not a GPU one: see "Not GPU" below.
- The fit's own `mcFloor` (median dE00 between two independent 12 000-photon evaluations) came out 0.51.

The browser uses `hardwareConcurrency - 1` workers (1-8), so on a 4-core machine the browser fit is slower than this (3 workers).

### The v2 table bake (WS10, not yet wired)

120 recipes of the 5-filament 5 % grid x (90, 60, 30, 10 degrees, top), prior model, 4000 photons: 45.8 ms per RGB prediction, single thread. The full grid (1905 recipes x 5 angles) is then about 436 CPU-s, about 2.5 min on 3 workers. The legacy bake is 386 CPU-s (`bake.ts` comment). The bake is the largest single block of kernel work in the app.

### Monte Carlo noise and the error budget

From the kernel's own variance outputs (delta method; checked against the seed-to-seed variance of 12 plate predictions x 3 channels x 16 seeds at 4000 photons: ratio median 0.94, p10 0.69, p90 1.60), scaled as 1/N, propagated to dE00 by sampling (`noise.sim.ts`). "Single" is one estimate against the exact value, "pair" two independent estimates (the fit's `mcFloor` definition).

Plate v3 predictions (140, prior model), dE00 median / p90:

| Photons | single      | pair         | Used by                                 |
| ------- | ----------- | ------------ | --------------------------------------- |
| 250     | 2.68 / 7.44 | 3.79 / 10.87 | see-through preview, parts thicker 8 mm |
| 500     | 1.93 / 5.49 | 2.70 / 7.66  | see-through preview (`PREVIEW_PHOTONS`) |
| 3000    | 0.80 / 2.29 | 1.11 / 3.21  | legacy calibration dialog fit           |
| 4000    | 0.70 / 1.98 | 0.95 / 2.70  | v2 fit (`DEFAULT_PHOTONS`)              |
| 6000    | 0.54 / 1.66 | 0.81 / 2.36  | legacy final fit, bake cap              |
| 12 000  | 0.40 / 1.15 | 0.57 / 1.57  | v2 rescore                              |
| 40 000  | 0.21 / 0.62 | 0.31 / 0.88  | 10x the fit                             |
| 120 000 | 0.13 / 0.36 | 0.18 / 0.50  | 30x the fit                             |

Bake predictions (the 600 above), dE00 median / p90:

| Photons | single      | pair        |
| ------- | ----------- | ----------- |
| 500     | 2.66 / 6.11 | 3.64 / 8.81 |
| 4000    | 0.93 / 2.24 | 1.30 / 3.17 |
| 40 000  | 0.30 / 0.73 | 0.42 / 1.04 |
| 120 000 | 0.17 / 0.42 | 0.24 / 0.59 |

The benchmark (`tools/bench.py`, fast mode) uses 20 000 evaluation and 30 000 inversion photons; its comment records that 2000 / 1000 / 500 were "a seed lottery (fitting-set median 6.5-10.7 across seeds)" and that 20 000 / 30 000 / 2000 brought the seed spread to about 0.3.

How this enters the error budget:

- Per prediction, 10x photons cuts the noise by sqrt(10): fit predictions 0.70 to 0.21 median (1.98 to 0.62 p90); bake 0.93 to 0.30 (2.24 to 0.73).
- Against the measured model error this is small: the calibrated check-print median is 3.68 (`data/benchmark/results.md`), and independent noise of 0.9 adds roughly in quadrature (sqrt(3.68^2 - 0.93^2) = 3.56), so removing the bake noise moves the median by about 0.1. The tail matters more: p90 2.2 of pure noise on some recipes is visible in a preview.
- The fit is where photons matter most: a fit at fixed seeds settles on the noise of its own predictions. The seed-to-seed shift of the fitted predictions, 2.7-6.5 dE00 at 4000 photons (handoff Dec 4, robustness study), is larger than the per-prediction noise and of the order of the model error. How fast it falls with photons was not measured here (next steps, M2).

## 2. Is the kernel GPU-friendly?

### Structure

- Independent photons with a counter-based stream: each photon reseeds the xoshiro128** state from `base + imul(it + 1, 0x9e3779b1)` (`kernel.ts` line 351). Pure u32 arithmetic, identical in WGSL. A GPU thread can trace photon `it` with the same random numbers as the CPU, and the result does not depend on thread scheduling. This is the single most GPU-friendly property, and it keeps the fit's common random numbers.
- Per-photon state is small: position (x, z), direction (3), weight, entry weight, inside flag, RNG state (4 u32), plus, with gradients, score vectors of 3 x nm + 3 floats (nm = 5 kernel materials on the plate with the patch model, up to 9 with the physical model).
- The geometry is tiny and read-only: a compiled region list (at most a few regions), a sub-layer stack of 2-3 entries, 5-9 materials. It fits in a uniform or small storage buffer. `regionOf` and `matAt` are short linear scans.
- Control flow is the problem. Steps per photon are heavy-tailed: over the plate's 420 kernel runs x 4096 photons, mean 186, median 37, p90 307, p99 2893, max 34 238 (`diverge.sim.ts`). Within a step the branches differ too (void flight, free gap, facet hit with Fresnel roulette, null collision, real collision, Lambert return, roulette).
- Tallies are sums over photons of a handful of products: no atomics needed (WGSL has no float atomics). Per-thread partial sums, a workgroup tree reduction, and an f64 sum of the per-workgroup partials on the CPU. The control-variate correction (`cvU`, `cvA`, `cvB`) is also a set of plain sums and is applied after the reduction exactly as now.
- `MAX_STEPS` 400 000 per photon and `firstChange`'s 600-iteration loop are bounded, but one dispatch must stay well under the OS GPU watchdog (about 2 s on Windows): dispatches have to be chunked.

### SIMT divergence, measured from the CPU step counts

Lane efficiency (useful steps / issued lane-steps) for 32-lane warps, from the per-photon step counts of the plate runs:

| Schedule                                                                | K = 16 | K = 64 | K = 128 |
| ----------------------------------------------------------------------- | ------ | ------ | ------- |
| one photon per lane                                                     | 0.128  | 0.128  | 0.128   |
| K photons per lane in an outer loop (each iteration waits for the warp) | 0.128  | 0.128  | 0.128   |
| one flattened step loop, lane restarts from its own queue of K photons  | 0.436  | 0.630  | 0.715   |
| one flattened step loop, lanes take the next photon of a shared queue   | 0.627  | 0.864  | 0.927   |

A direct port (one photon per thread, as in the spike) wastes about 87 % of the lanes on the long tail. The fix is the standard "photon regeneration" structure: a single loop over steps in which a lane that finishes starts the next photon from a workgroup queue (an `atomic<u32>` counter in workgroup memory). Branch divergence within a step comes on top and was not measured (needs a real GPU).

### Precision: f32 is enough, with two rules

WebGPU has f32 only (`shader-f16` is optional and lower). `make_f32_kernel.mjs` builds a copy of `kernel.ts` in which every float arithmetic result, `Math.*` call and compound assignment is rounded with `Math.fround`; inputs are rounded to f32; the RNG keeps its u32 arithmetic and returns 24-bit uniforms (exact in f32 and never 1.0: a plain `fround` of the 32-bit fraction can round to 1.0, and `-log(1 - u)` is then infinite). Variants: `EPS` 1e-9 (as shipped) or 1e-5 mm; accumulators across photons in f64 (a GPU tree reduction) or naive f32; plus random errors of up to 4 ulp on `sqrt`, `log`, `sin`, `cos` (GPU builtins are not correctly rounded).

Value parity against the Python reference, 8 seeds x 25 000 photons per case, z = (mean - ref) / sqrt(sd^2 / 8 + se_ref^2) (`f32.sim.ts`; the shipped test passes when |mean - ref| < 3 se + 0.4 % of ref). "f64, 24-bit RNG" is the f64 kernel on the 24-bit stream, so the f32 columns can be compared with it path for path:

| Case               | f64 (shipped) | f64, 24-bit RNG | f32, EPS 1e-9 (steps/photon) | f32, EPS 1e-5 | f32, 1e-5, 4-ulp builtins | f32, 1e-5, naive f32 sums |
| ------------------ | ------------- | --------------- | ---------------------------- | ------------- | ------------------------- | ------------------------- |
| wall90_cavity      | -1.16         | 0.21            | 0.21 (33.6)                  | 0.15          | 0.15                      | 0.15                      |
| wall90_mirror      | -1.12         | 0.25            | 0.25 (33.6)                  | 0.18          | 0.18                      | 0.18                      |
| skin_over_K        | -0.05         | -1.68           | -1.66 (110.3)                | -1.69         | -1.70                     | -1.69                     |
| skin_over_W        | -1.14         | -2.15           | -2.15 (369.0)                | -2.14         | -2.14                     | -2.14                     |
| skin_zcore         | -1.04         | -1.55           | -1.54 (220.2)                | -1.54         | -1.53                     | -1.54                     |
| roof45_psi30       | 0.70          | -0.17           | -0.92 (38.0)                 | -0.22         | -0.22                     | -0.22                     |
| roof45_psi0_mirror | -0.06         | -2.58           | -3.59 FAIL (25.2)            | -2.64         | -2.64                     | -2.65                     |
| top_cavity_1mm     | -0.45         | -2.54           | -2.54 (17.2)                 | -2.54         | -2.54                     | -2.55                     |
| top_psi45_lambert  | -2.46         | -1.88           | -1.88 (15.1)                 | -1.88         | -1.87                     | -1.88                     |
| top_transmit       | 0.90          | 0.19            | 0.19 (110.9)                 | 0.19          | 0.19                      | 0.17                      |
| wedge_t0.2_K       | 0.65          | -0.14           | -0.14 (52.9)                 | -0.14         | -0.14                     | -0.14                     |
| wedge_t0.2_W       | -1.07         | -0.66           | -0.67 (280.6)                | -0.67         | -0.66                     | -0.67                     |
| wedge_t1.6_K       | -0.08         | -0.56           | -0.56 (443.3)                | -0.56         | -0.56                     | -0.56                     |
| wedge_t1.6_W       | -0.35         | -0.79           | -0.79 (684.5)                | -0.79         | -0.80                     | -0.79                     |
| rms z / max abs z  | 1.01 / 2.46   | 1.42 / 2.58     | 1.58 / 3.59                  | 1.42 / 2.64   | 1.42 / 2.64               | 1.42 / 2.65               |

The f64 kernel on the 24-bit stream already has rms z 1.42 (two cases at -2.5 on 8 seeds); the f32 columns with EPS 1e-5 reproduce that column to 0.07 in z, so the spread is the sample, not the rounding. With EPS 1e-9 one case fails the shipped test.

Paired runs, the same seeds and 24-bit stream, f64 arithmetic against f32 (EPS 1e-5), 16 seeds x 4000 photons:

- Top-mode and wedge cases: the same value in 11-16 of 16 runs (to 1e-6 relative); differences 1e-9 to 1e-5.
- Face-mode cases: paths part (0-2 of 16 identical), mean differences -9e-5 to +1e-5 (wall90 -9e-5, t -2.1, that is -0.08 %, about 0.02 L* at that level), variance ratio 0.9994-1.0009, steps ratio 0.9999-1.0003.
- At 4 x 400 000 photons on the stream the WGSL uses: skin_over_W 0.35027 in both f64 and f32, skin_over_K 0.22177 in both, against 0.35028 and 0.22177 for the shipped kernel at the same seeds.

Accumulators: one run of 1 000 000 photons with naive sequential f32 sums moved the value by -0.021 % (wall90_mirror) and +0.013 % (top_psi45_lambert), below 0.1 standard error. A tree reduction costs nothing on a GPU, so use it anyway.

Gradients (likelihood-ratio and pathwise, all flags, control variate on, `lambertWeight` on; the four geometries and materials of `kernel.test.ts`, fixed majorant 70; 16 seeds x 12 000 photons each for f64 and f32, independent seeds): 45 outputs (value, dMut, dAlb, dG per material, dRi, dRback, dLambert), z of the f32 - f64 mean difference: rms 0.86, max abs 1.85, none above 3. Example, translucent wall over mirror: dRi -0.368 (f64) vs -0.369 (f32), dAlb0 0.598 vs 0.598, dMut1 -0.00547 vs -0.00557.

Reading:

- `EPS` must change. The CPU kernel nudges positions by 1e-9 mm after boundary crossings; in f32 at x around 1 mm that nudge is below one ulp (1.2e-7) and is lost. On the 45-degree staircase this changed photon paths (roof45_psi30: 38.0 steps/photon instead of 29.5, value 0.0711 vs 0.0716 on the same random stream). With `EPS` = 1e-5 mm the f32 kernel follows the f64 paths (29.5 steps, 0.0716). 1e-3 mm is too large (wall90_mirror 0.1085 vs 0.1117, -2.9 %). So the GPU kernel uses 1e-5 mm, and the CPU kernel should use the same value so both backends share one definition (on the f64 kernel 1e-5 changed no value at 4 decimals in the three cases checked).
- Accumulators: not an issue at these counts; per-thread f32 partials, a workgroup tree reduction and a final f64 sum on the CPU keep it so at 10^7 photons and more.
- Builtins: the emulated 4-ulp errors on `sqrt`, `log`, `sin`, `cos` changed nothing. Real GPU builtins can be much looser: Vulkan bounds `sin` and `cos` only to an absolute error of 2^-11 inside [-pi, pi], and SwiftShader documents that it optimises to that bound (whether the WGSL text says the same was not checked). The spike met exactly this on SwiftShader (section 4): renormalise the direction after each scatter.

## 3. Platform reality

### Browsers (December 2026)

From the gpuweb implementation-status wiki (last edited Oct 2, 2026) and web.dev:

- Chrome and Edge: Windows, macOS, ChromeOS since 113; Android 12+ (ARM, Qualcomm, Intel GPUs) since 121; Linux: Intel Gen12+ since 144, NVIDIA on Wayland since 147, other Linux behind a flag.
- Safari: on by default in Safari 26 (macOS Tahoe 26, iOS 26, iPadOS 26, visionOS 26). Older Safari has none.
- Firefox: Windows since 141; macOS on Apple Silicon since 145 (macOS 26+) and 147 (all macOS); Linux Nightly only (expected in 2026); Android off by default.

So a CPU path stays mandatory (Firefox on Linux and Android, Safari before 26, many Linux Chrome setups, devices whose adapter request fails or whose GPU is blocklisted).

### This container

- No GPU (`/dev/dri` absent, no `nvidia-smi`).
- Headless Chromium 159.0.8154.6 from Playwright (`/opt/pw-browsers`) gives a WebGPU adapter "google / swiftshader" (software, on the CPU) with `--no-sandbox --enable-unsafe-webgpu --use-webgpu-adapter=swiftshader`, but only from a secure context: a `data:` URL has no `navigator.gpu`; `http://localhost` works. No `shader-f16`; `maxComputeInvocationsPerWorkgroup` 256.
- Can be measured here: WGSL compiles, and the port's correctness against the reference (SwiftShader executes the real shader). Cannot be measured here: any GPU speed. SwiftShader runs on the same 4 CPU cores and is slower than V8 (the ms/run column below).

## 4. Feasibility spike

`gpu-spike/kernel1d.wgsl` (value only, one channel, one geometry; face, top and transmit modes; solid, cavity and infill backings; mirror, escape and Lambert terminals; Henyey-Greenstein; no windows, z-cores or gradients) with `host.js` (buffers, dispatch, f64 final sums) and `run_spike.mjs` (Playwright, SwiftShader). One photon per thread (several per thread in sequence), 64-thread workgroups, 16 384 threads, the CPU kernel's photon streams (24-bit uniforms), `EPS` 1e-5 mm, direction renormalised after each scatter. Against `kernel_v2_ref.json` at 4 seeds (7000-7003) x 400 000 photons, z = (mean - ref) / combined standard error (the kernel's variance estimate and the reference's se):

| Case               | WGSL (SwiftShader) | shipped CPU kernel, same seeds | reference | z vs reference | ms per 400 000-photon run (SwiftShader) |
| ------------------ | ------------------ | ------------------------------ | --------- | -------------- | --------------------------------------- |
| wall90_cavity      | 0.11113            | 0.11116                        | 0.11125   | -0.29          | 3773                                    |
| wall90_mirror      | 0.11113            | 0.11116                        | 0.11122   | -0.22          | 3615                                    |
| skin_over_K        | 0.22179            | 0.22177                        | 0.22119   | 1.23           | 11 227                                  |
| skin_over_W        | 0.35029            | 0.35028                        | 0.35070   | -0.94          | 36 989                                  |
| roof45_psi30       | 0.07071            | 0.07074                        | 0.07095   | -1.03          | 3072                                    |
| roof45_psi0_mirror | 0.05956            | 0.05958                        | 0.05985   | -1.14          | 2516                                    |
| top_cavity_1mm     | 0.03052            | 0.03052                        | 0.03056   | -0.42          | 2027                                    |
| top_psi45_lambert  | 0.03618            | 0.03618                        | 0.03615   | 0.31           | 1705                                    |
| top_transmit       | 0.47523            | 0.47521                        | 0.47517   | 0.13           | 11 214                                  |

rms z 0.76, max abs z 1.23 over the 9 cases. Because the WGSL uses the CPU kernel's photon streams, it can also be compared run for run with the shipped kernel at the same seeds: the largest difference is 3e-5 (0.04 %), far inside one standard error (1.4e-4 to 2.8e-4 for these means). The windows and z-cores (skin_zcore, the four wedge cases) are not ported.

The first run, without renormalising the direction after each scatter, read skin_over_W 0.34955 (z -2.62) while the CPU kernel, and the f32 emulation on exactly the GPU's random stream, read 0.35027-0.35028 (`pair_stream.ts`). Keeping the `sin`/`cos` arguments inside [-pi, pi] alone did not change it (0.34955); `normalize()` after the scatter did (0.35029), on every case. White skins scatter about 150 times per photon, so a small loss of unit length per scatter (loose `sin`/`cos`, approximate division and `sqrt`) adds up. The f32 emulation with correctly rounded operations did not show it: emulation is necessary evidence, not sufficient, and every GPU port must be checked on a real WebGPU implementation against the fixtures.

SwiftShader runs the shader on the 4 CPU cores and was about 3x slower than one V8 thread (wall90: 3.6 s for 400 000 photons against about 1.1 s); this says nothing about GPU speed.

The WGSL compiled at the first attempt. It is a line-by-line port of the value path; for gradients and the features not ported, the f32 emulation is the evidence.

## 5. Recommendation and plan

### Expected gain, with the assumptions stated

- CPU today: the browser runs `hardwareConcurrency - 1` workers (1-8) at about 11-14 M steps/s each in V8 on this box; assume 1-2x that per core on Maia's machine. Pool: roughly 0.05-0.2 G steps/s.
- GPU, an estimate only: a step costs about 150-300 GPU instructions (one `log`, 2-4 RNG draws of about 15 integer ops, 40-80 float ops, short region scans). An integrated GPU of a few TFLOPS issues about 1-2e12 instructions/s, so 5-10 G steps/s at full lane use; times the measured lane efficiency (0.13 one photon per thread, 0.6-0.9 with regeneration) and an unmeasured within-step branch penalty (assume 0.3-0.5): about 0.2-0.6 G steps/s naive, 1-4 G steps/s regenerated. Discrete GPUs: several times more. For scale: published CUDA photon-transport codes report 288-936x over one scalar CPU thread (FullMonteCUDA) and warp divergence costs of an order of magnitude (Galgoczi 2026, Shader Execution Reordering), which brackets this.
- Ratio: naive port 1-10x the CPU pool, regenerated port 5-50x on integrated GPUs, more on discrete ones. The uncertainty is a factor of 10, hence the benchmark first.
- If 20x holds: a fit pass from about 7 s to under 0.5 s; the whole fit from 2 min to about 10 s, or the same 2 min at 20x photons (fit noise median 0.70 to 0.16 per prediction); the bake from 2.5 min to under 10 s at the same noise, or the same time at 40 000+ photons (median 0.93 to 0.30 or lower); the see-through preview at 5000 instead of 500 photons (1.93 to about 0.6 median, plate-geometry figures) at the same latency.

### Architecture

1. A `KernelBackend` seam at the batch level, not per prediction: `runBatch(inputs: KernelInput[]): Promise<KernelOutput[]>`. The fit already sends whole passes (`EvalRequest`, 420 kernel runs) and the bake whole chunks; a GPU needs about 10^5-10^6 photons per dispatch to fill, which one 4000-photon prediction does not. The CPU backend is today's `runKernel` in the worker pool, unchanged.
2. Selection once per job (fit, bake, preview session), never mid-fit: the fit's cost surface is smooth only at fixed seeds on one backend. Order: GPU if `navigator.gpu` gives an adapter and a device, the shader compiles, and a 2-case self-test (about 0.2 s) matches the CPU within 4 standard errors; else the CPU pool. Device loss mid-job: restart the job on the CPU and say so in the progress line. A user setting "Use GPU" (auto / off) for diagnosis.
3. Determinism: the per-photon counter-based RNG makes a GPU run independent of scheduling; the reduction order is fixed (workgroup tree, then CPU sum in workgroup order), so a run repeats exactly on one device. Across devices and against the CPU, results agree statistically, not bitwise (`sin`, `cos`, `log` differ in the last bits between GPUs and paths diverge occasionally). Tests and fixtures stay statistical, as `kernel.test.ts` already is.
4. Kernel layout: one WGSL kernel with the full feature set (face, top, transmit, windows, z-core, backing chain, Lambert weighting, gradients behind a pipeline-overridable constant so the value-only pipeline carries no score registers); a job table in a storage buffer (per kernel run: offsets into the shared material, region and stack arrays, photon count, base seed, majorant); a flattened step loop with photon regeneration from a workgroup queue; chunked dispatches of at most about 50 ms each. Precision rules from this study: `EPS` 1e-5 mm, uniforms from the top 24 bits, the direction renormalised after every scatter, trig arguments kept inside [-pi, pi] (the range in which Vulkan bounds the error).
5. Gradients: per-thread private score arrays sized by a compile-time maximum (16 materials); per-thread partial tallies (value, variance sums, 3 x nm likelihood-ratio and pathwise sums, Ri, rback, Lambert, the control-variate sums: about 9 nm + 11 floats); a workgroup reduction slot by slot through a 64-float shared array (the default workgroup storage limit is 16 KB); the CPU sums workgroup partials in f64 and applies the control variate and the chain rule (`chainToBase`) exactly as now. The physical model's finite differences are just 8 more jobs per channel in the same batch, with the same seeds (common random numbers hold by construction).
6. Build: the WGSL is a string import (`?raw`), so `vite-plugin-singlefile` inlines it like the workers (about 15-25 KB of source). The GPU host runs in a dedicated worker (WebGPU is exposed in workers in Chrome, Safari 26 and Firefox), so the UI thread never waits on `mapAsync`.
7. One `EPS` for both backends: 1e-5 mm in `kernel.ts` too, landed with its own before/after check of the reference cases (a code change to the shipped kernel, so it needs the lead's approval and is scored like any kernel change).

### Work breakdown

| Step | Role               | Work                                                                                                                                                                                                                                                                                         | Verify                                                                                                                                                                           |
| ---- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1   | implementer        | Benchmark page (spec below): spike kernel completed to windows and z-cores (value only), batched job table, regeneration loop as a second variant; CPU pool side by side. A standalone page in `project/research/gpu-spike/bench/`, published on Pages under a path not linked from the app. | runs in this container on SwiftShader; parity rows within 4 se                                                                                                                   |
| M2   | runner (GitHub)    | Photon scaling of the fit on GitHub Actions: the synthetic full plate, fits at 4000, 12 000, 40 000 photons, 3 seed offsets each, the spread of held-out predictions between seeds and their error against the truth.                                                                        | numbers as printed; uses synthetic data only (no locked set)                                                                                                                     |
| M3   | Maia               | Runs the page once on her machine (5 min), sends the JSON.                                                                                                                                                                                                                                   | -                                                                                                                                                                                |
| D    | lead               | Go if GPU >= 10x her CPU pool on the fit-pass batch and parity holds; and M2 shows the fit spread falls with photons. Else no-go, and spend the effort on the CPU items below.                                                                                                               | -                                                                                                                                                                                |
| G1   | implementer        | `KernelBackend` seam; CPU backend = current code; no behaviour change.                                                                                                                                                                                                                       | full unit suite unchanged                                                                                                                                                        |
| G2   | implementer        | Full WGSL value kernel and GPU backend for the bake and the see-through preview; selection and fallback; e2e test with SwiftShader in CI (Playwright flags above).                                                                                                                           | `kernel_v2_ref.json` parity at 4 x 400 000 photons, all 14 cases; table bake GPU vs CPU: per-recipe dE00 within the pair-noise band                                              |
| G3   | implementer        | Gradients on the GPU (score vectors, reductions, control variate); the fit's pool uses the backend.                                                                                                                                                                                          | the likelihood-ratio vs finite-difference tests of `kernel.test.ts` run against the GPU backend (SwiftShader in CI); a synthetic fit GPU vs CPU agrees within the M2 seed spread |
| G4   | lead + implementer | Spend the speed: photon defaults per job (fit, rescore, bake, preview) from the benchmark numbers, keeping wall times as now.                                                                                                                                                                | one locked-set score at the end, as the evaluation rule requires                                                                                                                 |

### Not GPU, worth doing anyway (for the lead to decide)

- The LM loop spent 8 of 13 fit passes (40 % of the fit) on rejected trials at the noise floor (`lm.ts`, `maxReject` 8). A stop rule tied to the Monte Carlo floor (for example: stop when the predicted decrease is below the cost's own Monte Carlo variance) would save most of that on any backend. A fit-design change, so it needs the lead's decision and its own evaluation.
- The physical black model's four finite-difference derivatives are 77 % of its pass cost. A pathwise or likelihood-ratio derivative of the dose terms would cut a physical pass by about 4x.
- WebAssembly with SIMD was not measured. Photon divergence defeats SIMD lanes much as it defeats GPU lanes, and V8 already reaches 11-22 M steps/s on this scalar code, so expect at most a small factor: not a substitute.

### Honest evaluation

The GPU changes no model, so the reference fixtures (which are Monte Carlo ground truth from `tools/kernel_ref.py`, not prints) are the right acceptance test, and they were fitted on nothing. Photon-count choices (G4) change the fit's noise, so they are chosen on synthetic plates and on Prusa's fitting set only, and the locked sets (Prusa holdout, check print, model test print, translucent black prints) are scored once at the end. M2 uses synthetic data only.

### Risks

- Speed lower than estimated on Maia's GPU (integrated GPUs, branch divergence): the benchmark decides before any app work.
- Watchdog resets on long dispatches: chunk by expected steps; test on Windows.
- Driver differences in `log`, `sin`, `cos`: covered by the statistical tests and the startup self-test.
- Two code paths for one physics: every kernel change must land in both (mitigation: the WGSL is checked against the same fixtures in CI on SwiftShader, and the f32 emulation generator can be rerun on every `kernel.ts` change).
- The box-geometry kernel of the backlog: port after it exists on the CPU; its cost (1.5-2x) is exactly what the GPU would absorb.
- Browser coverage: Firefox on Linux and older Safari have no WebGPU; they keep the CPU path and today's speed.

### Benchmark page for Maia (spec, not built)

Goal: on her own computer, in 5 minutes, measure what the GPU does against the CPU path of the same page.

- One static page, no install. Opens, prints browser, OS, `navigator.hardwareConcurrency`, adapter vendor and architecture (`adapter.info`), limits, `shader-f16`.
- CPU part: the current `runKernel` in `hardwareConcurrency - 1` workers on a fixed batch: the 140 plate-v3 predictions x 3 channels at 4000 photons (one fit pass, value only), about 10-25 s. Reports steps/s per worker and in total.
- GPU part, same batch, three variants: one photon per thread; regeneration loop; regeneration at 10x photons. Each reports dispatch time (from `onSubmittedWorkDone` and `mapAsync`), steps/s, and parity: the z-score of each of the 420 values against the CPU result (pass if |z| < 4 for 99 %), and the 14 reference cases at 400 000 photons against `kernel_v2_ref.json`.
- Preview latency: one see-through part at 500 and 5000 photons, CPU vs GPU.
- Total under 5 min; a progress bar; Cancel. At the end a "Copy results" button (JSON with every number) for Maia to paste back.
- Decision rule pre-registered before she runs it (above, step D).

## What was not checked

- Any real GPU speed (no GPU here); the 5-50x is an estimate.
- Within-step branch divergence on real hardware; SwiftShader timings are not GPU timings.
- The WGSL for windows, z-cores and gradients (covered only by the f32 emulation of the CPU code).
- The fit spread at more photons (M2), and the browser (as opposed to Node) speed of the CPU kernel; Maia's CPU.
- The legacy kernel (`lightmodel/mc.ts`), which still bakes today's v1 tables; the same arguments apply, but it was not profiled or ported.
- Whether WebGPU in a worker behaves the same in Safari 26 as in Chrome (documented as supported, not tested).
- Which builtin caused the SwiftShader direction drift (`sin`/`cos` or division and `sqrt`); renormalising fixed it, the cause was not isolated.
- The fit-level numbers come from one synthetic plate (prior model, truth seed 5) and one run each; the CPU timings from one 4-core box with other agents' jobs possibly running (load was 1.4-3.2 during the runs).

## Sources

- [gpuweb implementation status (wiki)](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)
- [web.dev: WebGPU is now supported in major browsers](https://web.dev/blog/webgpu-supported-major-browsers)
- [SwiftShader, Sin-Cos optimization (Vulkan precision bound)](https://mirrors.sustech.edu.cn/AOSP/external/swiftshader/docs/Sin-Cos-Optimization.pdf)
- [Galgoczi 2026, Mitigating warp divergence in GPU optical photon Monte Carlo (arXiv 2608.21396)](https://arxiv.org/abs/2608.21396)
- FullMonteCUDA speedup as quoted in search results for [Yu et al., MCX-CL (arXiv 1711.03244)](https://arxiv.org/pdf/1711.03244) and related work (not read in full)

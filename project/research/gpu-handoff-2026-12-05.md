# GPU acceleration: handoff to the local agent (Dec 5, 2026)

For an agent running on Maia's own computer (Apple Silicon Mac, 10 CPU threads, Chrome with WebGPU on Metal), which can run its own benchmarks and fit runs as it works. The lead stopped its cloud work on this topic to hand it over. Read this file first, then `project/research/gpu-acceleration.md` (the full study) and `project/research/gpu-spike/README.md`.

## Goal

Decide, with measurements on this machine, whether to put the browser light-model kernel on the GPU (WebGPU), and if yes, build it step by step behind a CPU fallback. Nothing in the shipped app changes until the decision rule below says go.

## Where things stand

- The study (`gpu-acceleration.md`): the kernel is 99.4% of fit time; f32 is precise enough with two rules (boundary step `EPS` 1e-5 mm, direction renormalised after each scatter); WebGPU exists in Chrome, Edge, Safari 26 and Firefox on Windows/macOS but not Firefox on Linux/Android, so the CPU path stays.
- The benchmark page is `app/bench/gpu.html` (source `app/src/bench/`: `gpu.ts` logic, `gpuHost.ts` WebGPU host, `cpu.worker.ts` shipped `runKernel` in a worker pool, `kernel1d.wgsl` the benchmark's own kernel copy with EPS 1e-5, `laneModel.ts`). Live at `https://bingsubandit.github.io/p3c-recolor/bench/gpu.html` after a Pages deploy; locally `npm run dev` in `app/` then `/bench/gpu.html`. Test overrides: `?photons=N&seeds=S&budget=s&qlane=N`.
- **Maia's first measurement** (this laptop, page version `df9133b`): `project/research/gpu-spike/results/maia/m3-apple-metal-2026-12-05.json`.
  - CPU, 10 threads: 2.24 M photons/s (185 M steps/s).
  - GPU one photon per thread: 20.1 M photons/s (1660 M steps/s), 9.0x the CPU; one very large job 58.95 M photons/s, 26.3x.
  - GPU shared queue: 19.9 M photons/s, 8.9x; large job 57.9 M photons/s, 25.8x. The queue gave no gain (0.99x).
  - Parity PASS for both variants: largest |z| GPU vs CPU 0.22 (limit 4); vs reference up to 1.67.
  - Lane use counted inside the kernel is 73% for the thread variant and 74% for the queue, where the step-count model says 34% and 93%.
- **Open anomaly, the first thing to settle:** Maia saw the two GPU variants appear to run concurrently. Both report nearly identical speed and the same total steps (3,390,369,194). If they overlap on the GPU (or the GPU overlaps with the CPU pool), each timing is contaminated and the true GPU speed could be well above 9x. Check in `gpu.ts` and `gpuHost.ts`: is every timed run followed by a real completion wait (`device.queue.onSubmittedWorkDone()` and the result `mapAsync`) before the timer stops and before the next submit? Is anything started with `Promise.all`, or without `await`? Is the in-kernel lane counter measuring the same thing as the model (Apple GPUs reconverge SIMD groups differently)? Add a phase log with timestamps to the JSON so overlap would be visible, fix it, and re-measure yourself.

## Decision rule (pre-registered before Maia ran the page)

Go if the GPU is at least 10x her CPU pool on the fit-pass batch with parity holding, AND more photons shrink the fit's seed-to-seed spread.

- Second condition: met. Synthetic plate v3, 3 seeds each (`project/research/gpu-spike/results/photon-count/`): spread of fitted held-out predictions between seeds, median / p90 dE00: 4000 photons 4.69 / 16.74; 12 000 photons 1.75 / 4.28; 40 000 photons 0.55 / 1.62. A 40 000-photon CPU fit took 1400-3200 s per seed on a GitHub runner, so only a faster kernel makes that usable.
- First condition: 9x at the page's batch sizes, 26x with one very large job, parity met. Not settled until the concurrency question above is answered and the ratio is measured on the fit-pass batch itself (the real unit: 140 predictions x 3 channels = 420 kernel runs at 4000 photons, about 1.7 M photons). The page's batches are not that batch; measure it.

## Work plan

1. Fix the benchmark's measurement (above), re-run, write the numbers into `project/research/gpu-spike/results/maia/` with the date.
2. Add the fit-pass batch (420 kernel runs, 4000 photons, value only) as a benchmark row, CPU pool vs GPU. Also time dispatch overhead and upload/readback separately, because a fit pass is many small jobs.
3. Report go / no-go to the lead against the rule. If go, continue with G1-G4 of the plan in `gpu-acceleration.md` section 5 (`KernelBackend` seam at batch level, full WGSL value kernel with windows and z-cores, gradients, then photon defaults). One step per commit.

## Rules for this repo (they apply to you)

- The lead only orchestrates; you are the implementer on this task. Mechanical work (long runs, log reading) may go to a Haiku `runner` if your tool set has one. Escalate design questions to the lead (Maia's session) instead of deciding them.
- The shipped `app/src/lib/lightmodel/v2/kernel.ts` is NOT yours to change without the lead's approval. In particular, moving `EPS` from 1e-9 to 1e-5 mm in the shipped kernel is a separate approved step (G-plan item 7), scored like any kernel change. Benchmark copies may use 1e-5.
- Honest evaluation (`docs/standing-rules.md`): photon-count choices change the fit's noise, so choose them on synthetic plates and on Prusa's fitting set with cross-validation (row-disjoint folds, not by filament; corrected Dec 16). Never on the locked sets (Prusa holdout, calibration check print, model test print, translucent black prints, plate A'). Score those once, at the end, and report as it comes out.
- Fit-loop early stopping was tried twice (`project/research/fit-early-stop.md`): both rules cut passes by about 65% but cost +0.27 dE00 on held-out median, so the stop stays off. Do not retry a third rule without the lead.
- Long runs (more than about 10 minutes) of the CPU fit belong on GitHub Actions (`app/sims/README.md`); you may run short measurements on this machine. Do not leave stray `vite preview` servers running (they made e2e tests hit an old build; `playwright.config.ts` now refuses to reuse one, port via `PW_PORT`).
- Tests: keep unit, component and e2e tests; do not delete or weaken one. Run `npx tsc --noEmit`, `npx vitest run` and the e2e suite (`npm run build` first, then `npm run test:e2e`) before pushing.
- Lint/format with sudsy only: `npx @sudsylint/sudsy@0.0.4 check` from the repo root; keep the formatted layout.
- Git: this is a single-person repo, push straight to main (fetch, merge origin/main, plain `git push origin HEAD:main`, retry once, never force). Commits end with the two trailer lines (`Co-Authored-By: Claude <Model> <noreply@anthropic.com>` and `Claude-Session: <your session URL>`). Work in a fresh clone of origin, not a stale checkout.
- Write results in plain language with numbers as printed; no unexplained jargon.

## Useful numbers

- CPU kernel on the 4-core dev box: 31k-575k photons/s per channel per thread, 11-22 M steps/s; one fit pass 22 s on one thread; whole fit 127 s on 4 workers (15 passes, 6300 kernel runs).
- Steps per photon are very uneven: median 37, mean 186, p99 2893 (why a naive GPU port can idle most lanes; on Apple Metal the in-kernel count shows 73% either way).
- Monte Carlo noise vs photons, plate predictions, median dE00: 500 photons 1.93; 4000 photons 0.70; 40 000 photons 0.21.

## What to report back

At most 40 lines: the corrected GPU/CPU ratio on the fit-pass batch with the phase log, parity numbers, whether the shared queue helps on Metal and why (from measurement), a go/no-go against the rule, the commit hashes, and open questions.

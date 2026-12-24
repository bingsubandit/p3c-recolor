# Tops print predictions: frozen (2026-12-18)

Replaces `PREDICTIONS-NOT-FROZEN.md`. Written before any photo, click file or sealed file of the tops print was opened.

- `predictions.json` is produced by `app/sims/s3b_top_methods.sim.ts` (test "s3b job predictions (frozen)"), from a clean tree at the commit recorded in it:
  `cd app && SIM_OUT=../project/test-prints/s3b-tops JOB=../project/research/s3b-tops/job_targets_draft.json THREEMF="../project/test-prints/s3b-tops/P3C test print s3b tops.3mf" npx vitest run -c sims/vitest.sims.config.ts sims/s3b_top_methods.sim.ts -t frozen`
- Solid-unit tops (R half A, S half B): adding-doubling, a 1.0 mm slab over one K base (cavity 5.4 mm, K far wall 1.0 mm, bed). Other faces: engine Monte Carlo at 200,000 photons, seed 7 (seed 13 rerun recorded as a check only), or the shipped table.
- The hashes recorded are the ModelV2 (canonical sorted-key JSON), `generic_table.json`, `job_targets_draft.json`, `job_layout_draft.json` (980c8d..., unchanged), the 3MF and the sim file.
- The stop rule is evaluated in `predictions.json` (`stop_rule`). It does not cancel the job.
- A change to any frozen file, or to the K-base geometry, needs a new dated amendment here before a photo exists.

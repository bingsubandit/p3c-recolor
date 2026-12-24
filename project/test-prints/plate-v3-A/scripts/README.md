# Scripts (all in `app/sims/`, run from `app/`)

- `plate_a_predict.sim.ts`: `PMODE=shard` (default, `PSI=nominal|alt SHARD=i/6`) predicts with the shipped model, two seeds, 200000 photons; run on GitHub (`sim.yml`, run 47457573693). `PMODE=merge PRED_FILE=predictions-raw/pred-lines.txt OUT=<dir>` rebuilds `predictions.json` and the tables. `PMODE=windows OUT=<dir>` writes `windows.json`.
- `plateALib.ts`: model, plan, observation builder wrapper, scoring (pair footing), pin leave-one-out.
- `plate_a_score.sim.ts`: the scorer and the verdict (thresholds = `THRESH`, copied from `predictions.md`). Input `MEASURED=<json {F, T}>` from `measureV3`; `PAPER=1` and `PAPER_STRIPS` for the paper path. About 40 CPU minutes: run on GitHub.

Run: `npx vitest run -c sims/vitest.sims.config.ts sims/<name>.sim.ts --silent=false` (the `PMODE` variable is not `MODE`: vitest sets `MODE`).

# Replay the accuracy benchmark

Scores our colour model against Bambu FilamentMixer, Prusa ColorMix and clean-room baselines on the measured swatches (`docs/goals.md`, goal 4). Deterministic: fixed seeds and cross-validation folds.

## Inputs

- Our measurement ledger `data/measurements/measurements.json` and Prusa's open data `data/benchmark/prusa/*.jsonl` (plain files in the repository; no LFS needed).
- The historical owner fit (`app/tests/fixtures/historical/model_cone.json`, `recipes.json`; LFS: see [`setup.md`](setup.md)): the "ours, calibrated" arm of `tools/bench.py`. The app does not import it, so `--check` guards that old model, not the calibration the app runs today.
- Python 3 with the packages `tools/bench.py` imports (the CI `bench` job installs none beyond the runner's defaults).

## Commands

```bash
python3 tools/bench.py --help
python3 tools/bench.py --check --out /tmp/bench-out    # CI's fast mode; exit 1 if ours-calibrated got worse on the check print
python3 tools/bench.py --full --out /tmp/bench-out     # high-accuracy photon budgets; slow, run it on Actions
cd app && npm run bench:card                           # card detector runtime on a 12 MP photo (reported, not asserted)
```

On CI both steps run in the `bench` job of `.github/workflows/ci.yml` and the results are uploaded as the artifact `benchmark-results` ([`release-verification.md`](release-verification.md)). Do not write into `data/benchmark/` unless you mean to update the committed results (`data/benchmark/results.md`, `results.json`, `thresholds.json`).

## Outputs

- `results.json` and `results.md` in the `--out` directory: median, p90 and mean CIEDE2000 per method and dataset.

## Production scorecard

One command scores every arm on the frozen Dec 13 card targets and writes the committed scorecard. It is separate from `tools/bench.py` (the historical regression guard above).

```bash
cd app && npm ci
npm run benchmark:production          # quick mode, outputs to app/benchmark/out (gitignored)
npm run benchmark:latest              # quick mode, refreshes data/benchmark/production/latest/ (the committed copy)
MODE=full npm run benchmark:production  # decodes the four DNGs of the card, needs the photos (Git LFS, ask before pulling)
python3 tools/release_status.py       # RELEASE_STATUS.md reads latest/manifest.json
```

- **Quick or full.** Quick (default) reads the committed `targets-v2` and `mask-v2` of `data/benchmark/production/targets/` (pinned by `HASHES.md`; no photo, no LFS) and takes about 15 s. Those targets were read with `card-rel-v1`; the current reader is `card-rel-v3`, so a quick run does not score today's readings. Full decodes and measures the card photos in this run and refuses to start when they are LFS pointer files. The committed `latest/` is quick mode.
- **Arms.** `estimate` (production route from hex and TD), `E0` (linear hex mix), and the comparators `bambu` (Bambu FilamentMixer), `prusa` (Prusa ColorMix as published) and `prusa-refit` (its eleven constants refit on Prusa's fitting set only, `data/benchmark/production/comparators/prusa-refit-fitting-set.json`; refit with `python3 tools/bench/comparators.py fit`). The comparators call the formulas of `tools/bench.py` through `tools/bench/comparators.py`; they need `python3`. Each arm writes its prediction file, hashes it, and only then is it scored by hash.
- **Outputs.** `data/benchmark/production/latest/`: `manifest.json` (schema `app/src/lib/benchmark/manifest.schema.json`; every metric slot with a value or `unknown` and a reason; the fit search of the build; `status` block that `tools/release_status.py` reads), `report.md`, `predictions-<arm>.json` (hashed bytes), `assign-<arm>.json`. The exported 3MFs are not kept.
- **Honesty.** The Dec 13 card is opened development data, not a held-out score. Do not change a prediction, constant or detector after seeing a score; rerun and report as it comes out.
- **Merging the calibrated arm (step 9).** The calibrated fits run on GitHub Actions, not here: dispatch `.github/workflows/sim.yml` from main with command `npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/calibrated.bench.ts`, one variant per capture set and photon level (`SET=<pairA|pairB|s0056|s0057|s0059|s0060> PHOTONS=<2800|2000>`) and merge command `npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/calibrated_merge.bench.ts` (details in `data/benchmark/production/calibrated/README.md`). Download the `calibrated-arm-merge` and per-variant artifacts into a new `data/benchmark/production/calibrated/run-<date><suffix>/` (`manifest.json`, `repeatability.*`, `runs/`), keep the older runs, commit, then run `npm run benchmark:latest`: the scorecard merges the last `run-*` directory by name (or the one named in `CALIBRATED_RUN`) into the slots `repeatability-calibration` and `cost-fit-time`. `calibrated-prediction-error` stays `unknown` until a piece with unseen recipes exists: the card cells are fit data for that arm.
- **Refreshing after a change.** After a change of the default fit search or any other route, rerun the Actions calibrated run (the run records the fit search), commit it, run `npm run benchmark:latest`, run `python3 tools/release_status.py` and commit `latest/` and `RELEASE_STATUS.md` together. `python3 tools/release_status.py --check` fails when `RELEASE_STATUS.md` no longer matches the manifest.

## Failure handling and honesty rules

- `--check` fails: do not change `data/benchmark/thresholds.json` to pass. Find what made the model worse, or report it.
- The check print, model test print and Prusa holdout are spent for several decisions (`docs/standing-rules.md`, "Evaluation protocol"); a benchmark number from them is a regression guard, not an acceptance result.
- Runtime figures from `bench:card` on a loaded dev box are noisy; re-run on CI before claiming a figure.

## Checks

- The output lists the seven methods named in the script's help for every dataset.
- Compare with `data/benchmark/results.md` only for the same photon budget (fast against fast).

## Verified runs

Dec 15 2026, c962426: `python3 tools/bench.py --help` printed the usage above. `python3 tools/bench.py --check --out <scratch>` finished with exit 0 in 906 s on the loaded 4-core dev box (hex methods 7 s, ledger and inversions 405 s) and printed `[bench] OK: ours_cal median on the check print = 3.68 (limit 4.1)`. Not run: `--full` and `npm run bench:card`.

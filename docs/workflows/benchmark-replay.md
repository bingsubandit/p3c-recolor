# Replay the accuracy benchmark

Scores our colour model against Bambu FilamentMixer, Prusa ColorMix and clean-room baselines on the measured swatches (`docs/goals.md`, goal 4). Deterministic: fixed seeds and cross-validation folds.

## Inputs

- Our measurement ledger `data/measurements/measurements.json` and Prusa's open data `data/benchmark/prusa/*.jsonl` (plain files in the repository; no LFS needed).
- The app's shipped optics (`app/src/assets/model_cone.json`, `recipes.json`; LFS: see [`setup.md`](setup.md)).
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

## Failure handling and honesty rules

- `--check` fails: do not change `data/benchmark/thresholds.json` to pass. Find what made the model worse, or report it.
- The check print, model test print and Prusa holdout are spent for several decisions (`docs/standing-rules.md`, "Evaluation protocol"); a benchmark number from them is a regression guard, not an acceptance result.
- Runtime figures from `bench:card` on a loaded dev box are noisy; re-run on CI before claiming a figure.

## Checks

- The output lists the seven methods named in the script's help for every dataset.
- Compare with `data/benchmark/results.md` only for the same photon budget (fast against fast).

## Verified runs

Dec 15 2026, c962426: `python3 tools/bench.py --help` printed the usage above. `python3 tools/bench.py --check --out <scratch>` was started on the loaded dev box: the hex methods finished in 7 s and the ledger and inversions in 405 s; at the time of writing it had not finished (CI allows the whole `bench` job 25 min), so the final `--check` verdict is not recorded here. Not run: `--full` and `npm run bench:card`.

# v2 takeover: predictions (written before any measured value was read)

Registration: `../v2-takeover-registration.md`. Frozen v2: `../v2-takeover-fit/parameters.json`. Hashes: `SHA256SUMS` (paths relative to this folder, or to the repo root for `data/...`).

- `predictions-check-print.json`, `predictions-model-test-print.json`: v1 and v2 Lab of every swatch, plus the solo W and K walls of both models (secondary anchored reports only). Script `app/scripts/v2_takeover_predict.ts`: recipes typed from the print legends, no measurement file is read.
- `data/benchmark/ours_cal_v2/predictions.json` (v2 on the Prusa holdout, `STAGE=predict npx tsx scripts/bench_v2_holdout.ts`) and `v1-predictions.json` (v1 "ours, uncalibrated" of the bench, holdout Labs zeroed in the job, `scripts/v2_takeover_prusa_v1.ts`).
- Geometry choices (fixed here, before scoring): P3C nubs = vertical wall face at 90 deg, 3 loops 1.2 mm, cavity behind, layer 0.2, absolute prediction (no anchor), as the 32 fitted print-1 walls; v1 as the bench (baked table on the 5% grid, else Monte Carlo 20000 photons, seed 7). The v1 comparator on the Prusa holdout is the like-for-like one (hex + published TD, no holdout mix used to fit); the bench's CV-calibrated v1 row fits extinctions on the holdout mixes themselves and is not computable before measurement.
- Not predicted: the translucent black (TK) prints (their optics exist only in the TK prints: uncalibrated, not scored) and plate A' (report only; needs the 560-window photo pipeline and a Monte Carlo run).
- Scoring script (committed unrun): `app/scripts/v2_takeover_score.ts`.

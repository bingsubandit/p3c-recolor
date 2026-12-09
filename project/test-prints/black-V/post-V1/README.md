# After V1 is measured: fit on V1, predict V2 (exact steps)

Do these only after the V1 photos exist and the V2 photos are **not** to be looked at. The V2 windows are never read by the script; they are only predicted.

1. Measure the V1 windows from `V1_T` and `V1_F` (windows: `../windows.json`, piece `V1`, ids `F:skinK|skinW:<unit>:<loops>`, `T:tileK|tileW:<unit>:<tile index>`, references `F:pinLow|pinMid:<pin>` and `T:bareK|bareW:<unit>` of piece V1). Write the linear RAW readings (r, g, b per window, median or p30 as the window says) into `measured-V1.json`:

   ```json
   {
     "raw": true,
     "readings": {
       "F:skinK:0:1": [0.0213, 0.0801, 0.1500],
       "F:pinLow:1": [0.0211, 0.0210, 0.0215]
     }
   }
   ```

   Put every per-window value, with the normalisation method, into the ledger (`data/measurements/README.md`, `measurements.json`) in the same turn (measurement ledger rule). V1 readings only.

2. **Amended 2026-12-08 (numerics only, committed before any V1 fit; models, free parameters, starts, selection rule and stop rule unchanged).** Reason: the Dec 4 finding (`project/handoff-2026-12-04.md`) that fits at 4000 photons change predictions by a median of 2.7 to 6.5 dE00 between seeds, far above the 0.3 and 0.5 margins the V2 test decides on; and the cell route of the staged hybrid default ignores rLoop (the cell solver never reads `KernelInput.interfaces`) on exactly the K10W90 skins, which would bias G2. So all four variants use the plain kernel (`hybrid: false`), run locally on Maia's laptop instead of GitHub Actions (`RUN-LOCAL.md`, `run_local.sh`):
   - **Fit**: staged plain-kernel schedule (variant C of E3) whose final stage is `PHOTONS_FIT` (default 64 000): stages at PHOTONS_FIT/16, /4 and x1 with iteration caps 30, 12 and 6 (a stage ends after two rejected trials), E1 seed offsets.
   - **Two fit seeds** per variant (seedTag 1000 and 1001 on every observation's geometry). Each fit predicts V2 at `PHOTONS_FINAL` = 1 000 000 photons with the same prediction seeds (7 and 13).
   - **Noise rule**: a variant is accepted when the median over the V2 windows of the dE00 between the two seeds' predicted sample colours is at most 0.1. Otherwise `PHOTONS_FIT` of the failing variant is doubled and it is rerun (at most six rounds); every round is logged (`noise-log.json`, `rounds.log`).
   - **Committed predictions** (`predictions-P0r.json`, `-G0`, `-G1`, `-G2`) are the mean of the two seeds' predictions in linear values; the meta carries both seeds' fits and the seed spread. The G2-over-G1 rule uses the seed-mean V1 median (and the seed-mean rLoop and posterior sd).
   - Unchanged: the four variants and their free parameters and two starts (`app/sims/black_v_fit_predict.sim.ts` header), the selection rule below, the stop rule of plan 5.4.
3. Collect `predictions-P0r.json`, `predictions-G0.json`, `predictions-G1.json`, `predictions-G2.json` (`$OUT/final/`) into this folder. Each has meta (variant, selected general model, fitted deposit and rLoop with posterior sd per seed, V1 median and p90, photons, seeds, seed spread, noise log, app commit) and the predictions for every V2 window.
4. Commit them with their sha256 in the commit message and the V1 measurements, **before any V2 window is measured**. Then, and only then, measure V2 and score once with the accept rules of plan 5.4 (stop rule: on V2, the general model median dE00 > max(P0r + 0.5, 5) on K10 C90 and K10 Y90 stops the programme before L is printed).

Pre-registered selection (V1 only, in the script header): all variants are fitted with the fit engine of the app on the V1 windows (`fitV2Sync`, raw photos, C, Y and W optics free, K frozen). P0r keeps the patch; G0 clears the dark role (no patch); G1 adds a shared deposit `d` (`general: { deposit: 'shared' }`, key `deposit`); G2 adds `rLoop` (`general.rLoop`; `rLayer` stays 0 at one layer height). G2 replaces G1 only if the fitted `rLoop` exceeds twice its posterior sd and the V1 median dE00 falls by at least 0.3; otherwise G1 is the general model. P0r is always written beside it. Photons: 4000 for the fit (the app default), 400 000 for the predictions.

## Status (2026-12-08): V1 measured (faces and tiles); fit pending

- `measured-V1.json` holds the 66 raw linear readings of V1 (34 face windows and pins from the primary front frame APC_0046, 32 tile and bare windows from the primary overhead frame APC_0043); nothing is excluded, the patch index is reported only. Ledger: `data/measurements/README.md`, "Print V piece V1 (2026-12-08)". The fit of step 2 reads this file.
- Measurement procedure, frozen for V2 (nothing here changes after the V2 photos arrive): `app/sims/black_v_measure.sim.ts` (clicks as `data/measurements/black_v/clicks_V1_*.json`), then `data/measurements/scripts/black_v/combine.py` (primary frame by the evenness rule, pair normalisation, patch index, no exclusion) and `ledger.py`; the rules and constants are in the docstring of `combine.py`. Readability gate of plate A'.

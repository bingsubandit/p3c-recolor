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

2. From `app/`, on GitHub Actions (four fits with general terms free, two starts each, then 400 000-photon predictions): dispatch `sim.yml` with

   ```
   gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=main \
     -f 'inputs[command]=MEASURED=../project/test-prints/black-V/post-V1/measured-V1.json OUT=$SIM_OUT npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false' \
     -f 'inputs[variants]=[""]' -f 'inputs[label]=black_v_fit_predict' -f 'inputs[timeout]=360'
   ```

   (Quick local check of the pipeline on synthetic V1 data: `SYNTH=1 PHOTONS_FIT=2000 PHOTONS_FINAL=2000 VARIANTS=G1 OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false`.)

3. Collect `predictions-P0r.json`, `predictions-G0.json`, `predictions-G1.json`, `predictions-G2.json` from the job artifact (or the log line) into this folder. Each has meta (variant, selected general model, fitted deposit and rLoop with posterior sd, V1 median and p90, photons, seeds, app commit) and the predictions for every V2 window.
4. Commit them with their sha256 in the commit message and the V1 measurements, **before any V2 window is measured**. Then, and only then, measure V2 and score once with the accept rules of plan 5.4 (stop rule: on V2, the general model median dE00 > max(P0r + 0.5, 5) on K10 C90 and K10 Y90 stops the programme before L is printed).

Pre-registered selection (V1 only, in the script header): all variants are fitted with the fit engine of the app on the V1 windows (`fitV2Sync`, raw photos, C, Y and W optics free, K frozen). P0r keeps the patch; G0 clears the dark role (no patch); G1 adds a shared deposit `d` (`general: { deposit: 'shared' }`, key `deposit`); G2 adds `rLoop` (`general.rLoop`; `rLayer` stays 0 at one layer height). G2 replaces G1 only if the fitted `rLoop` exceeds twice its posterior sd and the V1 median dE00 falls by at least 0.3; otherwise G1 is the general model. P0r is always written beside it. Photons: 4000 for the fit (the app default), 400 000 for the predictions.

## Status (2026-12-08): V1 front photos measured, tile view and fit pending

- Measured from `APC_0037` (primary, even light) and `APC_0036` (poorer light, agreement only): the 34 face windows of V1. Ledger section: `data/measurements/README.md`, "Print V piece V1, front photos". Readings: `measured-V1-F.json` (all 34 windows; the fit reads this) and the labelled diagnostic `measured-V1-F-excl-PI.json` (F:skinK:3:1 and F:skinK:3:3 left out, not used).
- The V1 tile windows (T:tileK, T:tileW, T:bareK, T:bareW) need the overhead photo V1_T. Step 1 is finished when `measured-V1.json` holds the face readings from the F frame and the tile readings from the primary T frame, made by the same procedure. The fit of step 2 uses all V1 windows including the tiles; it is not run on faces only.
- **Measurement procedure, frozen for V2** (nothing here is changed after the V2 photos arrive): `app/sims/black_v_measure.sim.ts` (clicks as `data/measurements/black_v/clicks_V1_F.json`: six fit corners and two check corners per frame, `vTargets` and `vChecks`), then `data/measurements/scripts/black_v/combine.py` (primary frame by the evenness rule, pair normalisation, patch index PI reported for every window, NO exclusion: lead decision 2026-12-08, before any V2 window was measured, because the patchy thin-black skins are the effect print V measures) and `ledger.py`; the rules and constants are in the docstring of `combine.py`. The readability gate is that of plate A' (fewer than 30 px, or a pixel less than 2 px inside its own part).

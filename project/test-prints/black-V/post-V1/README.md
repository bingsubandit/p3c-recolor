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

2. From `app/`, on GitHub Actions (the fit is long: four variants at 20 000 photons plus leave-one-unit-out cross-validation, then 400 000-photon predictions): dispatch `sim.yml` with

   ```
   gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=main \
     -f 'inputs[command]=MEASURED=../project/test-prints/black-V/post-V1/measured-V1.json OUT=$SIM_OUT npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false' \
     -f 'inputs[variants]=[""]' -f 'inputs[label]=black_v_fit_predict' -f 'inputs[timeout]=360'
   ```

   (Quick local check of the pipeline on synthetic V1 data: `SYNTH=1 PHOTONS_FIT=4000 PHOTONS_FINAL=4000 VARIANTS=P0r,G1,G2 OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/black_v_fit_predict.sim.ts --silent=false`.)

3. Collect `predictions-P0r.json`, `predictions-G0.json`, `predictions-G1.json`, `predictions-G2.json` from the job artifact (or the log line) into this folder. Each has meta (variant, selected general model, fitted terms, V1 median and p90, CV medians, photons, seeds, app commit) and the predictions for every V2 window.
4. Commit them with their sha256 in the commit message and the V1 measurements, **before any V2 window is measured**. Then, and only then, measure V2 and score once with the accept rules of plan 5.4 (stop rule: on V2, the general model median dE00 > max(P0r + 0.5, 5) on K10 C90 and K10 Y90 stops the programme before L is printed).

Pre-registered selection (V1 only, in the script header): base optics of C, Y, W refined with K frozen; G1 adds a shared deposit `d` (model field `deposit`), G2 adds `rLoop` (`rLayer` stays 0 at one layer height); G2 replaces G1 only if its leave-one-unit-out median dE00 on V1 is at least 0.3 lower. TODO in the script: use the fit engine's `deposit`, `rLayer`, `rLoop` parameters (FitV2Result.params) when the other implementer's wiring is on main; until then a coordinate search on the V1 pair-footing cost does the same job with the optics frozen.

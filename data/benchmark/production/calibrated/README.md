# Calibrated arm of the production scorecard (stage 1, step 9)

Descriptive repeatability of independent calibrations of the Dec 13 card. The card is opened development data and
fit data here: **no prediction-error claim** is made and no measurement is compared with a prediction.

- `recipes-v1.json`: the predeclared recipe list, committed (c6ec017) before any run: the card's 16 recipes and 64
  unprinted recipes drawn uniformly without replacement (mulberry32, seed 20261216) from the 1905 recipes of the
  set's recipe plan that are not cells of the card. Generated and checked by `app/benchmark/calibrated_list.bench.ts`.
- `run-2026-12-16/`: Actions run 49695833796 (sim.yml, main, commit 0494c74): `manifest.json` (prediction hashes,
  route, photons, workers, seed, list and target hashes), `repeatability.md` and `.json`, `runs/` (one
  `run-<set>-<photons>.json` and `predictions-<set>-<photons>.json` each; the prediction files are hashed bytes and
  excluded from sudsy formatting).
- `run-2026-12-16b/`: Actions run 49709509055 (sim.yml, main, commit 415e137), the same jobs rerun after the benchmark routes
  through `predict` (step 12) and after the runs began to record the fit search (`fitSearch`, here `coord`, the library default).
  The manifest rows now carry `predict`, `startSnapshotId` and `fitPredict`. Its 24 prediction files and `repeatability.json` are
  byte-identical to `run-2026-12-16/`; the older run is kept. The production scorecard merges the last `run-*` directory by name.
- `run-2026-12-31/`: Actions runs 52879977912 (2800 photons) and 52883028265 (2000 photons, merge) on branch `left-2`,
  commit 488ccde: the same jobs with the app's one fit search, `lmmap` (prior ln 2, seed 20261217). This is the run the
  production scorecard shows. The two older runs used the coordinate search, which is no longer in the code; they stay
  as records (reproduce at commit 6855e68f). Nothing was fitted or chosen by any of them.
- Input: the frozen `targets-v2` (per-photo reference-relative readings of APC_0056, 0057, 0059, 0060, decoded
  locally, D3); no photo and no LFS file on the runners. A pair uses the frozen combine centre over its photos.
  APC_0056 alone has no reading of cells 6 and 7 (rejected at the edge), so that single set fits 14 cells.
- Route per job: `fitAndBake` from the clean generic estimate (not `currentModel()`), bases and fit options of
  `calibrationInputs` with `liveSearch`, the dialog's coverage gate (free filaments: slots 1 to 3 in every set), bake at 2800 or 2000
  photons on the main thread (labelled workers 3), predictions by `predictedLin` at 90 degrees.
- Run: `SET=<pairA|pairB|s0056|s0057|s0059|s0060> PHOTONS=<n> npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/calibrated.bench.ts`
  in `app/`, then `benchmark/calibrated_merge.bench.ts` with `SHARDS` over the outputs.
- Finding: the 90 degree wall predictions do not depend on the bake photons (2800 against 2000 give 0.00 delta E00
  for every set), because the wall column comes from the engine pass with its own planned photons. The 2000 lower
  bound therefore equals the reference for walls; the files differ only in their header.
- Reproduction: a second dispatch (run 49697308012) of pairA at 2800 gave a byte-identical prediction file.

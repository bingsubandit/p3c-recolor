# T1: how to score Maia's click exports (frozen v1 check, release plan R7)

Everything runs from `app/` of a fresh clone (`GIT_LFS_SKIP_SMUDGE=1`, `npm ci`). Pull only the DNG you need
(about 15 MB each): `git lfs pull --include=data/photos/APC_0048.dng` (from the repo root). Each run takes seconds.
No model change: the frozen shipped v1 model, as `tools/bench.py` / `scripts/bench_ours.ts` predict it (no black patch).

## 1. Score one photo (primary: APC_0048)

Put the dev page's export (`T1_APC_0048.clicks.json`, made on task `t1-APC_0048-dng`, shadow question answered) anywhere, then:

```
cd app
CLICKS=/path/T1_APC_0048.clicks.json IMAGE=../data/photos/APC_0048.dng TAG=APC_0048 LEDGER=1 \
  npx vitest run -c sims/vitest.sims.config.ts sims/t1_score.sim.ts
```

The clicks' sha256 must equal the DNG's (the GPS-stripped files in `data/photos/`, the `sourceSha256` of `tasks.json`);
otherwise the scorer stops with "the clicks were made on another file". Outputs in `project/test-prints/T1/` (`OUT` to change):

- `score_v1_APC_0048.md` / `.json`: per cap unit measured hex, predicted hex (frozen v1, as-printed recipe: M, C, Y30W70,
  M, M, M; Amendment 1), dE00, and the median. Measured colour = the cap window's linear reading normalised by the K and W
  pads of the unit's row with the app's two-point rule (`normalizeLin` 'kw', gamma 1). Shadow rule of Amendment 1: a unit
  flagged as shadowed is not scored; a flagged K or W pad drops its row. The tiles and pads are not scored here (v1 does
  not describe a 1 mm shell over a K or W block).
- `score_APC_0048.md` / `.json`: the pre-registered decision rule (planar / atomic / enclosure), unchanged, on
  `predictions_amended.json`; `windows_APC_0048.json`: the 16 window readings.
- `LEDGER=1` appends the 16 windows (raw linear reading, se, pixel counts, normalised value, shadow flag, prediction and
  dE00 of the caps) to `data/measurements/measurements.json` and a section to `data/measurements/README.md` (ledger rule:
  same turn; re-running replaces the photo's records). Then run `npx @sudsylint/sudsy@0.0.4 fix --unsafe` on those two files
  (the scorer writes plain JSON) and commit. Without `LEDGER=1` nothing outside `OUT` is written.

## 2. The other five photos

The same command with `APC_0047`, `APC_0049` .. `APC_0052` (their DNGs in `data/photos/`, `TAG=APC_00xx`). They enter only
the lighting check below, not the model check (`photos.md`).

## 3. Lighting robustness across the photos (model-free)

Put the exports of all six photos into one folder (file names as downloaded, `T1_APC_00xx.clicks.json`), pull the DNGs, then:

```
cd app
T1_CLICKS=/path/to/exports PHOTOS=../data/photos \
  npx vitest run -c sims/vitest.sims.config.ts sims/lighting_check.sim.ts
```

Writes `project/test-prints/lighting/lighting_T1.md` / `.json`: per unit (caps and tile halves) the dE00 between each
photo's K/W-normalised colour and the across-photo median (max and median per unit), shadowed units left out of the photo
they are flagged in (a flagged reference pad drops the row), and a per-photo summary with the lighting/angle from the
task's `photoNote` and the camera tilt of the fit. Needs at least two photos.

## Dry run (no real clicks)

`sims/dryrun_clicks.sim.ts` writes synthetic exports (the known 3D corners projected with a guessed camera, on the real
DNG's sha256 and grid; the second camera also flags `cap M cavity 18` as shadowed):
`KIND=T1 IMAGE=../data/photos/APC_0048.dng OUT=/tmp/x/t1 npx vitest run -c sims/vitest.sims.config.ts sims/dryrun_clicks.sim.ts`.
The windows then lie on arbitrary pixels, so the colours are meaningless; it only shows that the scorers run and write
their tables. Tests: `app/tests/unit/t1V1.test.ts` (a photo equal to the v1 prediction scores 0 dE00; shadow rule),
`app/tests/unit/t1Measure.test.ts` (synthetic photo).

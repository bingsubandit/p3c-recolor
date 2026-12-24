# Plate A' (set N): lighting robustness across photos (model-free)

Several photos of the same print under different light and angles (set N, dev tasks `setn-*`, DNGs `data/photos/APC_0020`
to `APC_0034`). Pull only the DNGs of the exports you have (about 14 MB each: `git lfs pull --include=data/photos/APC_0033.dng`).
From `app/`:

1. Put the dev page's exports (`N_A_F_APC_0033.clicks.json`, ...) in one folder. Build the entry list (checks every
   export's sha256 against its DNG) and measure with the existing plate A' measurement code:

```
cd app
node sims/lighting_entries.mjs /path/to/exports ../data/photos /tmp/n_entries.json
CLICKS=/tmp/n_entries.json OUT=/tmp/n_meas ROOT=.. \
  npx vitest run -c sims/vitest.sims.config.ts sims/plate_a_measure.sim.ts
```

2. The spread (units flagged with an exclusion in the export, such as glare or shadow, or gated by plate A''s readability
   rule, have n = 0 and are left out of that photo):

```
N_MEASURED=/tmp/n_meas OUT=../project/test-prints/lighting \
  npx vitest run -c sims/vitest.sims.config.ts sims/lighting_check.sim.ts
```

Writes `project/test-prints/lighting/lighting_N.md` / `.json`: per unit (observation id such as `F:wall:3`, the units of
`plateObservations`) the dE00 between each photo's K/W-normalised colour (the unit's own K and W reference pins of that
photo, app `normalizeLin` 'kw') and the across-photo median, per-unit max and median, and a per-photo summary with the
lighting/angle from the task's `photoNote`. Units seen in only one photo are not listed. Photos of different pieces or
views only share units that are the same observation id. Reading values are written only to the output folder; nothing goes
into the ledger (it is not a new measurement of the print; if a set is read for scoring, the ledger rule applies there).

Dry run: `KIND=N IMAGE=../data/photos/APC_0033.dng OUT=/tmp/x/n npx vitest run -c sims/vitest.sims.config.ts sims/dryrun_clicks.sim.ts`
writes two synthetic exports of piece A, front view; run steps 1 and 2 on them. The guessed camera does not locate the
plate, so the reference pins read garbage and no unit gets a reference (0 units); with the reference-pin readings replaced by
plausible K/W values and a different illumination gain per photo, the spread was 0.00 dE00 on all 32 units, as it must be
(K/W normalisation removes a pure gain). This tests the plumbing only.

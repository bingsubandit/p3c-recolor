# What the two black band-aids still do (2026-12-12)

Measurement only; nothing was removed or tuned. Repro: `app/scripts/black_bandaids.ts` (`npx tsx scripts/black_bandaids.ts`, optimiser behaviour) and `python3 tools/bench.py` (accuracy; full run 692 s on 4 cores).

## What each does

1. Black-in-colours rule. `app/src/lib/optimizer.ts:303-313` (`candidateRecipes`) and `:432-445` (`optimizeColor`, +1000 cost): a recipe with a dark-role component AND a colour (C/M/Y, i.e. not dark and not white) is excluded unless `blackInColors` is on and its black ratio is <= `maxBlack` (default 0.05, `DEFAULT_PARAMS` `:410-413`). Grays (K, K+W) are never restricted. UI toggle "Allow black in colored mixes" `app/src/App.tsx:1108-1121` (slider under ?debug), passed at `App.tsx:677`, persisted in `lib/state/session.ts:173`. Preview is not touched directly; it only shows the recipe the optimiser returns.
2. Opaque-dark role. `app/src/lib/filaments.ts:105-135` (`filamentRoles`): dark = darkest filament with L* < 25 (`DARK_L_MAX`) and opaque (`filamentOpaque`), or the explicit `opaqueDark` flag (`filaments.ts:60`, UI checkbox `FilamentList.tsx:193-197`, kept in `sets.ts:205,442-454`, `filaments/slotEdit.ts:119`). Consumers: `setRoles` (`filaments.ts:148-153`) -> `table.roles` -> `optimizer.ts:179-196` (`black`, `colored` per recipe), i.e. it only chooses which slot rule 1 applies to; `setNotes.ts:65` ("no opaque black" note); `calibration/print.ts:189-197` (`isCmykwShape`); `CalibrationDialog.tsx:185`; and `modelSteps` (`filaments.ts:427`) -> `model.dark`, which the v1 light model ignores (`lightmodel/model.ts:19`) and the v2 model uses only with `blackModel` 'physical' or the 'patch' variant (`v2/materials.ts:77-79`, `patchDark`). With the role off, `roles.dark = []`, so no recipe counts as black and rule 1 is inert: black is free everywhere (uncapped).

So: "neither band-aid" = dark role off. "Rule off, role on" = toggle on with a large maxBlack.

## Accuracy: the standing benchmark

The benchmark scores the light model only (`scripts/bench_ours.ts`, v1 model, roles unused), never the optimiser. Both band-aids therefore cannot change any benchmark number: with, without either, and with neither give identical figures (by construction; not re-run per variant, since no switch reaches the code path). Current numbers (HEAD, my run; the committed `data/benchmark/results.md` is stale for 14 of 56 summary rows, not updated here). Median / p90 dE00, ours_cal; in-sample flags as the benchmark defines them:

| set                        | status                                     | n   | ours_cal     | ours_uncal    | Bambu         | Prusa refit   |
| -------------------------- | ------------------------------------------ | --- | ------------ | ------------- | ------------- | ------------- |
| ledger check print (paper) | held out (shipped optics fitted before it) | 11  | 3.68 / 5.67  | 7.94 / 12.01  | 13.26 / 20.52 | 10.93 / 23.52 |
| ledger model test          | in-sample                                  | 28  | 3.37 / 7.25  | 8.97 / 21.10  | 14.04 / 49.34 | 12.23 / 28.59 |
| ledger quick-black         | 4 of 6 in-sample                           | 6   | 7.65 / 12.89 | 18.26 / 19.88 | 28.47 / 30.83 | 11.93 / 27.86 |
| Prusa fitting              | in-sample (CV by fold)                     | 121 | 5.60 / 11.65 | 5.84 / 13.68  | 9.96 / 16.64  | 6.63 / 13.75  |
| Prusa holdout              | not clean for the mu prior                 | 97  | 5.33 / 12.64 | 8.27 / 16.73  | 8.49 / 18.12  | 7.36 / 14.96  |

What the rule hides is the model's accuracy on black+colour mixes, which the benchmark does show (median dE00, ours_cal, K plus a C/M/Y component, vs the other mixes of the same set):

| set                    | K+colour                                                     | n   | other mixes |
| ---------------------- | ------------------------------------------------------------ | --- | ----------- |
| check print (held out) | 8.09 (max 10.9; Navy C85 M10 K5 10.9, Forest C55 Y40 K5 5.2) | 2   | 3.48 (n=9)  |
| model test (in-sample) | 7.22 (max 16.6)                                              | 6   | 2.73 (n=22) |
| quick-black            | 7.65 (max 14.4)                                              | 6   | none        |

So black+colour is still about 2x to 3x worse than other mixes (no patch, ledger-fitted optics), but ours_cal still beats Bambu (28-50) and Prusa refit (12-31) on them. n is tiny (2 held out).

## Behaviour of the optimiser (shipped CMYKW table, 935 feasible recipes, 513 with black+colour)

Predicted dE00 of the model's preview to the target (not a measured error). Variants: A default; B toggle on (maxBlack 5%); B2 toggle on, maxBlack 15%; C dark role off.

| target                                                     | A = B                                      | B2 = C               |
| ---------------------------------------------------------- | ------------------------------------------ | -------------------- |
| navy #1F2A55                                               | 70%K+30%W 12.11                            | 65%C+20%M+15%K 9.34  |
| dark green #1B4D2E                                         | 60%C+25%M+15%Y 15.29                       | 35%C+50%Y+15%K 14.50 |
| dark purple #3B1F4D                                        | 70%K+30%W 16.65                            | 85%M+15%K 11.06      |
| maroon #6B1E2E, brown #5C3A21, teal #0E6B6B, olive #5A5A1E | unchanged in every variant                 |                      |
| pastel pink #F4C2D7 / pastel blue #BFD9F2                  | 15%M+85%W 4.61 / 30%C+70%W 6.97, unchanged |                      |

Mean predicted dE over the 9 targets: A 11.89, B 11.89, B2 10.88, C 10.88.

Findings:

- The shipped toggle (maxBlack 5%) is a no-op on this table: the minimum sub-layer rule (12% at 0.2 mm) leaves no feasible recipe with a K ratio of 5% (0 of 513), so switching the toggle on changes nothing until maxBlack >= 15%. Black+colour recipes in the table start at 15% K.
- Where black matters (navy, dark green, dark purple) the rule forces gray K+W (navy, purple) or a lightened CMY recipe, costing 0.8 to 5.6 predicted dE. Pastels and the mid-tone targets never use black.
- With the rule off the optimiser picks 15% K recipes for those three targets; the measured error of such mixes is about 7 to 8 median dE (table above), larger than the predicted gain for dark green (0.8), so the predicted advantage is within model error there.

## Tests that encode them (none touched)

- Rule 1: `app/src/lib/optimizer.test.ts:34` (keeps black out of coloured mixes by default) and `:46` (maxBlack with the toggle); `lib/golden.test.ts:65,79` (golden counts for `blackInColors` with maxBlack 0.2 / 0.1); `tests/unit/lib-extra.test.ts:107`; `lib/state/state.test.ts:48,242-247` (param persistence); `tests/component/App.test.tsx:179,194`; `e2e/app.spec.ts:92,126` (the checkbox label).
- Rule 2: `lib/sets.test.ts:102` (opaqueDark overrides the L* rule), `lib/filaments/slotEdit.test.ts:19,46,49`, `lib/lightmodel/v2/opacity.test.ts:55-56`, `tests/component/PrinterSetup.test.tsx:101`.
- `golden.default.json` stores the default table's candidate counts and best recipes.

## Caveats

Only 2 held-out black+colour swatches exist; the optimiser table dE is model-predicted, not printed. Removing rule 2 alone would also drop the "no opaque black" set note and the `isCmykwShape` calibration-print layout, which read the same role.

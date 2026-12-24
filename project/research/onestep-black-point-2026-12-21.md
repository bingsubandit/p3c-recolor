# One-step map and the black point (Dec 21 2026)

Question: a pure black target can land on a mix much lighter than the darkest printable one. Diagnosis: since the one-step palette each target is moved into the printable range (HPMINDE, CAM16-UCS planes, convex hull of the predictions) and the nearest mix to the MOVED point is chosen; the neutral axis of the hull ends at a lightness above the darkest prediction when that prediction is tinted.

Status of the evidence. The hashes in `onestep/step2-frozen-config.json` describe the Dec 13 evaluated version of `gamut.ts` and `onestep/{pmedian,medoid,metrics}.ts`; this change leaves them untouched (only `onestep/solve.ts` changed) and is evaluated separately here. Seed set B was scored in step 2 (`step2-seedB.md`) but never used to select anything, so it remains valid as a test set; it was seen before. No locked score is reported here: no candidate was chosen.

## Candidates (option `setMappingMode` in `lib/onestep/solve.ts`; default `baseline`, behaviour unchanged)

- baseline: hue-keeping hull map alone.
- bpc (A): linear map in XYZ taking source black to the darkest and source white to the lightest predicted mix (ICC v4 media-relative with black-point compensation, ISO 18619), then the hull map.
- lightness (B): L* 0..100 mapped linearly onto the darkest..lightest predicted L* (CIE 156 lightness remap), then the hull map.
- none (C): nearest recipe to the original target. The distance does not depend on any mapping, so C is "no move" and reverses the Dec 13 hue-preserving choice (Maia). Evaluated, not shippable without her decision.

## Seed A (development), shipped generic table, `sims/onestep_bpc.sim.ts`

Mean ΔE00 to the original, free mixes N = 4, 8, 16, 24, greedy + swaps, lambda 0, mean over N then over cases.

| mode          | overall | class 1 | class 2 | class 3 | class 4 | class 5 | class 6 | class 2 hue error |
| ------------- | ------- | ------- | ------- | ------- | ------- | ------- | ------- | ----------------- |
| baseline      | 7.395   | 1.08    | 14.07   | 7.20    | 6.41    | 7.02    | 8.59    | 3.93 deg          |
| bpc (A)       | 8.271   | 3.49    | 14.35   | 7.90    | 7.23    | 7.40    | 9.26    | 3.77 deg          |
| lightness (B) | 8.920   | 5.26    | 14.57   | 8.49    | 7.91    | 7.90    | 9.40    | 4.67 deg          |
| none (C)      | 7.023   | 1.08    | 12.29   | 7.20    | 6.21    | 6.78    | 8.58    | 30.89 deg         |

A and B move every target, including printable ones (class 1 worsens from 1.08 to 3.49 and 5.26), so neither beats the baseline. On the generic table the baseline already picks K100 for black (ΔE00 9.43) and W100 for white (5.00) in every mode.

## Owner-fit table (`tests/fixtures/historical/recipes.json`): DIAGNOSTIC ONLY, not clean for this question

| mode      | black pick (slots: %) | ΔE00 | magenta pick    | ΔE00 |
| --------- | --------------------- | ---- | --------------- | ---- |
| baseline  | 2,3,4: 35/45/20       | 17.1 | 1,2,5: 15/45/40 | 19.3 |
| bpc       | 4: 100                | 10.2 | 1,2,5: 15/55/30 | 18.8 |
| lightness | 1,3,4: 30/35/35       | 15.6 | 1,2,5: 15/45/40 | 19.3 |
| none      | 4: 100                | 10.2 | 2,5: 60/40      | 15.8 |

White is 5: 100 in all modes. The defect exists where the darkest prediction is tinted; BPC fixes it there but costs on the development split because it rescales targets that are already printable.

## Store fix (same day)

A calibration under the legacy key is applied to the built-in set only when its identity matches (the import check); otherwise it stays stored, a notice in the calibration dialog offers "Use it anyway", which records its fits and applies it, so status and predictions read the same calibration. Tests: `src/lib/sets.legacyKey.test.ts`.

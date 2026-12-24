# v2 takeover: pre-registered decision rule (2026-12-10)

Written and committed before any v2 locked-set prediction exists. Text from the lead, kept in substance.

## Decision rule

v2 (the deposit variant, G1 from print V) replaces v1 on the site only if, on each scored locked set:

- v2 median dE00 <= v1 median + 0.3, AND
- v2 p90 dE00 <= v1 p90 + 1.0,

AND the pooled median over all scored sets is lower for v2 than for v1.

- v1 is the site model as shipped at scoring time, without the black patch (removed Dec 10 by Maia's decision).
- Each set is scored once. Results are reported as they come out, with and without each remaining band-aid (black-in-colours rule, opaque-dark role).

## Sets and fitting data

- Prusa holdout: v2 is fitted by cross-validation by filament on `data/benchmark/prusa/fitting-set.jsonl` only. The deposit (0 or fitted) is chosen inside that CV.
- Calibration check print and model test print: the P3C v2 fit uses only the ledger wall swatches, the wedge and print V V1+V2. V2 was scored once on Dec 10 and is now fitting data.
- Translucent black prints: scored with v2 only if the TK optics come from data outside them; otherwise reported as uncalibrated. Disclosed as not held out for the black question.
- Plate A': reported only. Its controls failed, so it is not a verdict.

## Contamination disclosure

The check print, the model test print and the Prusa holdout are not clean for the muPrior rule (`docs/standing-rules.md`).

## Known risk, recorded in advance

The thin-tops p90 on black mixes over white: print V V2 gave G1 6.35 against the patch's 3.22. This may fail the p90 clause on sets with such mixes.

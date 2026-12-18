# Tops print predictions: not frozen (2026-12-18)

Design §7 step 1 does not fully specify how `predictions.json` is produced, so nothing is frozen here and nothing is invented.

- The K base under the solid units is not modelled: design §4 gap (4) ("the draft job predictions end the solid units on the bed, not the K base; fix this before freezing"). `app/sims/s3b_top_methods.sim.ts` `JOB=` still has no K-base option.
- Which prediction keys are frozen is not stated. `UnitPrediction` in `topsReadout.ts` assumes the draft's `wall_app`, `R45_mc`, `Rtop_ad`, `Rtop_app` and `Stop_ad` (`project/research/s3b-tops/job_predictions_draft.json`).
- The optics hash and the commit to record are not specified (what the hash covers).
- Slab thickness for the top translucency arm (1.0 mm default or 0.6 mm sensitivity arm) is not chosen for the frozen run.
- The layout is still the draft; the 3MF, `check_3mf` and the slice come before the predictions (design §7 steps 1-2).

# Tracker: where we are in the plan

The one place that says which step is open and what finishes it. Steps and exits come from [`release-plan-v2.md`](release-plan-v2.md) and [`research/stage2-plan-2026-12-16.md`](research/stage2-plan-2026-12-16.md); evidence and scores stay in their own files. Updated in the same commit as the work. Finished steps have one line here; their full rows and histories, and the full text of open rows as written up to Dec 30, are in [`tracker-done.md`](tracker-done.md).

Updated: Dec 31 2026.

A step is done only when its "done when" is met and the evidence is linked.

## Open: waiting for the owner

- **T.1** made-up card photos with known colours, for detection and the reader ([tools](../tools/cardrender/README.md), [plan](research/rendered-photos-plan-2026-12-30.md), [record](../tools/cardrender/cycles/STEPS.md)).
  - Waits (not urgent): the timing run on the owner's PC with the folder sent Dec 31 (artifact 18298862901 of run 52890696758: raw, full size, real sub-layers, drawn roughness). Its Windows check passed on the processor; no graphics card has run it. At most 1.8 s per half-size sample: an overnight run; otherwise rethink. At the sensor's size a sample has 4 times the pixels, so that limit is about 7.2 s (an estimate from the pixel count, not measured).
  - Open question: D0's blotch limits and P3's sample counts rested on the old finder's evenness check, which is deleted; which measure and how many samples ([plan](research/rendered-photos-plan-2026-12-30.md), "Open: the blotch limits").
  - Layer lines (Dec 31): the proof test ended in STOP; most of the misfit is the measure. It does not matter for finding the card ([plan](research/rendered-photos-plan-2026-12-30.md), part C, "Result"). Renders are unfit for colour and for judging line contrast. D1 also compares the black strips' line contrast in camera channels, with no pass limit.
  - Then: ten scenes without a readable card, 40 scenes.
- **3A.3 Exit 3A:** the other filament set calibrated, printed and scored on mixes not used for calibration; tested limits published.
  - Ready: [registration](research/s3a-prereg-2026-12-29.md) (design frozen, amended Dec 31), [print files and photo instructions](test-prints/s3a/PHOTO-INSTRUCTIONS.md). Cards printed. The earlier photos are not used.
  - Waits: 12 RAW photos in one sitting (calibration card 2 x 3, card A x 3, card B x 3), black backing, no grey card. The files of A and B are locked on arrival.
  - Then, without the owner: intake, prediction freeze, open A and B, score once. After that the U.18 recalculation test.
- **3C.2** see-through print, pure parts and mixtures: printed, photographed, scored. Grey card reference: patch 1E ([Amendment 3](research/s3c-prereg-2026-12-24.md), before any photo).
  - Waits: the transparent print (1 h 36 m, 38 g) and nine photos ([instructions](test-prints/s3c-seethrough/PHOTO-INSTRUCTIONS.md), [registration](research/s3c-prereg-2026-12-24.md)). Mixture readings use the method of 2.5.
  - Also registered: a second analysis with [tiles of real size](research/s3c-finite-tile-registration-2026-12-28.md), reported after the frozen result; it never closes the gate alone.
- **U.20** every unread patch is shown (built) and the newer card finder, live since Dec 30 as the app's only one ([history](tracker-done.md)).
  - Not checked: the rest of its real test (same readings; other new card photos).
  - Open, lead decision: glare on a black strip below the limit; job 1 intake judges row windows only.
- **U.11** several models in one print, step 5: open a joined two-plate file in Bambu Studio; blind test of the estimate ([design](research/multi-object.md)).
- **U.19** split a file into its objects (built): the owner opens a split file in Studio. Known preview differences are in [history](tracker-done.md).

## Open: other

- **Old saved data** (no step id): not supported before the launch (owner, Dec 31). Deleting the old readers is built and green on branch `left-6`. It lands after the 3A.3 score, because it touches files the freeze and the score import. Done when: it is on `main`.
- **0** trace and stabilize. Needs nobody: give a new agent only a fresh checkout and the task "read the repository entry point, report release readiness and reproduce the smallest prediction fixture" (the fixture: [playbooks](../docs/workflows/README.md)). Done when: it needs no hint ([tried Dec 31, not passed](rehearsals/0P-2026-12-31.md)). The incoming-provider rehearsal waits for access.
- **2.5 Exit stage 2:** one calibration method, known failures listed, target median 5 or better, and it looks right.
  - Provisional: `lmmap`, live for every set since Dec 29 ([decision](decisions.md)); median 3.77 (met), p90 9.29 and spread 1.77 miss; "looks right" not judged.
  - Shown better on one CMYKW print only; the form with black and white strips is unscored (3A.3 tests it).
  - Known failures: mixes with black; cyan + yellow greens ([diagnosis](research/where-prusa-wins-2026-12.md)); predictions too light and too saturated, cause open; see-through mixes in calibration-fit tables have no value over a dark background.
- **3B.4 Exit 3B** (later): tops and walls match on a real model, looked at by eye; repeat the top-against-wall comparison.
- **3C.4 Exit 3C:** clear, tinted and mixtures: measured result, usable preview, right construction in the slice. Needs 3C.2.
- **5.1** freeze everything for the sealed set (hashed manifest, includes every other method with published and measured colour, [registration](research/fair-comparison-prereg-2026-12-28.md)). Needs all of 3.
- **5.2** sealed Bambu set (later): card, then evaluation, scored once and published as it comes out. Needs 5.1, then the owner.
- **6** release: one candidate signed off by the owner, live build verified. Needs 5.2, U.7.
  - Includes the demonstration the [plan](release-plan-v2.md) promises ("Next deliverable"), not done yet: the owner sees, in a clean browser, the estimate, a calibrated estimate and the matching export of one existing model, each with the code and parameters used. Best after the 3A.3 score.
- **U.3** design system, accent colour, named menus, colour list: open.
- **U.18** calibrations survive app updates: build steps 1 to 5 in the app; step 6 (recalculation) is in but switched off (`AUTO_RECALCULATE`); step 7 open. The recalculation test follows the 3A.3 score. The window-size follow-up (the reader takes them from the card's design) waits for the 3A.3 score too: it changes `cardMeasure.ts`, which 3A.3's scorer imports and pins (`benchmark/evalPins.ts`); see also `job1ReaderPins.ts`. Then: done when the `it.fails` case of `cardDesigns.test.ts` passes as `it` and today's card reads the same.
- **U.23** transparent colours and the transparency control: peeled view and control are live. Open: speed on a laptop not timed; the chroma cut-off stays (`clearOnlyByHand`); not checked on a print ([note](research/transparent-preview-2026-12.md), [design](research/transparency-control-2026-12.md)).
- **See-through calibration print** (no step id; follow-up of 3C, holds nothing up): [design](research/transparent-calibration-design-2026-12.md); waits for 3C.2. Nothing to print.

## Finished

One line each; the row as it was is in [`tracker-done.md`](tracker-done.md).

- **U.22** models of several files (ZIP, folder), and several models at once: live, checked on the site Dec 31 (build 82c8ef95, Chromium and WebKit) with a ZIP of two models and a textured one.
- **1** production scorecard: one replay command, targets independent of the model.
- **2.1** S7 card photos: rule published first, read once, recorded refusal ([ledger](../data/measurements/README.md)).
- **2.2** S8 prediction settings frozen: [`config-v1`](../config/prediction-config-v1.json). Replaced Dec 31 by [`config-v2`](../config/prediction-config-v2.json) (one fit search, rule `s5` removed; v1 stays as the job-1 record).
- **2.3** S9, S10 evaluation print frozen: [primary manifest](../data/benchmark/production/eval-2b/freeze-3/manifest.json) ([which freeze is which](../data/benchmark/production/eval-2b/README.md)).
- **2.4** job 1 scored Dec 27, provisional (backing assumed dark); photos in the registered setup, if made, decide ([results](research/job1-results-2026-12-27.md), [fair comparison](research/fair-comparison-2026-12-28.md)).
- **3B.1** flat tops print, photos and clicks: [readout](test-prints/s3b-flat-tops/READOUT-FREEZE.md).
- **3B.2** tops scored once: [scores](test-prints/s3b-flat-tops/scores.json); F3 has no top print, the stage stays open.
- **3B.3** tops method in the app, not proven by a print ([five mixes](research/s3b-five-mixes-2026-12-27.md), [decision](decisions.md)).
- **3A.1** other filament set chosen: eSUN Brown, Overture Matte Skin, Snapmaker Cyan ([decision](decisions.md)).
- **3A.2** app works with that set, no print yet ([tests](../app/src/lib/sets3a.test.ts)).
- **3C.1** see-through test frozen and sliced ([registration](research/s3c-prereg-2026-12-24.md)).
- **3C.3** see-through mixes in the app; estimate not checked on a print ([tests](../app/src/lib/seeThroughMix.test.ts)).
- **U.1** new frame, setup always visible.
- **U.2** setup panel, safe Clear.
- **U.4** calibration in three steps.
- **U.5** export on one page.
- **U.6** start page, filament picker, lighthouse.
- **U.7** swatch check and clean-up.
- **U.8** one white scale for matching and preview ([decision](decisions.md)).
- **U.9** owner feedback Dec 25.
- **U.10** no freezing, build plate.
- **U.12** short UI text.
- **U.13** built-in example models with picture tiles.
- **U.14** new users get an unbranded CMYKW set.
- **U.14b** exports name each filament's own preset.
- **U.15** calibration as steps.
- **U.16** getting started page.
- **U.17** one calibration store per filament ([design](research/per-filament-calibration.md)); left for after the release: corrections per recipe (step 9).
- **U.21** one "See-through" checkbox; not checked on a print.
- **U.24** phone layout; live, checked on the owner's iPhone.

Working method, not plan steps (details in [history](tracker-done.md)): [CI for notes-only pushes](../docs/testing.md), test cleanup of Dec 30.

## Parked

Not worked on. One comes back only when a step fails its "done when" and needs it, or when Maia asks.

- Smaller calibration card; longer fit search; set N photos; list of past steps for undo.
- Shares below 15 % (light greys, sand, amber are limited by the smallest share, not by the scale); look at existing low-dose prints first; earliest after 2.5.
- White level computed by the model from a fixed reference white (option M) instead of the typed-in 0.85: config v2, after 2.5. Criteria registered before: white shows as white, nothing clips at the reference TD, error on a fresh print no worse within noise; the level is not chosen on the evaluation print. The wall level needs one separate RAW photo with the grey card beside an already opened card, only when option M is taken up.
- Clipped solid channel as an upper limit instead of an exact target (the "yellow fix"; `releaseOutOfRange`, branch `sim-card-clip`). Its second test passed with `coord` and `lm` ([result](research/card-clip-second-test-2026-12.md), section 8); it is not in config-v1 ([decision](decisions.md), Dec 24) and not tested in `lmmap`. Settings from card mixes only; scored once on the next print that contains yellow (the 3A set has none), never on job 1; adoption is the owner's. Queued for step 2.5.
- Refraction at the surface (Fresnel, Snell) instead of a constant internal reflection: with fixed optics 1.7 to 1.9 dE00 median on pure walls and tops (max 9 to 13), partly absorbed by calibration, not measured. Config v2 candidate, methods-audit gap 3; first simulate with refitting, before any print.
- Light trap (Maia's idea, Dec 28; earlier drafts: plate T2 never printed, legacy nub plate, skipped on the card; never measured): Shape (Dec 28, first 2D calculation, scripts are not in the repository): a V groove over the strip's whole height next to the flat black, 1.2 mm open, about 5 mm deep, tapering to nothing; constant cross-section, no supports; closed by a 1.2 mm bridge at the top, black foot below. In uniform light flat black returns 6.4 to 8.1 %, the groove 0.1 to 0.2 % straight on and 0.7 to 1.1 % at 26 degrees; straight slot, hidden chamber and curved horn were no better overall. Strip 3 mm flat + 1.2 groove + about 0.4 rib. Width: card 119 mm; on all 5 strips the foot would be 131 mm (limit 130), on 3 (ends and middle) about 128. Open: the slicer keeping the taper (line 0.42 mm), strings across the opening at tool changes, layer ridges, reading window at small card sizes. Slice check and T.1 render before the owner decides. The slot reads the camera's stray light alone; the flat strip reads stray light plus surface shine, which the squares also have, so the flat strips stay the reference. White stays flat (a hollow in white is shaded). It would also settle the glare range of [camera-model](research/camera-model-2026-12.md) without a separate photo. First simulate (T.1): slot width and depth, residual reflectance, gain for the reader;
  Backlog (owner, Dec 28): no work, no simulation, no slice check until the owner takes it up. The next card keeps flat black strips.

## Dropped

- Black-in-white ladder print (Dec 24): a five-dose version was already printed on Dec 1.

## How this is used

- **Every task names its step** and the "done when" it moves. Work that fits no step goes to Parked, unless Maia asked for it; then it gets a step here first.
- **Main path first.** While a step waits for Maia, take what can go on without her: a "Without the owner" or "Needs nobody" line in an open step. Never a new side question.
- **Before asking Maia for a print or photos**, write three lines: what the existing data already says, which decision it settles, which step it belongs to.
- **A failed test gets one bounded fix.** If that fails too, keep what we have, note it, go on.
- **Each report to Maia** says which step moved, what is still missing for it, and what comes next.

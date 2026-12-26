# Tracker: where we are in the plan

The one place that says which step is open and what finishes it. Steps and exits come from [`release-plan-v2.md`](release-plan-v2.md) and [`research/stage2-plan-2026-12-16.md`](research/stage2-plan-2026-12-16.md); evidence and scores stay in their own files. Updated in the same commit as the work.

Updated: Dec 24 2026.

## Now

| Lane      | Open step                           | Next action                                                                                          | Who    |
| --------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------- | ------ |
| Main path | **2.4** Job 1: the evaluation print | Printed (about 3 h 56 m), 3 photos of each card, scored once                                         | Maia   |
| Main path | **3B.1** Flat tops photos           | Scored Dec 24: flat-top preview by the layer model; no top print for users                           | Agents |
| Main path | **3C.2** See-through print          | Print the plate (1 h 36 m, 38 g), then 9 photos (`test-prints/s3c-seethrough/PHOTO-INSTRUCTIONS.md`) | Maia   |
| App       | **U.2, U.3** Redesign               | Setup panel with Clear; colours, menus, palette                                                      | Agents |

## Main path

State: done, open, waiting (for whom), or next. A step is done only when its "done when" is met and the evidence is linked here.

| Step | What                                       | Done when                                                                                                            | State                                                                                                                                                                                                                                                                                                                                                       |
| ---- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Trace and stabilize                        | A fresh session can resume from the repo alone                                                                       | open: one rehearsal left                                                                                                                                                                                                                                                                                                                                    |
| 1    | Production scorecard                       | One replay command, targets independent of the model                                                                 | done                                                                                                                                                                                                                                                                                                                                                        |
| 2.1  | S7: card photos                            | Rule published before reading; the 5 photos with a dark cloth read once; one valid capture set or a recorded refusal | done: rule published first; read once Dec 24; recorded refusal: `cloth1` 11 of 16 cells and photographed from the other face; job 1 runs on two sets ([ledger 3d](../data/measurements/README.md), [protocol](calibration/photo-session-2026-12/protocol.md))                                                                                               |
| 2.2  | S8: freeze the prediction settings         | `config/prediction-config-v1.json` committed, scorecard rerun                                                        | done Dec 24: [`config-v1`](../config/prediction-config-v1.json) frozen, scorecard rerun ([ledger](decisions.md))                                                                                                                                                                                                                                            |
| 2.3  | S9, S10: freeze the evaluation print       | No wall cells added (ledger, Dec 24); final plate checked and sliced; all predictions hashed before any photo        | done Dec 24: [predictions](../data/benchmark/production/eval-2b/freeze/manifest.json), [plate](test-prints/eval-2b-job1/final/plate.json)                                                                                                                                                                                                                   |
| 2.4  | Job 1: evaluation print (about 3 h 47 m)   | Printed, photographed, scored once                                                                                   | waiting for Maia: [print and photo page](test-prints/eval-2b-job1/PHOTO-INSTRUCTIONS.md)                                                                                                                                                                                                                                                                    |
| 2.5  | **Exit stage 2**                           | One calibration method chosen, known failures listed; target median 5 or better, and it looks right                  | needs 2.4                                                                                                                                                                                                                                                                                                                                                   |
| 3B.1 | Flat tops print                            | Photos and clicks in                                                                                                 | done Dec 24: nine photos, corners marked from the images and confirmed by the lead ([freeze](test-prints/s3b-flat-tops/READOUT-FREEZE.md))                                                                                                                                                                                                                  |
| 3B.2 | Score the tops                             | F1, F2 and F3 answered once by the registered rules                                                                  | done Dec 24, one run ([scores](test-prints/s3b-flat-tops/scores.json)): F1 pass (card), fail (estimate); F2 layer-model preview for both; F3 no top print, the stage stays open                                                                                                                                                                             |
| 3B.3 | Build the tops method into the app         | Preview and export use it for every set, estimated or calibrated; survives slicing                                   | done Dec 25: top recipe on by default in preview and export for every set (owner, [decision](decisions.md)); not proven by a print. Sloped faces predicted at their true angle and S painted under 45 degrees ([research](research/s3b-angles-2026-12-25.md)); slopes checked on development data from above only, 20 degrees and undersides never measured |
| 3B.4 | **Exit 3B**                                | Tops and walls match on a real model (candidate: the lighthouse)                                                     | 3B.3 done; a real model is looked at by eye, and the top-against-wall comparison is repeated after 2.4 and can reverse the choice                                                                                                                                                                                                                           |
| 3A.1 | Choose another filament set                | A set from Maia's spools, chosen by which assumptions it tests                                                       | done: eSUN Brown, Overture Matte Skin, Snapmaker Cyan; black and white for calibration only ([decision](decisions.md), Dec 24: 3A set)                                                                                                                                                                                                                      |
| 3A.2 | Make the app work with that set            | Every CMYKW-only assumption found and fixed; estimate, card, fit and export work                                     | done: [engine tests](../app/src/lib/sets3a.test.ts), [Setup panel switch](../app/tests/component/CalibrationOnly.test.tsx); no print yet                                                                                                                                                                                                                    |
| 3A.3 | **Exit 3A**                                | The set calibrated, printed and scored on mixes not used for calibration; tested limits published                    | needs 2.5, 3A.2, then Maia; first generalise the scoring tools (job1Score and friends are fixed to the built-in set)                                                                                                                                                                                                                                        |
| 3C.1 | Freeze the see-through test                | Registration frozen, plate sliced and checked (SUNLU Clear, Clear Blue, Clear Orange; one print)                     | done: [registration](research/s3c-prereg-2026-12-24.md), [plate](test-prints/s3c-seethrough/)                                                                                                                                                                                                                                                               |
| 3C.2 | See-through print: pure parts and mixtures | Printed, photographed, scored                                                                                        | open: Maia (print, 9 photos); mixture readings need 2.5                                                                                                                                                                                                                                                                                                     |
| 3C.3 | See-through mixtures in the app            | Preview and export of mixes with a clear filament                                                                    | done: colour added by hand, [tests](../app/src/lib/seeThroughMix.test.ts), sliced solid; estimate not checked on a print                                                                                                                                                                                                                                    |
| 3C.4 | **Exit 3C**                                | Clear parts, tinted parts and mixtures: measured result, usable preview, right construction in the slice             | needs 3C.2, 3C.3                                                                                                                                                                                                                                                                                                                                            |
| 5.1  | Freeze everything for the sealed set       | Hashed manifest; 3A, 3B and 3C passed                                                                                | needs all of 3                                                                                                                                                                                                                                                                                                                                              |
| 5.2  | Sealed Bambu set: card, then evaluation    | Scored once and published as it comes out                                                                            | needs 5.1, then Maia                                                                                                                                                                                                                                                                                                                                        |
| 6    | Release                                    | One candidate signed off by Maia, live build verified                                                                | needs 5.2, U.7                                                                                                                                                                                                                                                                                                                                              |

## App lane

The redesign Maia asked for on Dec 23. It runs beside the main path and must not change predictions or exports. U.8 is the one exception Maia asked for: predictions stay, but matching can pick another mix, so an export can differ.

| Step | What                                                                                    | State |
| ---- | --------------------------------------------------------------------------------------- | ----- |
| U.1  | New frame, setup always visible                                                         | done  |
| U.2  | Setup panel, safe Clear                                                                 | done  |
| U.3  | Design system, accent colour, named menus, colour list                                  | open  |
| U.4  | Calibration in three steps                                                              | done  |
| U.5  | Export on one page                                                                      | done  |
| U.6  | Start page, filament picker, lighthouse                                                 | done  |
| U.7  | Swatch check, clean-up; no screen left outside the system                               | done  |
| U.8  | One white scale for matching and preview                                                | done  |
| U.9  | Owner feedback Dec 25                                                                   | done  |
| U.10 | No freezing, build plate                                                                | done  |
| U.11 | Several objects on one plate (moving: only while a Move button is on; Maia, 2026-12-26) | open  |

U.11 steps (design: [research/multi-object.md](research/multi-object.md)). Proposed, not yet decided: steps 1 to 5 before the sealed-test freeze (steps 2 and 3 held until after its scoring if not stable), 6 and 7 after 1.0; 1.0 does not wait.

1. Gate: joined files slice; the checker rejects a bad plate; tower sizes measured. Left: open one joined file in the desktop app.
2. Scene of several objects inside the app, no visible change. Done: `app/src/lib/scene/`, session v4; restore, estimate and export still take the first object.
3. Plate export and combined estimate, not reachable from the UI.
4. Smallest useful version: add, automatic free place, list, remove, tower outline, "no room".
5. Move, Arrange, copies, rotate per object. Objects move only while a Move button is on; otherwise dragging turns the view (Maia, 2026-12-26).
6. "Only this object" colours, texture size and colours per object.
7. Choose a plate from a multi-plate file; split a file into its items.

## Parked

Not worked on. One comes back only when a step fails its "done when" and needs it, or when Maia asks.

- Yellow fix: its last test is running. Pass: Maia decides whether it goes into 2.2. Fail: dropped, no third test.
- Smaller calibration card; longer fit search; set N photos; list of past steps for undo.
- Shares below 15 % (light greys, sand, amber are limited by the smallest share, not by the scale); look at existing low-dose prints first; earliest after 2.5.
- White level computed by the model from a fixed reference white (option M) instead of the typed-in 0.85: config v2, after 2.5. Criteria registered before: white shows as white, nothing clips at the reference TD, error on a fresh print no worse within noise; the level is not chosen on the evaluation print.

## Dropped

- Black-in-white ladder print (Dec 24): a five-dose version was already printed on Dec 1.

## How this is used

- **Every task names its step** and the "done when" it moves. Work that fits no step goes to Parked, unless Maia asked for it; then it gets a step here first.
- **Main path first.** While a step waits for Maia, take the next one marked "needs nobody", never a new side question.
- **Before asking Maia for a print or photos**, write three lines: what the existing data already says, which decision it settles, which step it belongs to.
- **A failed test gets one bounded fix.** If that fails too, keep what we have, note it, go on.
- **Each report to Maia** says which step moved, what is still missing for it, and what comes next.

# Tracker: where we are in the plan

The one place that says which step is open and what finishes it. Steps and exits come from [`release-plan-v2.md`](release-plan-v2.md) and [`research/stage2-plan-2026-12-16.md`](research/stage2-plan-2026-12-16.md); evidence and scores stay in their own files. Updated in the same commit as the work.

Updated: Dec 24 2026.

## Now

| Lane      | Open step                           | Next action                                                                                          | Who    |
| --------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------- | ------ |
| Main path | **2.3** Freeze the evaluation print | Run the 30 calibrations on GitHub, freeze the predictions, final plate after the front mark decision | Agent  |
| Main path | **3B.1** Flat tops photos           | Print is running; then 6 photos, 8 clicks on three of them                                           | Maia   |
| Main path | **3A.2** Other set                  | Add the "for calibration only" switch to the Setup panel once the redesign work there is on main     | Agent  |
| Main path | **3C.2** See-through print          | Print the plate (1 h 36 m, 38 g), then 9 photos (`test-prints/s3c-seethrough/PHOTO-INSTRUCTIONS.md`) | Maia   |
| App       | **U.2, U.3, U.5** Redesign          | Setup panel with Clear; colours, menus, palette; export on one page                                  | Agents |

## Main path

State: done, open, waiting (for whom), or next. A step is done only when its "done when" is met and the evidence is linked here.

| Step | What                                       | Done when                                                                                                            | State                                                                                                                                                                                                                                                         |
| ---- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Trace and stabilize                        | A fresh session can resume from the repo alone                                                                       | open: one rehearsal left                                                                                                                                                                                                                                      |
| 1    | Production scorecard                       | One replay command, targets independent of the model                                                                 | done                                                                                                                                                                                                                                                          |
| 2.1  | S7: card photos                            | Rule published before reading; the 5 photos with a dark cloth read once; one valid capture set or a recorded refusal | done: rule published first; read once Dec 24; recorded refusal: `cloth1` 11 of 16 cells and photographed from the other face; job 1 runs on two sets ([ledger 3d](../data/measurements/README.md), [protocol](calibration/photo-session-2026-12/protocol.md)) |
| 2.2  | S8: freeze the prediction settings         | `config/prediction-config-v1.json` committed, scorecard rerun                                                        | done Dec 24: [`config-v1`](../config/prediction-config-v1.json) frozen, scorecard rerun ([ledger](decisions.md))                                                                                                                                              |
| 2.3  | S9, S10: freeze the evaluation print       | No wall cells added (ledger, Dec 24); final plate checked and sliced; all predictions hashed before any photo        | open: agent (30 calibrations)                                                                                                                                                                                                                                 |
| 2.4  | Job 1: evaluation print (about 3 h 47 m)   | Printed, photographed, scored once                                                                                   | needs 2.3, then Maia                                                                                                                                                                                                                                          |
| 2.5  | **Exit stage 2**                           | One calibration method chosen, known failures listed; target median 5 or better, and it looks right                  | needs 2.4                                                                                                                                                                                                                                                     |
| 3B.1 | Flat tops print                            | Photos and clicks in                                                                                                 | open: Maia                                                                                                                                                                                                                                                    |
| 3B.2 | Score the tops                             | F1, F2 and F3 answered once by the registered rules                                                                  | needs 3B.1                                                                                                                                                                                                                                                    |
| 3B.3 | Build the tops method into the app         | Preview and export use it for every set, estimated or calibrated; survives slicing                                   | needs 3B.2                                                                                                                                                                                                                                                    |
| 3B.4 | **Exit 3B**                                | Tops and walls match on a real model (candidate: the lighthouse)                                                     | needs 3B.3                                                                                                                                                                                                                                                    |
| 3A.1 | Choose another filament set                | A set from Maia's spools, chosen by which assumptions it tests                                                       | done: eSUN Brown, Overture Matte Skin, Snapmaker Cyan; black and white for calibration only ([decision](decisions.md), Dec 24: 3A set)                                                                                                                        |
| 3A.2 | Make the app work with that set            | Every CMYKW-only assumption found and fixed; estimate, card, fit and export work                                     | open: agent. Estimate, card, fit and export pass for that set in [tests](../app/src/lib/sets3a.test.ts); missing: the switch in the Setup panel                                                                                                               |
| 3A.3 | **Exit 3A**                                | The set calibrated, printed and scored on mixes not used for calibration; tested limits published                    | needs 2.5, 3A.2, then Maia                                                                                                                                                                                                                                    |
| 3C.1 | Freeze the see-through test                | Registration frozen, plate sliced and checked (SUNLU Clear, Clear Blue, Clear Orange; one print)                     | done: [registration](research/s3c-prereg-2026-12-24.md), [plate](test-prints/s3c-seethrough/)                                                                                                                                                                 |
| 3C.2 | See-through print: pure parts and mixtures | Printed, photographed, scored                                                                                        | open: Maia (print, 9 photos); mixture readings need 2.5                                                                                                                                                                                                       |
| 3C.3 | See-through mixtures in the app            | Preview and export of mixes with a clear filament                                                                    | needs 3A.2                                                                                                                                                                                                                                                    |
| 3C.4 | **Exit 3C**                                | Clear parts, tinted parts and mixtures: measured result, usable preview, right construction in the slice             | needs 3C.2, 3C.3                                                                                                                                                                                                                                              |
| 5.1  | Freeze everything for the sealed set       | Hashed manifest; 3A, 3B and 3C passed                                                                                | needs all of 3                                                                                                                                                                                                                                                |
| 5.2  | Sealed Bambu set: card, then evaluation    | Scored once and published as it comes out                                                                            | needs 5.1, then Maia                                                                                                                                                                                                                                          |
| 6    | Release                                    | One candidate signed off by Maia, live build verified                                                                | needs 5.2, U.7                                                                                                                                                                                                                                                |

## App lane

The redesign Maia asked for on Dec 23. It runs beside the main path and must not change predictions or exports.

| Step | What                                                      | State                          |
| ---- | --------------------------------------------------------- | ------------------------------ |
| U.1  | New frame, setup always visible                           | done                           |
| U.2  | Setup panel, safe Clear                                   | panel done; Clear under review |
| U.3  | Design system, accent colour, named menus, colour list    | open                           |
| U.4  | Calibration in three steps                                | needs U.3                      |
| U.5  | Export on one page                                        | open                           |
| U.6  | Start page, filament picker, lighthouse                   | needs U.2, U.3                 |
| U.7  | Swatch check, clean-up; no screen left outside the system | needs U.4 to U.6               |

## Parked

Not worked on. One comes back only when a step fails its "done when" and needs it, or when Maia asks.

- Yellow fix: its last test is running. Pass: Maia decides whether it goes into 2.2. Fail: dropped, no third test.
- Smaller calibration card; longer fit search; set N photos; list of past steps for undo.

## Dropped

- Black-in-white ladder print (Dec 24): a five-dose version was already printed on Dec 1.

## How this is used

- **Every task names its step** and the "done when" it moves. Work that fits no step goes to Parked, unless Maia asked for it; then it gets a step here first.
- **Main path first.** While a step waits for Maia, take the next one marked "needs nobody", never a new side question.
- **Before asking Maia for a print or photos**, write three lines: what the existing data already says, which decision it settles, which step it belongs to.
- **A failed test gets one bounded fix.** If that fails too, keep what we have, note it, go on.
- **Each report to Maia** says which step moved, what is still missing for it, and what comes next.

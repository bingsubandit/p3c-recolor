# Tops photos, 8 clicked corners (camera resection): validation FAILED, not adopted (2026-12-23)

**Verdict.** The pre-stated pass rule was not met: rules 1 to 3 pass, rule 4 does not. The feature is **not** merged and there is no AMENDMENT4. Marking stays as registered (every face corner, twice; `project/test-prints/s3b-tops/READOUT-FREEZE.md`). No frozen file, prediction, window, decision rule or pass mark on `main` changed. When this was written `main` held no photo and no click file of this print; no photo, sealed file or locked set was opened.

## What was run

- Code and seeds: branch `tops-few-clicks`, commit f95693c5 (fixed before the first run). Run once: GitHub Actions `sim.yml` run 51411815811, ten jobs.
- `app/sims/s3b_tops_resection.sim.ts` (seeds 932000 to 932008, 1200 synthetic photos per case) and `app/sims/s3b_tops_rehearsal.sim.ts` (8-corner worlds on seeds 933011 and 933012).

## Rule by rule

1. Upper 95 % Clopper-Pearson bound (one-sided) on the share of accepted photos with a window corner outside its true face at most 0.05 in every case: **PASS** (largest 0.0302).
2. No unit-window corner outside its face in any accepted photo: **PASS** (0 in all cases).
3. Upside-down overhead photos meet rule 1: **PASS** (all 1200 rejected, so none accepted).
4. Rehearsal worlds A and B with 8-corner files give the planted decisions with every window read: **FAIL**. World A: 40 of 42 windows ok, 2 faces to reshoot, no decision computed. World B: 42 of 42, planted decisions. The two worlds marked in full passed as before.

| Case                             | Rejected | Accepted with a corner outside | Upper 95 %    |
| -------------------------------- | -------- | ------------------------------ | ------------- |
| click 1.5 px, print 0.058 mm     | 0.0 %    | 1 of 1200                      | 0.0039        |
| click 3, print 0.058             | 2.9 %    | 0 of 1165                      | 0.0026        |
| click 1.5, print 0.15            | 3.9 %    | 25 of 1153                     | 0.0302        |
| click 1.5, distortion 2 %        | 0.0 %    | 1 of 1200                      | 0.0039        |
| click 3, distortion 2 %          | 4.3 %    | 0 of 1148                      | 0.0026        |
| click 1.5, piece fills 50 %      | 0.4 %    | 0 of 1195                      | 0.0025        |
| one corner 1 mm wrong, click 1.5 | 16.7 %   | 3 of 1000                      | 0.0077        |
| one corner 1 mm wrong, click 3   | 37.4 %   | 2 of 751                       | 0.0084        |
| upside-down overhead, click 1.5  | 100 %    | 0 of 0                         | none accepted |

## Why rule 4 failed (diagnosis after the run, nothing changed or rerun for a verdict)

Both failures are the 45 degree face of the K pin `P1K2`, on the G3 test: inset 5.960460 px against a need of 5.960534 px, and 6.557874 against 6.557945. They are short by less than 0.0001 px.

- The AMENDMENT1 inset places the window edge exactly at the need (the need in px divided by the smallest face scale at the window corners). On a foreshortened face the true perpendicular distance can be a hair smaller, and G3 then tests the same need again.
- With the repeated click, `u` falls a little as the window shrinks, so the kept maximum of `u` leaves some slack. With the camera fit, `u` is almost constant over a face, so there is next to none.
- A quick check of the registered marking (6000 K pin windows, 1 px click noise, synthetic) found no such G3 failure. It is not proven impossible there.
- The 1200-photo cases use the geometry check (every window keeps area), not G3, so their rejection rates do not include this.

A repair (for example a G3 need and an inset computed from the same distance) changes `topsReadout.ts` or the rule, so it needs a decision, a new pre-stated validation on new seeds and a dated amendment before the first photo. The seeds above are spent.

## Not checked

Any real photo of this print; bleed, layer steps, blur and shadows; clicking speed; a DNG with a lens warp through the new page.

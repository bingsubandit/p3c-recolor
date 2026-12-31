# Tops photos, 8 clicked corners (camera resection): first validation failed, second passed, adopted (2026-12-23)

Adopted as AMENDMENT4 of `project/test-prints/s3b-tops/READOUT-FREEZE.md` after the second validation (at the end). The first part below is the record of the first one, as written then.

_2026-12-31: code removed from main Dec 31; run it from commit 6855e68f._

## First validation: FAIL

**Verdict.** The pre-stated pass rule was not met: rules 1 to 3 pass, rule 4 does not. The feature is **not** merged and there is no AMENDMENT4. Marking stays as registered (every face corner, twice; `project/test-prints/s3b-tops/READOUT-FREEZE.md`). No frozen file, prediction, window, decision rule or pass mark on `main` changed. When this was written `main` held no photo and no click file of this print; no photo, sealed file or locked set was opened.

### What was run

- Code and seeds: branch `tops-few-clicks`, commit f95693c5 (fixed before the first run). Run once: GitHub Actions `sim.yml` run 51411815811, ten jobs.
- `app/sims/s3b_tops_resection.sim.ts` (seeds 932000 to 932008, 1200 synthetic photos per case) and `app/sims/s3b_tops_rehearsal.sim.ts` (8-corner worlds on seeds 933011 and 933012).

### Rule by rule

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

### Why rule 4 failed (diagnosis after the run, nothing changed or rerun for a verdict)

Both failures are the 45 degree face of the K pin `P1K2`, on the G3 test: inset 5.960460 px against a need of 5.960534 px, and 6.557874 against 6.557945. They are short by less than 0.0001 px.

- The AMENDMENT1 inset places the window edge exactly at the need (the need in px divided by the smallest face scale at the window corners). On a foreshortened face the true perpendicular distance can be a hair smaller, and G3 then tests the same need again.
- With the repeated click, `u` falls a little as the window shrinks, so the kept maximum of `u` leaves some slack. With the camera fit, `u` is almost constant over a face, so there is next to none.
- A quick check of the registered marking (6000 K pin windows, 1 px click noise, synthetic) found no such G3 failure. It is not proven impossible there.
- The 1200-photo cases use the geometry check (every window keeps area), not G3, so their rejection rates do not include this.

A repair (for example a G3 need and an inset computed from the same distance) changes `topsReadout.ts` or the rule, so it needs a decision, a new pre-stated validation on new seeds and a dated amendment before the first photo. The seeds above are spent.

### Not checked

Any real photo of this print; bleed, layer steps, blur and shadows; clicking speed; a DNG with a lens warp through the new page.

## Second validation (this part written before its run)

The lead approved one repair and one new validation, before any photo. **A second failure ends the idea: marking then stays as registered, with no third attempt.** The first result above stays on record.

## Why the first failed

The AMENDMENT1 inset converts the G3 need from px to mm with `s`, the smallest face scale at the **window's corners**, and iterates to a fixed point of that condition (it converges; it does not stop early). G3 measures the distance in px from the face's edge. On a foreshortened face the scale between the edge and the window can be a little under `s` (here 9.38011 against 9.38022 px/mm), so the fixed point can be short of G3's own condition. AMENDMENT1's sentence that the mm inset guarantees the px inset holds only where the scale does not fall towards the edge.

## What changed

- `amendWindow` (`topsReadout.ts`), **for camera resection only**: after the unchanged iteration, G3 is computed as G3 computes it (the new `windowG3`, also used by the readout's own test). While it fails, the face edges move further in by twice the missing length divided by `s`. G3 is not loosened and has no tolerance; the window can only shrink; a window that cannot meet it is "narrow". A window that already meets G3 is untouched.
- The registered marking (every corner twice) is **not** changed, so full click files read to the last bit as before. The same shortfall exists there: with click noise of several px the golden sample holds windows short by up to 0.42 px, which are reshot on G3, as before. Changing that would change the registered readout; it was not part of this approval. This corrects the statement above that a check of the registered marking found no such failure: that check used 1 px noise.
- The geometry check of a photo now also requires G3 on every amended window, and the case runs count it. This is stricter than the first validation.
- Cases and rules 1 to 4 are as before. New seeds: cases 934000 to 934008, rehearsal 8-corner worlds 935011 and 935012. Trial runs used other seeds.
- One change to the rehearsal, found on a trial seed before the run: in the 8-corner worlds a synthetic camera that cuts part of the piece off the frame is now drawn again. On trial seed 1000 an end pin lay outside one photo ("window has no pixels"), which says nothing about how a photo is marked. The worlds marked in full keep their cameras. Rule 4 is unchanged.

Trial runs before the registered one (not verdicts): all cases passed rules 1 and 2 on seeds 7000 to 7008; the rehearsal passed on seeds 1000, 2000 and 3000 after the change above.

## Second validation: result (PASS)

Commit 8ca160ad (fixed before the run), run once: `sim.yml` run 51423557596, ten jobs.

1. Upper 95 % bound at most 0.05 in every case: **PASS** (largest 0.0220).
2. No unit-window corner outside its face: **PASS** (0 in all cases).
3. Upside-down overhead photos: **PASS** (all 1200 rejected).
4. Rehearsal worlds A and B with 8-corner files: **PASS** (planted decisions, 42 of 42 windows read, 18 of 18 photos from 8 corners in each). The worlds marked in full passed as before.

| Case                             | Rejected | Accepted with a corner outside | Upper 95 %    | G3 misses |
| -------------------------------- | -------- | ------------------------------ | ------------- | --------- |
| click 1.5 px, print 0.058 mm     | 0.0 %    | 1 of 1200                      | 0.0039        | 0         |
| click 3, print 0.058             | 2.0 %    | 1 of 1176                      | 0.0040        | 0         |
| click 1.5, print 0.15            | 3.6 %    | 17 of 1157                     | 0.0220        | 0         |
| click 1.5, distortion 2 %        | 0.0 %    | 3 of 1200                      | 0.0064        | 0         |
| click 3, distortion 2 %          | 3.8 %    | 0 of 1154                      | 0.0026        | 0         |
| click 1.5, piece fills 50 %      | 0.3 %    | 0 of 1197                      | 0.0025        | 0         |
| one corner 1 mm wrong, click 1.5 | 16.8 %   | 1 of 998                       | 0.0047        | 0         |
| one corner 1 mm wrong, click 3   | 37.7 %   | 0 of 748                       | 0.0040        | 0         |
| upside-down overhead, click 1.5  | 100 %    | 0 of 0                         | none accepted | 0         |

# Decision ledger

One entry per question, newest first. Each entry gives the adopted and rejected components, the evidence, the active code path, and what would reopen it. A fresh idea alone does not reopen a closed entry (plan v2, section 6).

The entries from Dec 12-15 were written by the outgoing Claude lead from the session record. Scores are quoted as reported by the run that produced them. "Spent" means the test set influenced a decision and is no longer held out for that question.

- Dec 24: **flat top print scored, one run** ([`scores.json`](test-prints/s3b-flat-tops/scores.json), nine photos, nothing reshot). F1 (S tiles, median dE00, gate 5): card 4.66 pass, estimate 10.35 fail. F2 (R tiles, 10 degree error minus layer-model error, threshold 1.90): estimate 2.03, card 3.65, so the flat preview changes to the layer model for both. F3 (card, 18 mixed tiles): 5.29 > 5; with C, M, Y albedos solved from their tiles 4.36, p 0.18: no top print, stage 3B stays open. Possible causes named as required by the Dec 24 reading aid: the card arm's transfer from tile to real top (up to 5.2), and black mixtures predicted too light on every older tile. The print does not decide top against wall recipe: exploratory, the S tile is nearer the predicted wall than the R tile in 6 of 9 (card, median 1.2), but for C35M35Y30, the one colour with a measured wall (Dec 13 card), the R tile is nearer (2.2 against 9.5; development data, another print and photo).
- Dec 25 (owner and lead, before job 1 is printed): **the FRONT lettering is replaced by a small plain tab** (8 x 4 mm, foot height, middle of the front edge) on user cards, swatch cards and the job 1 plate; rule: the side with the small tab is the front. Not on the foot's end (rejected: the owner prefers the middle). It is not visible as a mark in a level photo, so in job 1 a "cannot tell" photo is retaken (preregistration Amendment 4, part three); in the app "I am sure this is the front" stays. New job 1 3MF sha256 8c2e18908b3eb656cfc959aab103fa0b422e114c16cc67fb4d8ee31884b86ed5, 3 h 56 m 01 s. Scorer files now: job1Score.ts c47c933d29d82e3ebb0e974ecad723fa38ea4ec4a7a70cd2ea3b15d7ec035f28; job1Side.ts 1614b6d057b5b1ef00b95dcd16c085ac39f0cfbdda2edfecabafb77f2b9aa265; cardSide.ts ed31ca68796374909441e4532a24831352b5ef502272c205b5738d2e42fea454; job1_score.sim.ts 5089ea4d001250fd7f669689a67b90b6060279fb1e4412043f6bd533fd538fee.
- Dec 24 (lead): **Clear is merged with this guarantee: no loss while every open tab runs this version.** localStorage has no compare-and-swap, so a tab still on the version before the tab lock can lose one write at the instant Clear or Restore removes or replaces that record; `app/src/lib/userState/round2.test.ts` asserts those exact steps.
- Dec 24: **job 1's final plate is built** (lead: with the FRONT mark; `test-prints/eval-2b-job1/final/`, 3MF sha256 9fd238b77cbd73085091d7b58ee0debf1f165311048bd0cdfd94aa9713ac1d9e). 3 h 56 m 25 s against the limit of 4 h 09 m 42 s (approved 3 h 47 m plus 10 %), no support, `check_3mf` OK, card slice checks OK. The side check is in the scorer (preregistration Amendment 4, part two, with the false alarm rates). `evalPlate.buildPlate` takes `frontMark`; the provisional plate has none. Scorer files now: job1Score.ts 97a21428dcb1e4b696e37ae56f839a6ffe9734720d488330569f14285ea3223b; job1Side.ts 1614b6d057b5b1ef00b95dcd16c085ac39f0cfbdda2edfecabafb77f2b9aa265; cardSide.ts ed31ca68796374909441e4532a24831352b5ef502272c205b5738d2e42fea454; job1_score.sim.ts 5089ea4d001250fd7f669689a67b90b6060279fb1e4412043f6bd533fd538fee.
- Dec 24: **job 1 predictions frozen (S10), before any job 1 photo** (`data/benchmark/production/eval-2b/freeze/`, manifest sha256 fbe7c7fb4fa7187b6c850beb418805d030bff6a6a214ac6115114ad00dcf14f0, recipes-v2 sha256 a259efbc6c0e2a03e4655716f03e64b0118f62b54b4393e4f5d5e8968fe29900, config-v1, commit f2728a8). 30 of 30 calibrations ran (runs 51551442957, 51565419338), no failure; code of the two calibration commits differs only in the app's export pages. Freeze run 51573140886: 30 calibrations, estimate, two P4 and three scorecard comparators; all 4 optimizer slots filled. The run records, predictions and fitted models are in `data/benchmark/production/eval-2b/calibrations/`; the baked tables stay in the Actions artifacts (14 days; their hashes are in the run records). Nothing was scored and no arm was judged. The plate with the real slot recipes and the front mark is not built yet.
- Dec 24 (lead, before any job 1 card exists): **photos of job 1**, registered as Amendment 4 in `calibration/photo-session-2026-12/preregistration.md`: 3 photos per card (MAX_PHOTOS was 3 when registered); a photo without a usable white reference is listed as invalid instead of stopping the intake (implemented); a card photographed from the back is refused and retaken (check by cell likelihood from the estimate; not yet in the scorer, required before the first photo). Predictions are frozen first; the front mark goes into the plate build afterwards (front edge of the foot, no card design value changed, at most 4 h 09 m 42 s).
- Dec 24 (lead): **S8, config-v1 is frozen** (`config/prediction-config-v1.json`, sha256 19122709d4ca8ffb842afe7f1b19f273bfe40c1f68f410e5d923f8fb474ae5f9; `npm run config:check`). The values are the code's; no value changed from v0 except that the search item now names its arms. The draft file and its module are removed; `config/prediction-config-v0.json` stays as history. The open items were decided so: (1) card design: the current design, no back skin, no top cap; the card's other face is handled in software and by a front mark on new cards. (2) Photo cap: as coded, no hard cap, a warning after 3 (Maia removed the cap on Dec 15). (3) Photon rule: resolved by c514f62b (`CALIBRATED_PHOTONS` 3700); the engine's median sd of 1.13 against the planned 1.1 on two fixtures is a known limit, no tuning. (4) Card clip fix: off. Its second test is not waited for; a pass would be a separate decision after job 1, never a change in the middle of job 1. (5) Search: Amendment 2, three arms. lmeb failed its pre-declaration (Dec 16), so no locked-set run is due. The scorecard was rerun on development data (quick mode): no score changed.
- Dec 24 (lead): **change of 3B's measured continuity criterion, and step 2.3.** No wall cells are added to job 1 for the flat tops print: the recipe list of job 1 is frozen and approved at 3 h 47 m. Walls against tops are judged by one measured colour (C35M35Y30, whose wall is a cell of the Dec 13 card; descriptive, development data, another print and photo) and by eye on the real model of 3B. The registered signed-rank test over six targets (`project/research/s3b-tops-design-2026-12-17.md`, section 5) is not run. Limit: **one colour is an example, not proof**; a general statement that tops match walls cannot be made from it.
- Dec 24: 3A set (Maia: the SUNLU clears are "see-through like colored glass", bought for the transparent cases). Adopted for 3A: eSUN Brown, Overture Matte Skin, Snapmaker Cyan, with Overture Black PLA and Bambu PLA Basic Jade White for calibration only. Reason: the card determines all three (coverage probe, 3 of 3 seeds, a model calculation). The clears move to step 3C; in 3A they only have to estimate, export and say which colours the card cannot determine. This is **one example, not two**: it covers a non-CMYKW basis and a model without black or white, and a failure would not name its cause. The second 3A job stays in reserve. Code: `SetFilament.calibrationOnly`, `app/src/lib/sets3a.test.ts`.
- Dec 24 (lead, before any photo of the flat top print): reading aid, no rule changes. An analysis of older prints (development data) found that in the card arm a tile of the flat print can differ from a real top by up to 5.2 dE00 if the filaments are as see-through as the Dec 3 wedge suggests; the registration quotes 1.63, which is the estimate arm. Black mixtures were predicted too light on every older tile. If F1 or F3 fails, the report names both as possible causes before concluding that the tops model is wrong. F1 to F3 are scored exactly as registered.
- Dec 24 (Maia): tops and walls do not need to be on the same test piece. Her words: "We don't need tops and walls on the same test piece. Designing the final calibration piece as two separate prints (a wall of squares and a flat wall of squares for tops) is fine". Each piece keeps its own black and white references. This replaces "place matched regions on the same coupon" in `release-plan-v2.md` 3B. Whether users need the flat piece is decided by F3 of the flat top print, as registered. No further separate top test print is planned (lead); the match between tops and walls is confirmed on the real model of 3B. Before any new print is asked for, the request names what existing data already says and which decision the print settles (plan: reuse or combine evidence before spending).
- Dec 24 (lead, written after the five photos existed and before any colour was read): **step 2.1 (S7) is closed by instruction, without a leak measurement.** Five RAW photos of the Dec 13 card with a black T-shirt behind it (APC_0061 to 0065) cannot decide the registered rule (nothing uncovered in the same light, nothing on top); outcome "undecided". No back skin, no top cap; "something dark and matt right behind the card, light in front" goes into the photo instructions; light from above stays an open limit. The five photos are one capture set, `cloth1`; job 1's sets are pairA, pairB, cloth1 (45 calibrations, detectable benefit 2.84; without cloth1, 2 sets, 3.05). No more photos of this card. Text: Amendment 3 of `project/calibration/photo-session-2026-12/preregistration.md`. Rejected: the 8-photo session (never pushed); reading "darker than 0057" as proof. Implementation notes: in the app detector the upright rule acts only when both end bands are nearer the black strips than the white ones (a light background is read by the foot, as before); the job 1 intake of `cloth1` applies the geometry rule alone, as registered. Without cloth1 (k = 2) the reported-only spread interval cannot be computed and is written as null.
- Dec 24 (lead): the black-in-white ladder is dropped (the five doses were already printed on Dec 1; `project/evidence-index.md`). Row 1c (new card with a skin or cap) is not needed. One print of one real model serves the 3B exit (tops against walls), the integration gate and the release check. A request for a print or photos names the rows of `project/evidence-index.md` it checked.
- Dec 23 (Maia): research prints and user calibration prints are two designs with two aims (`docs/standing-rules.md`, "Print design rules"). The stage 3B ramp print is **withdrawn before any photo** and replaced by a flat plate, tiles let into black (`project/test-prints/s3b-flat-tops/PREREGISTRATION-2026-12-23.md`, predictions frozen).
  - It decides: accuracy of the top recipe (F1), the flat preview (F2), and whether a user needs a top print at all (F3; the default is none).
  - It cannot decide wall-to-top continuity or the 30 degree rule. Both move to the real-model confirmation of stage 3B; method B is not adopted before that.
  - Open, before scoring: the readout code of section 7 there, tested and frozen.
- Dec 23 (researcher, before any photo): the registrations for the next two photo events were checked and completed.
  - **Photo session of the Dec 13 card (S7):** the leak rule stands. Amendment 2 in `project/calibration/photo-session-2026-12/preregistration.md` pins the intake to 5495f58a, says how to reshoot, and registers two descriptive readings (grey cells against reading noise, solids against leaked light). Those two run only after the S10 freeze.
  - **Tops print (3B):** hashes hold and the frozen predictions reproduce exactly at 5495f58a. AMENDMENT2 in `project/test-prints/s3b-tops/READOUT-FREEZE.md` covers reshoots, incomplete runs, an unreadable face and visible banding.
  - **Open, before the first tops photo:** `scoreTops` has to score each decision on its own windows (AMENDMENT2, "One unreadable face"). Not coded yet.
  - **Done (Dec 23, ac6d64a7):** coded before any photo; AMENDMENT3 in `project/test-prints/s3b-tops/READOUT-FREEZE.md` has the new hash and the `STOP_RESHOOTS=1` run.
- Dec 22 (Maia approved): TD values from filamentcolors.xyz (CC BY 4.0, 729 swatches with a TD) are starting guesses in the filament picker, credited on the credits page. Precedence: user's value, then OpenPrintTag's TD, then this one; never averaged; attached only on an exact normalised match, otherwise an entry of its own. TD 100 is the top of that site's scale and is shown as "at least". No prediction code changed; no accuracy claim (`docs/filamentcolors.md`).
- Dec 22 (Maia): a user choice for colours the printer cannot reach, in the palette settings: "Keep hue" (mapping mode 'baseline', the default, unchanged) or "Closest colour" ('none'). Stored as `params.matchMode` in the undo document and the session; one undoable step that re-solves the unlocked colours once. No mapping code changed; 'bpc' and 'lightness' stay internal.
- Dec 21 (Maia + lead): unified user state (plan: `project/research/user-state-plan-2026-12-21.md`; stage 1 schema and migration in `app/src/lib/userState/`).
  - Maia: calibrations match per filament; one user-state file for the whole site; no cloud sync now; export/import only (no backup reminders).
  - Lead: per-filament matching in the PRODUCT supersedes release-plan-v2 0B/0C "no set can borrow another set's observations" for the app. Evaluation code that pre-registrations depend on (job 1 / 2B arms, any file with a recorded hash) keeps its isolation unchanged and is not touched. The isolation tests are rewritten only in stage 2, for the app path only.
  - Lead: the newest calibration of a filament (same printer model first) wins everywhere; history is kept.
  - Lead: "Reset" removes a calibration from matching (held), recoverable from a calibration history list; nothing is deleted silently.
  - Lead: legacy fits with no material recorded are treated as PLA (all legacy owner fits were PLA prints).
  - Lead: quarantined fits stay out of matching until the user attaches them.
  - Lead: built-in filament identities from the owner's spool list: Snapmaker PLA Translucent Cyan / Magenta / Yellow, Overture PLA Basic Black, Bambu PLA Basic Jade White (owner to correct).
  - Stage 2 implemented (implementer, Dec 21): per-filament matching (`app/src/lib/userState/match.ts`, `sets.ts`), hex-free fit keys, per-filament calibration import, "Save my setup / Load my setup" (File menu and printer panel) asking before it overwrites, the stored record written by the app. See `docs/state.md`. Decisions taken inside it, for the lead to confirm: (1) Reset moves the fits of the set's filaments into `library.history` (held, never read by matching) in every set that holds them, and drops those sets' stored tables; there is no history list in the UI yet, so "recoverable" is data-only. (2) The stored tables are not part of the stored record (size), only of the exported file. (3) A partial calibration file without `meta.calibratedKeys` records no fits (it does not say which filaments it measured). (4) Renaming a filament makes it another filament (identity is brand, line, colour, material); the earlier stamped `id` is only read to find old fits. (5) The built-in set refuses a calibration file whose filaments are not exactly its own, in order (its table is fixed): the message says to import it into a copy.
  - Open (owner): whether to spend a print validating the reduced calibration card (stage 5).
- Dec 21 (Maia): the 3+ walls assumption moves from the footer to the export checklist (`WALLS_NOTE`, id `walls`, in `app/src/lib/exportChecklist.ts`; a stronger warning replaces it when the file sets fewer than 3 walls; UI only, export bytes unchanged).
- Dec 21 (Maia): per-head 'not for colour' toggle moved behind Advanced; head count stays.
- Dec 23 (Maia), supersedes the Dec 21 line "head count stays": the app does not ask for the number of print heads ("why do we still require selecting number of print heads at all? Don't we not care beyond the actual colors in the set?"). The declared slot count follows the filament set; set filament k is filament k in Studio. The "Print heads" input, the not-for-colour toggle, slot roles and the "Filament slots" field of uploaded projects are removed; saved head counts and roles are ignored.
- Dec 21 (Maia + lead): app-wide undo. Snapshot history (one immutable state per step, structural sharing, the mesh held by reference), built as a generic engine (`app/src/lib/undo/history.ts`, no React, no app types) with a project store on top; plan `project/research/undo-plan-2026-12-21.md`. Setup and calibration join the same timeline after user-state stages 2-3; undo hides calibration fits, never deletes them. History is not persisted across a reload; at most one previous model is kept. The stale re-solve after a set change will keep user edits (stage 3). App-made re-solves are labelled steps. Selection is restored with a step and is never a step. Stage 1 (palette, hidden rows, params, selection) is in; derived data is never in the state and undo never calls the solver.
- Dec 21 (Maia): the orientation note shows on every export, rotated or not (`ORIENTATION_NOTE` in `app/src/lib/exportChecklist.ts`; UI only, export bytes unchanged).
- Dec 22 (undo stage 2): opening a model ("Open model"), "Clear model", orientation ("Lay on face", "Tip model", "Turn model", "Reset orientation") and a texture re-reduction ("Change texture colours") are undo steps; `ProjectDoc` holds `model` (a `ModelRef`, by reference), `name` and `rot`. "Really clear?" is removed (Maia): Clear is immediate because it is undoable. History keeps at most one model besides the open one (`retainModels` in `app/src/lib/undo/modelRef.ts`; the engine's `Retain` now also gets the present state), so memory is bounded by two models plus the step cap. The project store follows the open document's files (`lib/state/persist.ts`): Clear deletes them, Undo of a Clear puts them back; a restore at startup and `?stub` are the first state, not a step.
- Dec 22 (undo stage 3, implementer; the lead confirms): the app's own changes are labelled undo steps: "Update colours for the new filaments" (a filament set whose table cannot draw the recipes, and a see-through slot change), "Update colours for the new estimate" (background re-bake, late-estimate Apply), "Update colours for the print corrections", "Update colours for the calibration", "Update colours for the finished estimate" (export waited for it). The stale re-solve (`refreshStale`, `app/src/lib/staleRefresh.ts`) keeps colours, merges, size, simpler-mixes, see-through settings and every lock or hand-set mix the new table can still draw; a lock or hand-set mix the table cannot draw becomes automatic again (nothing to show or export). Undo and redo restore the snapshot exactly and never solve; when that snapshot is one the current table cannot draw (undoing back over a set change), the same refresh runs afterwards as a normaliser without a step (a restored state is not a new step) - open for the lead: stage 4 will undo the set change itself. One texture-slider drag (or held key) is one step however many re-reductions it runs (the later results amend the first step). Undo, redo and Clear drop a model load that is still running (no "Open model" step lands afterwards).

- Dec 22 (undo stage 4, setup choice and edits, implementer; the lead confirms): the setup (printers, filament sets, the active printer and set: `SetupState` in `app/src/lib/sets.ts`) is part of the undo document (`ProjectDoc.setup`, shared by reference). Undoable steps: "Change filament set", "Edit filament set" (also the label when a set is added or changed), "Copy filament set", "Delete filament set", "Edit filaments" (replace a filament), "Remove filament", "Change filament count", "Change printer", "Change print heads", "Delete printer", "Match the printer to the filaments", "Load setup file"; see-through settings were already steps (stage 1). One user action is one step (`setupStep`); the stale-colour re-solve it causes joins that step, so Undo of a set change gives back set and palette together and calls no solver (`restoreSetupState`, then the table of that set is made active; while that runs the palette is not treated as stale). The stale normaliser stays as a guard for a restored palette the table still cannot draw. NOT undone, by design: stored calibration fits and their reset, corrections, the stored tables, imported calibration files (facts that outlive a step; the user-state stages 4-6 own hiding them), view preferences. Known gap: undoing an edit of a filament in a set of your own restores the filament list at once, but that set's baked table was dropped when it was edited, so the estimate re-bakes and lands as its own step ("Update colours for the new estimate"); table retention by digest is not built.

## Stage 3C job 1 pre-print work: preset, cancel check, intake (Dec 21, implementer; the lead confirms)

- **Plate A slice with the owner's default settings.** The PETG slots now carry Bambu Studio's SYSTEM preset "Bambu PETG Translucent @BBL P3C" (profile bundle 02.09.00.89, app 02.09.02.62), flattened by `tools/studio_preset_snapshot.py` into `project/test-prints/s3c-job1/petg-translucent-p3c-preset.json`; it replaces the hand-written Generic PETG. Sliced (2 filaments, clear and Teal): 1 h 20 m 15 s total (1 h 12 m 51 s model), 70 layers, 25.0 g with purge (model 24.2 g: clear 16.5 g, Teal 7.7 g); plate B unchanged at 1 h 4 m 21 s, 33.7 g. The preset's volumetric limit of 6 mm3/s (the hand-written one had 10) is the reason plate A grew from 55 m to 80 m. Together 2 h 25 m, still two plates in one session. check_3mf OK, every coupon interior solid and single-filament (`solid_check.txt`).
- **Cancel check (design stop rule), pre-freeze, not a prediction:** do NOT cancel, unconditionally in the index n and the diffuser r_d; every coupon separates the four cells beyond the prior MDE at all 25 grid points. `project/test-prints/s3c-job1/pre-freeze-cancel-check.md`. Conditional only on the MDE being measured (it would have to reach T 0.79 and dE00 57.6). Plate B has no hex and is not needed for the verdict.
- **Intake:** `app/src/lib/calibration/s3c/`, `sims/s3c_intake.sim.ts`; rehearsal `project/rehearsals/s3c-2026-12-21.md`. Open for the lead: the design's frame-4 K-board stray-light limit (0.5 % of W) cannot pass for a real black board (it reads 2.6 % of W by its own reflectance); the intake checks the excess over r_K / r_W instead.

## Partly estimated sets: engine90 for calibrated-only recipes (Dec 21 2026, lead decision, implemented)

- A partly estimated set's calibrated-only recipes bake their 90-degree column on engine90 (planned to `BAKE_TARGET_DE00`, or fixed `photons`), as fully calibrated sets do (bd71459, `buildSetTable` in `filaments.ts`). They used v1 at 3700 photons, median dE00 sd about 3.9 to 5.0. Slopes stay on v1; estimated filaments' recipes are unchanged (proved in `estimateWorkers.test.ts`).
- This supersedes the earlier requirement "uncalibrated-set behaviour unchanged by the photon change" for the 90-degree column only. The old fixture `partly-calibrated-before-photon-change.json` is kept unchanged and still matched when the old path is forced (`legacyCalibrated90`, test-only opt-out); the new default is pinned by `partly-calibrated-engine90.json`.
- Measurement P1 (`project/rehearsals/mc-noise-2026-12-21.md`): the engine's median 90-degree sd was 1.13 on prusa1 and prusa3 against the planned target of 1.1 (the other six fixtures pass, 0.98 to 1.07). Reported as is: the engine's photon planner slightly under-delivers on those two fixtures. OPEN for the engine planner; not tuned.

## Job 1: blank optimizer slot, band placement of the slot cells, plate photo names (Dec 21, researcher, before any job-1 data)

Written before any S7 photo, job-1 capture set, calibration, prediction, freeze or plate photo exists. Nothing was scored, no colour value and no sealed or locked file was read. Raised by the job-1 rehearsal (`project/rehearsals/job1-2026-12-21.md:36`).

- **When a slot is blank.** Only in `fillOptimizerSlots` (`app/src/lib/benchmark/slotFill.ts:96-115`), when every recipe that any calibration of any arm picked for the target is excluded by (a) already taken, (b) already on the card or (c) a Dec 13 card or `sample` recipe. The other two candidate paths cannot fire. The optimizer cannot come back empty: `optimizeColor` returns `out[0]` from the feasible entries (`optimizer.ts:568-595`), and the calibration sim always records it (`app/sims/eval2b_calibrations.sim.ts:191-198`). Exclusion (d) cannot fire either, because the optimizer filters with the same `recipeFeasible` (`optimizer.ts:177-183`) in the same default process that the freeze resets to (`job1Freeze.ts:303-314`). The optimizer has no material filter, and the frozen set is all PLA. How likely a blank is cannot be known before the picks exist.
- **Already pre-registered. No new rule.** `project/research/s9-part2-design-2026-12-16.md:42`: "If Q runs out before 4 slots are filled, the remaining cells are printed as blanks in the base filament and are not measured." The three-arm rule repeats it (`project/research/s9-amend-lmmap-arm-2026-12-17.md:158`: "If a target's list runs out, its cell is a blank in the base filament and is not measured."), and its test list names "blank when the list runs out" (`:186`). The code departs from this: `evalPlate.ts:17` and `:152-156` throw ("a blank cell is not designed"), and `finalPlate.test.ts:97-103` asserts the throw.
- **Adopted:** follow the pre-registered text. The base filament is the card's own `baseSlot` (`card.ts:444`, the darkest filament: slot 4, Overture opaque black), the filament the foot and the short-row blanks already print in (`card.ts:286`, `:638-640`). The cell keeps its 10 x 10 mm position, so the card geometry is unchanged (part 2 §3.1). It is not a region, not a recipe in `recipes-v2.json` and not measured. `darkSlotRecipes` (`job1Freeze.ts:527-529`) already lists only the filled slots, so the blank is not a dark slot recipe. The report names the blank target and its skip list (`recipes-v2.json` `slots[t].skipped`).
- **Rejected:**
  - Dropping the cell from the card changes the validated 2 x 8 geometry, which the detector and intake read (part 2 §3.1: "Any change ... would need new validation").
  - A predefined frozen recipe is a free choice that no text declares.
  - Swapping in another feasible target redraws a frozen target after seeing the picks.
  - Taking the optimizer's runner-up (`alternatives[1]`) adds a rule. The M2 fallback of part 2 §1.2 was replaced by the pooled walk of the three-arm §5.2, which already covers every recipe any calibration picked.
- **Band placement (Q2).** The design fixes the split only for the 32 cells as a whole (part 2 §3.3 item 1: the arrangeRows criterion, upper band = without the split slot). It does not say where an optimizer recipe goes, because none existed then. The implementer's convention (`evalPlate.ts:13-16`, `:165-172`) follows the design's stated purpose (fewer tool changes per layer) and takes the cells in target order, the order §5.2 already uses. It reads recipes only, never an error. It is neutral for scoring for three reasons. Every cell is normalised by its own K and W strips at the same height (full-height strips, `cardMeasure.ts:3`, `:629-642`). Every arm and the estimate are scored on the same physical cells, so a band effect is common to the paired differences. The slot cells are descriptive and not in E (`job1Score.ts:16`). Adopted as the declared convention. A blank cell goes through the same rule with slots [base slot] and stays in the optimizer stratum. Slot 4 already prints at every height in the K strips and the foot, so the blank adds no tool change in either band.
- **Photo names and strip roles (Q3).**
  - The S7 names `s<session>_<condition>_<n>.dng`, or the phone's names plus `sheet.csv` (`project/calibration/photo-session-2026-12/protocol.md:27-32`), cover the calibration-card session only.
  - Plate 2 is a different photo set. `A_<n>.dng` / `B_<n>.dng` (`job1Score.ts:184-190`) matches part 2 §3.2: each card is photographed alone, with paper in frame, and the owner writes A or B under each foot. It is consistent, both use DNG.
  - It is not yet consistent with S7 on convenience: S7 accepts the phone's own names plus a sheet, while the scorer accepts only renamed files.
  - K strips in slot 4 and W strips in slot 5 (checked at `job1Score.ts:284-289`) match the card design (part 2 §3.1-3.2, `CARD_DESIGN_SLOT_V1`) and the slot table in `docs/standing-rules.md`.
  - The `confirmation` eligibility label on the cells (`job1Score.ts:213-214`) is only a label, and every cell is scored.
- **Change list for an implementer** (before the S10 freeze; unit tests first; no frozen file changes, none exists):
  1. `evalPlate.ts` `assignPlate`: a slot with `c`/`r` null becomes a `PlateCell` `{ slots: [baseSlot], ratios: [1], stratum: 'optimizer', optimizerSlot: i + 1, target, blank: true }` instead of throwing. It is placed by the existing wildcard loop, unchanged. Update the header comment (line 17).
  2. Card plan for the final plate: a `blank: true` cell is emitted as a `plan.blanks` box at its assigned position (generalise `planCardGrid` so that a null entry in a row leaves a blank there, as a short row already does). It is not a nub, so it is never a region or measured. All other cells keep their positions.
  3. `finalPlate.ts`: the plate record lists the blank (optimizer slot, target, `blank: true`), and the legend says "blank, base filament, not measured". Replace `finalPlate.test.ts:97-103` with a test that a null slot prints a base-slot blank at a fixed position, passes `check_3mf`, and leaves the other 31 cells unchanged. This replaces an assertion of undesigned behaviour with the pre-registered one. It is not a weakened test.
  4. `job1Score.ts`: build `cellRecipe` from nubs only, so blanks are never mapped. Report `slotErrors` keyed by target, with the blank target as "blank, not measured". `nRecipes` already counts only filled slots (`:296-297`).
  5. Rehearsal: rerun `job1_rehearsal.sim.ts` once with a forced blank (stand-in picks that are all excluded for one target). Check that the detector, the guards and the intake accept a card with an interior blank, that the slice passes the stop rule, and that the scorer reads 31 cells. If the detector or a guard rejects such a card, stop and report to the lead. Do not adapt the guards.
  6. Optional, owner convenience, no scoring effect: let `job1_score.sim.ts` also accept the phone's names plus a `sheet.csv` (file, card), as S7 does.
- **Not checked:** how the detector behaves on a 10 mm black blank between strips (item 5 checks it); the likelihood of a blank; the open "dark list over 24 or 28" item of the rehearsal report.
- **Reopen:** only by a pre-data amendment of part 2 §1.2 / three-arm §5.2, never after any pick is seen.

## Job 1 blank slot implemented; scorer hashes (Dec 21, implementer, before any job-1 photo)

The Dec 21 blank-slot change list (items 1 to 6) is implemented: `assignPlate` makes a null slot a base-slot blank cell, the card plan prints it at its position (`planCardGrid` takes null entries; `serializeCardPlan` records the column of a cell after an interior blank), the plate record and assignment list it ("blank, base filament, not measured"), `job1Score` reports `slotErrors` per target with the blank null and marked, and the scorer also accepts the phone's own photo names with a `sheet.csv` (`file,card`, the S7 format). `finalPlate.test.ts` no longer asserts a throw: that test contradicted the registered design (`s9-part2-design-2026-12-16.md:42`), so it now asserts the designed behaviour; a correction, not a weakening. The rehearsal with a forced blank passed (`project/rehearsals/job1-2026-12-21.md`). New scorer hashes (void rule; the scorer is committed before any job-1 photo exists):

- `app/src/lib/benchmark/job1Score.ts` sha256 `f5e506427456a002f0443efa94696e9b74dfed842b29539e952fa5bc6d593f41`
- `app/sims/job1_score.sim.ts` sha256 `5089ea4d001250fd7f669689a67b90b6060279fb1e4412043f6bd533fd538fee`

## S8 draft: config-v1, the photon decision and the clean fit start (Dec 21, lead)

- **Decided (lead, kind N):** a prediction must not depend on the device. A set of calibrated filaments only is baked at a fixed count, `CALIBRATED_PHOTONS` (bakeCore.ts), sized to the existing cost budget, not to `MC_TARGET_DE00` = 0.43. The first reading (N from 0.43 by `photonsFor`) gave 173,000 photons pooled (297,000 cmykw, 494,000 dark), about 190 times the 90 s budget, and was rejected: 0.43 was set for a different purpose and is not a requirement of this bake.
- **N_fix = 3700.** Largest count at which the full 1905-recipe table meets `DEFAULT_PHOTONS_RULE.targetWallSeconds` = 90 s on the 4-worker reference: 90 x 4 x 4000 / 386 cpu-s = 3731, rounded down to 100. `photonsForTime(1905, 4)` gives the same 3700 (CPU_S_PER_RECIPE_KPHOTON 0.0507). Derived from the recorded S1 timings (386 cpu-s per 4000 photons); no new bench was run.
- **Noise at N_fix, scaled from S1** (v1 median entry sd at 4000 photons, variance as 1/N, factor sqrt(4000/3700) = 1.04): pooled 2.83 to 2.94, cmykw 3.71 to 3.86, dark 4.78 to 4.97 dE00 (p90 6.46 to 6.72). The 90-degree column of the dialog's rebake is on the engine, planned to BAKE_TARGET_DE00 1.1, unchanged. This Monte Carlo noise is part of the error that job 1 scores for the calibrated arms.
  - **Correction (Dec 21, lead): that sentence is wrong.** Job 1 scores the engine 90-degree column of the fit path (`arms.ts:190`, `job1Score.ts:205`), not the v1 3700-photon rebuild path, and since Dec 21 it scores that column plus the refine (`calibration/refine.ts`: the near candidates of each target re-baked, then the pick again; the 4 slot recipes re-baked at the freeze, `job1Freeze.ts`). The v1 noise above is what the rebuild path (`buildSetTable`, sets and PrinterSetup) gave users, which job 1 did not score; it is replaced by the engine column (below). The slope columns (60, 30, 10 degrees, 3 to 9 dE00 of v1 noise) are NOT covered by job 1. They stay open for 3B tops and roofs as S1's "planned slope photons" item; the slopes are unchanged.
  - **Dec 21 decisions, MC noise on the calibrated route** (measured: `project/rehearsals/mc-noise-2026-12-21.md`). (a) `buildSetTable` of a set of calibrated filaments only bakes the 90-degree column on the engine at `BAKE_TARGET_DE00`, as the fit path does; slopes unchanged (v1 at 3700). The calibrated-only recipes of a partly estimated set keep v1 (fixture `partly-calibrated-before-photon-change.json` pins it; open for the lead). Time budget: 90 s NOT raised. Measured per recipe the engine column costs about what a v1 column at 3700 photons does (ratio 0.74 to 1.38 on seven of eight fixtures, 3.1 on `dark` where v1 is 12 ms), so the 4-column table changes by -14 to +25 ms per recipe (about -8 s to +8 s at 1905 recipes on 4 workers). (b) Refine also re-bakes the recipes in contention with the best of each palette target: one-sided z tests of "j is no worse than the best" on the cost difference with variance sd_j^2 + sd_best^2 (planned sd: 1.1 unrefined, 0.43 refined), Holm step-down at a family-wise level of 0.05 over the entries tested (a Bonferroni z over the entries that stay in contention, not over the table), then the optimizer chooses again (`nearCandidates.ts`). Measured on 30 targets, 305 candidates: 116 to 303 recipes refined per 30 targets (median 4 to 47 per target, max 128), about 0.17 to 0.52 CPU-s each. For an 8-target palette that is about 5 to 42 CPU-s, 2 to 14 s on the 3 refine workers. The refine has no hard budget (background, cancelled on a palette change); nothing was raised. (c) The job-1 calibrations refine the near candidates of the 4 reserved targets and pick again (`eval2b_calibrations.sim.ts`, saves each fitted model); `runFreeze` re-bakes the 4 slot recipes on each saved model (`requireSlotRefine`).
- **Device independence.** The seed is fixed, every recipe is baked from its own spec at that seed, and chunks are dealt to workers in any order: a test gives byte-equal tables for 1, 2 and 4 workers. Users of the fixed count: `buildSetTable` (sets without an uncalibrated filament), the calibration dialog's rebake, `CALIBRATED_REFERENCE_PHOTONS` (benchmark), `eval2b_calibrations.sim.ts` (its `PHOTONS` env value is removed). A set with an uncalibrated filament keeps `photonsForTime` for its calibrated-only recipes; fixture `lightmodel/fixtures/partly-calibrated-before-photon-change.json`, captured before the change, matches.
- **Test changed with the decision:** `arms.test.ts` asserted `CALIBRATED_REFERENCE_PHOTONS` = 2800 (defaultPhotons(3)); it now asserts 3700. The assertion is the constant that this decision changes.
- **Config:** `photons.calibrated` carries `CALIBRATED_PHOTONS` and its reference workers; v0 and the draft regenerated.
- **Clean fit start (R1):** the calibration dialog no longer starts a fit from `currentModel()`: `cleanStartModel` resets the filaments being fitted to their estimate (hex/TD, engine inversion at ESTIMATE_SEED); other filaments and shared terms keep the model. Test `calibration/cleanStart.test.ts`. No test asserted the old behaviour.
- **Draft config-v1:** `config/prediction-config-v1.DRAFT.json` settles every item from recorded decisions; open only `calibrationInputs.cardDesign` (S7) and `calibrationInputs.maxPhotos` (Maia). The search carries coord, lmeb and lmmap, coord the default until job 1 (Amendment 2 supersedes "search per lmeb", stage2-plan:114). `ITEM_META` closes S4a, S3 and S5/S6. The real `prediction-config-v1.json` is not written; S8 stays pending.

## score.ts bK 0.02 against the model's BACK_K 0.022 (Dec 18, lead)

- **Decided:** `score.ts` keeps bK = 0.02 as the registered scoring convention (`CONVENTION_PRIMARY`, continuity with the registered scores). The model's `BACK_K` = 0.022 (`app/src/lib/lightmodel/v2/opacity.ts`) is a separate physical value. They are intentionally different.
- **Why:** unifying them would change frozen scores. Closes the open item of "Stage 3C: return-leg factor, joint clear fit, r_K, comment" below.
- The same note is a comment above `CONVENTION_PRIMARY` in `app/src/lib/benchmark/score.ts`.
- **Reopen:** only with a new scoring convention declared before any scoring, never to make the two constants agree.

## 3C gap G1: one material representation and one index ratio for transparent parts and mixes (Dec 18, lead decisions, implemented)

- Done: `ModelFromSetOptions.transparentInit` ('A' = `transparentOptics` fed with the filament hex, no albedo inversion; 'B' = today's `muPrior` plus inversion), applied only to a filament with `transparency` and no `optics`. `predictPart` on a full model and a slot is a one-filament observation (`partObservation`, then `predictObs`); without a model it falls back to `transparentOptics` as before. `seeThroughColor` takes the model; its cache key holds the optics and the index ratio. `ESTIMATE_SPEC` 1 to 2.
- Default is B pending D1. Nothing changes for any set without a transparent filament (fixture `app/tests/fixtures/preset_models_pre_g1.json`, captured before the change, byte-equal). The default may change only by the 3C D1 result after the plate A/B print.
- The slot's filament wins over the group's tint and attenuation whenever a model is present; the group's `tintHex` and `attenuationMm` are the fallback with no model (App passes the calibrated or estimated model, and none while only the quick preview optics exist).
- `SEE_THROUGH_RI` 0.6 is removed. With no model the part uses the generic derived ratio (`genericShared().ri`, Fresnel of PLA); with a model, `model.ri`.
- Assumption to state at pre-registration: the ratio of PLA is used for PETG too (per-material refractive index is not modelled).
- Still blocking pre-registration of H_F: G3 (surface and air-gap term) and G7 (the diffuser backlight). H_A and H_B can be recomputed on one ratio with `app/sims/s3c_hypotheses.sim.ts` (written, not run as a scoring; nothing frozen).
- Tests unchanged: `v2/transparent.test.ts`, `seeThrough.test.ts` pass as they were. New: `tests/unit/transparentInit.test.ts`, `tests/unit/presetModelsPreG1.test.ts`.

## Filament inventory clarification and ordered transparent PLAs (Dec 18, Maia)

- Records unchanged except: black PETG stays "fully opaque" (she does not recall a transparent black PETG; still having it unconfirmed); cloudy white PETG is highly opaque; she ordered several transparent PLAs (not yet named).
- Effect: A+ cloudy white probes G4 only near the opaque end (still worth including); Job 2's PLA mixtures (CMY plus clear) and possible clear-PLA tiles on plate B are pending the arrival and naming of the PLAs, not designed. The lead checks the sealed-set rule on arrival. Open: whether the old "fully transparent PETG" is the Bambu Clear.
- Ceiling (lead, Dec 18): the 3C job-1 PETG and PLA plates count as ONE job (owner: either is fine), which frees one Transparency line for 3C job 2 (mixtures); only the conditional calibration card (J1C) still draws on contingency. Plate B's 1 h 04 m is approved under the owner's Dec 17 "job length is fine". Queue files updated.
- Docs: `docs/standing-rules.md` (inventory), `project/research/s3c-transparency-design-2026-12-17.md` (Rev. Dec 18). No code, no constant, no data changed.

## Job 1 (2B): Amendment 2, choose the lowest expected error; the spread gate is reported only (Dec 17, lead, after the owner's question)

- Prompted by the owner (Maia, Dec 17): "I don't see why we need a bar, like what do we do if it fails? We have no other option but to proceed with the best result." Written before any job-1 or S7 photo, capture set, calibration, prediction or S10 freeze. The lead had seen the Dec 13 development spread figures before writing it (disclosed; they favour lmmap in a tie). Text: `project/research/s9-amend-lmmap-arm-2026-12-17.md`, "Amendment 2". It replaces §3.3 and §3.7 there (G, C, the five branches, NI with Holm, the harm guard).
- Primary statistic: E_a, the mean over the 20 calibrations of the mean dE00 over the 24 seeded recipes (the expected error of one user calibration). E_a - E_b is the declared D. E already charges each arm for its spread (MSE = bias^2 + pairwise spread^2 / 2; E >= mean pairwise / 2), so a separate gate double-counts.
- Rule (final, with the lead change below): the arm with the lowest point E ships; an exact tie goes to `coord`, `lmeb`, `lmmap`. Reported, not decisive: A = arms not shown worse than another (pairwise Satterthwaite t, one-sided 0.025 each, Bonferroni; Gupta/Hsu confidence set for the best, coverage >= 0.95), U, optimism, S_a, the release gate. No margin. `coord` has no special status. Reported with the choice: U (95 % bound on the excess over the best) and the bootstrap selection optimism (seed 2026121704).
- Lead change before commit (Dec 17, pre-data): the first draft broke ties inside A by the lowest S_a. Rejected by the lead: E_a already contains the between-calibration spread, so a repeatability tie-break counts spread twice (the flaw used against the gate); the power figures show it would pick an arm truly worse by 0.5 dE00 69-79 % of the time against 6-11 % for the lowest point E; it was also the option informed by the Dec 13 spread figures the lead had seen; the owner asked to "proceed with the best result". `tieBreakOrder` is removed from the freeze.
- Rejected: keeping the gate branches; a spread tie-break; a margin m for ties; a per-calibration median as primary.
- Precision, stated: arms are separated at power 0.8 only about 0.9-1.2 dE00 apart (about 2.2 if the set component dominates). A more repeatable arm truly worse by 0.5 is chosen about 69-79 % of the time.
- The spread gate (1.5) and the release gate (median 5, p90 8) are reported per arm. The shipped arm failing them keeps the release gate open; they do not block the selection.
- P2: the main verdict stays B_coord against R_coord. The shipped arm's B against its own S is reported "used for selection". The lower bound of B above 0 is reported. The bar stays, because this is a claim test with a non-blocking outcome.
- Open for the owner: the plan's "prefer the simpler incumbent on a tie" (2B item 4) is replaced by the lowest point E.
- Code (implemented, same day, before any data): `benchmark/job1Analysis.ts` (`selectArm`, `pairwise`, `selectionOptimism`, `releaseGateReport`; `gateAndBranch` and `decide` removed), `scripts/job1_analysis.ts`, `benchmark/job1Freeze.ts` (manifest v2: `spreadGateReportedOnly` instead of `gate`). Void if any job-1 photo or prediction predates the commit.

## Owner approvals and the 3C filament revision (Dec 17, Maia)

- **Approved (Maia, Dec 17):** the job-1 (2B) evaluation plate at its sliced 3 h 47 m (`project/test-prints/eval-2b-job1/`, one plate, over the "about 2 h" rule by her explicit approval, answering S9 part 2 Q-O1) and the stage 3B tops print at 1 h 50 m (`project/research/s3b-tops-design-2026-12-17.md`). Approval to print is not a print: the release gate and the pre-registration rules of each job still apply.
- **3C job count (Maia, Dec 17):** the PETG and PLA thickness plates may run as one job or two; either is fine. How they count against the remaining ceiling stays the lead's call.
- **3C filaments (Maia, Dec 17):** head 6 holds nothing relevant; see-through stock is SUNLU Mist Black PLA, Bambu PETG Translucent Clear and a Bambu PETG Translucent "cyan" (colour name to confirm). She first named the colourless one PLA and corrected it to PETG the same day; no clear PLA exists, so CMY plus clear stays untestable (3C open question 1). A PETG session is possible with the two transparent PETGs, plus opaque colours if available; the older cloudy white and black PETG are unconfirmed.
- **Design revised:** `project/research/s3c-transparency-design-2026-12-17.md` ("Rev. Dec 17" blocks): plate A around colourless and cyan PETG (cloudy white and black as an optional add-on), plate B unchanged, Job 2 primary mixture colourless plus cyan PETG. Neither Bambu PETG is in the sealed Bambu PLA Palette set (different line and material); the sealed set was not opened. Nothing scored, nothing printed.
- **Open, for a later implementer step:** update `app/sims/s3c_coupons_export.sim.ts` (materials, plate A items and layout, slots, the see-through list, the PETG profile from the owner's Bambu PETG Translucent preset) and re-slice plate A; update `assignment.json`, `sliced.json` and `solid_check.txt`; run `tools/check_3mf.py`.

## Job 1 (2B): lmmap as a third calibrated arm; one rule for all arms (Dec 17, lead, owner approved)

- Amendment, pre-registered before any job-1 photo or prediction: `project/research/s9-amend-lmmap-arm-2026-12-17.md`. It supersedes S9 part 2 §1.2-1.4, §2.4 and the Q-L2 decision. It adopts the rule audit's P1 (`rule-audit-2026-12-17.md`) with the changes in its §3.7.
- Arms: `coord`, `lmeb` (alpha_c from run A), `lmmap` (sigma_p = ln 2, theta0 = the clean start). All are frozen, with the same start, free set, capture sets and fit seeds. Nothing is fitted on job-1 data. The lmmap and lmeb verdicts stand. lmmap's inclusion was prompted by seen results (S6, whose truths come from lmmap's own prior): that is no evidence for it.
- Every arm faces the spread gate S_a <= 1.5, fixed from predictions at S10.
- If `coord` passes the gate, a challenger needs NI at m = 0.27 (m unchanged; Holm over the two challengers).
- If `coord` fails the gate, a passing challenger switches unless harm is shown (lower bound of D above m, uncorrected). If no arm passes, the challengers shown more repeatable than `coord` (jackknife over capture sets) get the same harm guard; otherwise `coord` stays.
- Ties: the smallest point D, then lmeb.
- D intervals: Satterthwaite t on recipe x set components; the bootstrap is a sensitivity.
- Recipe set: the arm comparisons use the 24 seeded recipes (the 28 is a sensitivity); B stays on 28, for `coord`.
- Calibrations: 60, about 4 runner-hours.
- Slots: per target, the arm-weighted pooled mode of the optimizer picks.
- Power, stated: NI 0.10-0.21 for an equal challenger. The harm guard catches a true loss only from about 1.1 dE00 at power 0.8, so a challenger truly worse by 0.5 switches about 84 % of the time. The backstop is the owner's R2 confirmation.
- Void if any job-1 photo or prediction predates the commit.

## Pre-data amendments P2, P3, P4 from the rule audit (Dec 17, lead-accepted)

Source: `project/research/s9-amend-2b-benefit-2026-12-17.md` (design and rejected alternatives) and the amendment section of `project/calibration/photo-session-2026-12/preregistration.md`. Written before any S7 photo, job-1 capture set, calibration or prediction exists. Nothing is scored. Code: `app/src/lib/benchmark/photoSession.ts` (P3), `filaments.ts` opt-in `prior.darkFloor`, `benchmark/arms.ts` `priorComparatorArms`, `benchmark/tdRegression.ts` (P4), `benchmark/job1Analysis.ts` and `scripts/job1_analysis.ts` (P2). Void if any S7 photo or job-1 prediction predates the commit.

- **P3, S7 leak threshold.** The leak is a one-signed mean shift (a bias), so it gets a linear budget: the leak matters if the median size over the translucent cells is at least m_L = T (sqrt(10)/3 - 1) = 0.27 dE00 (was T/3 = 1.67, a quadrature budget for zero-mean noise). The order of checks, the significance condition and the outcome table are unchanged. Between-session variation of the leak is reported only (pairwise median, with its share 1.5 / 3 of the spread gate); S_a at S10 judges it. Rejected: keeping T/3; a second trigger on variation; an equivalence bound for "below threshold".
- **P2, 2B benefit rule.** Calibration earns its cost if the one-sided 95 % lower bound of B for the `coord` arm (two-stage bootstrap, B = 10000, seed 2026121703) is above R = S_coord, fixed at S10 with the predictions. Other arms: B against their own R, reported only. The p90 route is dropped as a decision route (reported). Dark stratum: a regression only if the one-sided 95 % upper bound of B_dark (Satterthwaite t on recipe x set) is below -m (m = 0.27); the check is underpowered and says so. If the benefit is not shown, the plan's documented-decision branch applies. Replaces the "above 1 dE00, or p90 improvement at least 2" bullet of stage 2 plan section 4.
- **P4, prior comparators.** Two estimate-only arms, frozen at S10 and reported only, no decision attached: `estimate-nofloor` (estimate without the dark floor of the mu prior) and `estimate-tdreg` (the Dec 3 hex-to-TD regression for filaments without a published TD). Same photons and seed as the estimate. The production prior, its constants and its default output are unchanged (bit-identical, tested). Any adoption needs its own declared rule and data not used to choose it.

## S5 v2 / S6 close-out (Dec 16, lead)

- S5 v2 failed the pre-registered S6 rules 1, 2 and 3 and passed rule 4 (`project/research/s6-results-2026-12-16.md`). Per the pre-registration it is not adopted. Production keeps `rule: 'legacy'`, the incumbent is carried forward, and S5 is recorded as dropped under the stage 2 timebox (`project/research/stage2-plan-2026-12-16.md`, timebox).
- S6 found that lmmap is the most accurate arm on synthetic data. This does not reopen lmmap or lmeb: their pre-registered verdicts stand, and reopening on this outcome would be selection on the result. It is a stage 3 input only.
- Rule 4 passing (freeing black helps under s5) is not adopted into legacy: that would be an unregistered selection. Stage 3 input.
- The design issue (the decision statistic varies between seed sets by more than its jackknife s) and the pooled versus per-decision reading of rule 3 go to stage 3. No constant is tuned.
- The slow test kept as `it.fails` documents a known failure of the non-adopted s5 rule. Its assertion is unchanged. It must be flipped back when a future rule passes.
- The UI per-pair free wiring stays behind `rule === 's5'` and is unreachable in production. The "partly calibrated" wording stays open for the owner.

## S6 result: S5 v2 fails the synthetic validation (Dec 16)

`project/research/s6-results-2026-12-16.md` (runs 49813701008, 49813705826; pre-declared in 6f0ee7f). Rule 1 fails in 5 of 36 entries (dev8, eight/dlinf), rule 2 in 11 of 12 cells, rule 3 on flips in all fixtures (pooled label-flip upper bound 0.07 to 0.14 against 0.01; nothing-calibrated 0 of 120 on CMYKW), rule 4 (L3) passes. Production stays legacy; the switch is the lead's decision and the evidence is against it.

## S5 v2: Bayes action and three-state band, after the independent review (Dec 16, lead accepts the review)

Still gated: `rule: 's5'` in `coverageOf`/`planCoverage`, default legacy; production is unchanged. Prereg and derivation: `project/research/s5v2-prereg-2026-12-16.md`. The lead accepts these findings of the independent review of S5:

1. t = 5.80 has two derivation errors. (a) Bonferroni over all decisions contradicts D-d, which makes eps = 0.01 apply per decision. (b) The 2 alpha bound is for a two-state rule; in the three-state rule a fit/keep flip needs two runs on opposite sides of the band, P(flip) <= max_d 2 F7(-t-d) F7(-t+d), about 2 alpha^2 at d = 0. With eps = 0.01 per decision this gives t = 1.657 (derived numerically, `bandT`).
2. The shrinkage-bias term Delta is not in the band: a bias shared by two runs cannot cause a flip, a known bias is corrected, not widened, and it is negligible (<= 0.002 against s about 0.22). Deleted from the band.
3. With eps as defined, the per-decision bound is the right error criterion, and a pre-test estimator is inadmissible next to shrinkage. The Bayes action under the squared-error loss that D already assumes is: fit iff E[V] < sigma_p^2, i.e. D_J + s^2 / 2 < 0 (D_J the jackknife bias-corrected D = B D - (B - 1) mean D_(b); s^2 / 2 the log-normal mean correction).
4. Requiring all three channels of a filament before it counts as calibrated wastes channels that are determined: use the per-pair `free`.
5. sigma_p = ln 2 is the LENIENT choice for this rule, not the conservative one: a larger sigma_p lowers D. The S3 close-out wording ("errs in the conservative direction") is corrected above.

S5 v2 rule: the action is the Bayes action (backward elimination on g = D_J + s^2 / 2); "borderline" is a label only (|g| < t s, t = 1.657, or an unbounded Fieller set) and changes no action; Delta removed. Under rule s5 the fit frees each (filament, channel) pair whose action is fit (`FitOptions.freePairs`, `fitOptions(free, lowPhotons, pairs)`, the dialog passes `cov.free` when `cov.rule === 's5'`); legacy unchanged. OPEN, owner's call (no UI change made): any "partly calibrated" wording for a filament with only some channels fitted; the dialog still records a filament with a fitted channel as calibrated. Validation: S6 (`s6-prereg-2026-12-16.md`).

## S5 gated off by default (Dec 16, main was red)

S5 is on main as research code, off by default (`rule: 's5'` in `coverageOf`/`planCoverage`; `coverageDecision.test.ts`, `cardCoverageS5*.test.ts`, the sim, the prereg and the results are kept). Production keeps the old rule until an independent review and S6 pass: with s5 as default the calibration dialog calibrated fewer filaments (e2e acceptance specs failed) and black was never fitted on the standard CMYKW card; that change was unreviewed. The original tests were restored on the production path. Open questions 1-6 of the S5 report are carried: growth cap and eps against decisiveness, closure under the band, per-pair free wiring and wording, x16 geometry pairs, S6, and that 20 seeds without a flip is a smoke test only.

## S5 done: coverage step 6, per-(filament, channel) decision with a band (Dec 16)

- Implemented (`coverageDecision.ts`, `cardCoverage.ts`): per-parameter D = ln(V / sigma_p^2) with backward elimination and omitted-variable and albedo terms; jackknife band over the 8 batches plus the shrinkage bias of du (root-MSE), Fieller boundedness of du instead of the delta se, t at eps / (2 m) with eps 0.01; borderline keeps the estimate; sequential growth, cap 1 doubling (stated assumption); K and W reference albedo fixed by convention (S = 0). sigma_p stays ln 2; for a future estimate coverage uses the DerSimonian-Laird tau^2 (reason in the prereg, item c).
- Pre-declared in `project/research/s5-band-prereg-2026-12-16.md`; result `s5-band-results-2026-12-16.md`: 20 fresh seed sets, 0 flips on CMYKW and EIGHT (run 49784045992).
- Consequence for the lead: the new criterion is stricter than the regularised ratio (old: all five CMYKW filaments calibrated). On the standard CMYKW card most channels are borderline in 30 to 70% of seed sets and Black is never fitted; EIGHT is stable. Existing test expectations were updated for this. The dialog still frees whole filaments (`calibrated`); per-pair free is carried in `CardCoverage.free` but not wired.
- Open: the growth cap and eps (cost against decisiveness), closure under the band, per-pair wiring and "partly calibrated" wording, x16 geometry pairs, S6.

## S3 closed without adoption (Dec 16, lead)

Dec 16, lead: S3 closed without adoption. S3 v2 converged but failed its pre-declared start-check stop condition (6 identified values > 3). The root cause is that the objective's Monte Carlo noise (seed sd 70-120) exceeds the profile cut (17.6); with no true common-random-number anchor in the fit (see repeatability diagnosis), neither the stop rule nor the profile test can resolve differences at that scale. This is not fixed by another S3 iteration. Decisions:

1. σ_p stays at the ln 2 placeholder, now as the carried-forward incumbent per the plan's timebox rule. S3 v2 is descriptive support only: its DL σ_p point estimates (0.15-0.69) are at or below ln 2, and its LOO mean z² > 1 shows those estimates are over-confident, so the larger ln 2 errs in the conservative direction for coverage. [CORRECTED Dec 16, see "S5 v2" below: for the coverage gate a larger sigma_p LOWERS D = ln(V / sigma_p^2), so it makes fitting easier. ln 2 is the lenient choice for this rule, not the conservative one; the over-confidence of the DL estimates (LOO mean z^2 > 1) argues for a LARGER sigma_p than DL, which would lenify the gate further.]
2. S4b (E3 intercept) is dropped. Its input b_c is not adoptable. E2 stays. The last fitting-set selection is not spent.
3. Dark materials (black, near-black greys) are mostly unidentified in μt. That supports L3 and the dose-floor model, as a note; it goes to S6's synthetic check.
4. Stage 3 items: a true CRN-anchored objective (fixed random stream per entry across θ), then repeat S3 with tolerance and profile cut on the CRN difference noise.

Naming: the files project/research/s4b-dark-l-continuity-prereg-2026-12-16.md, s4b-dark-sweep-results-2026-12-16.md and app/sims/s4b_dark_sweep.sim.ts are the dark-L muPrior continuity step (a follow-up to S4a), not plan step S4b. S4b (E3 intercept) is dropped. That step also changed muPriorTd.test.ts's frozen reference copy to the new L* rule; all its assertions are kept.

## S9 part 1: 2B evaluation recipe list frozen (Dec 16)

- Frozen in a13e2b1 before any prediction, cost or card layout: `data/benchmark/production/eval-2b/recipes-v1.json` (sha256 in the README beside it). Fresh test set; the list reads no measurement.
- Lead design decisions (verbatim, with reasons, in `project/research/s9-design-2026-12-16.md`): 32 cells = 4 repeats + 24 seeded unseen recipes + 4 reserved optimizer slots; the 4 targets are frozen now from the 125-colour grid minus pure black and white, their recipes come from the shipped optimizer after S8 and are frozen in S10 (which recipes fill the slots if the arms' union exceeds 4 is OPEN, S9 part 2). Strata: a disjoint partition by metadata, first match wins: dark, low dose (floor <= min fraction < 2 x floor, one doubling, a stated assumption, not fitted), pastel (white >= 1/2), neutral (C, M and Y all present), ordinary triple, ordinary pair; equal allocation 4 per stratum (minimax with no usable variance estimate); single filaments and recipes below the sub-layer floor excluded.
- MDE (alpha 0.05 one-sided, power 0.8, factor 2.486): n = 28, k = 4, sigma_d 5, sigma_c 1.1 gives 2.72 dE00 (24 recipes: 2.88). lmeb vs coord non-inferiority: formula derived, margin and the paired-difference sds are not set.

## S4b done: continuous dark-lightness transition of the extinction prior (Dec 16)

- **Decided (stated assumption, kind N/E, no score chooses it):** the dark floor of `muPrior` fades geometrically in L* with a weight linear in L* over 20 to 30 (`DARK_L_MAX` 25 plus and minus `DARK_L_BAND` 5), replacing the hard step at L* 25; the S4a TD blend is applied after, unchanged. Outside the interval the output is bit-identical. Unlike S4a it is NOT identical on the Prusa fitting set: Galaxy Black, Gentleman's Grey and Opal Green change (Galaxy Black falls, the other two rise); Jet Black and Army Green do not. Pre-declaration: `project/research/s4b-dark-l-continuity-prereg-2026-12-16.md`.
- **Evidence (synthetic, development data):** `muPriorDark.test.ts` (bit-identical outside, continuous and monotone at 1e-4 steps, both boundaries with the TD blend). Paired-seed sweep: the pair straddling L* 25 is not larger than the control pairs outside the interval; details `project/research/s4b-dark-sweep-results-2026-12-16.md`. Card estimate arm unchanged.
- **Active:** `filaments.ts muPriorAt` and `muPrior`; manifest regenerated (new constant `DARK_L_BAND`).
- **Open:** the width is an assumption until L3 and S6 (black's optics); the dose-floor model is separate.

## S4a done: continuous TD transition of the extinction prior (Dec 16)

- **Decided (stated assumption, L10):** `muPrior` blends the hex/TD rule and the old 14/TD cap geometrically with a weight linear in ln TD over TD 8 to 12.5 (`CLEAR_TD_OVERRIDE` 10 times and divided by `CLEAR_TD_BAND` 1.25). The lower edge sits just above the largest TD of the Prusa fitting set (7.6 mm), so every fitting-set filament is bit-identical; no data selects the width, validate in 3C.
- **Evidence (synthetic, development data):** unit tests (`muPriorTd.test.ts`): bit-identical outside the interval, continuous and monotone across it. Paired-seed sweep: largest jump in 9.9-10.1 is 0.094 dE00 against an unpaired null p95 of 0.187; L* monotone; details `project/research/s4a-td-sweep-results-2026-12-16.md`.
- **Active:** `filaments.ts muPrior`; manifest regenerated (new constant `CLEAR_TD_BAND`).
- **Open:** below TD about 7.9 the dark floor binds and the hard L* < 25 rule still steps mu at the boundary (unchanged, outside S4a's TD switch); it would need its own smooth form.

## S3 v2 run: fit converges, start check still fails on 6 identified values (Dec 16)

- v2 (`project/research/s3-prior-prereg-v2-2026-12-16.md`) was run because the v1 stop condition (non-convergence) fired, not because of v1's numbers; v1's results doc is kept and marked superseded. Midpoint start, LM stopped on the predicted decrease below the objective's seed sd (8 seeds, cap 50), identifiability by profile at the box bounds. Actions runs 49757567174 and 49760518837; results `project/research/s3-prior-results-v2-2026-12-16.md`, `project/research/s3-prior-v2/`.
- All 53 fits stopped on the tolerance (none on the cap). Unidentified values: R 6, G 8, B 11 of 24. Start check: 6 of 47 identified values fail (limit 3), four of them dark (differences 1.7 to 2.1 in ln μt, tolerance 0.47). Stop condition fired; the estimates are reported, not adopted, `MU_PRIOR_SD` unchanged, nothing wired.
- DL, identified values (R/G/B): E2 b 0.089/0.151/-0.030, σ_p 0.424/0.151/0.689; E1 b 0.170/0.111/0.054, σ_p 0.226/0.322/0.663. σ_0 3.056 dE00, ν_0 291 nominal. Leave-one-out mean z² 2.1 to 4.3 (over-confident; not inflated here, S5 decides). E1 against E2: no significant difference, v1's E2 advantage was a start artefact.
- What would reopen it: a rule for the dark materials (L3, dose floor) or a profile test with common random numbers; lead decision pending.

## S3 run, stop condition fired: the declared lm fit is not converged (Dec 16)

- Material-disjoint empirical-Bayes prior on ln μt (stage 2 plan S3), run as declared (`project/research/s3-prior-prereg-2026-12-16.md`), Prusa fitting set only, Actions run 49745137386 at fde8919. Results, hashes and open questions: `project/research/s3-prior-results-2026-12-16.md`, `project/research/s3-prior/`.
- Every full and training fit used all 4 iterations of its last LM round (27 of 27); the fit started from the TD-masked estimate differs from the one started from the TD estimate by rms 0.653 in ln μt (max 2.094) against a seed sd of 0.147, almost all in the dark materials (flat objective). So the moment estimates and the E1-against-E2 comparison are start-dependent and favour the start (E2); they are not adopted and `MU_PRIOR_SD` (ln 2) is unchanged. Nothing is wired into the app or the config.
- Reported figures (declared DerSimonian-Laird, 24 materials): E2 b -0.027 to 0.064, σ_p 0.152 to 0.435 (lower CI ends 0); E1 b 0.093 to 0.211, σ_p 0.487 to 0.625; σ_0 3.188 dE00, ν_0 291 nominal.
- What would reopen it: a fit that converges (E1-start and E2-start agree within seed noise) or a stated rule for the dark materials; lead decision pending.

## S1 done: estimate inversion and 90 degree bake on the engine (Dec 16)

- **Decided (lead):** wall time is not a gate (L8: BAKE_TARGET 1.1 whatever the device; the 90 s `targetWallSeconds` is no longer a limit for the estimate; measured cold CMYKW bake 335 / 180 / 175 / 123 s for 2 cores 1 worker, 2 cores 2 workers, 4 cores 3 workers, 4 cores 4 workers). Slope columns stay v1 at a fixed 4000 photons (the shipped budget); changing them is a later precision step.
- **Active:** `modelFromSet` inverts on the engine (planned photons per filament), the 90 degree column is baked on the engine to 1.1 per entry, the slopes on v1 at 4000. Manifest regenerated; generic table regenerated through `genericTableGen.slow.test.ts`.
- **Coverage test corrected (lead, Dec 16):** the pure-wall test compared the shrunk `duDtheta` with the delta-method se of the unshrunk ratio against a normal 3 se cut: miscalibrated (a normal reference for an se with 7 df; first-order se for a ratio with a noisy denominator near albedo 1). It now tests whether adding-doubling lies inside the Fieller interval of the raw ratio with the t(B-1) quantile at the SAME nominal two-sided level, 0.0027. Photons, seeds and pairs unchanged; the old rule was miscalibrated, the nominal level is not loosened. Calibration over 50 other seeds (`sims/s1_fieller_calibration.sim.ts`): see `project/research/s1-estimate-mc-results-2026-12-16.md`. `duDtheta` and the downstream use of `duSe` are unchanged.
- **Open for S5 (coverage step 6):** report root-MSE (shrinkage bias plus se) wherever the uncertainty of `duDtheta` is used; use the Fieller interval downstream; the small x16 biases (filament 1 channel 0, filament 3 channel 1, about 3.3 se) are a likely AD-slab vs MC-wall geometry difference, to confirm or refute.
- **Open for stage 3:** planned slope photons. Cost split (cpu-s, full CMYKW table): engine 90 degrees planned about 77, v1 slopes about 222 at 4000 photons and 114 at 2000; the slopes dominate the bake time.

### S1 review fixes (Dec 16, independent review of 19bc111 and 8620cdb)

- **Power of the Fieller rule, accepted:** the rule is conservative: its rejection rate is at or below the nominal 0.27% (0.15% in the default case, 0 of 450 at high albedo), and its t7 quantile is 4.53 against the 3.0 of the old normal rule. Accepted: a pure-wall check that cannot fail a correct model by chance is what the test is for; the price is power against small biases (the x16 pairs are the S5 question).
- **The test was changed after the candidate failed it.** The pure-wall test failed on the engine fixture; it was then changed (Fieller set with t7 instead of the normal 3 se cut on the delta se). The change is justified by calibration, not by passing: the 50-seed and 40-seed calibrations on seeds that are none of the test's (old rule 2.15% rejections, 8 times nominal; new rule 0.15%) show the old rule was miscalibrated, and the new rule's rate is at or below nominal. Run 49746094670 repeats the 50 seeds with the full set (`project/research/s1-estimate-mc-results-2026-12-16.md`).
- **Fix 1:** every estimated (uncalibrated) filament now inverts on the engine and bakes its 90 degree column on the engine at the planned budget (1.1), slopes at fixed 4000, also in a partly calibrated set (`buildSetTable`, `filaments.ts`), so `composeModel` (the current model) and the table agree and no estimated entry depends on the worker count. Recipes made only of calibrated filaments, and fully calibrated sets, keep the v1 route and `photonsForTime`: no prediction of a fully calibrated set or of the calibrated route (fit.ts, refine.ts) changed. The hash of the config manifest changed (reference photons 4000).
- **Fix 2:** `fiellerRatio` returns the whole set (bounded interval, two rays, half line, whole line, empty) and `fiellerContains` tests membership; a null no longer passes. Unit tests for all three cases. 0 of 1200 calibration pair-seeds were unbounded.
- **Fix 3:** the benchmark estimate arm calls `buildSetTable` with the shipped constants (slopes at `ESTIMATE_SLOPE_PHOTONS` 4000, not 2800); the estimate reference photons are 4000, the calibrated arms keep their 2800. `benchmark:latest` rerun (development data, chooses nothing): the card cells are 90 degree wall entries, so the estimate arm is unchanged (median 9.23, p90 18.59, dark median 16.50 before and after).
- **Fix 4:** the "about X on this device" hint uses `estimateTableSeconds`: planned engine 90 degrees plus fixed slopes, its one free constant calibrated on the four measured cold bakes (335, 180, 175, 123 s); within 30% of each (tested).
- **Fix 5:** the calibration sim ran on Actions (run 49746094670) and its JSON with provenance is committed.

## S1: estimate Monte Carlo precision and the kernel (Dec 16, measured; switch pending)

- **Question:** put the estimate's albedo inversion and 90 degree bake on the engine, with a fixed noise target (BAKE_TARGET 1.1) independent of the workers (stage 2 plan S1, L2, L8).
- **Declared before the run:** tolerance 1.1 on the pooled and per-fixture median kernel discrepancy (`project/research/s1-estimate-mc-prereg-2026-12-16.md`). Results: `project/research/s1-estimate-mc-results-2026-12-16.md` (run 49726275117).
- **Measured:** discrepancy pooled median 0.15 (max 0.73), so a precision change (N). Planned engine: median entry sd 0.94 (v1 at 4000 photons: 2.83), solo inversion bias 0.17.
- **Not switched:** the change needs a design decision. Fixing the v1 slope columns' photons (needed for predictions that do not depend on the device) at 4000 makes a cold CMYKW bake 335 s (1 worker), 180 s (2 workers) and 175 s (3 workers), above the 90 s wall target in `bakeCore.ts`; 2000 photons halves that. The candidate is branch `s1-switch` (not on main). One coverage test (`cardCoverage.test.ts`, pure wall, filament 0 channel 2: 4.4 standard errors against adding-doubling at the engine-inverted albedo 0.992) fails on it.

## lmeb verdict and the calibrated arms (Dec 16, lead)

- lmeb failed D1 and D2 of its pre-declaration, so `coord` stays the default.
- lmeb was far more repeatable: fit-to-fit 0.93 against 3.33, with equal accuracy.
- The verdict stands. Both `coord` and `lmeb` (alpha_c from run A) will be pre-registered as calibrated arms on stage 2 print job 1 (2B).
- The default will be chosen there by a non-inferiority rule with a derived margin, declared before printing.
- This does not spend the last Prusa fitting-set selection slot.

## Stage 2 plan adopted (Dec 16)

- Stage 2 plan adopted Dec 16; lead decisions L1-L10 in section 10. Plan: `project/research/stage2-plan-2026-12-16.md`. First step S0: the prediction-config manifest.

### S0 done: prediction config manifest v0 (Dec 16)

- `config/prediction-config-v0.json` is generated from code (`cd app && npm run config:write`; `src/lib/predictionConfig.ts` reads the constants, nothing is typed twice) with 24 items, each frozen or open with the step that settles it, and a sha256 of its canonical form. `npm run config:check` (in `tools/check.sh`) fails when a constant changed without a regenerated file; the build embeds the committed hash (`scripts/check_bundle.mjs` checks the page) and the benchmark manifest records it (`predictionConfig`).
- Pure refactor: no constant changed; inline literals of `muPrior`, the inversion and `defaultPhotons` became named exports with the same values (predictions of `npm run benchmark:latest` are byte-identical).
- Input provenance (`BUILTIN_PROVENANCE`, item `estimate.inputs`): the Cyan, Magenta and Yellow hexes in use are FOGRA39 process solids, as reported. Contrary to `docs/generic-optics.md`, Snapmaker does publish a hex and TD for its CMY (SnapSpeed PLA CMYK Lithophane bundle table, URL in the manifest); whether the owner's spools are that bundle is unconfirmed (superseded, see Dec 16 line below). The Black and White hex and TD are attributed in the code header to the HueForge library; not reproduced (the OpenPrintTag snapshot and Overture's page list black with another hex; White's hex agrees with OpenPrintTag). Inputs are unchanged; correcting a source is a factual-correction decision of the lead, not picked by any score.
- Dec 16 2026, input provenance: the owner confirmed her Cyan/Magenta/Yellow spools are the Snapmaker CMYK PLA bundle, NOT the SnapSpeed PLA CMYK Lithophane bundle. The Lithophane table (kept in `makerPublished`, labelled a different product) is not a source for her filaments. No published hex/TD table for the regular bundle was found (shop.snapmaker.com products.json and search list only the lithophane bundle). Inputs unchanged. The in-use CMY inputs are FOGRA39 stand-ins; any switch to maker values is a lead kind-E (factual correction) decision made on provenance alone, before the S8 freeze, never scored or picked by benchmark.

## Stage 1 production scorecard: decisions D1, D2, D3, D5, D6 (lead, Dec 15)

- **Adopted** (plan: `project/research/stage1-plan-2026-12-15.md`, section 7):
  - D1: the score Lab convention is primarily bW 0.85 / bK 0.02 (continuity with the registered scores; stated as not derived). Sensitivity: the published reference colours (W #FFFFFF, K #0d110e). Both fixed before any scoring.
  - D2: reference photons 2800 (3 workers, via `defaultPhotons`); the 2000 lower bound is also reported.
  - D3: DNG decode and measurement run locally; Actions only consumes committed rel JSON with its hash. Label: "local decode + Actions fit (end-to-end with recorded chain of custody)".
  - D5: strata as written in plan section 7 (dark, low dose, tops by metadata).
  - D6: provenance goes in the record, not in cache keys; keys carry material, process, recipe order, geometry, solver and correction versions (release plan 1A).
- **Open:** D4 (owner): SKUs, lot ids and slot 6.
- **Honesty:** the Dec 13 card is opened development data. No prediction, constant or detector changes after a score has been seen; `W_BLEED` stays.
- **Reopen:** only with a measured failure tied to an unmet gate.

## Plan v2 adopted (Maia, Dec 15)

- **Adopted:**
  - `project/release-plan-v2.md`;
  - calibration is optional;
  - no pre-calibrated set ships;
  - all optical-model and solver research stops;
  - stage 0 comes first.
- **Consequence:** every investigation below that was still in flight on Dec 15 is closed. It reopens only for a measured failure tied to an unmet gate.

## Built-in optics refit through the engine (closed: switch rule failed)

- **Question:** re-fit `app/src/assets/model_cone.json` through the engine, then re-bake the 90° column.
- **Evidence** (`project/research/refit-2026-12/`, pre-registered at 3b20050; runs 49092703819, 49094597720, 49095483758):
  - Neither search reached the shipped optics on the fit data's own objective: shipped 11.89, LM 2x4 13.00, coord 13.44.
  - The check print got worse: median/p90 3.68/5.67 became 5.16/8.58 (LM) and 5.50/7.94 (coord).
  - Both fits double black's mu_t, which is driven by the ≤10% K mixes (the dose-floor region).
- **Active:** unchanged. Shipped `model_cone.json` and `recipes.json` remain; the old table is now a historical comparator (plan, stage 1).
- **Spent:** check print, quick black and model test print, for this question.
- **Reopen:** only with a converged search and the K dose floor handled.

## Engine re-bake of the built-in 90° column (closed: not switched)

- **Evidence:** `project/research/rebake-2026-12-13/`, run 49077678709. The check print went from 3.68/5.67 to 4.12/5.90, and quick black from 8.09 to 10.32. Cause: the optics were fitted through the v1 kernel.
- **Adopted from the same work:** on-demand refine of the 90° column for a user's own fit (`app/src/lib/calibration/refine.ts`, b60e824). It runs only for a fitted user calibration.

## Fit search: LM vs coordinate search (closed: default stays coord)

- **Rule:** pre-registered in `project/research/fit-search-selection-2026-12.md` (5151109).
- **Q4 synthetic:** LM 2x4 had fit-to-truth 1.88 against coord 4.47.
- **Locked sets:**
  - the check print improved, 9.69 → 5.69;
  - the Prusa holdout got worse, 4.12/8.81 → 5.40/10.15.
  - This was a stop condition.
- **Diagnosis** (nested CV on training folds and synthetic data; scratch only, not pushed):
  - The cause is not overfitting. LM stops at a fixed iteration cap (`calibrate.ts` LM_ITERS, `leastSquares.ts:87-89`) before it converges.
  - With 12 iterations it ties coord.
  - A MAP prior with sd ln 2 made validation worse.
- **Proposed remedy, not implemented:** stop when the predicted decrease falls below the Monte Carlo noise floor (Pasupathy 2010), and fit black's mu_t without the ≤10% K mixes.
- **Spent:** the Prusa holdout, for this question.
- **Active:** `search: 'coord'`, with LM opt-in. The plan says no universal solver switch.

## Measurement guards G1-G6 (adopted)

- **Rule:** a box that is off its patch, straddles an edge, is clipped, or comes from a disagreeing photo is reported as unreadable and never substituted (standing rule of Dec 13).
- **Commits:**
  - 62c7df3: Amendment 5;
  - 4a120d5: plate;
  - b5ab358: card;
  - 0a67bd0: the card's hand corners snap to the edges so that the detector's covariance applies.
- **Code:** `app/src/lib/calibration/guards.ts`, `v3/registration.ts`, `v3/windowGuards.ts`, `cardMeasure.ts`, `combine.ts`.
- **Known limit:** hand corners without detector refinement fail G3 at about 20 px/mm or less.

## Set N, plate A' tops and roofs (parked)

- **Question:** do tops and roofs need a different model? The predictions were pre-registered with Amendments 1-6 in `project/test-prints/plate-A-prime/setN-predictions/`.
- **State:**
  - All 13 owner click files fail registration under G1-G3: six hand clicks give about 5 px of uncertainty against 6-7 px windows.
  - No window colour has been read, so the test set is still unspent.
  - Edge registration was specified in Amendment 6 (8dddce3), but no code was pushed.
- **Reopen:** under plan stage 3B (tops), if this evidence is the cheapest route to a top decision.

## Calibration card geometry (Maia, Dec 13)

- **Adopted:** 16 cells, hollow, 6 mm deep, normal process walls and infill, foot 123 x 14 mm (7457c7f). Every cell sits between its own K strip and W strip.
- **Rejected:** a 4 mm solid cell. The model describes a 1.2 mm wall in front of a backing reflector (`model_cone.json` depth 1.2, rback 0.93), and a solid block is a different object.
- **Depth evidence** (`project/test-prints/depth-ladder/RESULTS.md`):
  - inconclusive;
  - the apparent trend came from fallback references in a hot spot, a measurement that is now forbidden;
  - 6 mm was the owner's choice, not a measured result.
- **Not supported by data:** narrower W strips (6 mm stays).

## One-step palette solver (adopted; hue-preserving default)

- **Adopted:**
  - a p-median palette with a gamut map (hpminde-cam16-hull, Maia's choice for hue);
  - an error curve against the original colours;
  - a palette-size slider;
  - code in `app/src/lib/onestep/` and `palette.ts`.
- **Seed B** (`project/research/onestep/step2-seedB.md`): at N=16, mean ΔE00 to the original was 7.72 (map), 7.37 (no map) and 7.52 (old solver). Class 2 hue error was 2.5° against 11.6°. This is the trade that was declared in advance.
- **Decided (Maia, Dec 15):** the default stays hue-preserving.

## Fold bug in sloped wall slices (fixed in the engine, v1 unchanged)

- The per-layer mirror backing was not reciprocal on slopes. The engine (`app/wasm/kernel.rs` `back_face`) now matches an independent tracer (`verify/oracle.ts`).
- The shipped v1 slope columns (60/30/10°) still contain the bug, because the S0 gate failed at 30° and 10°. They stay frozen pending a stage 3B decision.

## Single-model consolidation S1 (done)

- About 21k lines of parked v2/v3/GPU/bench code were removed (06d76ca, e436f94).
- The removed code is in main's history at 91152c9, the last commit before the removal. The archive tag naming it was never pushed.

## targets-v2: between-photo variance in the card targets (Dec 15 2026)

- Rule change decided on SYNTHETIC validity (false-alarm rate, power, coverage on synthetic photos with known se, tau and photo offsets), not on any score. The Dec 13 card is opened development data.
- Why: targets-v1 tested the photos of a region with a Cochran Q on luma and weights 1/se^2, no between-photo term (the G6 fault `guards.ts` crossPhotoAgreement already fixed): every region was flagged "disagree".
- v2 (`app/src/lib/benchmark/targetsV2.ts`): additive pooled tau per channel (copy of the `pooledSigmaB` estimator), per-channel leave-one-region-out Q with weights 1/(se^2 + tau^2) against (K-1) F(K-1, nu), Bonferroni over the three channels (Hotelling needs a 3x3 covariance from K-1 = 3 degrees of freedom); combined.se = sqrt(1 / sum 1/(se^2 + tau^2)); two-way photo effects recorded (a shared photo offset correlates the errors of different cells, not in combined.se).
- Target values (rel, spread, perPhoto) are v1's bit for bit. Pins in `data/benchmark/production/targets/HASHES.md`; benchmark quick mode reads v2, v1 stays loadable. ΔE outputs unchanged, only `disagreeingTargets` moves.
- Known limits, measured: power against one 5-sigma reading is 0.63 at the card size (16 regions, tau has about 24 degrees of freedom) and 0.76 with 64 regions; coverage of the combined se is 0.929 at 16 regions (the Huber centre of 4 photos has 1.12 times the variance of the inverse-variance mean that se describes).

### Known issue for targets-v3 (review, Dec 16; targets-v2 stays frozen and hashed)

- `combined.se` is the standard error of the weighted mean, not of the reported value (the median or Huber centre `rel`), which has a larger variance (see the 1.12 factor above); it understates the error of what is reported.
- The Q test is centred on the weighted mean, whereas the reported value is the median or Huber centre, so the test and the target describe different estimators.
- 6 of 16 regions flagged on the Dec 13 card suggest misspecification rather than chance: level-dependent scatter (the error depends on the colour level) and correlated per-photo offsets (a shared photo offset, which the additive tau does not model). v3 should model both, and report the se of the estimator it reports. No change to v2 values or pins.

## Set N pre-registered for D3 (D2 secondary) (Dec 18 2026)

- Set N's stage 3B test is pre-registered (`project/research/s3b-setN-prereg-2026-12-18.md`, Amendment 7; frozen predictions `project/research/s3b-setN/predictions.json`, hash in `SHA256SUMS` there). Primary decision D3 (flat-face tops: T10 against top_lin); D2 (roofs: 90 degree rule against engine 45) is secondary.
- Photo controls stay exactly as registered, including control 1 (black pin over white pin at most 0.08): no re-derivation, no relaxed limit. If a photo fails a control, D3 moves to the tops print; the control is not weakened.
- Code, tested on synthetic renders only (no set N photo opened): `v3/edgeRegister.ts` (Amendment 6(b)), `robustCheckTargets` in `v3/clicks.ts` (6(c)), a camera-angle option in the prediction sim (the default reproduces the frozen values exactly), `sims/setn_register.sim.ts` (registration and controls, writes the accepted-photo list) and `sims/setn_s3b_score.sim.ts` (checks the predictions hash, refuses a second run, scores once). Neither sim has been run.
- Open for the lead: the registered cluster-robust covariance (edges as clusters, G/(G-7)) is anti-conservative on synthetic data (95 % Wald coverage 3/50 and 15/50 in the estimator's own generative model; the test is recorded as an expected failure, `edgeRegister.test.ts`); G1 adequacy is calibrated (49/50 passes).
- The owner's click files are missing and requested; registration waits for them.

## Stage 3B tops print: photo readout frozen (Dec 18 2026)

- **Decided (Maia, Dec 18: stay on the plan):** set N and the branch `amend8-wip` are parked. The tops print does not use edge registration (`edgeRegister.ts` is not used): each measured face gets its own 4-corner homography from two clicks of its corners.
- **Frozen before any photo exists** (`project/test-prints/s3b-tops/READOUT-FREEZE.md`, sha256 in `SHA256SUMS` there): geometry of every measured face and pin face (`app/src/lib/calibration/tops/topsGeometry.ts` and `.json`, derived from `job_layout_draft.json`), the readout and scores D1-D3 (`topsReadout.ts`), unit tests on synthetic renders.
- **Window guard** (fills the gap at design :213): G3 containment with the click uncertainty from one repeated click per face, G4, G5, the K pin black test and `readingZ`, all existing rules. A face that fails is reshot, never substituted. The earlier "1 mm" idea was dropped (derived wrongly).
- **Pin windows:** 3 mm along the pin, the pin material's own transport length across it (W 2 mm; K 0.0407 mm from black's fitted optics).
- **Open:** (1) the K pin window's 0.0407 mm inset cannot meet G3's 2 px margin at any practical photo scale, so as frozen every K pin, and so every unit window, would be reshot. Needs a decision and a dated amendment before photos. (2) Predictions are not frozen: the K base under the solid units is not modelled and the hash and keys are not specified (`PREDICTIONS-NOT-FROZEN.md`).

- **Update (Dec 21, records step):** both open items above were settled the same day. Item (1), the K pin window inset, by AMENDMENT1 (7b54fee, `project/test-prints/s3b-tops/READOUT-FREEZE.md`): every window inset is the larger of the design inset and the G3 need; a window that cannot hold it is reshot as "narrow". Item (2), the unfrozen predictions, by the entry below (fe2f69c). The text above is left as it was written.

## Stage 3B tops print: predictions frozen, final 3MF (Dec 18 2026)

- **Frozen before any photo exists** (`project/test-prints/s3b-tops/predictions.json`, `PREDICTIONS-FROZEN-2026-12-18.md`, sha256 in `SHA256SUMS` there). Per-unit keys are those of `UnitPrediction`; the other draft keys and the thin unit are in a `descriptive` block; the 0.6 mm slab is an unscored `sensitivity_slab06` block.
- **K base (lead decision, final):** the solid units' flat tops of R (half A) and S (half B) are a 1.0 mm slab over one shared backing, a 5.4 mm cavity over a K far wall of 1.0 mm, then the bed. This replaces `bakeGeometry('top')` and fixes the draft's use of S's own interior for `Stop_ad`. The 45 degree and 20 degree faces keep `bakeGeometry(angle)`. The thin unit keeps the draft chain and is descriptive only.
- **Monte Carlo:** 200,000 photons, seed 7 for every MC key; a seed 13 rerun is a check only. Adding-doubling keys are asserted exact. Per-key MC sd 0.08 to 0.30 dE00, all under `MC_TARGET_DE00` (0.43).
- **Stop rule:** median predicted gain 5.71 against the pooled MDE 2.33 (`repeatability(3, 6)`): the job is not cancelled (design :152).
- **D3 incumbent:** the 10 degree entry; a tie keeps it (`scoreTops`). S stays as in `job_targets_draft.json`.
- **3MF:** `P3C test print s3b tops.3mf`, regenerated by `s3b_job_make.py`; byte-identical to the draft Maia approved by its numbers (sha256 18a05572...), check_3mf OK, layout equal to the frozen layout as parsed JSON (the frozen file is sudsy-formatted), part bounds within 0.001 mm of `topsGeometry.json`. Its object name still reads "DRAFT" (a name inside the file only).
- **Slice findings** (headless 02.09.02.62, same as the draft slice): no bottom shell of R above the K base (layers 1.2 to 2.0 are walls and sparse infill only), top at z 7.4. S fills layers 7.4, 7.2 and 7.0 of the half B flat top completely, but only about 70 to 83 % of the 4th layer and 27 to 54 % of the 5th (the rear of the flat top, next to the 45 degree face, stays R there); the 1.0 mm slab of the model is an upper bound on S's depth. The Voronoi errors (8 in this slice) do not change any measured layer (a single-unit slice with none gives the same coverage); the `T65535` message is the printer's own end G-code.

## Tops slice check (Dec 18 2026)

- Tops slice check: frozen 1.0 mm S slab matches the readout windows; no amendment; edge band and narrow tops open for 3B adoption (`project/test-prints/s3b-tops/SLICE-CHECK-2026-12-18.md`).

## Stage 3C G3 and G7: refracting surface, air gap, diffuser terminal (Dec 18 2026)

- **Code, opt-in, every existing result bit for bit.** `KernelInput.surface = {n}` (Rust `kernel.rs`, `kernel.ts`, top and transmit slabs only): the camera cone is refracted by Snell's law and enters with 1 − R(θ, n); the top face reflects with the unpolarised Fresnel R of the inside angle (total internal reflection past the critical angle) instead of the constant `ri`; the back face of an `escape` backing does the same, in reflected and transmitted light. The specular reflection of the source at the top face is not in the value (the rig keeps the mirror direction dark). New backings: `{kind:'air', then: lambert}` (a planar air gap over a Lambert paper r_b measured in air; the multiple reflections come out of the photon loop) and the transmit terminal `{kind:'diffuser', r, specular?}` with T(r) = T_s / (1 − r R_s) and the pair (T_s, R_s) in `KernelOutput.diffuser`; r = 0 equals `escape` exactly. The adding-doubling oracle (`ad.ts`, Prahl 1993; not in the bundle, `check_bundle` unchanged) has per-angle faces, the Snell cone, two-piece nodes split at the critical cosine, the air gap and the diffuser as terminals. Tests: `v2/surface.test.ts`, tolerances from the Monte Carlo variance with a Bonferroni z over the family declared in the file plus the adding-doubling node-count convergence.
- **Index choice.** The surface needs the index of the material. PLA keeps its derived value (`PLA_INDEX` 1.4591 at 589 nm, Hutchinson et al. 2006). **No citable PETG index was found**, so none is recorded: refractiveindex.info has PET (Zhang 2020) but no PETG; the only PETG numbers found are an uncited row of Wikipedia's "List of refractive indices" (1.57) and a reseller datasheet (1.567), neither a primary source. Per the brief this stops the PETG row: the hypotheses sim takes `INDEX_N`, defaulting to PLA's value, which is then labelled a sensitivity row for PETG. Open for the lead or the owner: a PETG supplier datasheet with the ASTM D542 value, or a measurement.
- **View-factor correction (G7).** The tiles sit on the 1.2 mm mask over a 12 mm window, so the diffuser is seen through the window only. `viewFactor.ts`: Howell's catalogue B-3 (differential element to a parallel rectangle, normal through a corner) with the factor algebra for the point and the window; r_eff = r_d F (F = 0.968 at the window centre) and the specular round trip at twice the gap (image method, 0.885). Robustness row only: tiles with 2 t tan θc below half the window (`lateralSubset`; for n 1.57 that is t < 3.6 mm, for PLA's 1.459 t < 4.1 mm). Not corrected, flagged: the first arrival T_s itself also sees the window (steep exit rays hit the black wall), a factor of the same F on every arrival that the lead has not asked for; the correction as specified acts on r only.
- **Hypotheses sim.** `app/sims/s3c_hypotheses.sim.ts` now has the 2 × 2 design (init A or B, with and without the surface), each cell T(r_d) as the pair (T_s, R_s) with its variances and a curve. It is not a scoring; a smoke run (1500 photons, one seed) only exercised the code, and no colour value was read from it. Nothing is frozen.
- **What still blocks the freeze:** (1) r_W provenance and σ: the W board's record (`opacity.ts:23-24`, 0.85) has no stated σ and no photo-measurement record; the r_d reading needs both. (2) Whether the reflected-mode entry loss (1 − R at the top face) also applies to the K/W normalisation of the reflected frames (the boards are not coupons: bare boards have their own surface). (3) Decision rules for H_A+F and H_B+F (which prediction wins, on what metric, with what margin). (4) MDE and σ_rep from Job 1, which set the requirement |dT/dr_d| σ(r_d) ≤ MDE/2 (design note §3, frame 4). (5) The arrival-side window factor above. (6) A PETG index source.

## Stage 3C follow-ups: arrival-side window factor and the PETG index (Dec 18 2026)

- **Arrival-side window factor (lead: apply it; resolves flag 5 above).** The first arrival T_s is multiplied by Phi, the flux-weighted share of the exit directions that reach the 12 mm window: a ray leaving the underside at the air angle theta lands at L = g tan(theta) (g = 1.2 mm), and at the window's centre the share of azimuths inside the square is 1 for L <= W/2, 1 - (4/pi) acos(W/2L) up to L = W/sqrt2, 0 beyond (`windowReach` in `viewFactor.ts`; off-centre by exact radial limits and an azimuth midpoint rule). The weights are the exit fluxes of the same kernel input from the adding-doubling oracle (`adExitDistribution`, `ad.ts`, Snell to air; the kernel itself reports no angles). A Lambert exit gives back F exactly (Howell B-3), so nothing is fitted. The sim reports T(r_d) = Phi T_s / (1 - r_d F R_s) and keeps the old curve as `TnoReach`. Not corrected, flagged: R_s (the return leg's own exit) is left as before, since the brief asked only for T_s. Tests (`v2/windowFactor.test.ts`): Phi tends to 1 as the window grows (exactly 1 for a huge one), equals direct azimuth and state quadrature, equals the view factor for a Lambert exit, the exit fluxes sum to T_s, and with Phi = 1 the curve is unchanged.
- **PETG index (lead: no number is guessed; resolves flag 6).** n is unknown within [PLA_INDEX 1.4591, 1.57]; 1.57 (the highest value in any source, uncited) is a bound only. The sim reports every hypothesis cell over a grid of n across the band (`N_GRID`, default 5). `indexEstimator.ts` infers n from the clear-PETG FIT coupons only (it throws on a reserved coupon): plateau T = (1 - R)/(1 + R), adding-doubling forward model with the diffuser, window factor and view factor, weighted least squares in one parameter, standard error from the Fisher information (scaled by sqrt(chi2/dof) above 1), a flag at a band end. Unit tests on synthetic data (`indexEstimator.test.ts`); not run on any real data. Predictions are pre-registered as a function of (n, r_d), n is estimated from the fit coupons, and the reserved coupons are scored once. Design note section 8.
- Still blocking the freeze: items 1 to 4 above.

## Stage 3C: return-leg factor, joint clear fit, r_K, comment (Dec 18 2026, lead decisions, implemented)

- **Return-leg window factor.** R_s is limited by the same 12 mm window as T_s: `adReturnExitDistribution` (`ad.ts`) gives the exit distribution of the diffuser terminal's return (the turned-over slab, Snell entry density), `returnWindowFactor` (`viewFactor.ts`) the flux-weighted reach Phi_R, and `backlitT(ts, rs, rd, f, reach, reachReturn)` = Phi T_s / (1 - r_d F Phi_R R_s) (derivation in the file: one round trip is r_d, F, Phi_R, R_s). The specular share of the return is already windowed by the kernel's `specular` and counts as reach 1. Tests (`windowFactor.test.ts`): fluxes plus specular sum to R_s, Phi_R is 1 for a huge window and rises with it, matches direct quadrature, a Lambert-like return gives about F, Phi_R = 1 is bit-identical to the curve without it. The sim reports `TnoReturn` beside T.
- **Joint clear fit, no plateau rule.** `estimateClear` (`indexEstimator.ts`): n and an absorption scale s (mu_a = s / `DEFAULT_ATTENUATION_MM`) from all clear fit coupons (1, 2, 4, 10 mm) by two-parameter weighted least squares on the full forward model; covariance, correlation, band-end flags, singular flag; reserved coupons refused. Synthetic tests only: both parameters recovered, standard errors match repeat scatter, four thicknesses identify the pair (not singular; at sd 0.004 on T and truth n 1.52, s 0.15 the standard errors are 0.027 and 0.0068 with correlation -0.93: n is weakly separated). `estimateIndex` and its tests stay (the non-absorbing special case) but the fit does not use it.
- **r_K.** `BACK_K` 0.022 (`opacity.ts`) is the single constant of `opacity.ts` and `transparent.ts`; its source is the plate's black base (close to the red and green of `DEFAULT_BLACK_BASE`, 0.0221 and 0.0223), added with the v2 model in c7ba793. `score.ts` keeps bK 0.02: it is the registered E2c convention ("continuity with the registered scores", `CONVENTION_PRIMARY`, used by `score.test.ts`, `report.ts`, `predictionConfig.ts`), so unifying it would change frozen scores and was NOT done. Open for the lead.
- **`opacity.ts` comment:** the white value 0.85 is a convention, not a measurement (`project/research/refit-2026-12/README.md:10`).
- The DRAFT pre-registration is amended (joint fit in every cell, return-leg factor, the open list for Maia); still DRAFT.

## Stage 3C.1: the see-through test is one PLA plate, frozen (Dec 24 2026, lead decisions)

1. PLA only: SUNLU Transparent Clear, Clear Blue, Clear Orange. PETG is reported as not tested.
2. Pure parts and mixtures are on one print.
3. Tolerances: per family (pure, mixtures), colour over white and black median <= 5 and p90 <= 8 dE00, transmission median <= 5, background contrast median <= 5. Derivation: the calibrated opaque wall scale (release plan section 6); transmission and contrast are seen as colour differences, so they use the same median.
4. The release does not ask users to measure clear filaments: the estimate is what ships and what is judged.
5. The grey card only sizes the uncertainty of the white board.

Facts: the owner has the 4-spool SUNLU bundle (Clear, Red, Orange, Blue) by her spool list and `filament-provenance.json`, and describes them as see-through like colored glass. Assumption: the OpenPrintTag "SUNLU PLA Transparent" entries (no TD) match her spools. Registration, rules and changes from the design: `project/research/s3c-prereg-2026-12-24.md`; plates A and B and job 2 are replaced, not deleted.

## Earlier decisions (before Dec 12)

See `project/handoff-2026-12-12.md`, `project/release-plan-v1.md` and `docs/standing-rules.md`.

> Note (Dec 18, added later; the text above is frozen): the 13 owner click files were uploaded by Maia on Dec 13 and are now in `data/dev-marking/clicks/setN/`. The statements above that they are missing are out of date. No photo was opened and no sim run.

## Card side, FRONT mark, exposure (Dec 24, implementer; step 2.1 follow-up, after `cloth1`)

- **The app names the back.** `cardSide.ts` compares each pair of cells that changes places on the back (mirrored columns; rows when the column count is odd) with the plan's predicted colours, as laid out and as mirrored (likelihood ratio with the estimate's error fitted by maximum likelihood, plus an exact sign-flip test, both at `GUARD_ALPHA`). "Back": no readings are taken (the user may overrule). Otherwise "cannot tell" is said (few pairs, similar colours, poor estimate). The frozen intake is untouched.
- **No silent flip.** The mesh is mirror symmetric and the Dec 13 slice has the same tools and sub-layer heights on both faces (`test-prints/card-2026-12-13/sliced.md`); seam placement and the printed appearance of the back are not checked, so a back photo is refused, not remapped.
- **FRONT mark** on newly made user and swatch cards (`cardFrontMark.ts`). The job-1 plate has none. To add one: `evalPlate.ts` passes `frontMark: true` to `buildCardsPrint`; the plate grows 5.6 mm to the front (the second card's mark lies in the 8 mm gap), so it needs a dated amendment before S10, new geometry in the final-plate check, `check_3mf.py`, a new slice against the time stop rule, and the print queue's row updated.

## Dec 24: a reading on one strip colour is not fitted (lead decision)

A card reading that rests on the black strips alone or the white strips alone gives no patch readings. "Fit anyway" does not apply to it; the user is asked for a new photo. Reason: release plan 3A (no calibration after a failed reference), and real photos of Dec 24 had exactly this fault (overexposed white). This also covers a set whose card has one strip colour only and no paper marked.

## Dec 24: mixed filament types, and one visible list of warnings (Maia)

Her words: "Wrong. We should mix with whatever the user provides, and give a generic warning about mixed filament types. Hiding warnings in the filaments dropdown causes them to be missed, shouldn't we show them more globally somewhere?"

- The one-material rule (Dec 5, plan 3A.2's fit filter included) is gone. The first card design (`CARD_DESIGN_SLOT_V1`) keeps its old filter: it only describes cards already printed. A set with one filament type gives the same tables, cards and files as before. A calibrated table of a mixed set made before today lacks the cross-type mixes until it is fitted or rebuilt.
- Warnings in the list: mixed filament types; only one filament left to mix; no white to mix with; see-through part that will print opaque. Kept where they are: white paper needed and no solid black (calibration's "check the set"), photo and storage problems, errors, export instructions (walls, orientation, far colours), calibration status (the setup chip says it). Removed from the setup panel: its set notes, the see-through hint included.
- Export (lead, Dec 24; a PETG spool written as PLA sliced at 220 C with "Success"): each spool that is not PLA is written with the values of Studio's "Generic <type>" preset for the printer (`assets/filament_types.json`, `tools/build_filament_types.py`, profiles bundle 02.09.00.89, Studio 2.9.2); a mixed filament takes its first component's type. PLA-only files are unchanged. No Generic ABS, ASA, PC or PA preset exists for the A1 mini and A2L: those keep PLA values and the export page says to choose the preset. Bed temperature with mixed types is Studio's own rule. Headless slice on the P3C: PLA 220 C / bed 55, PLA+PETG 220 and 255 C / bed 55, PETG 255 C / bed 70. Not checked in Studio's window.
- A calibrated table of a mixed set without cross-type mixes is baked again from the stored fits (no new photo). Not for a set on plate-v3 (v2) fits.

## Dec 24 2026: one white scale for matching and preview (tracker U.8, lead decision)

What was wrong: predictions have white at `WHITE_LEVEL` = 0.85 linear and model colours have white at 1, and the two were compared and shown directly. A white model printed in 100 % white filament was shown grey, as "Noticeable difference" (dE00 5.0 on the shipped estimate).

Choice: predictions are divided by the white level for matching and display only, one factor for every set and channel, from one function (`displayWhiteLevel`, `app/src/lib/whiteLevel.ts`). Tables, predictions, exports (`previewHex`), calibration and the registered benchmark metrics are unchanged. Stored by-eye corrections keep their format and are not migrated.

Rejected: black point compensation; a white per set or per channel (it would hide a cream or cloudy white filament); a new constant such as the predicted wall of the shipped white (about 0.80); changing `WHITE_LEVEL` in the model.

Consequences:

- Light greys now show a larger, truer difference (#E6E6E6: 1.0 before, 4.0 now): the old grey white stood in for them. They, sand and amber are limited by the smallest share (parked).
- The four optimiser-chosen recipes of the frozen evaluation print were picked by the old matcher. They stay valid tests of prediction.
- 0.85 is plausible, not measured. A change of 0.05 in the level moves estimated mixes by a median 0.8 dE00, close to noise. The reason to compute it from the model later is consistency (readings call white 0.85, the model reaches 0.80), not accuracy. No accuracy gain is claimed here.

Added after review, same day (owner: "We can't put hacky workarounds in there"):

- Model and Print now start on the same light, Colour-true (Model started on Studio). The picker still offers the others.
- The flat top of 100 % white is predicted much darker and bluer than the wall (linear 0.50 / 0.50 / 0.57 against 0.80 / 0.80 / 0.82; dE00 13 from white). It is shown as predicted: a model question for step 3B, not a display one.
- The out-of-reach mark measures the nearest allowed mix on the display scale and shows only when that is at or beyond the print tolerance.
- Benchmarks (after CI caught the browser parity): the production export uses the app's own matching, so its cube mixes can differ from those recorded in `data/benchmark/production/latest` (a past run, not rewritten). The scorecard's gamut and assignment errors and the eval-2b picks keep unscaled predictions, set explicitly; predictions and scores are unaffected.

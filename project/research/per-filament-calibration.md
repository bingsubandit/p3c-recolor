# One calibration store per filament (U.17): design

Research, 2026-12-26. No app code changed. Line numbers are those of branch `defaults` at 98ff7c51; the design assumes `defaults` (U.14) and `scene` (U.11) have landed. `scene` was already in main and does not touch calibrations.

## Conclusion

1. **Mixing calibrations can give wrong colours today.** It happens when a set combines fits that were made with different shared terms. One filament's own solid colour then moves by up to 6.9 dE00 in a run through the app's own code, and by up to 9.9 in the wider comparison. Fits made with the same shared terms combine correctly. Not fixed here.
2. The store becomes a **list of calibration records**, each holding its filaments, the shared terms they were fitted with and its readings. The record type already exists (`CalibrationRecord`, `app/src/lib/userState/schema.ts`); today it is only a copy written for the setup file. A set stores nothing about calibration.
3. A set's colour table is worked out from records and thrown away freely, with one exception: a table that came with an old or imported calibration cannot be reproduced by today's bake, so it is kept as part of that record.

## 1. What a calibration contains

A production calibration fits two things per filament and channel: extinction (`mut`) and albedo (`alb`). The albedo is solved so that the filament's solid wall matches its reading. Everything else is held fixed during the fit.

| Term                                                                                         | Belongs to                                        | Today, when a set's filaments come from different calibrations                                                    | Rule                                                                                          |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `mut`, `alb`, solid colour (`base`), `g` (v2)                                                | filament                                          | newest fit, active printer first (`matchSetFits`, `sets.ts:121`)                                                  | unchanged                                                                                     |
| Reflection at the back of the wall (`rback`) and at the surface (`ri`)                       | the light model; every fit is conditional on them | **one calibration's values are used for all** (`sharedSource`, `sets.ts:1809`: the set that supplies most fits)   | "One set of shared terms", below                                                              |
| Layer height, wall depth                                                                     | the print process                                 | same vote; always 0.2 and 1.2 mm so far                                                                           | stored with the fit and compared like the reflections; later they come from the print process |
| Scale of the readings: assumed value of the card's white and black (`scale` in the readings) | the card                                          | each fit keeps the scale it was read on; nothing compares them                                                    | stored with the record; see "Not checkable"                                                   |
| Optics of filaments the fit held fixed                                                       | the fit                                           | not recorded                                                                                                      | stored as `conditionedOn`; information only                                                   |
| Slope weight (`roofWeight`)                                                                  | the table                                         | comes from the table in use; no control in the app sets it any more                                               | stays with a kept table; a computed table uses 0                                              |
| Print corrections                                                                            | a recipe: its filaments and shares                | stored per set of filaments (`bucketOf`, `corrections.ts`), so another set with the same recipe does not see them | keyed by recipe and printer                                                                   |
| White level for display (0.85)                                                               | the app                                           | one constant (`whiteLevel.ts`)                                                                                    | unchanged, never stored                                                                       |
| v2 interior, black model, deposit                                                            | the v2 fit                                        | same vote; nothing in production writes v2                                                                        | v2 records are kept; v1 and v2 are never combined, as now                                     |

### Why the vote is unsound

The shared terms are not fitted: `calibrate.ts` never changes them. The optics are estimates _given_ those terms. Used under other terms, a filament no longer reproduces the reading it was solved to match, so the error appears even in its solid colour.

Two sets of terms exist in stored data:

- **Old:** `rback` 0.935, `ri` 0.6. From the owner's fit file of Dec 10, and from calibrations made in the app before commit c74196dc (Dec 15), which started from that fit.
- **Current:** both 0.571, derived for PLA (`genericShared`).

Old terms also spread. `cleanStartModel` (`calibration/inputs.ts`) keeps the shared terms of the model in use, so a new filament calibrated in a set that holds old fits is recorded with the old terms. Loading a calibration file that covers part of a set overwrites the shared terms kept for all of that set's fits (`importCalibration`, `sets.ts:2210`, then `recordFit`).

### Evidence

Model calculation only: 5 solids and 40 two- and three-filament mixes of the CMYKW set, vertical wall, 20,000 photons. The numbers are changes against the same filaments under their own terms, not errors against a print. "Old" is the owner's fit; "current" is a model fitted to that one under the current terms. Repeating with another random seed gives 0.31 for solids and 0.54 for mixes (max 2.0).

| Case                                                                   | Solids, median / max | Mixes, median / 90 % / max |
| ---------------------------------------------------------------------- | -------------------- | -------------------------- |
| Old fits under current terms (possible today)                          | 5.4 / 9.9            | 1.8 / 7.2 / 10.1           |
| Current fits under old terms (possible today)                          | 3.3 / 9.3            | 0.9 / 4.7 / 6.6            |
| Old to current, albedo solved again                                    | 3.7 / 10.5           | 1.1 / 5.7 / 9.8            |
| Old to current, all optics fitted again to the old model's own colours | 3.6 / 10.0           | 1.5 / 5.2 / 9.1            |
| **Current to old, albedo solved again**                                | **0.01 / 0.01**      | **0.7 / 1.1 / 1.5**        |

Through the app (`composeModel` on a set whose fits come from two calibrations):

- 2 old and 3 current fits: the current terms win the vote. The two old filaments' solids move by 5.4 and 6.9.
- 3 old and 2 current fits: the old terms win. The two current filaments' solids move by 0.5 and 2.5.

Conversion works in one direction only. With a less reflective back, some filaments cannot get as bright as they were measured even with an albedo of 1; fitting again does not help. Towards the more reflective back it works, within simulation noise for most mixes.

### The rule: one set of shared terms

This is conditioning on common nuisance values, with the solid colour held fixed, which is the constraint the fit itself uses.

1. If all fits in the set have the same shared terms, use them. This is every set calibrated in one go; nothing changes, bit for bit.
2. If not, the candidates are the terms those fits carry. A candidate is **usable** if every other fit in the set can be converted to it: `mut` kept, albedo solved again until the solid matches the solid its own calibration predicts. It fails when the albedo reaches its physical limit.
3. Use the usable candidate that most filaments already have, then the newest. That is today's vote, restricted to usable terms.
4. If none is usable, use the vote's winner and show the filaments that cannot be converted as estimates, to be calibrated again.
5. The conversion is computed when needed and cached. The record is never changed.

No constant is introduced: the limit is the albedo bracket and the tolerance is that of the existing inversion.

Fits are never averaged. The newest one wins; combining several calibrations of a filament properly means one joint fit of their stored readings, which is a separate decision after step 2.5.

### What existing data can and cannot check

| Question                                                                                             | Data                                                                                                                                                                                                                                            | State                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Do the solids survive conversion?                                                                    | none needed, model only                                                                                                                                                                                                                         | done above for one pair of terms and one set of filaments                                                                                                                                                                                                               |
| Do separately calibrated filaments combine as well as ones calibrated together, with the same terms? | Dec 13 card, two photo pairs (`calibrated/run-2026-12-16b`): swap filaments between the two fits, which must be fitted again from the stored readings because the run did not keep the optics. Used before, so it gives a spread, never a score | **run Dec 26** ([numbers](per-filament-calibration-swap.json)): median 1.6 dE00 (90 % 4.0, max 6.2) from a swapped model to either fit, over recipes holding filaments of both. The same refit puts the two fits a median 2.6 apart (4.0 in the Dec 16 run, older code) |
| Are the old or the current reflections closer to reality?                                            | walls over cores and the depth ladder were fitted on or are inconclusive (`project/evidence-index.md`)                                                                                                                                          | not decidable fairly; this design does not need it                                                                                                                                                                                                                      |
| Does a filament calibrated with one white work with another white?                                   | every card used the same white                                                                                                                                                                                                                  | **cannot be checked**                                                                                                                                                                                                                                                   |
| Does it transfer between printers, or between prints?                                                | no repeat prints and no second printer; job 1 adds 4 repeated recipes                                                                                                                                                                           | cannot be checked now                                                                                                                                                                                                                                                   |

On the scale: for the owner's fit and the current start, the assumed white is identical and the assumed black differs by 2.4 dE00. A wrong published colour of a white filament would shift every fit read against it. That is a limit to state, not something the store can repair.

## 2. The store

New key `p3c-recolor.calibrations.v1`: `{ version: 1, records: CalibrationRecord[], retired: Retired[] }`. Readings stay in IndexedDB as now. The setup file keeps its format and is assembled from this key.

**Record.** `CalibrationRecord` as it is, with these changes:

- `shared` is required for new records. A migrated record whose terms are not known exactly says so in `provenance`.
- `scale` and `process` are copied from the readings, because readings can be given up when storage is full.
- `method` is a free text naming the fit method. Nothing reads it to compute colours, so the store does not depend on which candidate wins step 2.5.
- `legacyTable` becomes `table`: the table that came with an old or imported calibration.
- `setId` is dropped after migration.

Records are never edited. A second calibration adds a record. Today it replaces the fit (`putOptics`), so the earlier one is lost although the Dec 21 decision says history is kept.

**Which fit counts.** For filament key and printer: the newest record that holds the filament and is not retired for it, on this printer first, then on any other. This is `matchKey` in `userState/match.ts`, with the retired list added.

**Filament key.** Brand, line, colour and material, as now (`userState/identity.ts`). Hex and TD stay attributes.

- The same filament in two slots: one calibration, used twice.
- Two spools of the same product: the same filament. Someone who sees a difference gives one another name.
- Rename: today the calibration is silently lost. Instead, changing the name, brand or material of a calibrated filament asks once: **Same spool** or **Different spool**. "Same spool" adds the old key to the filament's `aliases`, which the lookup reads. Records are not rewritten.
- Unbranded names: after U.14 every new user has "Cyan" without a brand. A calibration of it then counts for every unbranded "Cyan" on that browser, and for another person's after loading their file. The rename question covers the first case. For the second, loading a file whose record would replace the fit in use of an unbranded filament is listed as a conflict, as differing sets already are.

**Printer key.** `printerKey` as now: catalogue model, else the uploaded template's own id. A missing printer means P3C.

**Forget and undo.** Forget adds `{ record, key, at }` to `retired`; undo removes it. It applies to one filament, so the others in the same record keep their calibration. Nothing is deleted except by Clear.

**Quarantine.** It held fits whose _set_ was unknown. That no longer matters, because their filament is known. They become retired records, listed under the filament with **Use**. They are not switched on automatically: the Dec 21 decision keeps them out until the user says so. A calibration that does not name its filaments stays `held`.

**Table cache.** Key: hash of the composed optics in slot order, the shared terms, the mix limit, the photon plan and the bake version. Stored in IndexedDB. When storage is full the least recently used goes first. Two sets with the same filaments in the same order share one. Deleting the whole cache loses nothing but time.

**Kept tables.** A record's `table` is used while every filament of the set, in the table's order, takes its fit from that record. This is what keeps old colours identical: the owner's table was baked by an earlier method and baking it again would change it. The pre-baked tables that ship with the app work the same way; the old built-in set keeps its fixed one, as `defaults` has it (`isOldSet`).

## 3. Migration

A pure function from the stored texts to the new key, built on `migrateLegacy`, which already reads every old shape. The old keys are only read; they are removed one release later.

1. Every table slot, set library, quarantine and history entry becomes a record, grouped by fit time, printer and source, as `libraryRecords` does now.
2. Shared terms of each record, in this order: the readings' start model; the stored table with the same optics; the library's terms with the same fit time; else the terms its set uses today, marked as assumed. The last case reproduces today's colours.
3. Old Reset entries and quarantined fits become retired records.
4. **A set whose table in use is older than a newer fit made in another set keeps that table.** Its colours do not change until the user presses **Update colours**. This is the only state that stays attached to a set, it is written only by the migration, and it ends with that press.
5. Corrections become one per recipe and printer. If two sets hold different corrections for one recipe, the active set's counts and the others are kept as held. `migrateLegacy` keeps only the last one today.
6. The new key is written, read back and compared before it is used. If that fails, the app keeps the old keys for the session and tries again at the next start.

Two losses in today's file loading go away with records: an older fit in a file is skipped when a newer one exists, and a second held fit of a filament is dropped (`recordIntoLibrary`, `userState/file.ts`).

**Tests**

- _Same colours:_ before any code changes, record the composed model and the table in use for each stored fixture (one set; two sets sharing a filament; partial calibration; owner file; old slot only; v2; swapped order; IndexedDB-only slot). After migration both must be byte-identical. The only listed exception is a set that mixes shared terms, once step 6 is in.
- _Nothing lost:_ every optics triple in any old key is in exactly one record; every reading block is attached or listed as superseded.
- _Repeatable:_ migrating twice gives the same bytes; so does save, clear, load.
- _Damaged input:_ a corrupt part is skipped with its reason and the old keys are untouched.
- _Two tabs:_ an old tab that still writes the old library during the change is picked up at the next start.

## 4. What the user sees

| Now                                                                               | After                                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Calibrated / 3 of 5 calibrated / Calibrated separately                            | Calibrated / 3 of 5 calibrated                                |
| "Every spool is measured, but not together with the others."                      | gone                                                          |
| "Another set has a newer calibration of these filaments; this set keeps its own." | gone, except **Update colours** once after migration          |
| "Cyan was calibrated on another printer."                                         | on the spool: "Calibrated on a P3C"                           |
| Manage > Forget calibration… (all spools of the set)                              | spool menu > **Forget calibration**, with Undo in the message |
| "Also used in Set B."                                                             | "Cyan goes back to an estimate in every set."                 |
| Manage > Save this calibration only                                               | spool menu > **Save calibration**                             |
| "2 older calibrations: use for CMYKW?"                                            | spool menu > **Earlier calibrations**: date, printer, **Use** |

- Save calibration writes the setup format with the one filament and its records. A record made together with others is saved whole, because its readings need them. Loading it needs no new code.
- Old calibration files still load.
- "Calibration not in use" stays only for a table that could not be baked.

**Code that goes:** `calibration/perSet.ts` (268 lines), `ForgetDialog.tsx`, most of `calibration/library.ts` (per-set containers, quarantine, history, two-family entries), `recordIntoLibrary` and `restoreSlot` in `userState/file.ts`, the mirror in `userState/runtime.ts`, and in `sets.ts`: `sharedSource`, `setsSharingCalibration`, `newerFitElsewhere`, `measuredTogether`, `shownStatus`, `tableHoldsFits`, `adoptStoredCalibration`, `migrateLegacyCalibrations`, `resetActiveCalibration` and the quarantine functions. The old readers stay inside the migration.

## 5. Steps

Order matters; each step can be pushed alone. Size: S is one small change, M one implementer task, L one task with a second review.

1. **Baseline (S).** Commit the fixtures and recorded colours of section 3. Run the swap check on the two Dec 13 fits and report the spread. Done when the fixtures pass on unchanged code.
2. **Store (M).** New key, record list, retire and undo, lookup with aliases, tab sync. Not used by the app yet. Unit tests for newest wins, printer first, retire one of five, alias, duplicate slots.
3. **Migration (L).** Section 3 without switching over. Done when all migration tests pass and the composed models are byte-identical.
4. **Switch over (L).** `matchSetFits`, `composeInputs`, `recordFit`, `importCalibration`, setup file and Clear use the store. The vote for shared terms stays exactly as it is. Done when the recorded colours are unchanged and the existing calibration e2e tests pass unedited.
5. **Table cache and kept tables (M).** Replaces the table slots per set. Test: delete the cache, bake, compare bytes at one and four workers.
6. **One set of shared terms (M). Done Dec 26, before step 2** (`calibration/sharedTerms.ts`). A conversion is accepted within `BAKE_TARGET_DE00` (1.1) at the photons and seed the bake of that solid plans; against 200,000 photons the residual was up to 1.5, the inversion's own noise. A copy of a fit is recognised by its optics; a fit keeps its terms on its entry when its set's change. v2 keeps the vote. About 2.5 s per filament in a worker. Section 1's rule. This changes predictions for affected sets, so it needs the decision below and its own commit. Tests: equal terms give byte-identical models; for mixed terms every solid stays within the inversion's tolerance; a case with no usable terms shows estimates.
7. **Screens (M).** Section 4, spool menu, rename question. Component tests and one e2e: calibrate, forget one spool, undo, reload.
8. **Remove old code (S).** The deletions above. Old keys are removed one release later.
9. **Corrections per recipe (S).** Can move to a later release; nothing else depends on it.

### Must not change: config v1 and job 1

The scoring code never reads stored calibrations. No file in `app/src/lib/benchmark/` imports `sets.ts` or `library.ts` directly, but two paths reach them: `exportRun.ts` through `topRecipe.ts` (`sets.ts`), and the card code through `card.ts`, which takes `filamentId` from `library.ts`. `filamentId` must keep its exact output, because card plans contain it. The scoring also uses these files, which no step may edit: `calibration/inputs.ts`, `calibration/fit.ts`, `calibration/measure.ts`, `filaments.ts` (`modelFromSet`, `buildSetTable`), `lightmodel/*`, `genericOptics.ts`, `whiteLevel.ts`, `predictionConfig.ts`. Consequences:

- Step 6 converts in a new file that calls `invertFilamentEngine`; it does not change `modelFromSet`.
- The spreading of old terms through `cleanStartModel` is stopped by the caller (`runCalibration.ts`), which would pass a model with the current terms when every filament is being fitted. It is a prediction change of its own and is not in the steps.
- `sims/s6Lib.ts`, `partial_export.sim.ts` and `s5_band.sim.ts` use `sets.ts`; only `saveSet` and the estimate functions, which stay.
- Check at each push: the config hash test and the job 1 freeze tests, unedited.

## 6. Decisions needed

1. **Owner:** may sets that mix old and new calibrations change colour, to correct them (step 6)? Recommended: yes.
2. **Owner:** after the update, keep a set's present colours until "Update colours" is pressed? Recommended: yes. The alternative is that the newest calibration applies at once.
3. **Owner:** drop "Calibrated separately"? Recommended: yes if the swap check in step 1 shows no more spread than between two calibrations of the same card (median 4.0 dE00 between the two fits).
4. **Lead:** stop new full calibrations from inheriting old shared terms. Recommended: yes, as its own step.

**Decided by the lead, Dec 26.** 1: yes. 2: the newest calibration applies at once, with one short message and no "Update colours" button, so section 3 rule 4 and the kept-table state of section 4 are not built. 3: yes, the swap check passed. 4: yes, done.

## 7. Alternatives rejected

- **One entry per filament with its optics only.** Loses which shared terms and neighbours a fit depends on, which is the cause of the fault above.
- **Always use the current terms.** Old fits cannot be converted to them (solids off by up to 10.5).
- **Different shared terms per recipe.** Colours would jump between a mix and the same mix with a trace of another filament.
- **Treat every old fit as an estimate.** Discards a calibration that can be used.
- **Bake every migrated set again.** Changes the colours of old and imported calibrations.
- **A random id per spool.** The same filament on two devices or in two files would never match.

## 8. Not checked

- The browser: nothing was run in the app's interface. Whether any real browser holds a set that mixes old and current terms is unknown.
- Conversion for filaments other than CMYKW, for other shared terms, for slopes and flat tops.
- Whether either set of terms, or the conversion, is closer to a real print.
- The size of the new key for a user with many calibrations.

## 9. Steps 2 and 3 as built (Dec 26) and the switch-over

Code: `app/src/lib/calibration/records.ts` (pure store), `recordStore.ts` (storage, `migrateStored`), `recordsMigrate.ts` (pure migration), `recordFile.ts` (setup file). Nothing in the app calls them yet.

**Where it differs from the text above**

- Rule 4 of section 3 and "Update colours" are not built (section 6).
- A fit is one filament's optics. Copies of it (another set, a re-baked table) are one fit, dated by the oldest, so a copy is never "newer" than a calibration made in between. Today the copy's date counts.
- Kept tables are not on the records: a table calibrated with some filaments held fixed belongs to no single record. They are stored verbatim in IndexedDB and listed as `tables: {id, order}`; one applies when its filament order and optics are those the set composes.
- Not stored: `scale`, `process`, `method`, `conditionedOn` (nothing computes a colour from them; scale and process stay in the readings, which the store does not remove).
- Corrections, printed cards and swatches keep their own keys, untouched. No table cache yet (step 5).
- Fits that only a partial or plate-v3 table holds are kept retired; the app does not use them today.

### Switch-over (steps 4, 5, 7, 8)

| Order | Change                                                                                                                                                                                                                                                                       | Files                                                             |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1     | At start: `migrateStored()` before `restoreSetup`; `followStore` beside `followOtherTabs`. Not saved: compose from the returned store for the session, write nothing.                                                                                                        | `App.tsx`, `userState/runtime.ts`                                 |
| 2     | `matchSetFits` becomes `lookupFit` per filament; `composeInputs` takes terms from the record; `recordFit`/`recordFitV2` become `addFits`; the v2 vote counts records. `composeModel` then gives the recorded colours (tested: `recordStore.test.ts`).                        | `sets.ts`                                                         |
| 3     | A set's table: the kept table of its filaments and optics, else a bake, cached by optics, terms, mix limit, photon plan and bake version. Delete the cache, bake, compare bytes at 1 and 4 workers. One short message when a set's table is replaced by a newer calibration. | `sets.ts`, `calibration/store.ts`, `recordStore.ts`               |
| 4     | Setup file: `toFileCalibrations` / `mergeFileCalibrations` in place of `recordIntoLibrary` and `restoreSlot`; calibration file import becomes `addFits`; the inventory of Clear counts the store.                                                                            | `userState/file.ts`, `userState/clear.ts`, `userState/migrate.ts` |
| 5     | Spool menu (forget with undo, save, earlier calibrations), rename question (`addAlias`).                                                                                                                                                                                     | components                                                        |
| 6     | Delete (below). Old keys one release later.                                                                                                                                                                                                                                  |                                                                   |

Deletions, in lines as of this change: `calibration/perSet.ts` (269; kept while the migration calls it, then its placing rule moves into `recordsMigrate.ts`, about 90) and its test (277); `ForgetDialog.tsx` (51); of `library.ts` (450) all but `filamentId`, `fitKey`, `lookupOptics` and the types the migration reads, about 250; in `sets.ts` about 330 (the matching, adopting, reset, quarantine and status functions of section 4); in `userState/file.ts` about 175 (`recordIntoLibrary`, `restoreSlot`, `sharedV1Of`, `sharedV2Of`). `userState/runtime.ts` keeps its hydrate path until the old keys go.

Risks

- A table baked during a calibration with filaments held fixed is not in the setup file (no record owns it). Loading that file elsewhere bakes again; that the bake equals the calibration's table is not verified.
- Today's setup files can list an estimated filament of a partial table as calibrated (`slotRecord` in `migrate.ts` takes every slot). `mergeFileCalibrations` cannot tell. Fix the export when it moves to the store.
- `configDigest`, tickets and `estimateKey` read the library today; a stale result must still be refused after step 2.
- An old tab that resets after the switch is not carried over (the store already has the fit). Clear must remove the old keys too, as it does.
- An exact tie of two fit times goes to the set that was active at migration, not to whichever set is open.

### Known fault, for row 5

A partly calibrated set that holds one filament in two slots bakes its table again (also on main). A calibration fits each slot on its own and the store keeps one fit per filament, so the other slot's optics in the table never match the composed ones.

Owner decisions Dec 21: per-filament matching; one user-state file; no cloud sync; export/import only, no reminders. Lead decisions: see project/decisions.md Dec 21.

# Unified user state ("My setup"): audit and implementation plan

Researcher report, Dec 21 2026. Read-only audit of origin/main at 6f2dce5 (re-fetched at the end: nothing new had
landed). Design approved by Maia on Dec 21 (decisions 1 to 4). No code, no colour values.

## 1. Conclusion

The site already has most of the pieces (per-filament optics in the library, a `free` list in the fit, a
subset-capable card planner, identity strings), but it keeps three competing notions of "which calibration
applies": per-set fits in the filament library, the per-set stored table slot, and three different identity
functions that all include the hex. Decision 1 (per filament) is implementable without changing prediction maths,
because predictions _already_ use another set's fit of the same filament (`composeInputs`, ab89fac); what changes is
labelling, the identity key (no hex), where records live, and one matcher that every reader uses. Six stages, each
shippable alone. Stage 2 must ship with a prediction-identity test (composed model before == after on migrated
fixtures) so it is provably not a model change. Two items reverse earlier written rules and need the lead to record
Decision 1 as superseding them (section 6).

## 2. Audit

### 2.1 Persisted keys (all declared in `app/src/lib/state/storage.ts:6-24`, except one)

| Key                                                  | Owner, read/write                                                               | Notes                                                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `p3c-recolor.session`                                | `state/session.ts:249,252`                                                      | view prefs + current project (device-local, not user state)                                                                     |
| IndexedDB `p3c-recolor` / `blobs`                    | `state/session.ts`                                                              | model file bytes (project, not user state)                                                                                      |
| `p3c-recolor.setup.v1`                               | `sets.ts:158-166` persist, `sets.ts:343-373` restoreSetup                       | custom printers, custom sets, active ids; legacy `resetMasks` read and dropped (`sets.ts:347-371`)                              |
| `p3c-recolor.calibration.v1`                         | `calibration/store.ts:36`, save `:322-342`, load `:353-363`, restore `:366-374` | built-in set's table+model slot (also holds the automatic estimate, `meta.uncalibrated`/`estimateKey`)                          |
| `p3c-recolor.calibration.v1.set.<id>`                | same, `sets.ts:123-124` calKey                                                  | per custom set; IndexedDB `kv` when > `LOCALSTORAGE_LIMIT` (`store.ts:38`)                                                      |
| `p3c-recolor.filament-library.v1`                    | `calibration/library.ts:159-211`                                                | per-set fits `lib.sets[setId]` (`:108,121-127`), shared terms per set, `quarantine` (`:94-100,110`), legacy top-level `entries` |
| `p3c-recolor.printed-cards.v1`                       | `calibration/cardPlanStore.ts:49,67`                                            | exported card plans, max 12                                                                                                     |
| `p3c-recolor.corrections.v2` / `.v1` / `.quarantine` | `corrections.ts:30-32,368-370`                                                  | by-eye corrections, bucket = material identities incl. hex (`corrections.ts:50-57`)                                             |
| `p3c.viewerLight`                                    | `viewerLightPrefs.ts:11,63`                                                     | NOT in `KEYS`, violates `docs/state.md:19`; device pref                                                                         |

`docs/state.md:9-17` lists neither `corrections.v2`/`quarantine` nor `p3c.viewerLight`. No `storage` event handler
exists anywhere (grep), so two tabs can overwrite each other's setup/library.

### 2.2 Calibration identity and matching (bugs and gaps)

- Three identity functions, all hex-bearing: `filamentId` (`library.ts:132-135`, brand|name|hex|TD), `setIdentity`
  (`sets.ts:958-969`, slot-ordered brand,name,hex,TD,material), corrections `materialId` (`corrections.ts:50-57`).
  `lookupOptics` also requires `sameColor` (hex+TD equal, `library.ts:156-157,238`). A published-hex correction
  therefore orphans fits, tables and corrections; `legacyBuiltinKeys`/`legacyBuiltinIdentity`
  (`library.ts:141-154`, `sets.ts:944-953`) patch exactly one past correction. This is what orphaned
  `project/calibrations/owner-p3c-2026-12-10.json` (its `meta.identity` names pre-correction hex/TD for K and W).
- `calibrationCompatibility` (`sets.ts:975-1001`) is all-or-nothing on the slot-ordered identity: a reorder, a
  head-count change or one swapped filament refuses the whole file.
- Likely bug (from reading, not run): a filament re-entered into the SAME custom set is not found. `recordFit`
  stamps `id` = old key (`sets.ts:1341-1344`), so the entry is stored under `id:<key>`; a re-picked filament has no
  `id`, `filamentId` gives `<key>` without the prefix, `setCalibrationOf` (`sets.ts:92-98`) misses it, and
  `otherSetFit` skips the own set (`perSet.ts:246`). Scenario 5 fails today.
- Two sources of truth for "calibrated": the library (`calibrationStatus`, `sets.ts:1144-1171`, read by
  FilamentList, CalibrationStatus, trust chip) and the stored slot (`Cal.currentCalibration()`, read by
  `PrinterSetup.tsx:46,98-111`, `App.tsx:315,344,2082-2087`). `FilamentList.tsx:144-148` says "This set is
  calibrated" for the built-in set unconditionally (in-flight fix).
- `restoreCalibration` applies any stored slot without an identity check (`store.ts:366-374`; in-flight fix), and
  `adoptStoredCalibration` (`sets.ts:1459-1493`) records a stored slot's optics as the set's fits without checking
  `meta.identity` either: the same silent-apply class, one level lower. The in-flight fix should cover it; verify.
- Printer of a calibration: library entries carry `printer` (`library.ts:35-36,52-53`), written by `recordFit`
  as `origin?.printer ?? printerKey(activePrinter())` (`sets.ts:1350`). The table meta written after a fit
  (`CalibrationDialog.tsx:369-378`) has no `printer`, and `toFile` exports that meta (`store.ts:110-120`), so an
  exported calibration made on printer A, imported on a device whose active printer is B, is recorded as made on B
  (`CalibrationDialog.tsx:433-437` passes `c.meta.printer` = undefined). Bug.
- Partial calibrations: per-filament via `recordFit(model, moved)` (`CalibrationDialog.tsx:362-366`), table gets
  `meta.partial` (`:372`). Import of a partial or v2 file applies the table but records no fits
  (`CalibrationDialog.tsx:432`), so status says "estimate" while the table is calibrated. Bug. The engine90 bake of
  partly estimated sets (2de2345, merged 85cd9f9) works on the composed model and is unaffected by this plan.
- Process is never recorded with a calibration (`CalibrationMeta`, `store.ts:48-70`); the model's geometry is the
  shared `layer`/`depth`, generic 0.2 mm / 3 x 0.4 mm (`genericOptics.ts:13-17,36-40`), not the export's process.

### 2.3 Import/export and UI entry points

- Calibration export/import: only on step 3 of the calibration wizard (`CalibrationDialog.tsx:1235-1245`, hidden
  input `:1261-1269`, `importCal` `:420-443`, `parseCalibration` `store.ts:123-164` also refuses on count mismatch
  `:148-151`). This is why the owner could not find it. `StorageNotice.tsx:16-18` points users there.
- Setup file: `PrinterSetup.tsx:81-92,151-178` "Save setup…/Load setup…"; `exportSetup` (`sets.ts:176-187`) has only
  custom printers and sets (no active ids, no fits, no calibrations); `importSetup` (`sets.ts:277-301`) replaces
  same-id records silently.
- Corrections: separate File-menu export/import (`App.tsx:1284-1296`, `corrections.ts:314`).
- Drop: only the landing drop zone, models only (`EmptyState.tsx:32-47`, `App.tsx:214,482-490`); no global drop.
- Landing: `EmptyState.tsx:65-100` (calibrate card + per-filament chips; in-flight change to one line).
- Editing the built-in set forks a new set each time (`sets.ts:408-426`, "My filaments (from CMYKW)"), so sets
  proliferate and there is no "saved loadouts" notion; fits stay per set id.
- Quarantine banner for held fits: `App.tsx:1211,1915-1940`; `attachQuarantinedFits` `sets.ts:1520-1539`.

### 2.4 Physics: what a calibration depends on

Production fits are v1 (`recordFitV2` has no production caller). Per filament the fit moves mu_t (1/mm, 3
channels) and re-inverts albedo from the solo cell (`lightmodel/calibrate.ts:32-60`, `free`); shared terms
(ri, rback, layer, depth) are not fitted (no `rback` in `calibrate.ts`; user fits start from
`cleanStartModel`, `calibration/inputs.ts:66-90`, which keeps fixed filaments and the composed shared terms).

- mu_t and albedo are intrinsic bulk properties per mm: independent of head order, head count, layer height and
  walls, which enter the predictor as geometry. Head order is the sub-layer order (printed last on top,
  `lightmodel/v2/ad.ts:574`, tops route `optimizer.ts:493`), so a reorder needs a table RE-BAKE (compute), never a
  print. Head count: nothing.
- Layer height / walls: the v1 predictor uses the fixed shared geometry for calibrated and estimated filaments
  alike, so a calibration is never less valid than the estimate it replaces. A calibration at the user's process
  absorbs model misspecification, so it is recommended, not required. No print evidence on transfer across
  processes exists (`project/research/wall-thickness-variants.md` is synthetic, geometry only).
- Printer model: optics are the same material; unmodelled printer effects (line width, extrusion temperature,
  sub-layer deposition) are absorbed by a same-printer fit. Keep the existing rule: applies, labelled
  "Calibrated on a P3C, not on this printer", recommended. v2 `deposit` and `interior` would be printer/process
  terms if v2 ever ships.
- Caveat for per-filament composition: a filament fitted with other filaments held fixed is conditional on their
  optics and on that fit's shared terms. All user v1 fits use the same derived shared terms, so composing them is
  consistent; the imported historical owner fit carries its own fitted shared terms. Today's code already mixes
  (`composeInputs`, `sets.ts:1195-1275`, own shared + another set's optics). Stage 2 keeps that rule unchanged and
  only reports a "shared-terms differ" diagnostic; changing it is a prediction change (honest-evaluation rule).

### 2.5 Reduced calibration card

`planCard(available)` (`calibration/card.ts:354-383`) already plans a card for a subset of slots, and the fit
already takes `free` with fixed neighbours keeping their calibrated optics (`CalibrationDialog.tsx:319-366`,
`inputs.ts:84-89`). Missing: (a) the dialog always prints the full card (`CalibrationDialog.tsx:126`); (b)
`planCard(available)` drops every cell without the subset, but the useful reduced card is "every cell that contains a
changed filament, mixed with any loadout filament, plus the K/W reference strips": a `focus` filter in
`canonicalDesign` (`cardCanon.ts:167`) rather than a slot filter; (c) a distinct design id so `resolveCardPlan` and
`cardPlanStore` read the photo against the reduced plan; (d) a design-time identifiability check with the existing
coverage rule (`cardCoverage.ts`) on the planned cells, refusing a reduced card that cannot determine the changed
filament and falling back to the full card; (e) the paper rule when K or W is absent
(`REQUIRE_PAPER_WHEN_LOW_CONTRAST`). Its accuracy is unknown until a fresh, pre-registered print.

## 3. Schema (stored under a new key `p3c-recolor.user-state.v1`, added to `KEYS`; file = same shape)

```
UserState { app:'p3c-recolor', kind:'user-state', version:1, savedAt, appBuild,
  filaments: Filament[], printers: Printer[], loadouts: Loadout[], calibrations: CalibrationRecord[],
  corrections?: CorrectionRecord[], printedCards?: PrintedCard[],
  active?: { printerId, loadoutId }, setupConfirmed?: true }
Filament { key, brand, line?, colour, material?, hex?, td?, transparency?, catalogueRef?, aliases: string[] }
  key = norm(brand)|norm(line)|norm(colour)|norm(material); norm = trim, lower case, collapse spaces.
  Catalogue entries: line+colour come from the OpenPrintTag name (no split: colour = full product name, line
  absent); the built-in five get catalogueRef/explicit keys. hex/TD are attributes, never identity.
  aliases = every legacy key seen (library `filamentId`, `id:` form, setIdentity tuples) for lookups.
Printer { id, modelId?, name, heads, slotRoles?, template?, info? }
Loadout { id, name, printerId, heads: (filamentKey | null)[], createdAt, lastUsedAt }
CalibrationRecord { id (hash of content), fittedAt, printerModel (absent = P3C), process?, family,
  shared (v1 SharedTerms | v2 SharedTermsV2), filaments: { key, optics, base?, g? }[],
  conditionedOn?: { key, calibrationId }[], source:'calibration'|'import'|'migrated', provenance?,
  cardPlanId?, summary?, roofWeight?, held?: true, legacyTable?: { order: filamentKey[], table } }
```

Tables stay a cache in the existing calibration slots, keyed by a digest of (composed optics ids, head order,
printer digest); fits are the only source of truth. Records are never deleted by a loadout change.

## 4. Matching rule (one function, `lib/userState/match.ts`, read by preview, trust chip, panel, landing, export)

For active printer P and loadout L, per colour head h with filament key k: candidates = non-held records that
contain k in the family `setFamily` picks today. Choose the newest made on P's model -> `calibrated`; else the
newest on any printer -> `elsewhere` ("Calibrated on a P3C, not on this printer"); else `estimate`. Shared terms:
the existing rule (`composeInputs`), with the record covering most heads standing in for "own set". Output per head:
{ state, recordId, fittedAt, printerModel, sharedDiffers }. Summary: "4 of 5 calibrated". The migration pins
nothing; when an older own-set fit and a newer other-set fit of the same filament both exist, the newer now wins:
the migration counts these and reports them (prediction-affecting, see owner decision 3).

## 5. Stages

1. Schema + migration, no UI change. Files: new `lib/userState/{schema,keys,migrate,store}.ts`, `state/storage.ts`
   (KEYS + `viewerLight`), `docs/state.md`. Build UserState from setup.v1, every calibration slot (localStorage and
   IndexedDB), library (per-set fits grouped by (set, fittedAt) into records with that set's shared terms;
   quarantine -> `held` records), corrections, printed cards. Legacy keys are read, never written or deleted.
   Legacy code stays authoritative; the new record is written once and compared. Tests: unit round trips with stored
   samples of every legacy shape (incl. a slot with the owner file's meta shape, a library v1, a quarantine, a
   stamped `id:` entry, an IndexedDB-only slot via `tests/helpers/fakeIdb.ts`); idempotence; corrupt input ->
   untouched legacy + empty state; storage failure path. Risk: grouping fits into records loses which shared terms an
   older fit had (only the newest per set is stored): record it as `provenance`, not guessed.
2. Per-filament matching as the single source of truth. Files: `match.ts`; `sets.ts` (`calibrationStatus`,
   `composeInputs`, `setFamily`, `calibrationCompatibility`, `recordFit` writes records), `filamentStatus.ts`,
   `trust.ts`, `App.tsx:315-358,2082-2087`, `PrinterSetup.tsx:46,98-111`, `corrections.ts` bucket -> filament keys
   (aliases keep old buckets readable). Fix the `id:` lookup bug, the missing `printer` in table meta, and
   recording fits for partial imports. Tests: prediction identity: for every migrated fixture without the
   newer-elsewhere conflict, composed model and baked table are byte-identical before and after; matcher unit tests
   (reorder, head count, swap one, hex correction keeps the match, printer change -> elsewhere); component test that
   chip, panel, landing and export read one value; e2e: reload keeps state, swap filament -> "4 of 5". Rewrite
   `sets.perset.test.ts:93-120` and the isolation part of `acceptance.clean.spec.ts` to the new invariant
   ("calibrating X changes exactly the loadouts that contain X") only after the lead records the decision.
   Risk: hidden readers of `Cal.currentCalibration()` as "calibrated"; grep and route all.
3. One file, export/import with merge. Files: `lib/userState/file.ts` (save, load, merge, summary),
   `PrinterSetup.tsx` buttons renamed "Save my setup…/Load my setup…", File menu items, global drop (`App.tsx`
   window dragover/drop: `.json` -> loader, models -> `openFiles`), `StorageNotice.tsx` text. Loader accepts:
   user-state v1, legacy `kind:'calibration'` v1/v2 (identity tuples -> filament keys by brand+name(+material),
   hex ignored; no identity -> held record with a per-slot "which filament was this?" mapping), legacy
   `kind:'setup'`, corrections files. Merge: filaments by key (attribute conflicts keep local, listed),
   printers/loadouts by content, calibrations by content id (all kept), active selection only adopted on an empty
   device; never overwrite; end with a summary listing added, already present, conflicts. Remove the wizard-only
   import buttons only after the File menu path is live (keep "Export calibration" until then). Tests: unit merge
   matrix incl. idempotent double load; legacy owner-file shape -> CMYKW loadout matches 5 of 5 (fixture built from
   the file's structure only); component test of the summary; e2e save on one context, load in a fresh context,
   state equal; drop-anywhere e2e. Risk: file size with templates and legacy tables; cap and say so.
4. Landing status line and first-time guide. Files: `EmptyState.tsx`, new `SetupGuide.tsx`, `App.tsx`. First visit
   (no user state, no legacy keys): printer -> loadout pre-filled ("Is this what you have?") -> calibrate (card time
   and filament from `printEstimate.ts`) or "Use estimates for now". Returning: one line "P3C · <loadout> ·
   calibrated <date> ✓ · Change" from the matcher. Builds on the in-flight one-line chips change. Tests: component
   for each state; e2e clean browser shows the guide, second visit does not.
5. Change flow and reduced card. Files: `FilamentList.tsx`/`PrinterCard.tsx` live per-head status from the matcher
   on the draft; two equal buttons "Calibrate the new filament" / "Print with an estimate for now";
   `cardCanon.ts` focus filter, new design id, `card.ts`, `CalibrationDialog.tsx` (subset print, `free` = changed
   heads), coverage check at design time with full-card fallback. Explanatory text per change type from section
   2.4. Tests: unit focus design (every cell contains a changed filament; references present), coverage refusal
   case, plan id round trip via `cardPlanStore`; e2e swap one filament -> reduced card offered -> fit marks only it.
   Evaluation: the reduced card's accuracy is claimed only from a fresh print with predictions pre-registered before
   photos (`docs/goals.md`); until then the UI says nothing about its accuracy. Risk: print budget.
6. Saved loadouts and swap-back. Files: `FilamentList.tsx` "Sets…" menu -> loadouts list with matcher status,
   `sets.ts` editing the built-in no longer forks a new set each time; a draft equal to a saved loadout
   (same printer, same keys in order) selects it instead of creating a duplicate. Tests: unit dedupe; e2e A -> B ->
   A restores "5 of 5" with no recalibration and identical table digest.

## 6. Decisions still the owner's (or the lead's to record)

1. Decision 1 reverses `release-plan-v2.md` 0B/0C "No set can borrow another set's observations" and the tests
   asserting set isolation; record that it supersedes them before stage 2 edits those tests.
2. Built-in filament identities: confirm brand/line/colour/material of the five (handoff: Snapmaker C/M/Y PLA,
   Overture PLA Black, Bambu PLA Basic Jade White) so picking the catalogue entry matches the built-in fit.
3. Newest calibration of a filament wins everywhere, or a loadout may keep an older one. Recommended: newest, history
   kept, with a per-filament "use the earlier calibration" only if asked.
4. "Reset calibration" semantics when records are shared: delete the records (affects every loadout with those
   filaments, named in the confirmation) or hide them for this loadout only.
5. Legacy fits without material: match any material of the same brand+name (recommended, then stamped) or require
   confirmation.
6. Spend a print on validating the reduced card (stage 5) within the 10-job ceiling.
7. Held (quarantined) fits stay out of matching until attached (recommended, matches plan v2 provenance rule).

## 7. Not checked

No tests or builds were run (no dependencies installed in the clone). The `id:` lookup bug is from reading only.
Multi-tab behaviour, card cost display, `trust.ts` and `setNotes.ts` internals, the v2 path in production, and
`tools`/sims were not traced. The in-flight changes had not landed at 6f2dce5; re-check their final shape before
stage 2 (especially the restore-mismatch notice and PrinterCard Advanced toggles).

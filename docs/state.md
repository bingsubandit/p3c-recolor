# App state and persistence

Everything the site remembers goes through `app/src/lib/state/`. Components never call `localStorage` or
`indexedDB` directly; `state/storage.ts` is the only module that does, and it never throws (missing,
blocked or full storage means "nothing stored").

## What is stored where

| Key / store                                                                                               | Owner                          | Scope   | Contents                                                             |
| --------------------------------------------------------------------------------------------------------- | ------------------------------ | ------- | -------------------------------------------------------------------- |
| `p3c-recolor.session` (localStorage)                                                                      | `state/session.ts`             | session | `{ v, prefs, project }` small JSON                                   |
| IndexedDB `blobs` / `project-files[-n]`                                                                   | `state/session.ts`             | project | files of each object's source; the first object's is `project-files` |
| `p3c-recolor.slope-columns.v1.<slot>` (IndexedDB `kv`)                                                    | `slopeStore.ts`                | global  | computed slope colours per set (a cache; 15 degrees is optional)     |
| `p3c-recolor.setup.v1`                                                                                    | `sets.ts`                      | global  | printer profiles, filament sets, active ids                          |
| `p3c-recolor.calibration.v1[.set.<id>]` (localStorage, IndexedDB `kv` when large or localStorage is full) | `calibration/store.ts`         | global  | calibrations                                                         |
| `p3c-recolor.calibrations.v1` (localStorage), `p3c-recolor.calibration-table.v1.<id>` (IndexedDB `kv`)    | `calibration/recordStore.ts`   | global  | the one calibration store (U.17); not used by the app yet            |
| `p3c-recolor.filament-library.v1`                                                                         | `calibration/library.ts`       | global  | per-filament optics                                                  |
| `p3c-recolor.calibration-readings.v1` (IndexedDB `kv`; not kept without it)                               | `calibration/readings.ts`      | global  | what each calibration was fitted to                                  |
| `p3c-recolor.persist-asked`                                                                               | `state/storage.ts`             | device  | the browser was asked once to keep the storage                       |
| `p3c-recolor.calibration-photo.v1.<fit time>\|<readings id>\|<photo>` (IndexedDB `kv`)                    | `calibration/photos.ts`        | global  | the card pixels of each calibration photo                            |
| `p3c-recolor.printed-cards.v1`                                                                            | `calibration/cardPlanStore.ts` | global  | exact plans of exported calibration cards                            |
| `p3c-recolor.printed-swatches.v1`                                                                         | `calibration/cardPlanStore.ts` | global  | plans of exported project swatches                                   |
| `p3c-recolor.corrections.v1`                                                                              | `corrections.ts`               | global  | by-eye colour corrections (legacy, held)                             |
| `p3c-recolor.corrections.v2`                                                                              | `corrections.ts`               | global  | corrections per set, by material identity                            |
| `p3c-recolor.corrections.quarantine`                                                                      | `corrections.ts`               | global  | corrections on hold until attached                                   |
| `p3c.viewerLight`                                                                                         | `viewerLightPrefs.ts`          | device  | viewer lighting preset and key directions                            |
| `p3c-recolor.user-state.v1`                                                                               | `userState/store.ts`           | global  | unified user state (mirror and file)                                 |
| `p3c-recolor.setup-file.v1`                                                                               | `userState/fileStatus.ts`      | global  | when and what was last saved to a file                               |
| `p3c-recolor.cleared-setup.v1`, `.a`, `.b`, `.c` (IndexedDB `kv`)                                         | `userState/clear.ts`           | global  | marker and copies of a cleared setup                                 |

All keys are listed in `KEYS` in `state/storage.ts`; add new ones there. The pre-existing keys and formats were
kept as they were, so saved calibrations, setups and corrections load unchanged (they have their own
version fields and upgrade paths).

A printer's slot count is derived, never chosen (`sets.ts fitPrinter`): a catalogue model has the heads it ships with, or one per filament of the active set if that is more; an uploaded project its own filament count or the set's, if more. The stored `physicalSlots` (`heads` in the user state) is still written, so older builds keep working, and is replaced on reading. Saved data of builds with a head-count setting (`bambu-p3c-heads`, `bambu-p3c-6head`, `bambu-p3c-6head-colour`, `slotRoles`, `fixedSlots`) loads as the P3C; the count and roles are ignored, and no key or calibration depends on them (`lib/printers.retired.test.ts`).

## Two tabs

Printers and filament sets are shared by every open tab; the active printer and set are each tab's own (the stored
choice, used by the next start, is the last one made). A change is applied item by item to the newest stored lists
(`setupMerge.ts`), so it does not overwrite what another tab added, edited or deleted; on the same item the last
change wins. Corrections are read again before each change. On the browser's `storage` event a tab takes the other's
change in (`userState/runtime.ts followOtherTabs`) and applies it to every state of its undo history
(`history.rebase`), so undo restores only what its own step changed. The calibration table of the active set is read
again when another tab stored a calibration or removed it, not when it stored an estimate. The readings are written
under a Web Lock where there is one.

Not covered: the session (open model, view prefs) and the viewer light are each the last writer's; a table kept only in
IndexedDB sends no event; two writes in the same instant are best effort.

## Unified user state

`app/src/lib/userState/` holds the schema of `p3c-recolor.user-state.v1` (filaments by brand, line, colour and material, with hex and TD as attributes and legacy keys as aliases; printers; loadouts; calibration records; corrections; printed card plans; active selection), the validator `parseUserState`, and `migrateLegacy`, a pure function that builds it from the stored text of every key above and of the IndexedDB `kv` calibration slots. A part that cannot be read or mapped is skipped with its reason (`report.skipped`); a calibration that does not say which filaments it was made for, a quarantined fit, a fit that a Reset took out of matching (`library.history`) and the old shared library entries become `held` records. Plan: `project/research/user-state-plan-2026-12-21.md`.

Stage 2 (Dec 21):

- **Matching is per filament** (`userState/match.ts`, used by `sets.ts matchSetFits`). A fit belongs to the filament key, not to the set it was made in: per filament the newest fit on the active printer's model counts as calibrated, else the newest on any printer ("Calibrated on a P3C, not on this printer"), else the filament is an estimate. The set's own fits win ties. The shared terms are those of the set that supplies most of the matched fits. The library (`calibration/library.ts`) stores a fit under `fitKey` (no hex); older keys (brand|name|hex|TD, `id:`, the shipped filaments' earlier keys) and entries of the same brand and name are still found. Rename, swap out and back, hex correction and set deletion never lose a fit. Reset removes the fits of the active set's filaments from every set (they go to `library.history`, never deleted) and drops the stored tables of the other sets that held them; the message names those sets.
- **The stored table is a cache**; a calibration slot is applied only when its recorded identity equals the set's filaments in order (hex and TD are ignored; `sets.ts identityKeys`). Imported calibration files are matched filament by filament (`importCalibration`): fits are recorded for the shared filaments with the file's date and printer (absent = P3C), also for a partial file when it lists `meta.calibratedKeys`, and for a plate-v3 file; the file's table is applied only when the filaments and their order are the set's, otherwise the set's table is baked again from the fits.
- **The app writes the record**: `userState/runtime.ts` rewrites `p3c-recolor.user-state.v1` (without the baked tables) after the setup, a calibration or a correction changed, and restores the setup from it when the browser has none of the older keys. The legacy keys are still the working store the rest of the app reads.
- **One file for the whole site** (`userState/file.ts`, UI in `components/MySetup.tsx`): File > Save my setup / Load my setup, also in the printer panel. The file is the same record plus the baked tables and a small copy of the card pictures. Loading never writes before asking: an item that exists here with other content is a conflict, listed in a question (keep this device, or use the file's); everything else is added. Older setup files and calibration files load through the same entry.

- **Pictures** (`calibration/photos.ts`): the card and 6 mm around it from each photo, at the size the photo was read at (8-bit values exactly; RAW in steps of one noise sigma). Built from pixels alone. The numbers of each photo's reading are in the readings block (`shots`, with the card `plan`). A full store gives them up after the cache (replaced calibrations first) and never for a reading or calibration; Clear keeps them until its backup is replaced. Recalculation reads them.
- **Pictures in the setup file** (`calibration/pictureFile.ts`, `smallPicture.ts`): `pictures`, for the calibrations in use, averaged in linear light to 6 px per mm (not resized below that), packed like a RAW picture, with the share of clipped pixels, base64. A later re-reading of a small copy takes window and strip acceptance from the stored verdicts, and its standard errors need the correlation of resized pixels (`smallPicture.ts`). Loading stores a copy only where nothing is stored for that photo, so it never replaces a full-size picture; saving again passes it through. A damaged or oversized entry, or a full store, leaves that picture out and nothing else. Older builds ignore the field.
- **Recalculation** (`calibration/recalculate.ts`, **off** until switched on by `AUTO_RECALCULATE`; `?recalc` turns it on for one page): a calibration of the active set whose `read`, `combine`, `fit` or `model` stamp is older than `stages.ts` is redone from its full-size pictures (`reread.ts`, in a worker: the stored verdicts decide which windows are read) or, without them (none, damaged, or the small copies of a setup file), from the numbers of its reading. A result is a fresh calibration of those readings (clean start) and replaces the old one (`replaces`, same date; the old one stays selectable under earlier calibrations) when it is finite and determines every filament the old one did. The old one stays, marked in `tried`, when the pictures read the same within their errors (`readingsDiffer`: guard G6 per cell and photo) under unchanged combining, fit and light model, when the result is stored already (also one taken back with Undo), or when there is none. An error or a closed tab is tried again, at most 3 starts per stage versions (`attempts`; an assumption); with no room nothing is calculated, and the background writes never give up pictures or readings (`keepingStored`). The new readings block names the block whose pictures it reads (`picturesOf`). Undo does not bring back a filament forgotten since. Swatch corrections are read again the same way. A calibration without readings, or a plate-v3 one, is left alone. The finer bake of the palette's recipes (`refine.ts`) is held meanwhile, and its message stays away under “Colours updated”.
- Starting a calibration asks the browser once to keep the site's storage (`navigator.storage.persist`).
- **Stage versions** (`calibration/stages.ts`): `read` and `combine` are stamped on the readings, `fit` and `model` on the calibration record and on the table (`meta`). A missing stamp is 1 and version 1 is not written. `stageLedger.json` holds each version's output on frozen inputs (`stages.test.ts`); it is only added to. A table of an older `model` stays in use while the fits it holds are of that model too, and is replaced once they are recalculated (not built yet, U.18 step 6). The cache of baked tables is keyed by `fit` and `model`, not by the build. The card finder (`cardDetectV2.ts`, job in `cardFinder.ts`, workers in `cardFinderClient.ts`) has its own `read` version, `FINDER_READ`, stamped on new readings; it is above `STAGES.read`, so it makes nothing due for recalculation, and the next change of the reading takes the version after it. `cardDetect.ts` stays for the registered evaluation's intake (pinned by sha256).
- **Readings** (`calibration/readings.ts`): each card calibration keeps the accepted readings it was fitted to, with the fit's start model and options, so `refitInputs` gives back the arguments of `fitAll`. A block joins the record of the same fit time, printer and optics (`record.readings`); the blocks of fits that were since replaced travel as `supersededReadings`. They are not part of a record's identity or of any conflict check, the mirrored user state leaves them out, and nothing reads them for a prediction. A malformed block is dropped and the record kept. They are stored in IndexedDB only, so they never take the localStorage room of the calibrations; when a write is refused, whole blocks are given up, superseded ones first, oldest first. New blocks that cannot be stored are held in memory for File > Save my setup, and the user is told.
- **A table that was not stored** (`sets.ts tableHoldsFits`): when the table in use is missing, or older than the set's own fits, the set does not show as calibrated. The table is baked from the fits again where that gives the same table (every filament fitted, v1 optics).
- **The status describes the table in use** (`sets.ts shownStatus`, used by the trust chip and the landing line): a fit another set made after the table does not count or set the date (the popover mentions it), and the starter set without a stored table (also after a Reset elsewhere dropped it) shows as an estimate. The set list still shows the stored fits of a set that is not active.
- **Landing** (`components/EmptyState.tsx`, `SetupGuide.tsx`, `lib/landingStatus.ts`): a browser with no `p3c-recolor.*` key besides the session (`userState/firstVisit.ts`) gets the first-time guide until it is answered or a setup exists; the user state is written a moment after the first start, so the next visit shows the status line. The line is built from the same per-filament status and trust state as the trust chip. Neither makes an undo step.

## Session schema

`prefs` (global, survive "Clear model"): `panelWidth`, `mode` (painted / predicted), `transparency`
(`null` = automatic).

`project` (one loaded model, removed with it): `name`, `palette` (targets, recipes, locks, merges, threshold,
cap, optional `transparency` per extruder, v2), `params`, `tex` (textured conversion settings), `hidden` (group ids hidden in the viewer), `active`
(sticky-highlighted row). The model itself is not in the JSON: its file bytes live in IndexedDB and are
parsed again on restore, so the JSON stays small and the loaders remain the single source of geometry.

## Versions

- v1: first schema.
- v2: `palette.transparency?: Record<extruder, Transparency>` (kind clear / tinted, tintHex, attenuationMm,
  thicknessMm, background, slot). Absent = opaque. Only 'part' groups (`LoadedModel.groupKinds`: every triangle in a
  closed, unpainted mesh part) may have it; `setTransparency` in `palette.ts` returns a typed `{ ok: false,
  reason }` for paint groups. Used by the preview, the optimiser and the export (`docs/transparency-model.md`, section Wiring); optional `slot` = the clear or tinted filament the user picked (1-based, dropped when not a positive integer). The v1 to v2
  migration is the identity (v1 sessions are all opaque); stored entries for unknown extruders or with a bad
  kind are dropped on read.

- v3: filaments of the stored setup (`p3c-recolor.setup.v1`, `sets.ts` `cleanSet`) may carry `material` and `transparency` (kind clear / tinted, attenuationMm), written by the filament picker. Both optional and without effect on predictions; older sets load unchanged. The session envelope is unchanged, so the v2 to v3 migration is the identity.

- v4: the project holds a list of objects, each with its colour map and the record its files are in.
- v5: an object may be a share of its file (`items`: the build items it is made of; `file`: the file's name, for the title while the model is read back). Shares of one file keep one record, which is read once. The v4 to v5 migration is the identity.

- Filament library (`p3c-recolor.filament-library.v1`, `calibration/library.ts`): entries and the kept `other` record may carry `printer` (catalogue model id of the printer the fit was made on, `printerKey` in `printers.ts`). Absent = P3C, because every calibration made before the field existed was made on the P3C. It is optional, so the library `version` stays 2 and no migration step runs: old files load unchanged and read as P3C (test in `lib/setMessages.test.ts`). `recordFit` and `recordFitV2` write the active printer; the trust chip and the dialog say "Calibrated on a P3C, not on this printer" only when a calibrated filament's printer differs from the active printer. Nothing in the UI marks a printer as verified.
- Filament `material` (v3 above) now has one effect (`lib/materials.ts`): export is not restricted by material, and recipes never mix filaments of different materials (`recipePlanFor`, and the calibration plates only print recipes the table holds).

## Rules

- The envelope is `{ v, ... }`. `SESSION_VERSION` is the current version; `SESSION_MIGRATIONS[n]` upgrades v`n`
  to v`n+1` (pure function). `migrate()` returns null for anything it cannot upgrade (not an object,
  future version, missing step, throwing step) and the session starts clean.
- Everything read back is untrusted: `parseSession` sanitises field by field (clamps the panel width, drops bad
  recipes, ids and colours). A bad field falls back to its default; an unusable project is dropped.
- Changing the shape: bump `SESSION_VERSION`, add `SESSION_MIGRATIONS[old]`, add a round trip test with a
  stored sample of the old shape in `state/state.test.ts`.
- Writes are debounced (`createAutosaver`, 400 ms, latest value wins, serialised) and flushed on
  `pagehide` / `visibilitychange`. Autosave is off until the startup restore has finished, so an empty
  initial state can never overwrite the stored one.
- Restore (App startup): restore the printer setup, apply prefs, read the files from IndexedDB, load them
  through the normal `openFiles` path and apply the stored project state on top (`restoreRef`). If the stored
  palette does not fit the reloaded model (different extruders) the model gets a fresh palette.
  A stored `project` draws the editor's frame from the first render (`state/opening.ts`); the start page
  appears only if no model comes of it.
- Clear model (`clearProject`): cancels pending autosaves, deletes the stored files and the `project` part of
  the session. Prefs, printer setup, calibration, library and corrections are global and stay.
- To persist something new: add a field to `ProjectState` or `Prefs`, give it a default in `cleanProject` /
  `cleanPrefs`, include it in `snapshot()` in `App.tsx`. No new storage calls.

## Tests

`state/state.test.ts` (migrations, round trip, corrupt data, autosave, IndexedDB with
`tests/helpers/fakeIdb.ts`) and `app/e2e/state.spec.ts` (reload restores, clear model survives reload).

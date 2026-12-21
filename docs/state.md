# App state and persistence

Everything the site remembers goes through `app/src/lib/state/`. Components never call `localStorage` or
`indexedDB` directly; `state/storage.ts` is the only module that does, and it never throws (missing,
blocked or full storage means "nothing stored").

## What is stored where

| Key / store                                                                       | Owner                          | Scope   | Contents                                     |
| --------------------------------------------------------------------------------- | ------------------------------ | ------- | -------------------------------------------- |
| `p3c-recolor.session` (localStorage)                                              | `state/session.ts`             | session | `{ v, prefs, project }` small JSON           |
| IndexedDB `blobs` / `project-files`                                               | `state/session.ts`             | project | bytes of the loaded model files              |
| `p3c-recolor.setup.v1`                                                            | `sets.ts`                      | global  | printer profiles, filament sets, active ids  |
| `p3c-recolor.calibration.v1[.set.<id>]` (localStorage, IndexedDB `kv` when large) | `calibration/store.ts`         | global  | calibrations                                 |
| `p3c-recolor.filament-library.v1`                                                 | `calibration/library.ts`       | global  | per-filament optics                          |
| `p3c-recolor.printed-cards.v1`                                                    | `calibration/cardPlanStore.ts` | global  | exact plans of exported calibration cards    |
| `p3c-recolor.corrections.v1`                                                      | `corrections.ts`               | global  | by-eye colour corrections (legacy, held)     |
| `p3c-recolor.corrections.v2`                                                      | `corrections.ts`               | global  | corrections per set, by material identity    |
| `p3c-recolor.corrections.quarantine`                                              | `corrections.ts`               | global  | corrections on hold until attached           |
| `p3c.viewerLight`                                                                 | `viewerLightPrefs.ts`          | device  | viewer lighting preset and key directions    |
| `p3c-recolor.user-state.v1`                                                       | `userState/store.ts`           | global  | unified user state (not read by the app yet) |

All keys are listed in `KEYS` in `state/storage.ts`; add new ones there. The pre-existing keys and formats were
kept as they were, so saved calibrations, setups and corrections load unchanged (they have their own
version fields and upgrade paths).

## Unified user state

`app/src/lib/userState/` holds the schema of `p3c-recolor.user-state.v1` (filaments by brand, line, colour and material, with hex and TD as attributes and legacy keys as aliases; printers; loadouts; calibration records; corrections; printed card plans; active selection), the validator `parseUserState`, and `migrateLegacy`, a pure function that builds it from the stored text of every key above and of the IndexedDB `kv` calibration slots. Stage 1 only reads: the legacy keys stay authoritative, nothing is written or deleted, and the app does not read the new state yet. A part that cannot be read or mapped is skipped with its reason (`report.skipped`); a calibration that does not say which filaments it was made for, a quarantined fit and the old shared library entries become `held` records. Plan: `project/research/user-state-plan-2026-12-21.md`.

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
- Clear model (`clearProject`): cancels pending autosaves, deletes the stored files and the `project` part of
  the session. Prefs, printer setup, calibration, library and corrections are global and stay.
- To persist something new: add a field to `ProjectState` or `Prefs`, give it a default in `cleanProject` /
  `cleanPrefs`, include it in `snapshot()` in `App.tsx`. No new storage calls.

## Tests

`state/state.test.ts` (migrations, round trip, corrupt data, autosave, IndexedDB with
`tests/helpers/fakeIdb.ts`) and `app/e2e/state.spec.ts` (reload restores, clear model survives reload).

# App state and persistence

Everything the site remembers goes through `app/src/lib/state/`. Components never call `localStorage` or
`indexedDB` directly; `state/storage.ts` is the only module that does, and it never throws (missing,
blocked or full storage means "nothing stored").

## What is stored where

| Key / store                                                                       | Owner                    | Scope   | Contents                                    |
| --------------------------------------------------------------------------------- | ------------------------ | ------- | ------------------------------------------- |
| `p3c-recolor.session` (localStorage)                                              | `state/session.ts`       | session | `{ v, prefs, project }` small JSON          |
| IndexedDB `blobs` / `project-files`                                               | `state/session.ts`       | project | bytes of the loaded model files             |
| `p3c-recolor.setup.v1`                                                            | `sets.ts`                | global  | printer profiles, filament sets, active ids |
| `p3c-recolor.calibration.v1[.set.<id>]` (localStorage, IndexedDB `kv` when large) | `calibration/store.ts`   | global  | calibrations                                |
| `p3c-recolor.filament-library.v1`                                                 | `calibration/library.ts` | global  | per-filament optics                         |
| `p3c-recolor.corrections.v1`                                                      | `corrections.ts`         | global  | by-eye colour corrections                   |

All keys are listed in `KEYS` in `state/storage.ts`; add new ones there. The pre-existing keys and formats were
kept as they were, so saved calibrations, setups and corrections load unchanged (they have their own
version fields and upgrade paths).

## Session schema

`prefs` (global, survive "Clear model"): `panelWidth`, `mode` (painted / predicted), `transparency`
(`null` = automatic).

`project` (one loaded model, removed with it): `name`, `palette` (targets, recipes, locks, merges, threshold,
cap), `params`, `tex` (textured conversion settings), `hidden` (group ids hidden in the viewer), `active`
(sticky-highlighted row). The model itself is not in the JSON: its file bytes live in IndexedDB and are
parsed again on restore, so the JSON stays small and the loaders remain the single source of geometry.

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

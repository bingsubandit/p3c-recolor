# Testing guideline

Rule (Maia, Dec 12): test each behaviour at the cheapest level that can catch it. Unit first, component if a unit test cannot see the bug, full-app browser test only if a component test cannot, and for overall flows. This keeps the dev loop fast. The list of what is still untested is `project/testing/coverage-gaps.md`.

## Levels (all run from `app/`)

- **Unit** (vitest, node): `src/lib/**/*.test.ts`, `tests/unit`. Pure functions and state logic: palette, optimizer, corrections, recipes, threemf/textured load and export, state migrate/autosave, filament sets. No DOM. Run: `npx vitest run`.
- **Component** (vitest + jsdom + testing-library + user-event + jest-dom, all installed): `tests/component/*.test.tsx`, `src/components/*.test.tsx`. Opt in with `// @vitest-environment jsdom`. One component, or `<App />`, with real state (real `lib/state`, fake IndexedDB from `tests/helpers/fakeIdb.ts`, stub model). Drive it with `userEvent` and assert what the user sees or what lands in state and in the exported 3MF. jsdom has no WebGL, layout or real file dialogs.
- **E2E** (Playwright, `e2e/*.spec.ts`, against `npm run build` + preview): whole user flows (load, recolour, export, reload), and only what needs a real browser: file drop and download, the WebGL canvas and picking, native `<input type=color>`/range behaviour, real layout (viewport, phone width), persistence across reload. Run: `npm run build && npx playwright test --trace off`.

## Picking the level

Ask: what is the cheapest level at which this test fails when the behaviour breaks?

- A recipe's colour or ΔE is wrong, a merge drops a row: unit (`palette`, `optimizer`).
- The export stack-overflows on a big mesh, loses a slot: unit on `threemf/export` with a generated mesh.
- The colour picker snaps back after one change, a recipe edit is not applied, Merge stays disabled, a filament swap does not re-solve: component, `<App />` with real state. A callback-only test of `PalettePanel` (the old `onTarget` test) cannot see state round-trips, so it is not enough on its own.
- The dropped file is read, the download has the right name and passes `check_3mf.py`, the viewer shows the model, state survives a reload: e2e.

Do not use e2e for what jsdom can drive. Do not mock the state layer in a component test: the snap-back bug lived exactly there.

## Rules

- **Regression tests.** Every bug fix ships a test that fails on the old code, at the cheapest level. Say in the commit which level and why not lower.
- **New controls.** Every new user-facing control or option ships with a test that drives it and asserts the visible or state effect (colour, count, exported file), not just that it is present. Add its row to `coverage-gaps.md` if it is not fully covered.
- **Realistic inputs.** Load, recolour and export paths get a generated large mesh (at least 1M triangles, built in the test from a grid or sphere; keep it under the budgets below). Tiny models hid the export stack overflow. No third-party models in the repo and no tests that pass only with local files: a test that needs absent data must not exist (the old "skip when absent" sample set is the only exception, kept for `reference/samples/`).
- **Browsers.** E2E runs on Chromium and WebKit (Safari is what iPhone users have). Only Chromium-specific launch flags go in the chromium project.
- **Never delete or weaken a test** to make a run pass. Fix the code, or fix the test and say why.
- Test prints and 3MFs: `tools/check_3mf.py` on every export (existing rule). Honest evaluation applies to model tests too (`docs/standing-rules.md`).

## Speed budgets

Measured Dec 12 on the 4-core dev box (LFS files for `app/public`, `src/assets`, `tests/fixtures` pulled):

| Tier                                                  | Measured                                                 | Budget                                       |
| ----------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------- |
| Unit, no lightmodel/calibration (50 files, 594 tests) | 79 s wall; median file 0.2 s; 6 files over 10 s          | 90 s total; 1 s per test                     |
| Component (19 files, 144 tests)                       | 28 s wall; `CalibrationDialog` 17.7 s (one test 13 s)    | 35 s total; 3 s per test                     |
| E2E (50 tests, Chromium, 2 workers)                   | 5.2 min, of which `rebake.spec` 4.4 min; rest about 50 s | fast tier 90 s with 4 workers, 20 s per test |
| MC (`lightmodel`, `calibration`, 20 test files)       | not measured here; runs in 4 CI shards                   | each shard under 10 min                      |

How derived: total = measured wall time plus about 15 percent headroom, rounded; per-test caps are about 5x the median of the tests in that tier, so a single test cannot hide a 10x regression. Today's outliers (`synthV3`, `sets`, `persistence`, `pinLayoutComparison`, `devTasks`, `setMessages`, `CalibrationDialog` big-set test, `rebake`) are over the caps and are listed in `coverage-gaps.md` batch 9 to be shrunk or moved.

Where slow tests go: anything over its cap, or needing Monte Carlo, runs on GitHub Actions: `sim.yml` for ablations and fits, `verify-nightly.yml` for physics verification, and a slow Playwright tier for long e2e (tag the title `@slow`, run with `--grep @slow` in its own CI job, skip with `--grep-invert @slow` in the fast tier). Slow tests still exist and still must pass; they just do not gate the dev loop.

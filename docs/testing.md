# Testing guideline

Rule: test each behaviour at the cheapest level that can catch it. Unit first, component if a unit test cannot see the bug, full-app browser test only if a component test cannot, and for overall flows. This keeps the dev loop fast. The list of what is still untested is `project/testing/coverage-gaps.md`.

## Levels (all run from `app/`)

- **Unit** (vitest, node): `src/lib/**/*.test.ts`, `tests/unit`. Pure functions and state logic: palette, optimizer, corrections, recipes, threemf/textured load and export, state migrate/autosave, filament sets. No DOM. Run: `npx vitest run`.
- **Component** (vitest + jsdom + testing-library + user-event + jest-dom, all installed): `tests/component/*.test.tsx`, `src/components/*.test.tsx`. Opt in with `// @vitest-environment jsdom`. One component, or `<App />`, with real state (real `lib/state`, fake IndexedDB from `tests/helpers/fakeIdb.ts`, stub model). Drive it with `userEvent` and assert what the user sees or what lands in state and in the exported 3MF. jsdom has no WebGL, layout or real file dialogs.
- **Slow** (vitest, node): `*.slow.test.ts(x)` files, config `app/vitest.slow.config.ts`, run with `npm run test:slow`. Not part of `npx vitest run`. Holds tests over the unit caps that must still pass: the 1.1M-triangle big-model cases (`bigModels.slow.test.ts`) and the full card-detector accuracy matrix (`cardDetect.slow.test.ts`). The fast tier keeps a small case of each (`bigModels.test.ts`: 250k-element and small exports; `cardDetect.test.ts`: one clean and one refusal case). CI runs it as its own `slow` jobs, in parallel with the others, on every push. Name a file `*.slow.test.ts` to move it there.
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
- **Realistic inputs.** Load, recolour and export paths get a generated large mesh (at least 1M triangles, built in the test from a grid or sphere; keep it under the budgets below). Tiny models hid the export stack overflow. No third-party models in the repo and no tests that pass only with local files: a test that needs absent data must not exist (the only exception is the "skip when absent" sample set for `reference/samples/`).
- **Browsers.** E2E runs on Chromium and WebKit (Safari is what iPhone users have). Only Chromium-specific launch flags go in the chromium project.
- **Never delete or weaken a test** to make a run pass. Fix the code, or fix the test and say why.
- Test prints and 3MFs: `tools/check_3mf.py` on every export (existing rule). Honest evaluation applies to model tests too (`docs/standing-rules.md`).

## Speed budgets

| Tier                             | Budget                                       |
| -------------------------------- | -------------------------------------------- |
| Unit, no lightmodel/calibration  | 90 s total; 1 s per test                     |
| Component                        | 35 s total; 3 s per test                     |
| E2E                              | fast tier 90 s with 4 workers, 20 s per test |
| MC (`lightmodel`, `calibration`) | each CI shard under 10 min                   |
| Slow (`*.slow.test.ts`)          | `slow` CI job under 10 min                   |

A per-test cap is about 5x the median of its tier, so a single test cannot hide a 10x regression. Tests over the caps are listed in `coverage-gaps.md`, to be shrunk or moved.

Where slow tests go: anything over its cap, or needing Monte Carlo, runs on GitHub Actions: `sim.yml` for ablations and fits, `verify-nightly.yml` for physics verification, and a slow Playwright tier for long e2e (tag the title `@slow`, run with `--grep @slow` in its own CI job, skip with `--grep-invert @slow` in the fast tier). Slow tests still exist and still must pass; they just do not gate the dev loop.

Timing is never a pass/fail assertion (a shared runner can be much slower than the dev box). Runtimes that matter are measured numbers: the `bench` job runs `npm run bench:card` (`src/lib/calibration/cardDetect.bench.ts`, `vitest.bench.config.ts`) and prints the median in the job log and summary. The per-test caps above are budgets checked by reading the reporter, not by `expect(ms)`.

## CI and deploy

`ci.yml` runs on every push, its jobs in parallel after `scope`: `quick` (`npm run check -- --without-vitest`: typecheck, docs and frozen-data checks, tools python tests, release status, prediction config, sudsy, build), `unit` (unit and component tests with coverage, sharded), `test` (after `unit`: merges the shard reports and checks the coverage thresholds on the whole suite, lists skipped tests, tsc, scorecard, build), `e2e` (Playwright, sharded per browser: Chromium, WebKit), `mc` (sharded), `slow` (split by test name, with the patterns in `ci.yml`), `wasm`, `bench`. `pages.yml` does not run tests: it triggers on `workflow_run` of CI completing on `main` with conclusion success (and from a manual `workflow_dispatch`), checks out that run's `head_sha`, builds and deploys. Locally, `cd app && npm run check` (`tools/check.sh`) is the gate of `quick` plus the fast vitest tier (on GitHub the `unit` shards run it; `tools/tests/test_ci_gate.py` holds that they run the same files), and `.githooks/pre-push` runs it before any push to `main` (enable with `git config core.hooksPath .githooks`; never `--no-verify`; non-main pushes skip it). A flaky test can therefore not block a deploy CI already passed, and nothing that failed CI deploys.

### Notes-only pushes

`scope` (`tools/ci_scope.py`) skips every job but `quick` (sudsy is its own workflow and always runs) when the commit's code already passed them all: a successful push run with the job `full tests passed` exists for this commit or the same tree, or for an ancestor from which only notes differ. The commit before the push is never trusted as such, and a run that skipped the tests does not count. Notes are `.md` files in `docs/`, `project/`, `.claude/` and a few READMEs at fixed places; `project/test-prints/`, any name with freeze, frozen, prereg, amendment or hashes, and every other file count as code. Re-running a workflow, a pull request, a changed `app/design-debt.json`, an API error or any doubt run everything. A test that starts to read another note must add it to `CODE_DIRS` or `CODE_NAME`.

## Flaky tests seen

- `tests/component/App.test.tsx`, "the Setup panel says the calibration state once, and there is no assumption note": heading "Palette" not found once in a local `npm run check` under high load; passed alone and on CI. If it fails again, look into it instead of retrying.

# Quick checks and Sudsy (lint and format)

## Inputs

- A clone set up as in [`setup.md`](setup.md), with `app/node_modules` installed.

## Commands

```bash
bash tools/check.sh                 # the quick gate (also: cd app && npm run check); about 15 min on a 4-core box
```

The quick gate runs, in order:

1. `tsc -b --noEmit`;
2. no import from `project/` under `app/src` (`tools/check_no_project_imports.sh`);
3. no sealed or Palette raw data tracked (`tools/check_no_sealed.sh`);
4. documentation links, handoff fields, machine paths (`tools/check_docs.py`);
5. saved data of released builds only added to (`tools/check_frozen.py`; needs the full history, so clone without `--depth`);
6. the Python tests in `tools/tests`;
7. the piece registry equals its generator;
8. `RELEASE_STATUS.md` is up to date;
9. the prediction config equals the code (`config:check`);
10. `sudsy check` (pinned 0.0.4) over the whole repository;
11. the build and the bundle check;
12. the fast vitest tier.

CI's `quick` job runs the same script with `--without-vitest` (steps 1 to 11); CI's `unit` shards run the tests of step 12. The pre-push hook runs all of it for a push to `main`, unless CI and sudsy already passed on GitHub for the pushed commit (`tools/prepush_ci.py`).

Single steps, from `app/`:

```bash
npm run typecheck                    # tsc -b --noEmit (stricter than plain tsc --noEmit)
npx vitest run src/lib/color.test.ts # one test file
npm run test:fast                    # the fast tier
npm run test:slow                    # slow tier (large meshes, card detector matrix); CI runs it in its own job
npm run test:mc                      # Monte Carlo tier: src/lib/lightmodel, src/lib/calibration; slow, CI runs it in shards
npm run build && npx playwright test --trace off   # end-to-end, Chromium and WebKit (needs Playwright browsers)
python3 -m unittest tools/tests/test_check_3mf.py  # Python tool tests
```

Lint and format (what the editor hooks do, without hooks):

```bash
npx --yes @sudsylint/sudsy@0.0.4 check ..    # from app/; exit 1 on an error or an unformatted file
npx --yes @sudsylint/sudsy@0.0.4 fix --unsafe  # apply every fix, then format (read the diff, then run the tests)
npx --yes @sudsylint/sudsy@0.0.4 rules <id>    # explain a rule
```

Never spend effort on whitespace, quotes or line length by hand: `sudsy fix` does it. Silence a finding only when it is wrong, with a `sudsy-disable-next-line <id>` comment. A check fails on an error or an unformatted file, not on warnings.

## Outputs

- `check OK in N s` and exit 0, or the failing step's output.

## Failure handling

- A failing test: fix the code, or fix the test and say why. Never delete, skip or weaken a test, a budget or a threshold to pass (`docs/testing.md`).
- A step passes locally and fails in CI: look at the CI job of the same name (`.github/workflows/ci.yml`; [`release-verification.md`](release-verification.md)).
- LFS pointer files in a fixture: see [`setup.md`](setup.md).
- The documentation check fails: its message names the file and line; fix the link, the missing handoff field, or the absolute path.

## Checks

- Exit status 0 and the line `check OK`. The gate does not cover e2e, slow, Monte Carlo or bench tiers; run them when your change touches what they test.

## Verified runs

Dec 15 2026, c962426 plus this change: `bash tools/check.sh` printed `check OK in 235 s` (1122 tests passed, 8 skipped; 114 test files); `npx sudsy check ..` printed 0 errors, 102 warnings; `python3 -m unittest tools/tests/test_check_3mf.py` ran 6 tests, OK; `npx playwright test --list` lists 129 tests in 15 files (the e2e suite itself was not run in this step).

Dec 31 2026, the 4-core dev box: the whole `tools/check.sh` took 923 s.

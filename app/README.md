# P3C recolor: the web app

Client-side tool that recolors multicolour 3MF and textured models with mixed filaments, calibrates by eye from a photo and exports a 3MF for Bambu Studio. Goals: [`../docs/goals.md`](../docs/goals.md). Stack: React, TypeScript, Vite (single-file build), Vitest, Playwright.

## Setup

Node 22 (20 or later works), Git LFS, Python 3. The repo has about 1 GB of LFS files and the free GitHub LFS bandwidth is 1 GiB per month for the whole project, so never run a plain `git lfs pull`.

```bash
git lfs install
GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/bingsubandit/p3c-recolor.git
cd p3c-recolor
git config core.hooksPath .githooks   # pre-push: uploads LFS objects, runs `npm run check` before a push to main unless CI already passed for that commit
git lfs pull --include="app/public,app/src/assets,app/tests/fixtures"   # about 1 MB: all the app, its tests and the build read
cd app && npm ci
```

Other binaries (photos, 3MFs) stay pointer files until you pull them with `--include`. A file that starts with `version https://git-lfs.github.com/spec/v1` was not pulled. Details: [`../docs/workflows/setup.md`](../docs/workflows/setup.md).

## Test tiers

Run from `app/`. Rule: test each behaviour at the cheapest level ([`../docs/testing.md`](../docs/testing.md)).

| Command              | What                                                                                 | CI job                                           |
| -------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `npm run check`      | quick gates: typecheck, docs, tools python tests, release status, sudsy, `test:fast` | `quick` (without `test:fast`, which `unit` runs) |
| `npm run test:fast`  | unit and component tests without `lightmodel` and `calibration`                      | `unit`                                           |
| `npm test`           | everything vitest runs by default (with coverage in CI: `test:coverage`)             | `unit`, `test`                                   |
| `npm run test:mc`    | Monte Carlo light model and calibration tests (slow)                                 | `mc` (4 shards)                                  |
| `npm run test:slow`  | `*.slow.test.ts` (big models, full card-detector matrix)                             | `slow` (3)                                       |
| `npm run test:e2e`   | Playwright against the built site (`npm run build` first); Chromium and WebKit in CI | `e2e` (2 each)                                   |
| `npm run bench:card` | card-detector benchmark                                                              | `bench`                                          |
| `npm run bench`      | benchmark against Bambu FilamentMixer, Prusa ColorMix, FullSpectrum (needs LFS data) | not in CI                                        |

Some tests skip on purpose when their data is absent: real photos and DNGs (LFS not pulled for `project/`), the third-party slug model (`reference/samples/`), `VERIFY_SLOW=1`, `GEN_GENERIC_TABLE=1`, Bambu Studio. CI prints the count and names of skipped tests after the vitest step. Long simulations run on GitHub Actions: [`sims/README.md`](sims/README.md).

## Production build and deploy

1. `npm run build`: `tsc -b`, `vite build` (one self-contained `dist/index.html` via vite-plugin-singlefile; the build id is the git sha or `BUILD_SHA`), `scripts/check_bundle.mjs` (fails if the v2 bake worker, 2D cell solver, anchor GP or adding-doubling are in the bundle again), then `scripts/write_manifest.ts` (`dist/manifest.json`).
2. `npm run preview` serves `dist/` for a look or for Playwright.
3. `dist/` also holds everything from `public/` (examples, icons). Do not put photos or owner data there.
4. Deploy: push to `main`. `ci.yml` runs; when it succeeds, `.github/workflows/pages.yml` builds that commit again and publishes `app/dist` to GitHub Pages. Nothing is deployed by hand. Verification of the live site: [`../docs/workflows/release-verification.md`](../docs/workflows/release-verification.md).

## URL flags

None of these is for normal use ([`src/lib/debug.ts`](src/lib/debug.ts)).

- `?debug`: shows controls hidden from the normal UI (model-limit workarounds, the plate v3 photo marker in the calibration dialog).
- `?dev`: opens the dev marking-task page (not linked from the normal UI).
- `?calphotons=N`: runs the calibration fit and rebake with N photons (at least 10) instead of the accuracy defaults; for the end-to-end test, the result is noisy.
- `?stub`: loads the built-in stub model instead of a file (component tests and manual UI work).

## Where things are

- Current status: [`../RELEASE_STATUS.md`](../RELEASE_STATUS.md).
- Decision ledger: [`../project/decisions.md`](../project/decisions.md).
- Testing guideline: [`../docs/testing.md`](../docs/testing.md).
- Generic (uncalibrated) optics: [`../docs/generic-optics.md`](../docs/generic-optics.md).
- Step-by-step workflows: [`../docs/workflows/`](../docs/workflows/README.md).
- Simulations and scripts: [`sims/README.md`](sims/README.md).
- Model contract: to be written in stage 1A (release plan).
- The historical owner fit (`recipes.json`, `model_cone.json`, `ownerFit.ts`) is test-only, under `tests/fixtures/historical/`; the app never imports it.

# Release verification: CI, Pages, and what is deployed

**Side effect:** every push to `main` that passes CI is deployed to the public site (https://bingsubandit.github.io/p3c-recolor/). Pushing is publishing. There is no staging site and no approval gate yet; plan v2 (stage 0, "Release control") requires one.

## Inputs

- `gh` logged in, `curl`, a clone at the commit you want to compare ([`setup.md`](setup.md)).

## How the pipeline works

- `.github/workflows/ci.yml` runs on every push. Jobs: `quick` (the quick gate, `tools/check.sh`), `unit` (unit and component tests, shards), `test` (merged coverage, typecheck, build), `e2e` (two shards each of Chromium and WebKit), `wasm`, `mc` (Monte Carlo shards), `slow` (shards), `bench` (card detector runtime and the accuracy benchmark, artifact `benchmark-results`). `sudsy.yml` runs `sudsy check` on every push.
- `.github/workflows/pages.yml` runs after CI, only when CI succeeded for a push to `main`: it builds `app/` and deploys it. It does not re-run tests. The `guard` job publishes a sha only if it is reachable from `main` and a strict descendant of the live manifest's `sourceSha` (equal is a redeploy, manual dispatch only); it does not need to be the head of `main`, so deploys are not starved while `main` moves. A manual dispatch also needs a successful CI run for that exact sha. Deploys queue (one concurrency group, nothing cancelled while running). A skipped deploy means CI did not succeed, or the guard logged a reason in the run's step summary.
- `verify-nightly.yml` runs the physics verify tests nightly, one job per test file. `nightly-status.yml` (on push to main and after each nightly) fails when the latest completed nightly on main is not a success, and prints its URL; it is separate from CI, so it does not block Pages. A release needs the latest nightly green.

## Commands

```bash
gh run list --workflow ci.yml --branch main --limit 3 --json databaseId,headSha,conclusion,status,createdAt
gh run list --workflow pages.yml --limit 3
gh run view <run_id> --log-failed                     # why CI is red
bash tools/watch_runs.sh <run_id>                     # wait for a run to finish
```

What is deployed (the status bar shows "Build <sha> · <date>" once a deploy of this change is live; compare content for older deploys; `BUILD_SHA` comes from the CI commit in `pages.yml`):

```bash
# 1. The commit of the last Pages deployment:
gh api 'repos/bingsubandit/p3c-recolor/deployments?environment=github-pages&per_page=1' --jq '.[0] | {sha, created_at}'
# 2. The served page against a local build of that commit (index.html holds the whole bundle inline):
git checkout <sha> && cd app && npm ci && npm run build
sha256sum dist/index.html
curl -s https://bingsubandit.github.io/p3c-recolor/ | sha256sum    # equal hashes: the served bundle is this build
```

## Outputs

- The CI conclusion for your commit, the deployed commit, and whether the served page equals a local build of it.

## Failure handling

- CI red on `main`: read the failing job, fix forward at once or revert ([`../../AGENTS.md`](../../AGENTS.md), "Git workflow"). Do not weaken a test. Earlier example: the card guards broke the calibrate e2e from b5ab358 to 9717d9d and were fixed by 0a67bd0.
- `gh api .../pages` is refused by the agent proxy ("Access to this GitHub API path is not permitted"); use the deployments API above. Missing access is not missing documentation: say so in the report.
- The hashes differ: the served page is another commit, a cached copy, or a build with another Node version. Check the deployment sha first. Report "unverified", never "verified", on a green build alone (plan v2, "Make the current release answerable in one page").
- LFS bandwidth errors in a workflow: see `docs/standing-rules.md`, "Git".

## Checks

- State three things separately: HEAD of `main`, the last commit CI passed, and the commit last deployed. They are often different commits.
- `pages.yml` checks itself: a smoke check of the built artifact blocks the deploy (`npm run test:smoke`), and the job `verify-live` compares the served site with the built candidate (artifact `live-verification`). Report the live site "unverified" when `verify-live` is not green for the deployed commit; [`../../release/README.md`](../../release/README.md) records the last verified build.

## Verified runs

Dec 15 2026: `gh run list --workflow ci.yml --branch main` showed run 49557309000 for c962426 (success, 14 min 49 s; run 49548361540 for 6555219 failed earlier that day). `gh run list --workflow pages.yml` showed the deploy 49560356266 (success). The deployments API returned sha c9624264c9 created 14:15:08Z. `npm run build` at c962426 produced `dist/index.html` with sha256 `ff60f0a2...00d1`, and `curl -s https://bingsubandit.github.io/p3c-recolor/ | sha256sum` gave the same hash. `gh api .../pages` returned HTTP 403 from the proxy.

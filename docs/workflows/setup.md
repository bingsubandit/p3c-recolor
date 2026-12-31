# Setup: a working clone

## Inputs

- Git, Git LFS (3.x), Node 20 or later (CI uses 22), Python 3 (standard library only for the tools used here), network access to GitHub.
- About 1 GB of disk for a full clone. Git LFS bandwidth on the free GitHub plan is 1 GiB per month for the whole project, so pull only what you need.

## Commands

```bash
git lfs install
GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/bingsubandit/p3c-recolor.git
cd p3c-recolor
git lfs pull --include="app/public,app/src/assets,app/tests/fixtures"
git config core.hooksPath .githooks
cd app && npm ci
```

- The `git lfs pull` line fetches the only LFS files the app, its tests and the build read (about 1 MB). Other binaries (photos, 3MFs, images) stay as small pointer files until you ask for them, for example `git lfs pull --include="project/test-prints/card-2026-12-13/p3c_calibration_card.3mf"`.
- Clone without `--depth`: the full gate compares with the history (`tools/check_frozen.py`).
- `git config core.hooksPath .githooks` turns on the pre-push hook, which uploads LFS objects and runs `npm run check` before any push to `main`, unless GitHub CI already passed for that commit (conditions in `tools/prepush_ci.py`). It replaces `git lfs install --local`; the warning "Hook already exists" can be ignored.
- An editor integration is optional. Hooks in `.claude/settings.json` and the Sudsy MCP server in `.mcp.json` only call the same commands that [`quick-checks.md`](quick-checks.md) lists.

## Outputs

- A clone on `main` with `app/node_modules` installed; `git config core.hooksPath` prints `.githooks`.

## Failure handling

- A file starts with `version https://git-lfs.github.com/spec/v1`: it is an LFS pointer, the file was not pulled. Pull it with `--include` (above). If LFS reports a bandwidth error, stop and report; do not retry in a loop.
- `npm ci` fails on the Node version: use Node 20 or later.
- Work in a fresh clone of the remote. Do not reuse an old working copy; history was rewritten once (Dec 4 2026, map in `project/commit-map-pre-lfs.txt`).

## Checks

- `git config core.hooksPath` prints `.githooks`.
- `cd app && npx tsc -b --noEmit` exits 0.

## Verified runs

Dec 15 2026, clone of main at c962426, Linux, Node 22.23, Python 3.13, git-lfs 3.4.1: `git lfs install`, the clone, `git lfs pull --include=...`, `git config core.hooksPath .githooks` and `npm ci` all completed ("found 0 vulnerabilities"). `git lfs ls-files` lists 393 files.

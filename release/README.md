# Release registry

`registry.json` is the one machine-readable record of the last build that was verified live. It is updated by hand, so the site may be newer. `tools/release_status.py` reads it for the "Last recorded build (the site may be newer)" section of `RELEASE_STATUS.md`. It holds facts only; decisions live in `project/decisions.md`.

Fields: `url`, `last_verified_sha` (full source sha), `build_id` (as the app shows it), `artifact_digest` (sha256 of the Pages artifact, from the GitHub API), `smoke_date` (UTC date of the run whose smoke check and live comparison passed), `run_id` (that Pages run), `latest_deploy_sha` (the newest deployed sha when the registry was updated).

Update it after a Pages run finishes green (the run's `verify-live` job produced the artifact `live-verification`):

```bash
python3 tools/update_release_registry.py     # latest successful Pages run, via gh
python3 tools/release_status.py              # regenerate RELEASE_STATUS.md
```

Then commit both. The status page shows **verified** only while `last_verified_sha` equals `latest_deploy_sha`; when the newest deploy failed its live comparison it shows **unverified (newer deploy ...)**, and it shows **unverified** while the file is missing or incomplete. Every push to `main` that passes CI redeploys (the Pages guard needs the sha reachable from `main` and newer than the live build, not the head of `main`), so the record describes the latest deploy at update time; it cannot see later deploys (the generator is offline). Commit the registry only from a run the updater accepted.

## Pages publish rules (`.github/workflows/pages.yml`, `tools/pages_guard.py`)

- A sha is published only if it is reachable from `main` and a strict descendant of the live manifest's `sourceSha` (a manual dispatch may redeploy the live sha, and needs a successful CI run for it).
- The rules run twice: in the `guard` job when the run starts, and again in the `recheck` job right before `deploy` (GitHub keeps one pending run per concurrency group, so an older sha's run can replace a newer sha's pending run and then wait behind a deploy). When `recheck` skips, `deploy` is skipped, not green, so the registry updater never counts it.
- Fail closed: if the live manifest cannot be fetched for any reason except 404 (403, 5xx after 3 tries, invalid JSON), nothing is published and the job fails. A 404 (first deploy, or no manifest) is allowed and logged.
- Catch-up: the `catch-up` job runs after every run that passed the guard. If `main`'s head has a successful CI run, is ahead of the live build and no Pages run is queued, it dispatches `pages.yml` (`workflow_dispatch` with the workflow token, permission `actions: write`) with `chained=true`. A chained run never dispatches again, so there is no loop. This repairs the case where the newer sha's pending run was replaced and never deployed.
- Tests: `python3 -m unittest discover -s tools/tests` (`test_pages_guard.py`).

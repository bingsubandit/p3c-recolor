# Release registry

`registry.json` is the one machine-readable record of what is live and verified. `tools/release_status.py` reads it for the "Live now" section of `RELEASE_STATUS.md`. It holds facts only; decisions live in `project/decisions.md`.

Fields: `url`, `last_verified_sha` (full source sha), `build_id` (as the app shows it), `artifact_digest` (sha256 of the Pages artifact, from the GitHub API), `smoke_date` (UTC date of the run whose smoke check and live comparison passed), `run_id` (that Pages run), `latest_deploy_sha` (the newest deployed sha when the registry was updated).

Update it after a Pages run finishes green (the run's `verify-live` job produced the artifact `live-verification`):

```bash
python3 tools/update_release_registry.py     # latest successful Pages run, via gh
python3 tools/release_status.py              # regenerate RELEASE_STATUS.md
```

Then commit both. The status page shows **verified** only while `last_verified_sha` equals `latest_deploy_sha`; when the newest deploy failed its live comparison it shows **unverified (newer deploy ...)**, and it shows **unverified** while the file is missing or incomplete. Every push to `main` that passes CI redeploys (the Pages guard needs the sha reachable from `main` and newer than the live build, not the head of `main`), so the record describes the latest deploy at update time; it cannot see later deploys (the generator is offline). Commit the registry only from a run the updater accepted.

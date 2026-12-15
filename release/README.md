# Release registry

`registry.json` is the one machine-readable record of what is live and verified. `tools/release_status.py` reads it for the "Live now" section of `RELEASE_STATUS.md`. It holds facts only; decisions live in `project/decisions.md`.

Fields: `url`, `last_verified_sha` (full source sha), `build_id` (as the app shows it), `artifact_digest` (sha256 of the Pages artifact, from the GitHub API), `smoke_date` (UTC date of the run whose smoke check and live comparison passed), `run_id` (that Pages run).

Update it after a Pages run finishes green (the run's `verify-live` job produced the artifact `live-verification`):

```bash
python3 tools/update_release_registry.py     # latest successful Pages run, via gh
python3 tools/release_status.py              # regenerate RELEASE_STATUS.md
```

Then commit both. The status page shows **unverified** while the file is missing or incomplete, and **stale** when its `smoke_date` is more than 14 days older than the handoff's "Last updated" date (the generator reads no clock, so its output stays reproducible). Commit the registry only from a run the updater accepted; it refuses a run whose live comparison did not match.

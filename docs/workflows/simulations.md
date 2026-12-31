# Simulations on GitHub Actions: dispatch, monitor, recover, collect

Long simulations (ablations, identifiability checks, slow test sets, fits over about 10 min) run on GitHub's free runners, not on the dev box, which they slow badly. Short ones (seconds to a couple of minutes, for example scoring) may run locally.

**Side effects:** a dispatch uses Actions minutes on the project's free quota and uploads artifacts. It never changes the repository. Check for runs already in flight first so the same job is not dispatched twice.

## Inputs

- A script `app/sims/<name>.sim.ts` that reads its variant from environment variables, writes results under `process.env.SIM_OUT`, and uses fixed seeds. Python scripts are allowed (`inputs[python]` lists extra pip packages).
- The script must be on a pushed ref. Experiments go on a branch; anything finished goes to `main` ([`../../AGENTS.md`](../../AGENTS.md), "Git workflow"). `app/sims/README.md` lists the job chains.
- `gh` logged in with access to the repository.

## Commands

Check what is already running, then dispatch (replace `<branch>` and `<name>`):

```bash
gh run list --workflow sim.yml --limit 5        # recent runs
gh run list --status in_progress --limit 10      # anything in flight, any workflow
gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref= <branch > \
  -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/<name>.sim.ts' \
  -f 'inputs[variants]=["GEO=old","GEO=new"]' -f 'inputs[label]=<name>'      # SPENDS ACTIONS MINUTES
```

Each variant is its own job, in parallel (4 cores, 6 h at most; `inputs[timeout]` sets minutes, default 180). Further inputs, documented at the top of `.github/workflows/sim.yml`: `merge` (a command run once after all variants, over every variant's files in `SHARDS`), `input_runs` and `input_pattern` (artifacts of earlier runs, in `SIM_IN`), `merge_runs`, `merge_timeout`.

Monitor and collect:

```bash
gh run list --workflow sim.yml --limit 1 --json databaseId,status,conclusion   # find the run id
bash tools/watch_runs.sh <run_id >[ <run_id >...]    # waits, polling each minute, then prints conclusions
gh run view <run_id > --log-failed                   # why a job failed
gh run download <run_id > --dir /tmp/sim-out         # all artifacts of the run (kept 90 days by default)
```

Run a sim locally (short ones only), from `app/`:

```bash
OUT=/tmp/x npx vitest run -c sims/vitest.sims.config.ts sims/ <name >.sim.ts
```

## Outputs

- One artifact per variant, named `<label>-<variant slug>`, with the files the script wrote to `SIM_OUT` and a `console.log`; one more `<label>-merge` artifact when `merge` was given.
- Commit the results you rely on (with the run id and the commit the script ran at) to the research folder that owns the question, so they do not depend on an expiring artifact.

## Recovery without a re-dispatch

- Record every dispatched run in `project/handoff.md` ("Open work and artifacts") with its run id, ref and purpose, in the same turn.
- Interrupted? `gh run list --status in_progress` shows the run; the next agent resumes with `tools/watch_runs.sh <run_id>` and `gh run download`. Do not dispatch again while a run with the same label is in flight or completed with usable artifacts.
- Expired artifacts or a failed run: read `gh run view <run_id> --log-failed`; re-dispatch only if the cause is fixed. A sim whose script was removed is in `main`'s history at 91152c9.
- Sim and scratch branches are pushed without the pre-push gate. When a branch's results are archived, delete the branch only on the owner's go-ahead.

## Checks

- The run's conclusion is `success` and the artifact lists the expected files. A zero-byte or missing artifact is a failed run even if the job is green.
- Re-running with the same seeds reproduces the numbers. If not, the script is not deterministic: fix that before using the result.
- Honest evaluation applies: a run scored on a locked test set is the one scoring run for that change ([`predictions-and-scoring.md`](predictions-and-scoring.md)).

@AGENTS.md
@docs/standing-rules.md

Current state of the work: `project/handoff-2026-12-12.md` (plan of record: `project/release-plan-v1.md`). Research, calibration prints and generators live under `project/` (see `project/README.md`).

# Agent rules (owner: Maia, Dec 3)

Every agent, whatever its model, follows these. The roles are in `.claude/agents/`.

## Who does what

- **Lead (Opus)** only orchestrates: designs, high-level decisions, review of results. No implementation, no manual work. The hardest research goes to the `researcher` agent (Opus).
- **Implementation** goes to `implementer` agents (Sonnet), one step of work each (a feature or a batch of related fixes), in its own fresh clone of the remote (see "Git workflow").
- **Mechanical or manual work** goes to `runner` agents (Haiku), to save tokens. This includes: collecting results, dispatching and monitoring GitHub runs, reading logs, running test suites and reporting, moving files, data collection. A Sonnet agent starts a Haiku `runner` for these itself (Agent tool, foreground, one at a time) rather than doing them. Doing a quick known grep or edit yourself is fine; anything long, repetitive or log-heavy is not.
- **Hard research and planning** go to `researcher` (Opus), which returns a conclusion and a plan, not code.
- Escalate up, never sideways: a runner that needs judgement stops and reports to the implementer; an implementer that needs a design decision stops and reports to the lead. Agents start no agent type other than those three.

## Brief template (every delegation)

Goal (one sentence); files and areas in scope; what is out of scope; how to verify (command, expected result); what to report (at most 30 lines: result, `path:line`, numbers as printed, open questions). Say what a stop condition is.

## Rules

- Decisions only from correct data (`docs/standing-rules.md`, Dec 13): no design decision or result for Maia from off-protocol measurements (fallback references, clipped regions, substitute pipelines); report a failed measurement and ask for a re-shoot. Brief every agent with it.
- Long simulations and slow test sets run on GitHub Actions (`.github/workflows/sim.yml`, `app/sims/README.md`), not on the 4-core dev box. A runner dispatches and monitors them and collects the artifacts.
- Testing: follow `docs/testing.md` (cheapest level that catches the behaviour; regression test per fix; test for every new control).
- Lint and format with sudsy only (hooks in `.claude/settings.json`; `sudsy check`).
- Keep unit, component and e2e tests; do not delete or weaken a test to make a run pass.
- Never score a model change on data used to fit or select it (`docs/goals.md`, "honest evaluation").
- Test prints: pieces of at most 130 mm; run `tools/check_3mf.py` on every 3MF.
- Commits end with these two trailer lines (the model name is the committing agent's own):

  ```
  Co-Authored-By: Claude <Model> <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FAPLGS3YXYj7pQmWnSWn9P
  ```

## Git workflow (Maia, Dec 4: "You can push everything to main, no one is looking at the site or anything else.")

Single-person repo: no branch-then-merge process, no pull requests, no merge runners for single branches. Applies to every kind of change (docs, data, sims, code, UI).

- Work in a FRESH CLONE of the remote, never in `/home/user/p3c-recolor` (stale, differently-rooted history).
- After cloning, run once: `git config core.hooksPath .githooks` (enables the pre-push hook, which also does git-lfs's own hook work: LFS upload on every push, plus post-checkout, post-commit and post-merge; `git lfs install --local` is then not needed and its "Hook already exists" warning can be ignored).
- Run local checks first: `cd app && npm run check` (about 2 min). It is exactly CI's quick gates (`tsc -b --noEmit`, `sudsy check` 0.0.4 over the repo, the fast vitest tier; no e2e, slow, mc or bench), and CI's `quick` job runs the same script (`tools/check.sh`). Plus `python3 tools/check_3mf.py` for 3MFs. A plain `tsc --noEmit` is not enough (CI's `tsc -b` is stricter).
- The pre-push hook runs `npm run check` for any push to `main` and blocks it on failure. Never bypass it with `--no-verify`. Pushes to other branches (sim, scratch) skip it.
- Then `git fetch origin main`, rebase or merge the newest origin/main into your work, and push straight to main with a plain `git push origin HEAD:main`. Never force-push main, never rewrite published history.
- If the push is rejected because main moved: fetch, rebase/merge, re-run the quick checks that could be affected, push again (retry once, then report).
- CI and the Pages deploy run on main; the agent (or a runner) checks the CI result on main later. If red, fix forward at once or revert.
- Branches are still fine for experiments that must not touch main: sim branches (GitHub Actions dispatches from a pushed ref) and scratch work.
- Long simulations still go to GitHub Actions, dispatched from a branch or main.

## Working habits

- Be succinct: in replies, briefs and reports.
- Turn repeated, chained or long commands into reusable scripts (in `tools/`), and call the script instead of retyping the command.
- Lead only: save tokens. At the end of each finished step, consider how to cut agent token use for this project, e.g. adjust the workflow, sub-agent rules or briefs, and propose or make the change in this file.
- Make independent tool calls together in one turn. Read by line range, not whole files.
- Final report per finished step, under 40 lines: what changed, measured numbers, commits, open items.

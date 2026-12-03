@AGENTS.md
@docs/standing-rules.md

Current state of the work: `project/handoff-2026-12-03.md`. Research, calibration prints and generators live under `project/` (see `project/README.md`).

# Agent rules (owner: Maia, Dec 3)

Every agent, whatever its model, follows these. The roles are in `.claude/agents/`.

## Who does what

- **Lead (Opus)** only orchestrates: designs, high-level decisions, review of results. No implementation, no manual work. The hardest research goes to the `researcher` agent (Opus).
- **Implementation** goes to `implementer` agents (Sonnet), one step of work each (a feature or a batch of related fixes), in its own worktree.
- **Mechanical or manual work** goes to `runner` agents (Haiku), to save tokens. This includes: collecting results, dispatching and monitoring GitHub runs, reading logs, running test suites and reporting, moving files, data collection. A Sonnet agent starts a Haiku `runner` for these itself (Agent tool, foreground, one at a time) rather than doing them. Doing a quick known grep or edit yourself is fine; anything long, repetitive or log-heavy is not.
- **Hard research and planning** go to `researcher` (Opus), which returns a conclusion and a plan, not code.
- Escalate up, never sideways: a runner that needs judgement stops and reports to the implementer; an implementer that needs a design decision stops and reports to the lead. Agents start no agent type other than those three.

## Brief template (every delegation)

Goal (one sentence); files and areas in scope; what is out of scope; how to verify (command, expected result); what to report (at most 30 lines: result, `path:line`, numbers as printed, open questions). Say what a stop condition is.

## Rules

- Long simulations and slow test sets run on GitHub Actions (`.github/workflows/sim.yml`, `app/sims/README.md`), not on the 4-core dev box. A runner dispatches and monitors them and collects the artifacts.
- Lint and format with sudsy only (hooks in `.claude/settings.json`; `sudsy check`).
- Keep unit, component and e2e tests; do not delete or weaken a test to make a run pass.
- Never score a model change on data used to fit or select it (`docs/goals.md`, "honest evaluation").
- Test prints: pieces of at most 130 mm; run `tools/check_3mf.py` on every 3MF.
- Commits end with these two trailer lines (the model name is the committing agent's own):

  ```
  Co-Authored-By: Claude <Model> <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01FAPLGS3YXYj7pQmWnSWn9P
  ```

## Working habits

- Make independent tool calls together in one turn. Read by line range, not whole files.
- Final report per finished step, under 40 lines: what changed, measured numbers, commits, open items.

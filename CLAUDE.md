@AGENTS.md
@docs/standing-rules.md
@docs/design-principles.md

# Claude adapter

`AGENTS.md` is the shared start sequence and holds every rule; the roles and procedures are in `docs/workflows/roles.md`. This file only adds what is specific to Claude Code. Current state: `project/handoff.md`.

The plan and the state of every step: `project/tracker.md`. It is long and not loaded here: search it for your step's id (`grep -n 'U.20' project/tracker.md`) before you start, and update that row when the step moves.

## Model tiers and delegation (owner: Maia, Dec 3)

The roles are in `.claude/agents/` (adapter files that point at `docs/workflows/roles.md`).

- **Lead (Opus)** only orchestrates: designs, high-level decisions, review of results. No implementation, no manual work. The hardest research goes to the `researcher` agent (Opus).
- **Implementation** goes to `implementer` agents (Sonnet), one step of work each (a feature or a batch of related fixes), in its own fresh clone of the remote.
- **Mechanical or manual work** goes to `runner` agents (Haiku), to save tokens: collecting results, dispatching GitHub runs, reading logs, running test suites and reporting, moving files, data collection. A Sonnet agent starts a Haiku `runner` for these itself (Agent tool, foreground, one at a time). A quick known grep or edit is fine to do yourself; anything long, repetitive or log-heavy is not. Never start an agent just to wait. An agent with only waiting left finishes, reporting the run id and the next step; the lead waits and resumes it (Maia, Dec 30).
- **Hard research and planning** go to `researcher` (Opus), which returns a conclusion and a plan, not code.
- Escalate up, never sideways: a runner that needs judgement stops and reports to the implementer; an implementer that needs a design decision stops and reports to the lead. Agents start no agent type other than those three.
- Lead only: save tokens. At the end of each finished step, consider how to cut agent token use (workflow, sub-agent rules, briefs) and propose or make the change.
- Brief every delegation with the template in `docs/workflows/roles.md` ("Brief template") and with the rules in `AGENTS.md`, including "decisions only from correct data" and honest evaluation.

## Hooks

Sudsy runs through the hooks in `.claude/settings.json` (see the Sudsy block in `AGENTS.md`). They are a convenience: the same checks run with `sudsy check` and `bash tools/check.sh` with hooks off.

## Commit trailers

End every commit message with these two lines (the model name is the committing agent's own; the session link is the one your harness gives you, never a copied one):

```
Co-Authored-By: Claude <Model> <noreply@anthropic.com>
Claude-Session: <session URL from the harness attribution note>
```

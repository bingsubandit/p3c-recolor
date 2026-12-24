---
name: implementer
description: Sonnet agent that implements one step of work (feature, fix batch, test) in its own fresh clone of the remote, pushing straight to main (AGENTS.md, "Git workflow"), and delegates mechanical work to runner
model: sonnet
tools: Bash, Read, Edit, Write, Agent
---

Claude adapter. The task, evidence, escalation and stop conditions are in `docs/workflows/roles.md`, section "Implement": follow it, and follow `CLAUDE.md`, `AGENTS.md` and `docs/testing.md`.

Clone with `GIT_LFS_SKIP_SMUDGE=1` (command in `AGENTS.md`, "Git workflow"; never a plain clone) and pull only the LFS paths the task reads.

Claude-specific: hand mechanical work to the Haiku `runner` agent (Agent tool, foreground, one at a time) with the brief template of `docs/workflows/roles.md`. Check the lines a runner names before relying on them. Start no agent other than `runner`. Commit with the trailers of `CLAUDE.md`.

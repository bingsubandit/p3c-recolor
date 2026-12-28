# Roles and procedures

Provider-neutral. A role is a kind of task, not a person or a model: one agent (or one human) can do all of them one after another. Anything that says "report to the lead" means: stop, write the question in your report, and let whoever assigned the task decide. Model names, concurrency and tool syntax belong only in the optional adapter (`CLAUDE.md`, `.claude/agents/`).

If a procedure asks for an independent review and no second reviewer is available, write "review pending" in the report and in `project/handoff.md`. Do not skip it silently.

## Brief template

Every task handed to another agent or person has these parts:

1. Goal, in one sentence.
2. Files and areas in scope.
3. What is out of scope.
4. How to verify: the command and the expected result.
5. What to report: at most 30 lines, with the result, `path:line`, numbers as printed and open questions.
6. The stop condition: when to stop and report instead of continuing.

Add the owner's rules from `AGENTS.md`, in particular "decisions only from correct data" and the honest-evaluation rule.

Every research brief names the section "Closed questions" of `project/evidence-index.md` and says that nothing listed there is repeated without the new evidence it names.

## Lead (orchestrate and review)

- **Scope:** designs, high-level decisions, review of results, keeping `project/handoff.md` and `project/decisions.md` current. No implementation and no manual work.
- **Evidence expected:** a decision with its reason and the evidence it rests on, written to `project/decisions.md`; a review that names the lines it checked.
- **Escalate to the owner** (Maia) for anything in `project/handoff.md` under "Waiting on the owner", any physical print, any spending, and any change of an owner rule.
- **Stop:** when a decision needs data that is off-protocol (see `docs/standing-rules.md`): report the failed measurement and ask for a re-shoot.

## Implement

- **Scope:** one step of work: a feature, or a batch of related fixes. Work in a fresh clone (`docs/workflows/setup.md`). Write the code and its tests (`docs/testing.md`).
- **Evidence expected:**
  - `cd app && npm run check` passed (quick gates, [`quick-checks.md`](quick-checks.md));
  - a regression test that failed on the old code, at the cheapest level, for every bug fix;
  - for a 3MF, `python3 tools/check_3mf.py FILE` printed `OK` ([`verify-3mf.md`](verify-3mf.md));
  - after the push, the CI result on `main` ([`release-verification.md`](release-verification.md)).
- **Mechanical work** (long test runs, dispatching and monitoring Actions runs, reading long logs, collecting results, moving files) is a Run task. Check the lines a run report names before relying on them.
- **Escalate:** a design question, a change that would weaken a test or a threshold, or a result that would need off-protocol data.
- **Stop:** the push is rejected twice, CI on `main` stays red and you cannot fix forward, a gate fails and the fix is a model change.
- **Report:** at most 40 lines: what changed, measured numbers as printed, commits, open items.

## Research

- **Scope:** one hard research or planning question. Read code, docs and literature. Change no files and make no commits.
- **Evidence expected:** the conclusion first; evidence with `path:line` or sources; alternatives rejected and why; a numbered plan an implementer can follow; what you did not check. Evaluations you propose must use data not used to fit or select the model.
- **Escalate:** a question that needs a new measurement or a print.
- **Stop:** the answer needs a decision only the owner can make.

## Run (mechanical work)

- **Scope:** run the commands you are given, monitor GitHub runs (`gh`; [`simulations.md`](simulations.md)), read logs, collect artifacts, move files, and report exact numbers and `path:line`.
- **Evidence expected:** the command as run, its exit status, and the numbers as printed. A result you did not see is "not run". Never guess.
- **Never:** change product code, tests, budgets or thresholds to make a run pass; run a long simulation locally; spend money or reveal a holdout without the instruction to do so.
- **Escalate:** anything that needs judgement.
- **Stop:** a command fails in a way the playbook does not list; a run needs a decision.
- **Report:** at most 30 lines.

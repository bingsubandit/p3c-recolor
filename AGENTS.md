# P3C Recolor

Shared start sequence for every contributor: a person, or an AI agent from any provider. Nothing here depends on one tool. Tool-specific wrappers (`CLAUDE.md`, `.claude/`) only point back to these files.

## Start sequence (reading order)

1. [`project/tracker.md`](project/tracker.md): which plan step is open and what finishes it. Every task names its step.
2. [`project/handoff.md`](project/handoff.md): the one current handoff (commit, last verified result, open work, next action, blocker, owner, stop condition).
3. [`project/release-plan-v2.md`](project/release-plan-v2.md): plan of record (adopted Dec 15 2026). [`project/release-plan-v1.md`](project/release-plan-v1.md) and the dated `project/handoff-*.md` files are historical.
4. [`project/decisions.md`](project/decisions.md): closed investigations and why. Optical model and solver research is closed; reopening needs a measured failure tied to a release gate and the owner's approval.
5. [`docs/standing-rules.md`](docs/standing-rules.md): the owner's rules and their reasons.
6. [`docs/workflows/README.md`](docs/workflows/README.md): plain-language playbooks (setup, checks, 3MF verification, card intake, predictions and scoring, benchmark replay, simulations, release verification) and [`docs/workflows/roles.md`](docs/workflows/roles.md) (task scopes, evidence, escalation, stop conditions).
7. [`docs/testing.md`](docs/testing.md) before writing any test.
8. For a change a user can see, read [`docs/design-principles.md`](docs/design-principles.md) (directions, use judgement) and [`docs/design-system.md`](docs/design-system.md) (shared parts).

The README ([`README.md`](README.md)) has installation and navigation for people. The quick gate is `bash tools/check.sh` (same as `cd app && npm run check`).

Colour routes, in plain words. Estimate: the preview is worked out from each filament's published colour and transparency (TD); no print is needed and it is uncalibrated. Calibrated: the user prints a calibration card, photographs it and the app fits the optics of those filaments on that printer. The app says the same in the status chip popover (`app/src/lib/trust.ts`, `trustState`); the user moves from estimate to calibrated with the Calibrate button.

Next deliverable (plan v2): show the owner a clean-browser estimate, a user-calibrated estimate and the matching exported assignments on one existing fixture, each with the code that ran, where its material parameters came from and which deployment was verified. Keep the Bambu PLA Palette set sealed (its white differs from Jade White). Historical results do not establish acceptance.

## Rules for every contributor

- Decisions only from correct data (`docs/standing-rules.md`, Dec 13): no design decision or result for the owner from off-protocol measurements (fallback references, clipped regions, substitute pipelines). Report a failed measurement and ask for a re-shoot.
- Never score a model change on data used to fit or select it (`docs/goals.md`, "honest evaluation"). Locked test sets and sealed data stay sealed until their pre-registration is committed.
- Keep unit, component and e2e tests; do not delete or weaken a test to make a run pass. Follow `docs/testing.md` (cheapest level that catches the behaviour; a regression test per fix; a driving test for every new control).
- Replaced code is deleted in the same change (owner, Dec 31): the old version, its switch, the tests and docs that only cover it. Whatever still uses the old version moves to the new one first. Git history keeps it, and a scored result names the commit that reproduces it. This includes code that reads data saved by older versions: before launch no old format is supported; what is saved carries a version number, so that compatibility can start at launch.
- Test prints: pieces of at most 130 mm; run `tools/check_3mf.py` on every 3MF.
- Long simulations and slow test sets run on GitHub Actions, not on the dev machine ([`docs/workflows/simulations.md`](docs/workflows/simulations.md)). Check existing jobs before dispatch.
- Lint and format with Sudsy only (below). Never weaken `sudsy.yaml` to pass.
- Photos of the printed cards are restricted (see `project/handoff.md`, "Physical state"). Do not commit DNGs or other photos; record only safe identifiers and the access procedure.
- Escalate, do not guess: a design question or a decision the owner has not made stops the task and goes in the report. An assistant's suggestion is never an owner requirement.
- Working habits: be succinct; turn repeated or long commands into scripts in `tools/`; make independent tool calls together; read files by line range; end each step with a report of at most 40 lines (what changed, measured numbers as printed, commits, open items).

## Git workflow

Single-person repository: every kind of change goes straight to `main`. No pull requests.

- Start from a fresh clone of the current remote, never from an old working copy. Clone with `GIT_LFS_SKIP_SMUDGE=1 git clone https://github.com/bingsubandit/p3c-recolor.git` (a plain clone pulls about 918 MiB of LFS, and the monthly LFS bandwidth is 1 GiB). Then pull only the LFS paths you need: `git lfs pull --include="app/public,app/src/assets,app/tests/fixtures"` for the app and its tests, other paths only when a task reads them ([`docs/workflows/setup.md`](docs/workflows/setup.md)).
- After cloning, run once: `git config core.hooksPath .githooks` (enables the pre-push hook, which also does git-lfs's own hook work: LFS upload on every push, plus post-checkout, post-commit and post-merge; `git lfs install --local` is then not needed and its "Hook already exists" warning can be ignored).
- Run local checks first: `cd app && npm run check` (several minutes or more: the fast vitest tier includes the job-1 scorer tests). It is exactly CI's quick gates (`tsc -b --noEmit`, `sudsy check` 0.0.4 over the repo, the link and handoff check, the fast vitest tier; no e2e, slow, mc or bench), and CI's `quick` job runs the same script (`tools/check.sh`). Plus `python3 tools/check_3mf.py` for 3MFs. A plain `tsc --noEmit` is not enough (CI's `tsc -b` is stricter).
- The pre-push hook runs `npm run check` for any push to `main` and blocks it on failure. It skips the check only when GitHub's CI and sudsy runs already passed for exactly the pushed commit and `app/design-debt.json` is unchanged from the remote `main` (`tools/prepush_ci.py`): push to a branch, wait for green, then push that commit to `main`. Neither CI nor a fresh clone runs the tests that need gitignored samples. Never bypass it with `--no-verify`. Pushes to other branches (sim, scratch) skip it.
- Then `git fetch origin main`, rebase or merge the newest origin/main into your work, and push with a plain `git push origin HEAD:main`. Never force-push main, never rewrite published history.
- If the push is rejected because main moved: fetch, rebase or merge, re-run the quick checks that could be affected, push again (retry once, then report).
- CI and the Pages deploy run on `main`; check the CI result afterwards ([`docs/workflows/release-verification.md`](docs/workflows/release-verification.md)). If it is red, fix forward at once or revert.
- Branches are for experiments that must not touch `main`: sim branches (GitHub Actions dispatches from a pushed ref) and scratch work.
- Commit messages end with the attribution lines your tool or the owner requires. Never invent attribution or a session link. The Claude adapter's lines are in `CLAUDE.md`.

<!-- sudsy:start -->

## Sudsy

This repo is formatted and linted with Sudsy (`sudsy.yaml`).

Claude Code runs Sudsy through hooks (`.claude/settings.json`): each edited file is linted (its new findings, or a note that it is clean), and when you stop the changed files are fixed and formatted. The hooks replace running `sudsy check` or `sudsy format`, also at the end. Formatting is automatic: never spend effort on whitespace, quotes or line length.

Check (without the hooks): `sudsy check` (exit 1 on an error or an unformatted file). Each finding shows its line and its fixes; a fix that needs a decision has an id (`fix ab12cd (unsafe)`). A report of more than 100 findings is one line per rule; `sudsy check --rule <id>` lists one rule.

Fix: `sudsy fix --unsafe` applies every safe and unsafe fix, unless one must be checked first; `sudsy fix --apply <id>,<id>` applies only the fixes named (suggestions too). Both then format and print what is left. Never edit by hand what `sudsy fix` does.

Explain a rule: `sudsy rules <id>`. Silence one line: `sudsy-disable-next-line <id>` in a comment; change a level in `sudsy.yaml`.

The MCP server `sudsy` (`.mcp.json`) offers the same as tools, and `search`: find code by its syntax (`console.log($$$ARGS)`), a grep that ignores spacing, comments and strings.

<!-- sudsy:end -->

## Prints and photos

Read `project/evidence-index.md` before proposing a print or photos.

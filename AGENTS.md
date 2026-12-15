# P3C Recolor

Start sequence: read `project/handoff.md` (current state), then `project/release-plan-v2.md` (plan of record, adopted Dec 15 2026), `project/decisions.md` (closed investigations and why) and `docs/standing-rules.md`. `project/release-plan-v1.md` and the dated handoffs are historical. Optical model and solver research is closed; reopening needs a measured failure tied to a release gate and owner approval.

Next deliverable (plan v2): show Maia a clean-browser estimate, a user-calibrated estimate and the matching exported assignments on one existing fixture, each with the code that ran, where its material parameters came from and which deployment was verified. Keep the Bambu PLA Palette set sealed (its white differs from Jade White). Historical results do not establish acceptance.

Run `bash tools/check.sh` for the quick gate. See `docs/testing.md` for additional coverage. Never weaken tests or use off-protocol results for decisions. Long simulations use the documented Actions workflow. Check existing jobs before dispatch.

- Keep unit, component and e2e tests; do not delete or weaken a test to make a run pass.
- Never score a model change on data used to fit or select it (`docs/goals.md`, "honest evaluation").
- Test prints: pieces of at most 130 mm; run `tools/check_3mf.py` on every 3MF.

## Git workflow

- Start from a fresh clone of the current remote.
- After cloning, run once: `git config core.hooksPath .githooks` (enables the pre-push hook, which also does git-lfs's own hook work: LFS upload on every push, plus post-checkout, post-commit and post-merge; `git lfs install --local` is then not needed and its "Hook already exists" warning can be ignored).
- Run local checks first: `cd app && npm run check` (about 2 min). It is exactly CI's quick gates (`tsc -b --noEmit`, `sudsy check` 0.0.4 over the repo, the fast vitest tier; no e2e, slow, mc or bench), and CI's `quick` job runs the same script (`tools/check.sh`). Plus `python3 tools/check_3mf.py` for 3MFs. A plain `tsc --noEmit` is not enough (CI's `tsc -b` is stricter).
- The pre-push hook runs `npm run check` for any push to `main` and blocks it on failure. Never bypass it with `--no-verify`. Pushes to other branches (sim, scratch) skip it.
- Then `git fetch origin main`, rebase or merge the newest origin/main into your work, and push straight to main with a plain `git push origin HEAD:main`. Never force-push main, never rewrite published history.
- If the push is rejected because main moved: fetch, rebase/merge, re-run the quick checks that could be affected, push again (retry once, then report).

<!-- sudsy:start -->

## Sudsy

This repo is formatted and linted with Sudsy (`sudsy.yaml`).

Claude Code runs Sudsy through hooks (`.claude/settings.json`): each edited file is linted (its new findings, or a note that it is clean), and when you stop the changed files are fixed and formatted. The hooks replace running `sudsy check` or `sudsy format`, also at the end. Formatting is automatic: never spend effort on whitespace, quotes or line length.

Check (without the hooks): `sudsy check` (exit 1 on an error or an unformatted file). Each finding shows its line and its fixes; a fix that needs a decision has an id (`fix ab12cd (unsafe)`). A report of more than 100 findings is one line per rule; `sudsy check --rule <id>` lists one rule.

Fix: `sudsy fix --unsafe` applies every safe and unsafe fix, unless one must be checked first; `sudsy fix --apply <id>,<id>` applies only the fixes named (suggestions too). Both then format and print what is left. Never edit by hand what `sudsy fix` does.

Explain a rule: `sudsy rules <id>`. Silence one line: `sudsy-disable-next-line <id>` in a comment; change a level in `sudsy.yaml`.

The MCP server `sudsy` (`.mcp.json`) offers the same as tools, and `search`: find code by its syntax (`console.log($$$ARGS)`), a grep that ignores spacing, comments and strings.

<!-- sudsy:end -->

# Workflow playbooks

Plain-language procedures, one per job. Each has inputs, commands you can copy (run from the repository root unless it says `cd app`), outputs, failure handling and checks. Each marks the actions that spend money, reveal sealed data or publish. The section "Verified runs" at the end of each file records when the commands were last run and what they printed.

| Playbook                                                   | Use it to                                                                              | Side effects                                                 |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| [`setup.md`](setup.md)                                     | Get a working clone: Git LFS, `npm ci`, hooks                                          | Downloads (LFS bandwidth is limited)                         |
| [`quick-checks.md`](quick-checks.md)                       | Check a change before pushing; lint and format without hooks                           | None                                                         |
| [`verify-3mf.md`](verify-3mf.md)                           | Check any 3MF before it goes to the owner or the slicer                                | None                                                         |
| [`card-intake.md`](card-intake.md)                         | Read the colours of a photographed calibration card                                    | Writes a sealed file: do not open it before scoring          |
| [`predictions-and-scoring.md`](predictions-and-scoring.md) | Pre-register predictions, then score them once photos are read                         | Opening a sealed file ends its holdout status                |
| [`benchmark-replay.md`](benchmark-replay.md)               | Replay the accuracy benchmark against the other mixing methods                         | None locally; CI job is free                                 |
| [`simulations.md`](simulations.md)                         | Dispatch, monitor, recover and collect GitHub Actions simulation runs                  | Uses Actions minutes (free tier); can pick up a stale branch |
| [`release-verification.md`](release-verification.md)       | Check CI and tell what is deployed on the site                                         | Publishing happens on push to `main`                         |
| [`roles.md`](roles.md)                                     | Task scopes, expected evidence, escalation and stop conditions for any agent or person | None                                                         |

Stage 1 (one production scorecard, built; replay it with [`benchmark-replay.md`](benchmark-replay.md)): plan, module boundaries, fixed decisions and the step table are in [`../../project/research/stage1-plan-2026-12-15.md`](../../project/research/stage1-plan-2026-12-15.md). The piece registry is `data/benchmark/production/pieces.json` (regenerate with `python3 data/benchmark/production/build_pieces.py`; `--check` compares). Never list, open or hash sealed files or the Palette raw set.

## Conventions

- **Spends money:** nothing in these playbooks spends money by itself. Actions minutes on the free tier are the only metered resource, and a physical print (filament, printer time) is always the owner's decision.
- **Reveals a holdout:** opening a sealed measurement file, or scoring a test set after a decision was made on it. Never do this to tune a model.
- **Publishes:** every push to `main` is deployed to the public site after CI passes.
- A command that failed in a way the playbook does not list is a stop condition: report it, do not work around it.

## Smallest prediction fixture

`app/sims/card_predictions_clean.sim.ts` (about 1 to 2 min, no photos needed): it regenerates the clean predictions of the Dec 13 card. It equals `project/test-prints/card-2026-12-13/predictions/predictions-clean.json` as parsed JSON (`python3 tools/json_equal.py A.json B.json`) on `main`: the sim pins the inversion kernel of the record (`kernel: 'v1'`), because the estimate default became the engine kernel on Dec 16 (S1, first differing commit 2fe4b66), and the output is deterministic (no photon count from time or device). The committed file is the registered record and is never regenerated. The slow test `app/tests/unit/cardPredictionsClean.slow.test.ts` runs the sim and compares (CI `slow` job; alone: `npx vitest run -c vitest.slow.config.ts tests/unit/cardPredictionsClean.slow.test.ts`). The command is in [`predictions-and-scoring.md`](predictions-and-scoring.md). It is the fixture the 0P rehearsal uses (`project/handoff.md`, "Next executable action"; log `project/rehearsals/0P-2026-12-21.md`).

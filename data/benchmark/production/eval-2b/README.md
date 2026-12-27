# 2B evaluation card: frozen recipe list (stage 2, S9 part 1)

Fresh test set. Frozen before any prediction, cost or card layout exists for these recipes.

- `recipes-v1.json`: sha256 `45a24705f8329c55008a6f39cc6feecffe32618d7d44818cf934b4c75d0d25a6`
- Layout of the 32 cells: 4 repeats of Dec 13 card recipes, 24 seeded unseen recipes (4 per stratum), 4 reserved optimizer slots.
  The 4 reserved TARGETS are frozen here (`reservedTargets`); their recipes come from the shipped optimizer after S8 and are frozen with the predictions in S10, before any photo exists.
- Set: Snapmaker C, M, Y (slots 1-3), Overture black (4), Bambu white (5); slot 6 empty. Sub-layer mode on (the Dec 13 card prints sub-layers per component), so the constraint is the sub-layer floor, not q <= 10.
- Exclusion sources: the 16 cell recipes of piece `card-2026-12-13` (`data/benchmark/production/pieces.json`) and the 64 `sample` recipes of `../calibrated/recipes-v1.json`.
- Generator: `app/src/lib/benchmark/evalCardList.ts`; write or check with `WRITE=1 npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/s9_list.bench.ts` in `app/`. Design and the lead's decisions: `project/research/s9-design-2026-12-16.md`.
- `freeze/`: the S10 freeze of job 1 (Dec 24): manifest, predictions of all arms, `recipes-v2.json` with the four optimizer recipes; before any job 1 photo. Never edited.
- `calibrations/`: run record, predictions and fitted model of the 30 calibrations behind it.
- `freeze-3/`: **the primary freeze** (Dec 27, preregistration Amendment 7: the card reader's black): the calibrations from targets-v4, the same printed recipes, new S and R; before any job 1 photo. Never edited.
- `calibrations-3/`: run records, predictions and fitted models of its 30 calibrations.
- `freeze-2/` (Amendment 5, the white line; targets-v3) and `freeze/`: the earlier freezes, each scored beside it with the reader it was made with, as sensitivities that decide nothing. `calibrations-2/`, `calibrations/`: their calibrations.

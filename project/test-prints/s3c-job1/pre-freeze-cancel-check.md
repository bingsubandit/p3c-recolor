# Pre-freeze cancel check, stage 3C job 1 (Dec 21 2026)

PRE-FREEZE CHECK. Not a frozen prediction, not a pre-registration, not a score. It applies the stop rule of
`project/research/s3c-transparency-design-2026-12-17.md` section 5 ("Cancel if, with the owner's real inputs, all
hypotheses coincide within the MDE for every coupon", line 238 of the file at this commit) to the four cells of the 2 x 2
(`project/research/s3c-prereg-draft-2026-12-18.md` section 1): B0, BF, A0, AF. Only differences (dE00 of the reflected
colour over W and over K, T of the backlit part) are recorded; no colour value is in this directory from this run.

How: `app/sims/s3c_hypotheses.sim.ts` on GitHub Actions (`sim.yml`, branch `s3c-cancel-check`, run 50733421661, commit
1103b5d), 4000 photons, seeds 11 to 15 (the sim's frozen defaults), the owner's published hex for the colourless and the Teal
PETG, no published TD (the missing-TD route), over the index grid n in [PLA_INDEX, 1.57] (5 points) and the diffuser curve
r_d in {0, 0.25, 0.5, 0.75, 1}. Coupons: every plate-A tile of `assignment.json` (clear 1, 2, 4, 6, 10; Teal 1, 2, 3, 4,
6; the fin is a diagnostic). Rule code: `app/src/lib/benchmark/s3cCancel.ts`, summary by `sims/s3c_cancel_merge.sim.ts`.
Full numbers: `pre-freeze-cancel-check.json`.

MDE: the design's PRIOR, because the measured repeat scatter exists only after Job 1: T 0.025 (sigma_T 0.01); dE00 7.5 (the
largest of the prior band 2.5 to 7.5, the one that favours cancelling) and 2.5.

## Verdict: do not cancel, unconditionally in n and r_d

- Every one of the 10 coupons separates the cells beyond the MDE at all 25 points of the (n, r_d) grid, in both dE scenarios.
  No point of the grid has a coupon-free separation, so the verdict needs neither the index n nor the measured r_d.
- The rule would cancel only if the MDE reached the largest-divergence floor at the least favourable grid point:
  MDE_T >= 0.788 and MDE_dE >= 57.6 (against the prior 0.025 and 7.5 at most). Job 1's measured MDE cannot approach that.
- Plate B (Mist Black PLA) is not evaluated: SUNLU publishes no hex, so the prior has no input. The rule needs every coupon to
  coincide, so plate A alone decides "do not cancel"; the plate-B hex is still needed to freeze its predictions.

## Pairs (smallest over the grid of the largest divergence over the coupons)

| Pair   | Reflected dE00 | Backlit T |
| ------ | -------------- | --------- |
| B0, BF | 1.97           | 0.067     |
| B0, A0 | 57.3           | 0.780     |
| B0, AF | 45.1           | 0.628     |
| BF, A0 | 57.6           | 0.788     |
| BF, AF | 44.7           | 0.636     |
| A0, AF | 13.4           | 0.153     |

Reading: the init (A against B) is decided with a very large margin on the reflected and the backlit observations. The
surface alone (B0 against BF) separates in T (0.067 against 0.025) but not in reflected dE00 (1.97 against 7.5, 2.5): the
surface decision for init B rests on the backlit T.

// S3 v2 declared constants (project/research/s3-prior-prereg-v2-2026-12-16.md). The canonical JSON is hashed into the result.
export const S3V2_CONFIG = {
  step: 'S3 v2',
  supersedes: 'project/research/s3-prior-prereg-2026-12-16.md',
  fit: {
    search: 'lm',
    lmRounds: 3,
    lmIters: 4,
    lmLastIters: 50,
    lmTolSeeds: 8,
    invertIters: 14,
    angle: 90,
    stop: 'last round: predicted decrease of 1/2 |r|^2 below the sd of that objective over lmTolSeeds photon seeds; lmLastIters is a safety cap',
    box: 'mu_t0 x [1/32, 32] around the midpoint start for every start',
  },
  starts: {
    primary: 'mid: midpoint of ln mu E1 and ln mu E2',
    check: ['E1', 'E2'],
  },
  seeds: {
    mid: [20261501, 20261602, 20261703],
    fold: 20261501,
    check: 20261501,
    profile: 20261501,
  },
  accept: { level: 3, differenceOfTwoRuns: Math.SQRT2 },
  profile: { chi2: 3.841458820694124, level: 0.95 },
  bootstrap: { B: 10000, seed: 2026121901, level: 0.95 },
} as const;

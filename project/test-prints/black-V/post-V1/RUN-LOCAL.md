> Superseded on 2026-12-09: the fits run on GitHub Actions (`.github/workflows/sim.yml`, see the amendment in `README.md`), not on a laptop. Kept for the shard layout only.

# Local run of the post-V1 fit and predict (macOS, Maia's laptop)

For a local Claude Code session. Rules: this step reads only the V1 measurements. **Do not open, measure or view any V2 photo** (not in `data/photos/`, not in any upload); the V2 windows are only predicted. Do not change `app/sims/black_v_fit_predict.sim.ts`, the measurements or the selection rule. Background: `README.md` (amendment of 2026-12-08) and the header of the sim.

## 1. Get the code

```
git clone https://github.com/bingsubandit/p3c-recolor.git blackv && cd blackv   # or: git pull origin main in a clean clone
git lfs install
git lfs pull --include="app/public,app/src/assets,app/tests/fixtures"            # about 1 MB; the sim reads no other LFS file
cd app && npm ci
```

Node 22 (as CI). The Rust/WASM kernel is committed (`app/src/lib/lightmodel/v2/kernel.wasm.ts`); no build is needed. Check first: `git log -1 --format=%H` (this is the app commit the predictions record) and that `project/test-prints/black-V/post-V1/measured-V1.json` has 66 readings.

## 2. Run (from `app/`)

```
OUT=$HOME/blackv-fit JOBS=10 bash ../project/test-prints/black-V/post-V1/run_local.sh 2>&1 | tee $HOME/blackv-run.log
```

- One single-threaded vitest process per variant and fit seed: 8 processes at once (P0r, G0, G1, G2 x seeds 0 and 1); `JOBS=10` is the thread count. Default `PHOTONS_FIT=64000`, `PHOTONS_FINAL=1000000` (do not change them for the first round).
- Round 1 runs all 8 shards, then `PMODE=merge` applies the noise rule. A variant that fails (median dE00 between its two seeds' V2 predictions above 0.1) is rerun with `PHOTONS_FIT` doubled (128 000, 256 000, ...), up to six rounds; the script loops by itself and appends every round to `$OUT/rounds.log`.
- Keep the Mac awake (`caffeinate -dimsu` in another terminal, or run `caffeinate -dimsu bash ...`). The run can be restarted with the same command: finished shards (`$OUT/fit-<variant>-s<seed>-p<photons>.json`) are not recomputed.
- Estimated time on the 10-thread M5 (assuming about 2x the dev box per thread; measured on the 4-core dev box, one thread per process, SYNTH data: a G1 fit staged to 8000 photons took 620 s, linear in PHOTONS_FIT, G2 about 1.15x, P0r and G0 about 0.6x; V2 predictions at 1 000 000 photons about 56 min per shard): round 1 at 64 000 is about 40 to 50 min of fit plus 28 min of prediction per shard, so about 1.3 h wall-clock with the 8 shards in parallel (if the M5's efficiency cores run slower than assumed, longer). Each doubling round for the failing variants takes about twice the previous fit time plus the 28 min of prediction; the worst case through 256 000 photons is about 6 to 8 h.

## 3. Outputs

In `$OUT`: `fit-<variant>-s<seed>-p<photons>.json` (one per fit: model terms, posterior sd, V1 median and p90, V2 predictions, seconds), `log-*.txt`, `merge-round<n>.txt`, `rounds.log`, `final/noise-log.json` and, when the rule passed for all four variants, `final/predictions-P0r.json`, `-G0`, `-G1`, `-G2`.

## 4. Verify the noise rule passed

- `rounds.log` ends with `NOISE RULE PASSED for all variants`, and the last `NOISE` line of each variant says `ACCEPTED` with a median seed spread of at most 0.100 dE00.
- In each `final/predictions-<v>.json` meta: `seedSpreadDE00.accepted` is true, `fitSeeds` is `[0, 1]`, `photonsFinal` is 1 000 000, `converged` of both seeds in `perSeed` is true (if not, report it, do not hide it), `appCommit` is the commit of step 1. If the script exits 1 or 2 (rule not met after six rounds, or a merge error), stop and report; do not edit anything.

## 5. Commit and push

```
cd .. # repo root
cp $OUT/final/predictions-{P0r,G0,G1,G2}.json project/test-prints/black-V/post-V1/
cp $OUT/final/noise-log.json project/test-prints/black-V/post-V1/noise-log.json
cp $OUT/rounds.log project/test-prints/black-V/post-V1/rounds.log
( cd project/test-prints/black-V/post-V1 && shasum -a 256 predictions-*.json )      # copy the four hashes
npx @sudsylint/sudsy@0.0.4 check
git add project/test-prints/black-V/post-V1
git commit      # message: "Print V: post-V1 predictions P0r, G0, G1, G2 (fit on V1, written before any V2 window is measured)", the four sha256 lines, then the two trailer lines of CLAUDE.md
git fetch origin main && git merge origin/main && git push origin HEAD:main         # plain push, never force; retry once if rejected
```

## 6. Report (at most 20 lines)

The commit hash and the four sha256; per variant: PHOTONS_FIT reached, number of rounds, median/p90 seed spread; the selected general model with the G2 test numbers (rLoop and sd, seed-mean V1 medians of G1 and G2); fitted deposit with posterior sd (say if it is within two sd of 0) and rLoop with sd; V1 median and p90 dE00 per variant; wall-clock time per round; anything that did not converge. Then wait: V2 is measured only after the lead says so.

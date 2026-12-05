# Simulation batches

Long simulations run on GitHub Actions, not on the dev machine (Maia, Dec 3: use GitHub's free processing).

1. Put the script in `app/sims/<name>.sim.ts` on a branch. Read the variant from environment variables and write results (JSON, logs) under `process.env.SIM_OUT`.
2. Push the branch and start `.github/workflows/sim.yml`:

   ```
   gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=<branch> \
     -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/<name>.sim.ts' \
     -f 'inputs[variants]=["GEO=old","GEO=new"]' -f 'inputs[label]=<name>'
   ```

   Each variant runs as its own job, in parallel (4 cores each, 6 h max). For Python scripts, pass `inputs[python]=numpy scipy` and a `python3 ...` command.

3. Download the results: list `repos/.../actions/runs/<run_id>/artifacts`, then `gh api repos/.../actions/artifacts/<id>/zip > out.zip`.

Keep scripts deterministic (fixed seeds) so a rerun reproduces the numbers.

## Photon count of the fit (`photon_count_fit.sim.ts`, step M2 of `project/research/gpu-acceleration.md`)

Fits the synthetic full plate v3 (truth seed 5, 128 observations, patch black model) three times per job, changing only the kernel seeds of the fit (an extra `seedTag` on each observation's geometry changes every seed; the fit code is untouched), and reports the spread between seeds of the fit parameters (relative sd) and of the held-out predictions (dE00 against the truth, and dE00 between the fits). Held-out = 40 recipes off the plate x wall, 30 degree roof, top, predicted at 40 000 photons with common seeds. Synthetic data only. One job per photon count; about 2 min per fit at 4000 photons on 4 cores, so the 40 000 job takes a few hours (6 h limit).

```
gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=main \
  -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/photon_count_fit.sim.ts' \
  -f 'inputs[variants]=["PHOTONS=4000","PHOTONS=12000","PHOTONS=40000"]' -f 'inputs[label]=photon_count_fit' -f 'inputs[timeout]=360'
```

Results: `photon_count_fit_<PHOTONS>.json` (per-seed parameters, held-out dE00, spreads) and `.txt` (printed summary) in each job's artifact. Env knobs for a smoke test (`PHOTONS=500 SEEDS=2 TRUTH_PHOTONS=1000 HELD_PHOTONS=1000 HELD_RECIPES=4`, 100 s) are in the script header.

# Print V (black physics plan, section 5.2)

Plan: `project/research/black-physics-plan.md` (sections 5.0 to 5.4). Print V is the first of the standalone black prints: it can reject the general model (stop rule 5.4) before L is printed.

| File                                       | What                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `print/P3C black print V (app export).3mf` | the print (app exporter path, `app/src/lib/calibration/blackV/`); `print/PRINT-INSTRUCTIONS.md` has slots, settings, estimate, photos |
| `legend.md`                                | pieces, units, recipes, windows, fit or held-out, positions                                                                           |
| `windows.json`                             | 116 readout windows in mm (plate coordinates; bed offset 0, 0 on the P3C): 42 skin, 42 tile, 18 pin and 14 bare references            |
| `predictions-P0.json`, `predictions-P0.md` | shipped model (x3 patch), every sample window, written before any photo                                                               |
| `post-V1/README.md`                        | exact steps after V1 is measured: fit on V1, predict V2 (`app/sims/black_v_fit_predict.sim.ts`)                                       |

## Regenerate

From `app/`: `OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/black_v_make.sim.ts` writes the 3MF, `legend.md` and `windows.json`. Tests: `npx vitest run src/lib/calibration/blackV`.

## P0 predictions (how they were made)

`app/sims/black_v_p0.sim.ts`, `PMODE=shard SHARD=i/8` on GitHub Actions (`sim.yml`, label `black_v_p0`), 400 000 photons per channel, seeds 7 and 13; `PMODE=merge PRED_FILE=<concatenated job logs> OUT=<dir> APP_COMMIT=<sha>` writes the JSON and the table. Meta in the JSON has the model sha256, app commit, photons, seeds and the noise floor of every window.

## Order (honest evaluation)

1. P0 committed (this folder) before anything depends on it. 2. Print, photograph; V1 measured and put in the ledger. 3. `post-V1/README.md`: general-model and P0r predictions for V2 committed before any V2 window is measured. 4. V2 measured and scored once; apply the stop rule of 5.4. The general-model predictions are NOT written yet.

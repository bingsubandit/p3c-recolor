# Flat top print predictions: frozen (2026-12-23)

Written before any photo of this print exists. Rules and meaning: `PREREGISTRATION-2026-12-23.md`.

- `predictions.json` comes from `app/sims/s3b_flat_tops.sim.ts` on a clean tree at the commit it records:
  `cd app && THREEMF="$PWD/../project/test-prints/s3b-flat-tops/P3C test print flat tops.3mf" SIM_OUT=DIR npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops.sim.ts` (7 minutes on 4 cores).
- It holds both arms with their optics, so the scorer needs no new fit.
- Tops are adding-doubling, exact for every tile, of the stack as sliced: 2.0 mm of the recipe, 0.6 mm black, white paper.
- `SHA256SUMS` lists the frozen files. A change to any of them needs a dated amendment here before a photo exists.

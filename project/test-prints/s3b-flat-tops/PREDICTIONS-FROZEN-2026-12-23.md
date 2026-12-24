# Flat top print predictions: frozen (2026-12-23)

Written before any photo of this print exists. Rules and meaning: `PREREGISTRATION-2026-12-23.md`.

- `predictions.json` comes from `app/sims/s3b_flat_tops.sim.ts` on a clean tree at the commit it records:
  `cd app && THREEMF="$PWD/../project/test-prints/s3b-flat-tops/P3C test print flat tops.3mf" SIM_OUT=DIR npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops.sim.ts` (7 minutes on 4 cores).
- It holds both arms with their optics, so the scorer needs no new fit.
- Tops are adding-doubling, exact for every tile, of the stack as sliced: 2.0 mm of the recipe, 0.6 mm black, white paper.
- `SHA256SUMS` lists the frozen files. A change to any of them needs a dated amendment here before a photo exists.

## Amendment (2026-12-23): the sim imports the albedo solve from the library

Written before any photo of this print existed in the project. Section 7 item 4 of the pre-registration moved `solveTopAlbedo` (and the top function it calls) to `app/src/lib/calibration/tops/flatOptics.ts`, unchanged; the sim imports them, so its hash in `SHA256SUMS` changed. `predictions.json` is **not** regenerated and is unchanged. Its `hashes.sim` names the sim as it was run. A full run of the new sim gave every value of the frozen file again; only `provenance.commit` and `hashes.sim` differed.

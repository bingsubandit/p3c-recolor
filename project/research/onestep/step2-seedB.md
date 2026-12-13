# One-step step 2 on seed set B: the single locked run (Dec 13 2026)

Frozen config version 2 (configSha256 `15399ac500d5a5c2925c7b797f048baa1f7a22158ef62d61a74825680e39776b`, hpminde-cam16-hull, lambda 0, greedy + swaps, K 8 recorded). Code hashes were verified by the run. Table sha256 `3ac1e919...`. Runs on sim.yml: frozen 49086674064, B1 (no map) 49085576485, B0 49085578052. The first frozen job (49085576485, PI=frozen) failed before scoring because it looked for the frozen config in SIM_OUT; the sim was fixed to read it from the repo (commit b3e1f80) and the job was run again. Nothing else changed. Nothing was tuned after viewing the result.

Mean ΔE00 to the original over the six class means (N = 4, 8, 16, 24): frozen (free) 7.97, 7.74, 7.72, 7.72; B1 no map 7.64, 7.38, 7.37, 7.37; B0 penalty 1 8.09, 7.58, 7.52, 7.52; B0 penalty 0 8.04, 7.53, 7.46, 7.46.

Class 2 (out-of-gamut vivid), N = 16: ΔE00 11.79 (map term 11.43, quantisation 1.74) against B1 10.97 and B0 11.09; chroma-weighted CAM16 hue error 2.5 degrees against B1 11.6 and B0 9.3; ΔH'00 5.18 against 11.0. Class 3 hue error 27.6 against 28.6 (B1) and 28.4 (B0). Class 4 ramp jump of Π(t) 1.51 (input 1.63). Online lower-bound gap 0.001 or less. Per-class tables: the JSON files here.

Reading: as declared, ΔE00 to the original rises against B1 (and against B0 at N >= 8) while the hue error falls (class 2 by a factor of 4 to 5). Full per-class numbers are in the JSON files.

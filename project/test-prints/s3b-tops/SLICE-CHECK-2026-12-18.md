# Slice check, 2026-12-18 (no change to the frozen predictions)

Written after the freeze and before any photo. It changes no frozen file.

- The 3MF (sha256 18a05572...) was re-sliced with bambu-studio-cli 02.09.02.62. S and R coverage was mapped per layer inside the READOUT-FREEZE windows (3 x 4 mm, 0.05 mm grid).
- B windows, all 6 solid units: layers 7.4, 7.2 and 6.8 are 100% S, 7.0 is 99% S, and 6.6 is 93% S. The 7% is a 0.2 mm R outer-wall strip at the window side edge. Below is the cavity. A windows contain no S.
- Over the whole flat top, S looks only about 3 layers deep. Bambu's paint projection keeps paint only inside the outline pulled in by about 0.8 mm per layer (docs/bambu-studio-notes.md). That band stays outside the windows except for the strip above.
- So the frozen 1.0 mm S slab matches the windows. Recomputed stop rule: median gain 5.70 as sliced (frozen 5.71), against an MDE of 2.33. With the whole slab at 0.6 mm it is 5.58. No amendment.
- Open for 3B adoption (not for this print): the app assumes a full 1.0 mm cap. That is wrong within about 3.2 mm of an outline edge, and on tops narrower than about 6.4 mm.

# Calibration card as sent to Maia, Dec 13 2026

This is the 16-cell card file that was sent to Maia on Dec 13, together with its layout, legend and slice summary. It was exported from main at 7457c7f through the Download card path (`app/sims/card_final_export.sim.ts`).

- `p3c_calibration_card.3mf`: sha256 `b24ae41f5e3e3e8c1190e2c14b9e5cfb2bb4ee9ad7ac2c19769ebfed4bcbcdac`. `tools/check_3mf.py` prints OK.
- `layout.json`: positions of the cells and strips on the card face.
- `legend.md`: the recipes in each cell, plus hexes predicted by the historical owner table. Those hexes were shown before any photo was taken.
- `slice_result.json`: the headless Bambu Studio slice, 2 h 19 m 45 s and 26.1 g.

**Status: not yet confirmed as printed.** Maia printed and photographed a card, but it may have been a later download from the site. Before any photo is measured:

1. Compare the printed project's model with this file.
2. Confirm the slot mapping and which black was in slot 4.

If they differ, add the as-printed file here and bind the photos to it (plan v2, "Calibration handoff status").

Uncalibrated predictions for this design are saved in `predictions/` before any photo is read. The README there says how they were made.

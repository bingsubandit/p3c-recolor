# Redo the front photo of plate V piece V2 (APC_0042)

Why: the first clicks put the pin tops on the front edge, but this photo was taken from above, so the edge you see against the background is the back edge of each pin top. The site now knows both cases and picks the one that fits your clicks. The rules for accepting the result are in `README.md` (section "F rescue (registration amendment)").

## Steps

1. Open the site with `?debug` at the end of the address: `https://bingsubandit.github.io/p3c-recolor/?debug`.
2. Press "Calibrate for my filaments", then open "Plate photos (v3)" (under the title bar of the dialog).
3. In "Plate", choose "Print V, F re-click (camera above the pin tops)". Two slots appear: V1_F and V2_F. Use **V2_F**.
4. Press "Choose photo for V2_F" and pick the DNG `APC_0042`. The photo takes a few seconds to decode.
5. Click the corners in the order the page asks (the diagram shows the next one in red). Each click snaps to the real corner; drag a marker to fix it, "Undo" to go back, Alt-click to place a point without snapping.
   - 1 to 4: the base, front-left and front-right, each at the bottom (on the bed) and at the top.
   - 5: the top corner of the first black pin, on its LEFT side, at the BACK (the edge you see against the background above the pin).
   - 6: the same for the last black pin, on its RIGHT side.
   - 7: the first white pin, top corner on the LEFT, at the back.
   - 8: the last white pin, top corner on the RIGHT, at the back.
   - Then 4 check corners (c1 to c4): the bottom corners at the FRONT where the first and the last white pin meet the base, left and right edge of each.
6. When all 12 are placed the page says which of the two readings fits ("Scheme chosen: camera above the pin tops ..." is what we expect) and draws the window boxes on the photo. If it says neither fits, or both fit, re-click the corner it points to, zoomed in.
7. Look at every window box on the overlay. Each one must lie wholly inside its own part (the black and white pins, the skins and the tiles). If one sticks out, do not tick; tell us which.
8. Tick "I looked at the overlay: every window lies wholly inside its own part". The tick is needed: "Export clicks" stays grey without it, and clears if you move a point.
9. Press "Export clicks". The browser saves `V2_F.clicks.json` in your Downloads folder. Put it in `data/measurements/black_v/` (next to `clicks_V2.json`) and tell us; it is then measured with `black_v_measure.sim.ts` (unchanged) and scored in its own table "F rescued (registration amendment)". The T result already reported does not change.

Check errors must be 4 px or less; the page shows them.

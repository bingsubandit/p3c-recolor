# T2 test print: a wall over a backing, mixed walls, top-view K in W, light traps, slot check

File: `P3C test print T2 (wall over a backing).3mf` (Bambu Studio 2.9.2, P3C with 6 heads, one object of 50 parts, two pieces). Rebuild: `python3 project/test-prints/T2/t2_make.py [outdir]` from the repo root (needs the LFS file `project/test-prints/black-V/print/P3C black print V (app export).3mf`, used as the 6-head template). `t2_render.py` draws the top view, `t2_slice_check.py` reads a sliced G-code. Internal print, no predictions yet (pre-registered after T1 is scored). Headless slice (CLI, Dec 12): exit 0, 43 layers, estimated 1 h 30 m (model 1 h 23 m), C 2.4 g, M 0.3 g, Y 3.1 g, K 14.2 g, W 8.0 g, pink 0.3 g (with flush and tower).

**Slots: 1 Cyan (Snapmaker CMYK PLA), 2 Magenta, 3 Yellow, 4 Black (Overture opaque), 5 White (Bambu), 6 premixed pink #F9B2DC (slot check only).** Mixed slots made by Studio (nothing to load): 7 YW50 (Y 50, W 50), 8 CY50 (C 50, Y 50), 9 CW50 (C 50, W 50), 10 KW2 (K 2, W 98), 11 KW5 (K 5, W 95), 12 KW10 (K 10, W 90). Process: the default "0.20mm CMYK" (0.2 mm layers, 3 walls arachne, 5 % infill, top 5, bottom 3, prime volume Saving), flush into infill off. Per part: solid parts 100 % zig-zag with 60 top and bottom shell layers; hollow units 3 walls, 0 % infill, top 5, bottom 3. Prime tower at (20, 20). No brim.

## Geometry (bed mm; z up; every face z 1 to 7; K base 1 mm; units 12 x 8)

Piece A, 120 x 32 mm, base x 68-188, y 100-132; units 12 mm, 2 mm apart, front y 106-114, from x 73: W pin; Y hollow; Y over W; Y over K; YW50 hollow; CY50 hollow; Y nub 20 (y 106-126); K pin (x 171-183).

Piece B, 110 x 45 mm, base x 73-183, y 144-189; six columns of 12 mm at x 78 + 17.6 i. Front row y 150-158: W pin; C hollow; C over W; C over K; CW50 hollow; K pin (x 166-178). Middle row y 162.5-170.5 (tiles over W blocks): KW2, KW5, KW10 at 0.20 mm (block z 1-6, tile z 6-7), then the same three at 0.12 mm (block z 1-7, tile z 7-8). Back row y 175-183: slot checks 1 to 6 (15 x 8 mm, x 78 + 17 i). Every unit with positions, slot, role and suggested windows: `layout.json`.

Pieces are 12 mm apart; nothing stands within 10 mm of a W pin (the nearest is 18 mm away, the A-B gap is 12 mm to a base edge, 18 mm to the W pin of B).

**Wall trio (Y on A, C on B).** One shell mesh for all three: outer 12 x 8 x 6 mm, side and front/back walls 1.26 mm (3 loops of 0.42), floor 0.6 mm, cap 1.0 mm (5 layers), a closed void 9.48 x 5.48 x 4.4 mm inside. The void is left as air (hollow), or filled by a separate solid W core, or a solid K core (same part settings as the pins). So the wall, floor and cap are identical in the three. Front windows (suggested in layout.json): 6 mm wide, z 2.5 to 4.5.

**Hollow units (YW50, CY50, CW50, Y nub 20).** Plain boxes in the slot, walls 3, 0 % infill, cap 5 layers, floor 3: really hollow. The Y nub is 20 mm deep (y 106-126) and the same height.

**K pins (light traps).** Unit outline 12 x 8 x 6 mm (the part runs from z 0 to 7; the base is cut out under it). Two traps of 2.5 mm: from the top face at x +3 mm, y centre (cylinder 5.8 mm, cone 1.2 mm, tip at the bed plane z 0: 7.0 mm to the tip, 6.8 mm open because the first 0.2 mm layer is solid); from the front face at x +9 mm, z 4 (same depth along y, tip 1 mm before the back face). Made as 0.2 mm voxels (the layer height), so the stepped cone is what the slicer sees. The checked G-code has no extrusion inside either hole.

**Tiles and swatches.** Tiles are 12 x 8 mm, 1 mm of the mixed slot over a W block. At 0.12 mm the range z 7-8 in `Metadata/layer_config_ranges.xml` (object 1, layer_height 0.12) gives 8 layers: top at z 7.96. Slot checks: 15 x 8 mm, 1 mm tall (z 1-2) on the K base, each in its slot, with its digit (3 x 5 cells of 1 mm, 0.6 mm raised, same filament) at the right end; the colour window is the left 9 mm.

## Design checklist (`docs/bambu-studio-notes.md`)

- Every surface type the question needs: front walls over air, W and K; flat tops of K-in-W at two layer heights; no roofs or banding asked.
- Anything in the filament under test has a reason: shells and cores are the object; pins, blocks and base are references; the base is K, 1 mm.
- Base to handle each piece by: plain rounded rectangle (4 mm radius), 120 x 32 and 110 x 45 mm.
- Pieces at most 130 mm: 120 and 110 (checker prints no warning).
- A W pin and a K pin in every piece, unit outline, ends of the front row.
- Nothing removed that a measurement needs; no repeats.
- Nothing taller than 2x its neighbours (all faces 7 mm top; the 0.12 tiles 8 mm).

## Checks to do in Studio (Maia)

Slot colours 1-6 (6 is the pink); mixed list 7-12 equal to the table above (ratios 0.50/0.50, 0.02/0.98, 0.05/0.95, 0.10/0.90); the layer range 0.12 mm at z 7-8 (preview shows 8 thin layers on the last three tiles, 43 layers in all); the traps open in the layer preview (no filament inside the K pins' holes); estimated time about 1 h 30 m; no custom "project inside preset" printer. The 5 % infill must not appear anywhere.

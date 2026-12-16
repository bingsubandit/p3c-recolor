# Sliced composition of the Dec 13 card (stage 2 S2)

Source: `bambu-studio-cli --slice 0` (BambuStudio 02.09.02.62, headless, the bwrap wrapper of `tools/install_bambu_studio.sh`) on `p3c_calibration_card.3mf` (sha256 `b24ae41f...`, file as printed); `python3 tools/gcode_check.py plate_1.gcode --cells layout.json --json sliced_cells.json`. The G-code is not committed. Slice time 2 h 19 m 41 s, same as `slice_result.json`.

Method: the outer-wall loops of the front face inside each cell window (layers by mid height, about 49 per cell). Each tool's sub-layer height is the `; LAYER_HEIGHT:` the slicer wrote (resolution 0.01 mm, 5 % of a layer); fraction = its length-weighted mean over the sum. Back face identical to the front in all 25 regions. Every layer of a cell has the same split (one distinct height per tool). K strips: slot 4 only, W strips: slot 5 only, 0.20 mm.

Development data (the card is opened): this table informs no setting. Fractions are of component thickness, not of volume. `extrusion share` is the share of the extruded E of the three-loop face; it is NOT a height measure (line area is nonlinear in height, and the filament flow ratios differ: 0.931 for slots 1, 3, 5, 0.98 for slots 2, 4), shown only so nobody reads it as the ratio.

Result: sliced equals intended in all 16 cells (largest deviation 0.0000). The G-code states heights to 0.01 mm, so a true deviation under about 0.025 in a ratio would not show; what the slicer wrote is exactly the intended split, with no minimum sub-layer applied. The 15 % black share is a 0.03 mm sub-layer; the slicer wrote it without merging or dropping.

| region | intended                | sliced                  | max abs dev | heights mm        | extrusion share         |
| ------ | ----------------------- | ----------------------- | ----------- | ----------------- | ----------------------- |
| cell1  | M1.0000                 | M1.0000                 | 0.0000      | M0.20             | M1.0000                 |
| cell2  | Y1.0000                 | Y1.0000                 | 0.0000      | Y0.20             | Y1.0000                 |
| cell3  | K0.1500 W0.8500         | K0.1500 W0.8500         | 0.0000      | K0.03 W0.17       | K0.1500 W0.8500         |
| cell4  | M0.3500 Y0.5000 K0.1500 | M0.3500 Y0.5000 K0.1500 | 0.0000      | M0.07 Y0.10 K0.03 | M0.3473 Y0.4961 K0.1566 |
| cell5  | M0.1500 Y0.1500 W0.7000 | M0.1500 Y0.1500 W0.7000 | 0.0000      | M0.03 Y0.03 W0.14 | M0.1447 Y0.1447 W0.7106 |
| cell6  | Y0.8500 K0.1500         | Y0.8500 K0.1500         | 0.0000      | Y0.17 K0.03       | Y0.8434 K0.1566         |
| cell7  | M0.8500 K0.1500         | M0.8500 K0.1500         | 0.0000      | M0.17 K0.03       | M0.8434 K0.1566         |
| cell8  | K0.4500 W0.5500         | K0.4500 W0.5500         | 0.0000      | K0.09 W0.11       | K0.4500 W0.5500         |
| cell9  | C1.0000                 | C1.0000                 | 0.0000      | C0.20             | C1.0000                 |
| cell10 | C0.3500 M0.3500 Y0.3000 | C0.3500 M0.3500 Y0.3000 | 0.0000      | C0.07 M0.07 Y0.06 | C0.3500 M0.3500 Y0.3000 |
| cell11 | C0.8500 K0.1500         | C0.8500 K0.1500         | 0.0000      | C0.17 K0.03       | C0.8434 K0.1566         |
| cell12 | C0.1500 M0.7000 Y0.1500 | C0.1500 M0.7000 Y0.1500 | 0.0000      | C0.03 M0.14 Y0.03 | C0.1500 M0.7000 Y0.1500 |
| cell13 | C0.5000 M0.3500 Y0.1500 | C0.5000 M0.3500 Y0.1500 | 0.0000      | C0.10 M0.07 Y0.03 | C0.5000 M0.3500 Y0.1500 |
| cell14 | C0.1500 M0.2000 Y0.6500 | C0.1500 M0.2000 Y0.6500 | 0.0000      | C0.03 M0.04 Y0.13 | C0.1500 M0.2000 Y0.6500 |
| cell15 | C0.2500 M0.3500 W0.4000 | C0.2500 M0.3500 W0.4000 | 0.0000      | C0.05 M0.07 W0.08 | C0.2449 M0.3428 W0.4124 |
| cell16 | C0.6000 M0.2500 Y0.1500 | C0.6000 M0.2500 Y0.1500 | 0.0000      | C0.12 M0.05 Y0.03 | C0.6000 M0.2500 Y0.1500 |

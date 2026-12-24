# Slice check of the flat top print (2026-12-23)

`bambu-studio-cli` 02.09.02.62, headless, exit 0. Read from the G-code by `project/research/s3b-flat-tops/flat_read.py`; per tile and layer in `slice.json`. `tools/check_3mf.py`: OK, no warning.

- **Tiles (21):** 10 layers each. In every layer the filaments lie in slot order, lowest slot first, and every sub-layer has its share of 0.2 mm within the G-code's 0.01 mm. No other filament prints inside any tile.
- **Solid:** plastic laid down is 92 to 97 % of a tile's volume, 97 to 99 % in the white strips. Features: walls, internal solid infill, bottom and top surface. No sparse infill, so none is merged; no bridge, no support.
- **White strips (3):** white alone from the first layer to the top. **Black lines:** black alone.
- **Time and material:** 1 h 22 m 7 s in total (printing 1 h 14 m 53 s), 13 layers, 53 tool changes. C 1.52, M 1.75, Y 1.31, K 10.16, W 7.89 g: 22.63 g including purge and tower.
- The reader was given a wrong recipe and two swapped tiles as a test and reported both.

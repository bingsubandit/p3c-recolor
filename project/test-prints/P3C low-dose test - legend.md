# P3C low-dose test: what each nub is

Same layout in both files. Rows are read left to right from the front of the plate, lowest X first, same as the last print. In each mix the second filament is the small dose. Stacking in each layer goes by slot number (C1 M2 Y3 K4 W5, higher on top), so the small dose is on top for Y+K and C+M and underneath for the rest.

Files: default = your settings with flush into infill off; lowretract = the same with retraction set to 0.05 mm for every filament.

## Row 1 (back)

1. Y+K 2% K
2. Y+K 5% K
3. Y+K 10% K
4. Y+K 20% K
5. W+K 2% K
6. W+K 5% K
7. W+K 10% K
8. W+K 20% K
9. C
10. M
11. Y
12. K
13. W

## Row 2 (middle)

1. W+M 2% M
2. W+M 5% M
3. W+M 10% M
4. W+M 20% M
5. W+C 2% C
6. W+C 5% C
7. W+C 10% C
8. W+C 20% C
9. Y+C 2% C
10. Y+C 5% C
11. Y+C 10% C
12. Y+C 20% C
13. W reference

## Row 3 (front)

1. C+M 2% M
2. C+M 5% M
3. C+M 10% M
4. C+M 20% M
5. C
6. M
7. Y
8. K
9. W
10. W
11. Y
12. W
13. Y


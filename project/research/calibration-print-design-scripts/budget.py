"""Rough print-time / filament budget for the recommended plate vs the current banded plate.
Time per layer = tool changes x T_TC + extrusion path / speed. Path for a mixed part is multiplied by its
number of components (one sub-layer pass each). Rough: verify by slicing."""

T_TC = 9.0  # s per change: 4 s switch + ~35 mm3 prime at <=12 mm3/s + travel
PURGE = 35.0  # mm3 per change
V_OUT, V_IN, V_FILL = 60, 150, 200
NCOMP = 2.3  # mean components per mix


def tower_layer(perim, loops, ncomp):
    return (perim * ncomp) / V_OUT + (perim * (loops - 1) * ncomp) / V_IN


def solid(area, v=V_FILL):
    return area / 0.42 / v


def est(name, zones, n_units, base_area, extra_mm3=0):
    t = 0
    vol = 0
    changes = 0
    for h, P, nfil, per_unit_s, per_unit_mm3 in zones:
        L = round(h / P)
        t += L * (max(nfil - 1, 0) * T_TC + n_units * per_unit_s)
        changes += L * max(nfil - 1, 0)
        vol += n_units * per_unit_mm3
    tb = 5 * (solid(base_area) + 10)
    t += tb
    vol += base_area * 1.0 + extra_mm3 + changes * PURGE
    print(
        f"{name}: {t/3600:.2f} h (+~10 min start), {vol*1.24/1000:.0f} g incl. {changes*PURGE*1.24/1000:.0f} g purge, {changes} tool changes"
    )


# recommended: unit 10.5 x 8, pitch 12, 20 units
U_PER = 2 * (10.5 + 8)
est(
    "RECOMMENDED (20 units)",
    [
        (2.5, 0.2, 5, solid(10.5 * 8) + 0.5 + (5.25 * NCOMP) / V_OUT, 10.5 * 8 * 2.5),  # K-core zone + skins
        (4.5, 0.2, 5, solid(10.5 * 8) + 0.5 + (5.25 * NCOMP) / V_OUT, 10.5 * 8 * 4.5),  # W-core zone + skins
        (4.0, 0.2, 5, tower_layer(U_PER, 3, NCOMP) + 0.3, U_PER * 1.26 * 4),  # normal wall zone
        (
            4.0,
            0.2,
            5,
            tower_layer(U_PER * 0.7, 3, NCOMP) + solid(10.5 * 4) * NCOMP * 0.3 + 0.3,
            U_PER * 0.7 * 1.26 * 4 + 10.5 * 4 * 1.0,
        ),  # roof + flat top
    ],
    20,
    250 * 28,
    extra_mm3=4 * 32 * 12 * 1.8 + 19 * 1.5 * 3 * 15,
)
# current banded plate: 26 cylinders d12, 3 walls, K3/W7 bands, colour 8 + cone 6, two tiers (back row raised 25 mm)
import math

P = math.pi * 12
est(
    "CURRENT banded (26 nubs, 2 tiers)",
    [
        (3, 0.2, 1, tower_layer(P, 3, 1), P * 1.26 * 3),
        (7, 0.2, 1, tower_layer(P, 3, 1), P * 1.26 * 7),
        (8, 0.2, 5, tower_layer(P, 3, NCOMP), P * 1.26 * 8),
        (6, 0.2, 5, tower_layer(P * 0.6, 3, NCOMP), P * 0.6 * 1.26 * 6),
    ],
    13,
    193 * 35,
    extra_mm3=193 * 15 * 25 * 0.25,
)
print(
    "(current: second tier repeats the same zones 25 mm higher -> x2 multi-filament layers)"
)
est(
    "CURRENT banded, both tiers",
    [
        (3, 0.2, 1, tower_layer(P, 3, 1), P * 1.26 * 3),
        (7, 0.2, 1, tower_layer(P, 3, 1), P * 1.26 * 7),
        (8, 0.2, 5, tower_layer(P, 3, NCOMP), P * 1.26 * 8),
        (6, 0.2, 5, tower_layer(P * 0.6, 3, NCOMP), P * 0.6 * 1.26 * 6),
        (3, 0.2, 1, tower_layer(P, 3, 1), P * 1.26 * 3),
        (7, 0.2, 1, tower_layer(P, 3, 1), P * 1.26 * 7),
        (8, 0.2, 5, tower_layer(P, 3, NCOMP), P * 1.26 * 8),
        (6, 0.2, 5, tower_layer(P * 0.6, 3, NCOMP), P * 0.6 * 1.26 * 6),
    ],
    13,
    193 * 35,
    extra_mm3=193 * 15 * 25 * 0.25,
)
est(
    "RECOMMENDED + 0.08 band (2.5 mm)",
    [
        (2.5, 0.2, 5, solid(10.5 * 8) + 0.5, 10.5 * 8 * 2.5),
        (4.5, 0.2, 5, solid(10.5 * 8) + 0.5, 10.5 * 8 * 4.5),
        (4.0, 0.2, 5, tower_layer(U_PER, 3, NCOMP) + 0.3, U_PER * 1.26 * 4),
        (2.5, 0.08, 5, tower_layer(U_PER, 3, NCOMP) + 0.3, U_PER * 1.26 * 2.5),
        (
            4.0,
            0.2,
            5,
            tower_layer(U_PER * 0.7, 3, NCOMP) + solid(10.5 * 4) * NCOMP * 0.3 + 0.3,
            U_PER * 0.7 * 1.26 * 4 + 10.5 * 4 * 1.0,
        ),
    ],
    20,
    250 * 28,
    extra_mm3=4 * 32 * 12 * 1.8,
)

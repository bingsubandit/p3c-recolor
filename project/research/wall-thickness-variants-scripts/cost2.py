"""Rough time/filament model (constants of calibration-print-design-scripts/budget.py), applied to the current
generator geometry (2 pieces x 11 units, 10.5 x 8 units, 1.1 mm pins alternating K/W, z 1-13)."""

T_TC = 9.0
PURGE = 35.0
V_OUT, V_IN, V_FILL = 60, 150, 200
NCOMP = 2.3
RHO = 1.24
NU = 22
NPIN = 24
UW, UD = 10.5, 8.0
PER = 2 * (UW + UD)
LAYER = 0.2


def solid_s(area, ncomp=1):
    return area / 0.42 / V_FILL * ncomp


def tower_s(loops):
    return PER * NCOMP / V_OUT + PER * (loops - 1) * NCOMP / V_IN


SEC = {  # per-unit per-layer seconds, per-unit mm3 per mm of height
    "skins0.42": (solid_s(UW * (UD - 0.42)) + 0.5 + UW * NCOMP / V_OUT, UW * UD),
    "skins0.84": (
        solid_s(UW * (UD - 0.84)) + 0.5 + UW * NCOMP / V_OUT + UW * NCOMP / V_IN,
        UW * UD,
    ),
    "skins1.26": (
        solid_s(UW * (UD - 1.26)) + 0.5 + UW * NCOMP / V_OUT + 2 * UW * NCOMP / V_IN,
        UW * UD,
    ),
    "skins2.52": (
        solid_s(UW * (UD - 2.52)) + 0.5 + UW * NCOMP / V_OUT + 5 * UW * NCOMP / V_IN,
        UW * UD,
    ),
    "cav1": (tower_s(1) + 0.3, PER * 0.42),
    "cav3": (tower_s(3) + 0.3, PER * 1.26),
    "cav4": (tower_s(4) + 0.3, PER * 1.68),
    "cav6": (tower_s(6) + 0.3, PER * 2.52),
    "solid": (solid_s(UW * UD, NCOMP) + tower_s(2) * 0.5 + 0.3, UW * UD),
    "roof+top": (
        tower_s(3) * 0.8 + solid_s(UW * 4) * NCOMP * 0.3 + 0.3,
        PER * 0.8 * 1.26 + UW * 4 * 0.25,
    ),
}
PIN_S = 0.25
PIN_MM3 = 1.1 * UD


def plate(
    sections, nu=NU, npin=NPIN, nfil=5, base_area=2 * 130 * 22, extra_mm3=0, label=""
):
    t = 0
    vol = 0
    ch = 0
    for name, h in sections:
        L = round(h / LAYER)
        s, v = SEC[name]
        t += L * (max(nfil - 1, 0) * T_TC + nu * s + npin * PIN_S)
        ch += L * max(nfil - 1, 0)
        vol += nu * v * h + npin * PIN_MM3 * h
    t += 5 * (solid_s(base_area) + 10)
    vol += base_area * 1.0 + extra_mm3 + ch * PURGE
    return dict(
        label=label,
        h=sum(h for _, h in sections) + 1,
        hours=t / 3600,
        grams=vol * RHO / 1000,
        purge_g=ch * PURGE * RHO / 1000,
        changes=ch,
    )


CUR = [("skins0.42", 4), ("cav3", 4), ("roof+top", 4)]
WEDGE = 4 * 5 * 6 * 16 * 0.8  # wedge tiles mm3 (approx)
if __name__ == "__main__":
    for lab, secs in [
        ("current v3", CUR),
        ("+2-loop skins", CUR + [("skins0.84", 4)]),
        ("+1-loop cavity", CUR + [("cav1", 4)]),
        ("+both", CUR + [("skins0.84", 4), ("cav1", 4)]),
        ("+3-loop skins", CUR + [("skins1.26", 4)]),
        ("+2.5 mm skins", CUR + [("skins2.52", 4)]),
        ("+4-loop cavity", CUR + [("cav4", 4)]),
        ("+6-loop cavity", CUR + [("cav6", 4)]),
        ("+solid section", CUR + [("solid", 4)]),
    ]:
        r = plate(secs, extra_mm3=WEDGE, label=lab)
        print(
            f"{lab:18s} unit {r['h']:.0f} mm  {r['hours']:.2f} h  {r['grams']:.0f} g (purge {r['purge_g']:.0f} g)"
        )

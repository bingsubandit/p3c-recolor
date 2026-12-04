"""Exploratory tables for lateral-bleed coupon A from bleed_exploratory.py output (post hoc; no verdict).
Usage (repo root): python3 -I data/measurements/scripts/bleed_expl_report.py EXPL.json OUT.md"""

import json
import sys

import numpy as np

RAW = ["1top", "2top", "4front", "5front", "5top", "6front", "6top"]
JPG = ["7front", "7top", "8front", "8top"]
PINS = [
    ("W pin 1.1 [C|C]", "inset"),
    ("W pin 3 [C|C]", "inset"),
    ("W pin 6 [C|C]", "inset"),
    ("W pin 12 [C|C]", "inset"),
    ("W pin 3 [M|M]", "inset"),
    ("W pin 3 [Y|Y]", "inset"),
]
PRED = {
    "W pin 1.1 [C|C]": 13.82,
    "W pin 3 [C|C]": 6.20,
    "W pin 6 [C|C]": 3.10,
    "W pin 12 [C|C]": 1.43,
    "W pin 3 [M|M]": 7.12,
    "W pin 3 [Y|Y]": 2.47,
}


def main():
    d = json.load(open(sys.argv[1]))
    rows = d["rows"]

    def g(f, k, sp):
        h = "top" if "top" in f else "wall"
        return [
            r for r in rows if r["face"] == f and r["id"] == "A|%s|%s|%s" % (k, sp, h)
        ][0]

    o = [
        "",
        "## Lateral-bleed coupon A: EXPLORATORY (post hoc, data already seen, cannot confirm or reject the pre-registration)",
        "",
        "Made after the pre-registered result (INCONCLUSIVE, controls fail). Same windows and masks, nothing moved or tuned; tables are exploratory, there is no verdict here. "
        "Lighting correction: per channel, divide the reading by the white paper beside the strip at the same position along the strip (patch 26 px wide, shifted right of the strip), relative to the paper beside the W block; the W block is then set to its 1D value. "
        "The paper is a different plane from the pins, so this is an approximation. The correction uses no pin reading. Black is a separate model issue (K controls are not expected to pass from lighting alone). "
        "JPG faces (IMG_2800, IMG_2801) are Display P3 JPEG converted to linear sRGB, tone-mapped by the phone, so they are less trustworthy than RAW.",
        "",
        "### Lighting flatness: W 12 mm centre3 control (D1 vs 1D) and K readings, before (norm) and after (corr) the paper correction",
        "",
        "| Face | W12c3 / W block (r g b) | paper(55 mm)/paper(7.5 mm) (r g b) | W12c3 D1 norm -> corr | K pin D1 norm -> corr | K block D1 norm -> corr |",
        "|---|---|---|---|---|---|",
    ]
    for f in RAW + JPG:
        w = g(f, "W pin 12 [C|C]", "centre3")
        wb = g(f, "W block", "centre6")
        pr = np.array(w["paper"]) / np.array(wb["paper"])
        kp = g(f, "K pin 3 [C|M]", "inset")
        kb = g(f, "K block", "centre6")
        o.append(
            "| %s | %s | %s | %.1f -> %.1f | %.1f -> %.1f | %.1f -> %.1f |"
            % (
                f,
                " ".join("%.3f" % x for x in w["ratio_raw"]),
                " ".join("%.3f" % x for x in pr),
                w["D1_norm"],
                w["D1_corr"],
                kp["D1_norm"],
                kp["D1_corr"],
                kb["D1_norm"],
                kb["D1_corr"],
            )
        )
    o += [
        "",
        "### Corrected D1 / D3 of the W pins per face (D1 vs 1D, D3 vs 3D), mean and sd over the 7 RAW faces, and over the 4 JPG faces",
        "",
        "| Window | pre-registered predicted D1 | "
        + " | ".join(RAW + JPG)
        + " | RAW mean D1 +- sd | RAW mean D3 +- sd | JPG mean D1 / D3 | closer to |",
        "|---|---|" + "---|" * (len(RAW + JPG) + 4),
    ]
    for k, sp in PINS + [("W pin 6 [C|C]", "centre3"), ("W pin 12 [C|C]", "centre3")]:
        d1 = [g(f, k, sp)["D1_corr"] for f in RAW + JPG]
        d3 = [g(f, k, sp)["D3_corr"] for f in RAW + JPG]
        r1, r3 = d1[:7], d3[:7]
        near = "3D" if np.mean(r3) < np.mean(r1) else "1D"
        o.append(
            "| %s %s | %.2f | %s | %.1f +- %.1f | %.1f +- %.1f | %.1f / %.1f | %s |"
            % (
                k,
                sp,
                PRED.get(k, 0.14 if sp == "centre3" and "12" in k else 1.77),
                " ".join("%.1f/%.1f" % (a, b) for a, b in zip(d1, d3)) + " |",
                np.mean(r1),
                np.std(r1, ddof=1),
                np.mean(r3),
                np.std(r3, ddof=1),
                np.mean(d1[7:]),
                np.mean(d3[7:]),
                near,
            )
            if False
            else "| %s %s | %s | %s | %.1f +- %.1f | %.1f +- %.1f | %.1f / %.1f | %s |"
            % (
                k,
                sp,
                PRED.get(k, "-"),
                " | ".join("%.1f / %.1f" % (a, b) for a, b in zip(d1, d3)),
                np.mean(r1),
                np.std(r1, ddof=1),
                np.mean(r3),
                np.std(r3, ddof=1),
                np.mean(d1[7:]),
                np.mean(d3[7:]),
                near,
            )
        )
    o += [
        "",
        "### Channel ratios inside the pins (raw reading, relative to the W block of the same photo: independent of the overall light level, sensitive only to colour casts of the lighting)",
        "",
        "rho_rg = (r/g)_pin / (r/g)_Wblock, rho_gb likewise. 1D value is 1.00 for all pins (plain white); 3D is from the 3D model. Mean +- sd over the 7 RAW faces; the 4 JPG faces in the last column.",
        "",
        "| Pin | rho_rg measured RAW | rho_rg 3D | rho_gb measured RAW | rho_gb 3D | JPG rho_rg / rho_gb |",
        "|---|---|---|---|---|---|",
    ]
    for k, sp in PINS + [("W pin 6 [C|C]", "centre3"), ("W pin 12 [C|C]", "centre3")]:

        def rr(f):
            r = g(f, k, sp)["ratio_raw"]
            return r[0] / r[1], r[1] / r[2]

        v = np.array([rr(f) for f in RAW])
        j = np.array([rr(f) for f in JPG])
        t = g("2top", k, sp)["ratio_3d"]
        o.append(
            "| %s %s | %.3f +- %.3f | %.3f | %.3f +- %.3f | %.3f | %.3f / %.3f |"
            % (
                k,
                sp,
                v[:, 0].mean(),
                v[:, 0].std(ddof=1),
                t[0] / t[1],
                v[:, 1].mean(),
                v[:, 1].std(ddof=1),
                t[1] / t[2],
                j[:, 0].mean(),
                j[:, 1].mean(),
            )
        )
    # Y|Y check
    o += [
        "",
        "### W pin 3 mm [Y|Y] (pre-registered cell: much darker than both models on the overhead photos)",
        "",
        "| Face | raw pin / W block (r g b) | paper at the pin / paper at the W block (r g b) | corrected D1 / D3 | 3D ratio (r g b) |",
        "|---|---|---|---|---|",
    ]
    for f in RAW + JPG:
        r = g(f, "W pin 3 [Y|Y]", "inset")
        wb = g(f, "W block", "centre6")
        o.append(
            "| %s | %s | %s | %.1f / %.1f | %s |"
            % (
                f,
                " ".join("%.3f" % x for x in r["ratio_raw"]),
                " ".join("%.3f" % (a / b) for a, b in zip(r["paper"], wb["paper"])),
                r["D1_corr"],
                r["D3_corr"],
                " ".join("%.3f" % x for x in r["ratio_3d"]),
            )
        )
    open(sys.argv[2], "w").write("\n".join(o) + "\n")


if __name__ == "__main__":
    main()

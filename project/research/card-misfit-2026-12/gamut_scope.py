#!/usr/bin/env python3
"""Which filament colours fall outside linear sRGB? For project/research/card-misfit-2026-12.md, section 4.

1. Published hexes (OpenPrintTag, filamentcolors.xyz): the share with a channel at 0, by hue. A hex is in gamut by
   construction, so a 0 is a clipped or a truly black channel, not an out-of-gamut reading.
2. Idealised spectra: logistic edges (dye-like long-pass, short-pass, band-pass, band-stop) between a floor and a
   ceiling reflectance, under D65 with the CIE 1931 observer (Wyman, Sloan and Shirley 2013, JCGT 2(2), multi-lobe
   fit), white-normalised. The spectrum shapes are an assumption; no filament spectrum was measured.
Run from the repo root. The sealed Bambu "PLA Palette" set is skipped by name and never printed.
"""

import colorsys
import json
import math

D65 = [
    49.98,
    54.65,
    82.75,
    91.49,
    93.43,
    86.68,
    104.86,
    117.01,
    117.81,
    114.86,
    115.92,
    108.81,
    109.35,
    107.80,
    104.79,
    107.69,
    104.41,
    104.05,
    100.00,
    96.33,
    95.79,
    88.69,
    90.01,
    89.60,
    87.70,
    83.29,
    83.70,
    80.03,
    80.21,
    82.28,
    78.28,
    69.72,
    71.61,
    74.35,
    61.60,
    69.89,
    75.09,
    63.59,
    46.42,
    66.81,
    63.38,
]
WL = [380 + 10 * i for i in range(41)]
TO_RGB = [
    [3.2404542, -1.5371385, -0.4985314],
    [-0.969266, 1.8760108, 0.041556],
    [0.0556434, -0.2040259, 1.0572252],
]
WHITE = [0.95047, 1.0, 1.08883]


def lobe(x, a, m, s1, s2):
    t = (x - m) / (s1 if x < m else s2)
    return a * math.exp(-0.5 * t * t)


def cmf(x):
    return (
        lobe(x, 1.056, 599.8, 37.9, 31.0)
        + lobe(x, 0.362, 442.0, 16.0, 26.7)
        + lobe(x, -0.065, 501.1, 20.4, 26.2),
        lobe(x, 0.821, 568.8, 46.9, 40.5) + lobe(x, 0.286, 530.9, 16.3, 31.1),
        lobe(x, 1.217, 437.0, 11.8, 36.0) + lobe(x, 0.681, 459.0, 26.0, 13.8),
    )


CMF = [cmf(x) for x in WL]


def lin_srgb(refl):
    xyz = []
    for k in range(3):
        n = sum(s * c[k] for s, c in zip(D65, CMF))
        xyz.append(WHITE[k] * sum(r * s * c[k] for r, s, c in zip(refl, D65, CMF)) / n)
    return [sum(m * v for m, v in zip(row, xyz)) for row in TO_RGB]


def edge(x, at, w):
    return 1 / (1 + math.exp(-(x - at) / w))


SHAPES = {
    "yellow (edge 490-520)": [
        lambda x, w, a=a: edge(x, a, w) for a in (490, 500, 510, 520)
    ],
    "orange (edge 540-570)": [
        lambda x, w, a=a: edge(x, a, w) for a in (540, 550, 560, 570)
    ],
    "red (edge 590-610)": [lambda x, w, a=a: edge(x, a, w) for a in (590, 600, 610)],
    "cyan (edge 560-590)": [
        lambda x, w, a=a: 1 - edge(x, a, w) for a in (560, 570, 580, 590)
    ],
    "blue (edge 490-520)": [
        lambda x, w, a=a: 1 - edge(x, a, w) for a in (490, 500, 510, 520)
    ],
    "green (band 490-580)": [
        lambda x, w, a=a, b=b: edge(x, a, w) * (1 - edge(x, b, w))
        for a, b in ((480, 570), (490, 580), (500, 580))
    ],
    "magenta (stop 490-590)": [
        lambda x, w, a=a, b=b: 1 - edge(x, a, w) * (1 - edge(x, b, w))
        for a, b in ((490, 580), (490, 600), (500, 590))
    ],
}


def spectra():
    print(
        "idealised spectra, ceiling 0.85; cases with a negative channel / cases (lowest value), by floor reflectance"
    )
    floors = (0.0, 0.02, 0.05, 0.10)
    print("%-24s" % "shape" + "".join("%22s" % ("floor %.2f" % f) for f in floors))
    for name, fs in SHAPES.items():
        row = "%-24s" % name
        for lo in floors:
            low = []
            for f in fs:
                for w in (5, 10, 15, 20):
                    v = lin_srgb([lo + (0.85 - lo) * f(x, w) for x in WL])
                    c = min(range(3), key=lambda k: v[k])
                    low.append((v[c], "RGB"[c]))
            neg = [q for q in low if q[0] < 0]
            m = min(low)
            row += "%22s" % ("%d/%d (%s %+.3f)" % (len(neg), len(low), m[1], m[0]))
        print(row)


def published():
    hues = [
        ("red", 345, 20),
        ("orange", 20, 45),
        ("yellow", 45, 70),
        ("green", 70, 165),
        ("cyan", 165, 200),
        ("blue", 200, 260),
        ("purple, magenta", 260, 345),
    ]
    for path in ("app/public/openprinttag-full.json", "app/public/filamentcolors.json"):
        j = json.load(open(path))
        count = {}
        for e in j["entries"]:
            brand, name, hx = j["brands"][e[0]], e[2], e[3]
            if "palette" in name.lower() or (
                "bambu" in brand.lower() and "cmyk" in name.lower()
            ):
                continue
            r, g, b = (int(hx[i : i + 2], 16) for i in (0, 2, 4))
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            h *= 360
            if s < 0.3 or v < 0.3:
                k = "grey, pale or dark"
            else:
                k = next(
                    n for n, a, z in hues if (a <= h < z if a < z else h >= a or h < z)
                )
            t = count.setdefault(k, [0, 0])
            t[0] += 1
            t[1] += min(r, g, b) == 0
        print(path)
        for k, (n, z) in sorted(count.items()):
            print(
                "  %-20s n %5d   a channel at 0: %4d (%2.0f %%)"
                % (k, n, z, 100 * z / n)
            )


spectra()
published()

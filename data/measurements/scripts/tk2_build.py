# builds README section + measurements.json entries from tk2_nub_results.json, tk2_wedge_results.json, tk2_wedge_agg.json
import sys, os, json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from colorlib import de00
from tk2_wgeom import TILES

OUT = sys.argv[1]
N = json.load(open(f"{OUT}/tk2_nub_results.json"))
R = N["results"]
Q = N["quality"]
W = json.load(open(f"{OUT}/tk2_wedge_results.json"))
WS = W["sharp"]
WB = W["blurry"]
AG = json.load(open(f"{OUT}/tk2_wedge_agg.json"))
DATE = "2026-12-03"
PRINT = "P3C translucent black test v2"
f1 = lambda l: " ".join(f"{x:.1f}" for x in l)
f3 = lambda l: ", ".join(f"{x:.3f}" for x in l)
MAP = {
    "af99363e": "IMG_2795",
    "cf7c8e04": "IMG_2794",
    "0ee92a49": "IMG_2793",
    "584a6502": "IMG_2792",
    "33414bf0": "IMG_2791",
    "e593bd78": "IMG_2790",
    "733404fe": "IMG_2789",
    "c387d498": "IMG_2788",
    "1d759c05": "IMG_2797",
    "bd07b46f": "IMG_2796",
    "54aebdd8": "IMG_2798",
}
LEG = {"B": "M+K5 M+K10 M+K20 M+K35 Y+K5 Y+K10 Y+K20 Y+K35 Navy Forest W".split()}
RECIPE = {
    "C+K35": "C 65% K 35%",
    "C+K20": "C 80% K 20%",
    "C+K10": "C 90% K 10%",
    "C+K5": "C 95% K 5%",
    "K50+W": "K 50% W 50%",
    "K35+W": "K 35% W 65%",
    "K20+W": "K 20% W 80%",
    "K10+W": "K 10% W 90%",
    "K5+W": "K 5% W 95%",
    "K solid (12 walls)": "K 100% translucent, 12 walls (legend nub 3)",
    "K (3 walls)": "K 100% translucent, 3 walls (legend nub 2)",
    "W": "W 100%",
    "M+K5": "M 95% K 5%",
    "M+K10": "M 90% K 10%",
    "M+K20": "M 80% K 20%",
    "M+K35": "M 65% K 35%",
    "Y+K5": "Y 95% K 5%",
    "Y+K10": "Y 90% K 10%",
    "Y+K20": "Y 80% K 20%",
    "Y+K35": "Y 65% K 35%",
    "Navy C85M10K5": "C 85% M 10% K 5%",
    "Forest C55Y40K5": "C 55% Y 40% K 5%",
}
ROW = {
    "B": dict(side="33414bf0", m45="584a6502", top="0ee92a49"),
    "A": dict(side="c387d498", m45="733404fe", top="e593bd78"),
}
entries = []


def add(photo, swatch, recipe, meas, variant, note=None, **kw):
    e = dict(
        print=PRINT,
        date=DATE,
        photo=photo,
        swatch=swatch,
        recipe=recipe,
        measured=meas,
        predicted=None,
        dE=None,
        variant=variant,
        source=[
            "measurements/scripts/tk2_measure.py, tk2_wedge.py, tk2_build.py (Dec 3)"
        ],
    )
    if note:
        e["note"] = note
    e.update(kw)
    entries.append(e)


RLAB = {"wall": "wall (mid-wall)", "slope": "slope (45 deg cone)", "top": "flat top"}
for p, g in R.items():
    for reg, d in g["regions"].items():
        for nm, e in d.items():
            ph = f"{g['img']} ({p}, {g['kind']}), row {g['row']}"
            pp = e["p"]
            pm = e["med"]
            add(
                ph,
                f"Row {g['row']} {nm}",
                RECIPE[nm],
                dict(srgb=pp["srgb"], lin=pp["Wnub"]["lin"], lab=pp["Wnub"]["lab"]),
                f"{RLAB[reg]} box, mean of 10th-50th luminance percentile pixels (glare-resistant); normalized to the row's white-reference nub (same region type) x0.85",
                median=dict(
                    srgb=pm["srgb"], lin=pm["Wnub"]["lin"], lab=pm["Wnub"]["lab"]
                ),
                norm_white_base_local=dict(
                    lin=pp["base"]["lin"], lab=pp["base"]["lab"]
                ),
                norm_paper_local=dict(lin=pp["paper"]["lin"], lab=pp["paper"]["lab"]),
                raw_lab=pp["raw"]["lab"],
                box_clip_frac=e["clip"],
                region=reg,
                view=g["kind"],
                legend_recipe_note="Row A is photographed rotated 180 deg: photo order left to right = "
                + ", ".join(R[ROW["A"]["side"]]["regions"]["wall"])
                if g["row"] == "A"
                else None,
            )
for p, g in WS.items():
    for k, t in g["tiles"].items():
        tile, st = k.split("|")
        add(
            f"{g['img']} ({p}, wedge, sharp)",
            f"wedge tile {tile} mm over {st} strip"
            if tile != "bare"
            else f"wedge bare (0 mm) {st} strip",
            f"translucent black {tile} mm over {st} backing"
            if tile != "bare"
            else f"{st} backing strip, no tile",
            dict(srgb=t["p"]["srgb"], lin=t["p"]["lin"], lab=t["p"]["lab"]),
            "box 60x16 thumb px (about 3 strip-widths long, several zig-zag infill periods); 10th-50th percentile mean; normalized to white paper box above the wedge (same x) x0.9",
            median=dict(
                srgb=t["med"]["srgb"], lin=t["med"]["lin"], lab=t["med"]["lab"]
            ),
            raw_lab=t["p"]["lab_raw"],
            paper_srgb=t["p"]["paper_srgb"],
            box_clip_frac=t["clip"],
        )
    for st, nz in g["noise_4p8"].items():
        add(
            f"{g['img']} ({p}, wedge, sharp)",
            f"noise floor 4.8 mm tile, {st} strip",
            "4 sub-boxes 26 thumb px wide across the 4.8 mm tile",
            None,
            "sub-box spread on one tile, paper normalized",
            noise=nz,
        )
for t in TILES[:-1]:
    for s in "YMC":
        a = AG["dE"][f"{t}|{s}"]
        add(
            "IMG_2796 + IMG_2797 (mean) and IMG_2798 separately",
            f"wedge tile {t} mm: {s} strip vs W strip",
            f"translucent black {t} mm",
            None,
            "dE00 between colour strip and white strip over the same tile, paper-normalized Lab, 10-50 pct stat",
            dE=a["mean2"],
            dE_spread_2796_2797=a["spread2"],
            dE_per_photo=a["per_photo"],
            dE_median_stat_per_photo=a["per_photo_median_stat"],
            dE_mean3=a["mean3"],
            dE_range3=a["range3"],
        )
for p, b in WB.items():
    add(
        f"{b['img']} ({p}, wedge, blurry)",
        "whole wedge",
        "all tiles",
        None,
        "edge-width blur metric (photoQuality.ts edgeWidth port)",
        note="UNUSABLE for measurement: out of focus (focus on the paper edge), strip edges smeared over %s px = %.2f-%.2f of a 4 mm strip pitch (%s px); sharp wedge photos 0.06-0.12. Not measured."
        % (
            f"{min(x for x in b['edge_px_windows'] if x)}-{max(x for x in b['edge_px_windows'] if x)}",
            min(x for x in b["edge_px_windows"] if x) / b["strip_pitch_px_est"],
            max(x for x in b["edge_px_windows"] if x) / b["strip_pitch_px_est"],
            b["strip_pitch_px_est"],
        ),
        edge_px_windows=b["edge_px_windows"],
    )
for p, q in Q.items():
    add(
        f"{q['img']} ({p})",
        "photo quality (photoQuality.ts logic, Python port)",
        "n/a",
        None,
        "thresholds from QUALITY in app/src/lib/calibration/photoQuality.ts",
        quality=q,
    )
add(
    "Maia, in person, Dec 3",
    "wedge visual observation",
    "translucent black tiles",
    None,
    "by eye",
    note="Backing colour not visible at 4.8 mm, very faintly visible at 3.2 mm, clearly visible at 2.4 mm.",
)
json.dump(entries, open(f"{OUT}/new_entries.json", "w"), indent=1)
# ---------- README
L = []
L.append(
    "## 11. P3C translucent black test v2 (SUNLU Transparent Mist Black in slot 4). Date: 2026-12-03\n"
)
L.append(
    "- Files: `project/calibration/P3C translucent black test v2 - legend.md` (generator `calibration/generators/tk2_make.py`)"
)
L.append(
    "- Photos (originals with EXIF, byte-identical to the display copies): row B top-down IMG_2793 (0ee92a49), row B ~45 deg IMG_2792 (584a6502), row B side IMG_2791 (33414bf0), row A top-down IMG_2790 (e593bd78), row A ~45 deg IMG_2789 (733404fe), row A side IMG_2788 (c387d498); sharp wedge IMG_2796 (bd07b46f), IMG_2797 (1d759c05), IMG_2798 (54aebdd8). Blurry wedge IMG_2794 (cf7c8e04) and IMG_2795 (af99363e): unusable, not measured. Hearth ids in `scripts/tk2_measure.py` / `tk2_wedge.py`."
)
L.append(
    "- Row A is rotated 180 deg in every photo. Photo order left to right (verified from the image content): C+K35, C+K20, C+K10, C+K5 (4 blue nubs), K50+W, K35+W, K20+W, K10+W, K5+W (5 greys, darkest to lightest), then two dark nubs, then W. The left dark nub is opaque and dark: K solid (12 walls); the right one is see-through and silvery: K 3 walls. Row B is in legend order (M+K5..35, Y+K5..35, Navy, Forest, W). Verified by colour: 4 magentas getting more purple/darker to the right, 4 yellows getting more olive, blue, green, white."
)
L.append(
    "- Method: EXIF-transposed full-resolution photos, hand-placed boxes (overlays in `overlays/tk2_*_overlay.png`; geometry in `scripts/tk2_geom.py`, `tk2_wgeom.py`). Each stat is the mean of the 10th-50th luminance percentile pixels (glare-resistant, because this filament is glossy) and also the median; reported Lab uses the percentile stat unless a column says median. sRGB stat -> linear -> normalization -> Lab (colorlib/mlib formulas, D65)."
)
L.append(
    "- Regions: wall = mid-wall box on side and 45 deg photos (both averaged below); slope = cone box on 45 deg photos; flat top = top box on the top-down photos (row B top-down is actually about 35 deg oblique, row A about 25 deg)."
)
L.append(
    "- Normalization (primary): lin / lin(white-reference nub, same region type, same photo, same stat) x 0.85, as in the slot-order tests. Alternatives stored in measurements.json for every nub: local white base box x0.85 (box on the base in front of the nub) and local white paper box x0.9. The white nub is far from some nubs, so the lighting gradient across a row is absorbed only by the local base/paper variants; the base and paper are horizontal surfaces and the wall is vertical, so on the wall their absolute level differs (W-nub wall / base: 0.5-0.9, see photo quality). Wedge: paper only (box above the wedge at the same x) x0.9, no W-nub exists there."
)
L.append("")


def aveL(a, b):
    return [(x + y) / 2 for x, y in zip(a, b)]


L.append(
    "### Wall Lab per nub (W-nub normalized, 10-50 pct), average of side and 45 deg photos\n"
)
L.append(
    "| # | Row | Nub | Recipe | side Lab | 45 deg Lab | mean Lab | dE side vs 45 | median-stat mean Lab | mean linear RGB |"
)
L.append("|---|---|---|---|---|---|---|---|---|---|")
summ = {}
i = 0
for row in ("B", "A"):
    for nm in R[ROW[row]["side"]]["regions"]["wall"]:
        i += 1
        s = R[ROW[row]["side"]]["regions"]["wall"][nm]
        a = R[ROW[row]["m45"]]["regions"]["wall"][nm]
        ls, la = s["p"]["Wnub"]["lab"], a["p"]["Wnub"]["lab"]
        m = aveL(ls, la)
        mm = aveL(s["med"]["Wnub"]["lab"], a["med"]["Wnub"]["lab"])
        lin = aveL(s["p"]["Wnub"]["lin"], a["p"]["Wnub"]["lin"])
        summ[nm] = dict(m=m, de=de00(ls, la), ls=ls, la=la, dL=abs(ls[0] - la[0]))
        L.append(
            f"| {i} | {row}{' (rot. 180)' if row=='A' else ''} | {nm} | {RECIPE[nm]} | {f1(ls)} | {f1(la)} | {f1(m)} | {summ[nm]['de']:.1f} | {f1(mm)} | {f3(lin)} |"
        )
L.append(
    "\nW rows are the reference (L 93.9 by construction). Row A nub order here is the photo order (rotated), not legend order.\n"
)
L.append(
    "### Slope (45 deg photos) and flat top (top-down photos), W-nub normalized, 10-50 pct\n"
)
L.append("| Row | Nub | slope Lab | slope lin RGB | flat-top Lab | flat-top lin RGB |")
L.append("|---|---|---|---|---|---|")
for row in ("B", "A"):
    for nm in R[ROW[row]["side"]]["regions"]["wall"]:
        if nm == "W":
            continue
        s = R[ROW[row]["m45"]]["regions"]["slope"][nm]["p"]["Wnub"]
        t = R[ROW[row]["top"]]["regions"]["top"][nm]["p"]["Wnub"]
        L.append(
            f"| {row} | {nm} | {f1(s['lab'])} | {f3(s['lin'])} | {f1(t['lab'])} | {f3(t['lin'])} |"
        )
L.append(
    "\nPer-photo values (and the median stat, base- and paper-normalized variants) are in `measurements.json`.\n"
)


# findings numbers
def L_(nm):
    return summ[nm]["m"]


f = []
for c, (k5, k35) in {
    "M": ("M+K5", "M+K35"),
    "Y": ("Y+K5", "Y+K35"),
    "C": ("C+K5", "C+K35"),
}.items():
    a, b = L_(k5), L_(k35)
    f.append(f"{c}: L {a[0]:.1f} -> {b[0]:.1f}, dE00 (K5 to K35) {de00(a,b):.1f}")
L.append("### Findings (computed from the tables above)\n")
L.append(
    "- Darkening of the colours by 35% translucent black (wall, mean of 2 photos, K5 -> K35): "
    + "; ".join(f)
    + ". Cyan barely changes in L but loses chroma (C* falls); magenta and yellow darken by only 5-7 L."
)
L.append(
    "- Grey ramp K50+W..K5+W wall L: "
    + ", ".join(
        f"{n.split('+')[0]} {L_(n)[0]:.1f}"
        for n in ("K50+W", "K35+W", "K20+W", "K10+W", "K5+W")
    )
    + ". Translucent black is a much weaker darkener than the opaque black of the model test (K50+W there read L about 30); on a 3-wall nub the white infill shows through."
)
ks, k3 = summ["K solid (12 walls)"], summ["K (3 walls)"]
L.append(
    f"- K solid (12 walls) vs K (3 walls), wall L 10-50 pct: side {ks['ls'][0]:.1f} vs {k3['ls'][0]:.1f}, 45 deg {ks['la'][0]:.1f} vs {k3['la'][0]:.1f}; flat top {R['e593bd78']['regions']['top']['K solid (12 walls)']['p']['Wnub']['lab'][0]:.1f} vs {R['e593bd78']['regions']['top']['K (3 walls)']['p']['Wnub']['lab'][0]:.1f}; slope (45 deg) {R['733404fe']['regions']['slope']['K solid (12 walls)']['p']['Wnub']['lab'][0]:.1f} vs {R['733404fe']['regions']['slope']['K (3 walls)']['p']['Wnub']['lab'][0]:.1f}. The 3-wall nub is lighter by about 12-22 L on walls and top, i.e. light reaching the white infill is a large share of its colour; on the slope they agree. Both nubs are mirror-like and reflect the white paper, so wall values change a lot with view (dE side vs 45: {ks['de']:.1f} and {k3['de']:.1f}) and the percentile stat is a lower bound (median-stat is higher, see table)."
)
nv, fo = summ["Navy C85M10K5"], summ["Forest C55Y40K5"]
L.append(
    f"- Navy (C85 M10 K5) wall Lab {f1(nv['m'])} (flat top darker: {f1(R['0ee92a49']['regions']['top']['Navy C85M10K5']['p']['Wnub']['lab'])}); Forest (C55 Y40 K5) wall Lab {f1(fo['m'])} (flat top {f1(R['0ee92a49']['regions']['top']['Forest C55Y40K5']['p']['Wnub']['lab'])}). Navy is a mid blue-violet rather than a dark navy (L above 50), so the 5% translucent K does not make it dark."
)
L.append(
    "- Region types are not interchangeable: for the colour nubs (M, Y, Navy, Forest) the flat top and slope read darker than the wall (e.g. Y+K35 L 56.6 top / 67.9 slope / 73.8 wall), for the grey ramp the top and slope read slightly lighter than the wall, and for K the top and wall differ by 12-22 L between the solid and 3-wall nubs. Compare surfaces only within the same region type and view.\n"
)
L.append("### Wedge (IMG_2796, IMG_2797, IMG_2798; sharp)\n")
L.append(
    "Layout verified: tiles left to right 4.8, 3.2, 2.4, 1.6, 1.2, 0.8, 0.6, 0.4, 0.2 mm, then the bare (0 mm) end; backing strips far to near are Y, M, C, W (rotated relative to the legend order front-to-back Y, M, C, W). Method: box 60x16 thumb px per tile x strip (several zig-zag infill periods), 10th-50th percentile mean and median, normalized to white paper above the wedge x0.9. Lab (mean of IMG_2796 and IMG_2797; IMG_2798 listed in measurements.json and in the dE table):\n"
)
L.append("| Tile mm | Y strip Lab | M strip Lab | C strip Lab | W strip Lab |")
L.append("|---|---|---|---|---|")
for t in TILES:
    c = []
    for s in "YMCW":
        a = WS["d7e798f4"]["tiles"][f"{t}|{s}"]["p"]["lab"]
        b = WS["ce9baf49"]["tiles"][f"{t}|{s}"]["p"]["lab"]
        c.append(f1(aveL(a, b)))
    L.append(f"| {t} | " + " | ".join(c) + " |")
L.append(
    "\ndE00 between each colour strip and the white strip on the same tile (paper-normalized Lab, 10-50 pct). mean of IMG_2796/2797 +- photo-to-photo spread (their difference), IMG_2798 separately (it has some glare and a different angle), mean of all 3:\n"
)
L.append(
    "| Tile mm | Y-W mean2 +- spread | Y-W IMG_2798 | Y-W mean3 | M-W mean2 +- spread | M-W IMG_2798 | M-W mean3 | C-W mean2 +- spread | C-W IMG_2798 | C-W mean3 |"
)
L.append("|---|---|---|---|---|---|---|---|---|---|")
for t in TILES:
    c = []
    for s in "YMC":
        a = AG["dE"][f"{t}|{s}"]
        c += [
            f"{a['mean2']} +- {a['spread2']}",
            str(a["per_photo"]["IMG_2798"]),
            str(a["mean3"]),
        ]
    L.append(f"| {t if t!='bare' else 'bare (reference)'} | " + " | ".join(c) + " |")
L.append(
    '\nPer-channel linear reflectance ratio tile / bare strip (R, G, B; paper-normalized lin, mean of IMG_2796 and IMG_2797). Where the bare strip is dark in a channel (Y in B, M in G, C in R) the denominator is tiny and the ratio exceeds 1 because the translucent black scatters light into that channel; read those cells as "tile adds light":\n'
)
L.append("| Tile mm | Y strip | M strip | C strip | W strip |")
L.append("|---|---|---|---|---|")
for t in TILES[:-1]:
    c = []
    for s in "YMCW":
        a = AG["ratio"][f"{t}|{s}"]
        c.append(
            ", ".join(f"{x:.2f}" for x in np.mean([a["IMG_2796"], a["IMG_2797"]], 0))
        )
    L.append(f"| {t} | " + " | ".join(c) + " |")
L.append(
    "\nIn-person observation (Maia, Dec 3): backing colour is not visible at 4.8 mm, very faintly visible at 3.2 mm, clearly visible at 2.4 mm."
)
nz = lambda p, s: WS[p]["noise_4p8"][s]
L.append(
    "Noise floor (4 non-overlapping 26 px sub-boxes on the 4.8 mm tile, per strip, paper-normalized): sub-box dE00 pairs mean/max, IMG_2796: "
    + ", ".join(
        f"{s} {nz('d7e798f4',s)['dE_pairs_mean']}/{nz('d7e798f4',s)['dE_pairs_max']}"
        for s in "YMCW"
    )
    + "; IMG_2797: "
    + ", ".join(
        f"{s} {nz('ce9baf49',s)['dE_pairs_mean']}/{nz('ce9baf49',s)['dE_pairs_max']}"
        for s in "YMCW"
    )
    + "; IMG_2798: "
    + ", ".join(
        f"{s} {nz('7a0200aa',s)['dE_pairs_mean']}/{nz('7a0200aa',s)['dE_pairs_max']}"
        for s in "YMCW"
    )
    + ". The M and Y numbers are inflated by a position gradient across the tile (the yellow-row left box reads L 35-44 vs 25 elsewhere), not by random noise; the quiet C and W rows give a floor of about dE 1.3-1.9 (relative sd of linear RGB 9-15%, L sd about 1.5). Sensor range is not the limit: 4.8 mm tile sRGB is 44-60, no crushed or clipped pixels."
)
L.append("")
L.append(
    "### Photo quality (photoQuality.ts logic ported to Python, same thresholds)\n"
)
L.append(
    "| Photo | nub px (warn <50) | blur (edge width / nub dia; warn >0.09) | white tint max/min (warn >1.5) | base lum spread (warn >2) | W nub (wall or top) / base lum | max clipped fraction in any box | notes |"
)
L.append("|---|---|---|---|---|---|---|---|")
for p, q in Q.items():
    note = []
    if q["white_tint"] >= 1.5:
        note.append("white tint at warn level (warm light)")
    if q["clipped_boxes"]:
        note.append(
            "boxes with more than 5% clipped pixels: " + json.dumps(q["clipped_boxes"])
        )
    L.append(
        f"| {q['img']} ({p}) | {q['nub_px']:.0f} | {q['blur_rel']} ({q['blur_flag']}) | {q['white_tint']} | {q['base_brightness_spread']} | {q['Wnub_over_base']} | {q['max_box_clip_frac']} | {'; '.join(note)} |"
    )
L.append("\n### Does the wedge resolve the 3.2 mm tile?\n")
d32 = lambda s: AG["dE"][f"3.2|{s}"]
d48 = lambda s: AG["dE"][f"4.8|{s}"]
L.append(
    f"Colour-strip vs white-strip dE00 on the 3.2 mm tile is Y {d32('Y')['mean2']}, M {d32('M')['mean2']}, C {d32('C')['mean2']} (IMG_2796/2797 mean; spread {d32('Y')['spread2']}/{d32('M')['spread2']}/{d32('C')['spread2']}), versus {d48('Y')['mean2']}/{d48('M')['mean2']}/{d48('C')['mean2']} on the 4.8 mm tile (the Y value at 4.8 is raised by the gradient noted above), and a floor of about 1.3-1.9 dE from repeated sub-boxes on the quiet 4.8 mm strips. So the photos do resolve the faint colour at 3.2 mm for Y (about 4x the floor) and M (about 3x), but only marginally for C (about 1.5-2x the floor, spread between photos comparable to the signal). At 2.4 mm every strip is 5-15 dE, clearly above the floor. This matches Maia's observation (invisible at 4.8, very faint at 3.2, clear at 2.4): the faint 3.2 mm colour is a signal of a few dE00 in dark tones (L 25-33), which the camera does capture (no crushed or clipped pixels, sRGB 44-85) but at the noise level of the infill-line texture, so a single 3.2 mm number should not be used alone. IMG_2798 (different angle, some glare) gives Y {d32('Y')['per_photo']['IMG_2798']}, M {d32('M')['per_photo']['IMG_2798']}, C {d32('C')['per_photo']['IMG_2798']} at 3.2 mm and 4.8 mm values {d48('Y')['per_photo']['IMG_2798']}/{d48('M')['per_photo']['IMG_2798']}/{d48('C')['per_photo']['IMG_2798']}: it does not resolve the thick tiles better than the other two on this measure (Y higher, M and C lower)."
)
L.append(
    "\nNo blocking issues on the six nub photos. Warnings: warm white tint of 1.5 (IMG_2788) and 1.47 (IMG_2789) at the limit; paper/base boxes beside the white nub of IMG_2791 are partly clipped (that photo is over-bright at the right end, so the paper-normalized variant there is not reliable; the W-nub variant is unaffected); the K nubs (glossy) pick up reflections of the white paper and base, visible as the large side-vs-45 deg differences. Row B top-down and row A top-down photos are not truly top-down (25-35 deg tilt), so flat-top values include some wall/slope foreshortening."
)
bl = WB
L.append(
    f"\nBlurry wedge photos: IMG_2795 (af99363e) edge width {min(x for x in bl['af99363e']['edge_px_windows'] if x)}-{max(x for x in bl['af99363e']['edge_px_windows'] if x)} px and IMG_2794 (cf7c8e04) {min(x for x in bl['cf7c8e04']['edge_px_windows'] if x)}-{max(x for x in bl['cf7c8e04']['edge_px_windows'] if x)} px (10-90% rise estimate per 110 thumb px window over the wedge), against a strip pitch of about 74 px (4 mm): 0.27-0.47 of a strip, where the sharp wedge photos IMG_2796/2797/2798 give 3-7 px (0.05-0.12 of a strip). The focus is on the paper edge and background. UNUSABLE for measurement; not measured, no region usable (even the least blurred, leftmost windows, smear the strips by a quarter of their width and the tile steps are unreadable). Recorded as unusable in measurements.json.\n"
)
open(f"{OUT}/readme_section.md", "w").write("\n".join(L) + "\n")
print("\n".join(L)[:200])

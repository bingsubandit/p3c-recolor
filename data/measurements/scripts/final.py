import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
from mlib import *
import json

exec(
    open("cal2.py").read().split("# paper y for 403")[0]
)  # loads pred, alt, Kb, cfg, names
SRC = "scratchpad w/ (copied to measurements/scripts/)"
entries = []
md = []


def add(
    print_, photo, swatch, recipe, meas, variant, note=None, pred=None, dE=None, **kw
):
    e = dict(
        print=print_,
        date="2026-12-03",
        photo=photo,
        swatch=swatch,
        recipe=recipe,
        measured=meas,
        predicted=pred,
        dE=dE,
        variant=variant,
        source=["measurements/scripts/ (re-measurement, Dec 3)"],
    )
    if note:
        e["note"] = note
    e.update(kw)
    entries.append(e)


f = lambda l: [round(float(x), 1) for x in l]
r = lambda l: [round(float(x), 1) for x in l]
# ---- calibration check
CAL = {}
for p, geom in (("c70d9b10", "orig"), ("403c3c6f", "new")):
    im = load(p)
    A = np.asarray(im)
    c = cfg[p]
    xs = c["xs"]
    if geom == "orig":
        face = [(x * S - 22, 1000 * S - 12, x * S + 22, 1000 * S + 12) for x in xs]
        paper = [
            (max(0, x * S - 50), 1150 * S - 20, x * S + 50, 1150 * S + 20) for x in xs
        ]
    else:
        face = []
        paper = []
        for k, x in enumerate(xs):
            X = x * S
            hw = c["hw"]
            if k == 0:
                X = 40
                hw = 22
            if k == 12:
                X = 1975
                hw = 24
            face.append((X - hw, c["y"] - c["hh"], X + hw, c["y"] + c["hh"]))
            paper.append(
                (
                    X - 45 if k not in (0, 12) else X - 30,
                    c["py"],
                    X + 45 if k not in (0, 12) else X + 30,
                    c["py"] + 40,
                )
            )
    overlay(
        im,
        face + paper,
        f"cal_{p}_overlay_final.png",
        colors=["red"] * 13 + ["cyan"] * 13,
        scale=0.9,
        crop=(0, int(face[0][1]) - 170, 2016, int(face[0][1]) + 330),
    )
    raw = [sample(A, b, "median") for b in face]
    v = [lin3(t) for t in raw]
    pw = [lin3(sample(A, b, "median")) for b in paper]
    K, W = v[11], v[12]
    pn = [v[i] / pw[i] * 0.9 for i in range(13)]
    Kn = pn[11]
    modes = {
        "paper (x0.9)": pn,
        "paper+K": [(pn[i] - Kn) / (0.9 - Kn) * (0.9 - Kb) + Kb for i in range(13)],
        "W nub only (x0.85)": [v[i] / W * 0.85 for i in range(13)],
        "W nub + K": [(v[i] - K) / (W - K) * (0.85 - Kb) + Kb for i in range(13)],
    }
    CAL[p] = {}
    for m, ls in modes.items():
        labs = [lab_lin(l) for l in ls]
        e = [de00(labs[i], pred[i]) for i in range(11)]
        ea = [de00(labs[i], alt[i]) for i in range(11)]
        CAL[p][m] = dict(
            labs=labs, e=e, ea=ea, med=float(np.median(e)), meda=float(np.median(ea))
        )
        for i in range(13):
            add(
                "P3C calibration check",
                f'{p} ({"IMG_2774 = upload 36f2a2e2" if p=="c70d9b10" else "IMG_2775 = upload 72ee7a28"}), median of face box, re-measured',
                f"{i+1} {names[i]}",
                names[i],
                dict(srgb=r(raw[i]), lab=r(labs[i])),
                f'{m}, {"original box geometry" if geom=="orig" else "re-placed boxes"}',
                pred=dict(face=pred[i], alt=alt[i]) if i < 11 else None,
                dE=round(e[i], 2) if i < 11 else None,
                dE_alt=round(ea[i], 2) if i < 11 else None,
                note="paper box srgb %s" % r(sample(A, paper[i], "median"))
                if "paper" in m
                else None,
            )
    print(
        p,
        {m: (round(v["med"], 2), round(v["meda"], 2)) for m, v in CAL[p].items()},
        "K L",
        {m: round(v["labs"][11][0], 1) for m, v in CAL[p].items()},
    )
json.dump(
    {
        p: {m: dict(med=v["med"], meda=v["meda"]) for m, v in d.items()}
        for p, d in CAL.items()
    },
    open("cal_final_summary.json", "w"),
)
# ---- lamp
LP = json.load(open("lamp_results.json"))
ln = [
    "Y+K 2%",
    "Y+K 5%",
    "Y+K 10%",
    "Y+K 20%",
    "W+M 2%",
    "W+M 5%",
    "W+M 10%",
    "W+M 20%",
    "Y",
    "K",
    "W",
    "M",
    "W",
]
for p, al, img in (
    ("c872e4bc", "c37f041d", "IMG_2752?"),
    ("ef9bcd10", "ee7cc039", "IMG_2753?"),
):
    d = LP[p]
    for i, n in enumerate(ln):
        add(
            "P3C quick low-dose test (default and lowretract)",
            f"lamp photo {p} (= upload {al}, {img} per notes), top surface box",
            f"{i+1} {n}",
            n,
            dict(srgb=r(d["raw"][i]), lab=r(d["lab"][i])),
            "lamp: baseplate-gap illumination quadratic fit, then mean of the two W nubs = 0.85 lin; default print",
            note=None,
        )
TD = json.load(open("topdown_results.json"))
dd = {}
for p in TD:
    for rn, row in TD[p].items():
        for n, v in row.items():
            if n == "_illum":
                continue
            add(
                "P3C quick low-dose test (default and lowretract)",
                f'top-down photo {p} (IMG_2756-2758 candidate; IMG_2758 not identifiable), {"top row = default (inferred)" if rn=="top" else "bottom row = lowretract (inferred from stringing)"}',
                n,
                n,
                dict(srgb=r(v["raw"]), lab=r(v["lab"])),
                "baseplate-gap illumination fit, W nubs = 0.85",
            )
SD = json.load(open("side_results.json"))
for n, v in SD.items():
    add(
        "P3C quick low-dose test (default and lowretract)",
        "side photo 6379c02e (= upload c2374ae4, IMG_2754 presumed), dome side box",
        n,
        n,
        dict(srgb=r(v["raw"]), lab=r(v["lab_plate_norm"])),
        "plate edge beside dome x0.85 (low confidence: edge-on plate, no paper); raw-Lab %s"
        % r(v["lab_raw"]),
        note="lab is plate-normalized",
    )
SO = json.load(open("slotorder_results.json"))
for p, rows in SO.items():
    for key, d in rows.items():
        for n, v in d.items():
            add(
                "P3C quick slot-order tests (swapped and normal-order control)",
                f"photo {p} ({key}); row-to-print mapping not recoverable",
                n,
                n,
                dict(srgb=r(v["raw"]), lab=r(v["lab"])),
                "same-row W nub of same surface = 0.85 lin",
            )
MT = json.load(open("modeltest_results.json"))
for p, d in MT.items():
    for n, v in d["nubs"].items():
        add(
            "P3C model test print",
            f'{d["img"]} (upload {p}), {d["row"]}, nub box',
            n,
            n,
            dict(srgb=r(v["raw"]), lab=r(v["lab"])),
            "same-row W nub x0.85 (photo has blue cast; dark nubs unreliable)",
        )
add(
    "P3C low-dose test (full, default and lowretract)",
    "none",
    "all 39 nubs x 2 files",
    "n/a",
    dict(),
    "not measurable",
    note="No photo of the full low-dose prints exists in /mnt/project-files/uploads/hearth/ (43 files: 3mf files and photos of other prints only). Not filled.",
)
json.dump(entries, open("new_entries.json", "w"))
print(len(entries))
# summaries
import itertools

T = TD["fd522a55"]
print("lowretract vs default dE00 (fd522a55 bottom vs top):")
for n in ln[:13]:
    a = T["top"][n]["lab"]
    b = T["bottom"][n]["lab"]
    print(n, round(de00(a, b), 1))

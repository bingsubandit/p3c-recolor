# Check the sliced flat top print (flat_make.py) tile by tile, from the G-code only.
# For every layer of every tile: the slots that print there, in deposit order, each with its sub-layer height; the
# plastic laid down against tile area x layer height; any slot that does not belong; the feature names. Also the white
# strips, the black lines, support, sparse infill, tool changes, time and grams.
# Usage: python3 flat_read.py plate_1.gcode layout.json OUT.json     exit code 1 when a check fails
import collections
import json
import math
import re
import sys

G, LAY, OUT = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
OX, OY = LAY["bed_origin"]
LAYER = 0.2
INSET = 3.0  # window inset of the readout, mm
RES = 0.01  # resolution of the G-code height comment, mm
STEP = 0.2  # sampling step along an extrusion, mm
FIL = math.pi * 0.875**2  # filament cross-section, mm^2
mixed = {s: (c, r) for s, c, r in LAY["mixed"]}


def expected(slot):
    if slot not in mixed:
        return [(slot, LAYER)]
    c, r = mixed[slot]
    return sorted((a, b * LAYER) for a, b in zip(c, r))


areas = [
    dict(
        id=t["id"],
        slot=t["slot"],
        z0=LAY["floor"],
        **{k: t[k] for k in ("x0", "x1", "y0", "y1")},
    )
    for t in LAY["tiles"]
]
areas += [
    dict(id=w["id"], slot=5, z0=0.0, **{k: w[k] for k in ("x0", "x1", "y0", "y1")})
    for w in LAY["white"]
]
seen = set()
for t in LAY["tiles"]:
    b = t["black"]
    areas.append(dict(id=f"K:{t['id']}", slot=4, z0=0.0, **b))


def new():
    return dict(
        vol=collections.Counter(),
        h=collections.defaultdict(list),
        feat=collections.Counter(),
        order=[],
        win=collections.Counter(),
    )


acc = collections.defaultdict(new)
features, changes = collections.Counter(), 0
tool, feat, x, y, h, ztop, rel = None, "", 0.0, 0.0, 0.0, 0.0, True
eabs = 0.0
info = {}
for ln in open(G, encoding="utf-8", errors="replace"):
    m = re.match(r"^T(\d+)\b", ln)
    if m and int(m.group(1)) < 1000:
        n = int(m.group(1)) + 1
        changes += tool is not None and n != tool
        tool = n
    elif ln.startswith("; FEATURE:"):
        feat = ln.split(":", 1)[1].strip()
    elif ln.startswith("; Z_HEIGHT:"):
        ztop = round(float(ln.split(":")[1]), 2)
    elif ln.startswith("; LAYER_HEIGHT:"):
        h = float(ln.split(":")[1])
    elif (
        ln.startswith("; model printing time")
        or ln.startswith("; total filament weight")
        or ln.startswith("; total layer number")
    ):
        info[ln[2:].split(":")[0].split("[")[0].strip()] = ln[2:].strip()
    if ln.startswith("M82"):
        rel = False
    elif ln.startswith("M83"):
        rel = True
    if not re.match(r"^G[0-3] ", ln):
        continue
    v = {c: float(q) for c, q in re.findall(r" ([XYZEIJ])([-\d.]+)", ln)}
    nx, ny = v.get("X", x), v.get("Y", y)
    e = v.get("E", 0.0)
    if not rel and "E" in v:
        e, eabs = e - eabs, e
    if e > 0 and ("X" in v or "Y" in v):
        features[feat] += e
        if feat not in ("Prime tower", "Flush", "Custom"):
            n = max(1, math.ceil(math.hypot(nx - x, ny - y) / STEP))
            for i in range(n):
                px = x + (nx - x) * (i + 0.5) / n - OX
                py = y + (ny - y) * (i + 0.5) / n - OY
                for a in areas:
                    if a["x0"] < px < a["x1"] and a["y0"] < py < a["y1"]:
                        r = acc[(a["id"], ztop)]
                        r["vol"][tool] += e * FIL / n
                        r["feat"][feat] += e * FIL / n
                        if not r["order"] or r["order"][-1] != tool:
                            r["order"].append(tool)
                        r["h"][tool].append(h)
                        if (
                            a["x0"] + INSET < px < a["x1"] - INSET
                            and a["y0"] + INSET < py < a["y1"] - INSET
                        ):
                            r["win"][tool] += e * FIL / n
    x, y = nx, ny

bad, rows = [], []
ntop = round(LAY["top"] / LAYER)
for a in areas:
    want = expected(a["slot"])
    size = (a["x1"] - a["x0"]) * (a["y1"] - a["y0"])
    w = max(0, a["x1"] - a["x0"] - 2 * INSET) * max(0, a["y1"] - a["y0"] - 2 * INSET)
    layers = []
    for n in range(round(a["z0"] / LAYER) + 1, ntop + 1):
        z = round(n * LAYER, 2)
        r = acc.get((a["id"], z))
        if r is None:
            bad.append(f"{a['id']} z {z}: nothing printed")
            continue
        total = sum(r["vol"].values())
        main = [s for s, _ in want]
        foreign = sum(q for s, q in r["vol"].items() if s not in main) / total
        got = [(s, sum(r["h"][s]) / len(r["h"][s])) for s in r["order"] if s in main]
        order = list(dict.fromkeys(r["order"]))
        order = [s for s in order if s in main]
        # layer 1 is not split by the slicer; tiles start on the floor, so only single slots are on it
        if order != main:
            bad.append(f"{a['id']} z {z}: order {order}, expected {main}")
        for s, hh in want:
            g = [q for t, q in got if t == s]
            if g and abs(g[0] - hh) > RES:
                bad.append(
                    f"{a['id']} z {z}: slot {s} is {g[0]:.3f} mm, expected {hh:.3f}"
                )
        if a["slot"] != 4 and any(s not in main for s in r["win"]):
            bad.append(
                f"{a['id']} z {z}: slot {[s for s in r['win'] if s not in main]} in the window"
            )
        layers.append(
            dict(
                z=z,
                order=order,
                heights={s: round(q, 3) for s, q in got},
                fill=round(total / (size * LAYER), 3),
                window_fill=round(sum(r["win"].values()) / (w * LAYER), 3)
                if w
                else None,
                foreign=round(foreign, 4),
                features=sorted(r["feat"]),
            )
        )
    rows.append(dict(id=a["id"], slot=a["slot"], expected=want, layers=layers))
for f in features:
    if "upport" in f or "ridge" in f or "verhang" in f:
        bad.append(f"feature {f} is printed")
tiles = [r for r in rows if r["id"].startswith("r")]
print("tool changes", changes, info)
print("features (mm of filament)", {k: round(v, 1) for k, v in features.items()})
for name, sel in (
    ("tiles", tiles),
    ("white", [r for r in rows if r["id"].startswith("W")]),
    ("black lines", [r for r in rows if r["id"].startswith("K:")]),
):
    L = [q for r in sel for q in r["layers"]]
    wf = [q["window_fill"] for q in L if q["window_fill"]]
    print(
        name,
        len(sel),
        "layers",
        sorted({len(r["layers"]) for r in sel}),
        "fill %.2f..%.2f" % (min(q["fill"] for q in L), max(q["fill"] for q in L)),
        "window fill %.2f..%.2f" % (min(wf), max(wf)) if wf else "",
        "largest foreign share %.4f" % max(q["foreign"] for q in L),
        sorted({f for q in L for f in q["features"]}),
    )
print(
    "top layer features of the tiles",
    sorted({f for r in tiles for f in r["layers"][-1]["features"]}),
)
print("FAIL" if bad else "OK", len(bad))
print("\n".join(bad[:30]))
json.dump(
    dict(
        info=info,
        tool_changes=changes,
        features={k: round(v, 2) for k, v in features.items()},
        failures=bad,
        areas=rows,
    ),
    open(OUT, "w"),
    indent=1,
)
sys.exit(bool(bad))

"""Merge the interior diagnostic results into table.md (run from the repo root: python3 merge.py RESULTS_DIR)."""

import glob, json, os, sys

R = "project/research/v2-interior/results"
LL = "project/research/v2-like-for-like/results"
BR = "project/research/v2-bridge/results"
WORST = ["C over white core", "Y+W 50/50", "K+W 5%K", "M over white core"]


def row(name, d, cost=None):
    h = d["hi"]
    s = lambda k: "%.2f / %.2f" % (h[k]["median"], h[k]["p90"])
    p = d["params"]
    return "| %s | %s | %s | %s | %s | %s | %s |" % (
        name,
        s("mixes"),
        s("singles"),
        s("wedge"),
        "%.2f / %.2f" % (h["obj76"], h["obj00"]) if "obj76" in h else "-",
        cost if cost is not None else "-",
        "rback %.3f, ri %.3f" % (p["rback"], p["ri"])
        if d.get("free", {}).get("rback", True) or True
        else "",
    )


def load(p):
    return json.load(open(p))


out = [
    "| fit | mixes (24) | singles (8) | wedge (60) | obj76 / obj00 | cost | shared terms |",
    "| --- | --- | --- | --- | --- | --- | --- |",
]
# references: A0 de76 (best start by its own objective), L4, L5
a0 = min(
    (load(f) for f in glob.glob(LL + "/A0_de76_*.json")), key=lambda d: d["objective"]
)
a1 = min(
    (load(f) for f in glob.glob(LL + "/A1_de76_*.json")), key=lambda d: d["objective"]
)
a2 = min(
    (load(f) for f in glob.glob(LL + "/A2_de76_*.json")), key=lambda d: d["objective"]
)
l4, l5 = load(BR + "/L4_0.json"), load(BR + "/L5_0.json")
out.append(row("A0 (v2-like-for-like)", a0))
out.append(row("A1 (cavity, ri 0.6)", a1))
out.append(row("A2 (cavity, ri free)", a2))
out.append(row("L4 (bridge, mirror)", l4, "%.0f" % l4["cost"]))
out.append(row("L5 (bridge, cavity, ri stuck at 0.6)", l5, "%.0f" % l5["cost"]))
runs = {}
for f in sorted(glob.glob(R + "/*_ri*.json")):
    d = load(f)
    key = "%s ri start %s" % (d["level"], d["ri0"])
    runs[key] = d
    cost = "%.0f" % d["cost"] if "cost" in d else "-"
    out.append(row(key, d, cost))
out.append("")
out.append(
    "Per-item dE00 (hi-fi rescore), the four worst cavity items of the bridge (L4 to L5):"
)
out.append("")
cols = [("A0", a0), ("L4", l4), ("L5", l5)] + [(k, v) for k, v in runs.items()]
out.append("| item | " + " | ".join(c for c, _ in cols) + " |")
out.append("| --- |" + " --- |" * len(cols))
names = [x["name"] for x in l4["hi"]["perItem"]]
for it in WORST + [n for n in names if n not in WORST]:
    vals = []
    for _, d in cols:
        m = {x["name"]: x["de00"] for x in d["hi"]["perItem"]}
        vals.append("%.1f" % m[it])
    out.append("| %s | %s |" % (it, " | ".join(vals)))
open("project/research/v2-interior/table.md", "w").write("\n".join(out) + "\n")
print("\n".join(out[:40]))

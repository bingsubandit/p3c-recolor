"""Aggregate the per-job JSONs of app/sims/robustness_pixelfree.sim.ts into tables.
Usage: python3 aggregate.py DIR > tables.md   (DIR holds <factor>-<norm>-<seed>.json files)"""

import glob, json, statistics as st, sys, collections

d = sys.argv[1]
groups = collections.defaultdict(list)
for f in sorted(glob.glob(f"{d}/*-*-*.json")):
    j = json.load(open(f))
    for r in j.get("rows", []):
        groups[(r["factor"], r["size"], r["norm"])].append(r)

order = ["gamma", "scurve", "toe", "exposure", "wb", "p3", "badphone"]
keys = sorted(
    groups,
    key=lambda k: (
        order.index(k[0]),
        k[2],
        float(k[1].split()[0])
        if k[1].replace("-", "").replace(".", "").split()[0].replace("-", "").isdigit()
        else 0,
    ),
)
print(
    "| factor | size | norm | seeds | input dE00 med/p90 | wall pred dE00 med / p90 | top pred dE00 med / p90 | max abs dlogMut | max abs dAlb |"
)
print("|---|---|---|---|---|---|---|---|---|")
m = lambda xs: st.median(xs)
for k in keys:
    rs = groups[k]
    mx_m = [max(abs(x) for o in r["optics"] for x in o["dlogMut"]) for r in rs]
    mx_a = [max(abs(x) for o in r["optics"] for x in o["dAlb"]) for r in rs]
    print(
        f"| {k[0]} | {k[1]} | {k[2]} | {len(rs)} | {rs[0]['inputMedian']:.2f} / {rs[0]['inputP90']:.2f} | "
        f"{m([r['wall'][0] for r in rs]):.2f} / {m([r['wall'][1] for r in rs]):.2f} | "
        f"{m([r['top'][0] for r in rs]):.2f} / {m([r['top'][1] for r in rs]):.2f} | {m(mx_m):.2f} | {m(mx_a):.3f} |"
    )
print()
print(
    "Per filament (C M Y K W), median over seeds of dlogMut (r g b) | dAlb (r g b), only for the cases listed in the report."
)
for k in keys:
    rs = groups[k]
    print(f"\n{k[0]} {k[1]} {k[2]}")
    for i, n in enumerate("CMYKW"):
        dm = [m([r["optics"][i]["dlogMut"][c] for r in rs]) for c in range(3)]
        da = [m([r["optics"][i]["dAlb"][c] for r in rs]) for c in range(3)]
        print(
            f"  {n}: dlogMut {dm[0]:+.2f} {dm[1]:+.2f} {dm[2]:+.2f} | dAlb {da[0]:+.3f} {da[1]:+.3f} {da[2]:+.3f}"
        )

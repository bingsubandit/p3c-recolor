"""usage: merge.py DIR  -- reads the like_for_like.sim.ts outputs (all *.json) in DIR, prints a markdown table:
best start per variant/metric (lowest in-sample objective of its own metric), scores at 200k photons for Monte Carlo rows."""

import json, sys, glob, os

d = sys.argv[1]
rows = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(d, "*.json")))]
v1 = [r for r in rows if "mc200k" in r]
fits = [r for r in rows if "variant" in r]


def cell(s):
    return f"{s['median']:.2f} / {s['p90']:.2f}"


print(
    "| variant | metric | free | mixes (24) | singles (8) | wedge (60) | obj76 | obj00 | rback | ri | deposit |"
)
print("|---|---|---|---|---|---|---|---|---|---|---|")
for r in v1:
    for k in ("shippedAlb", "reinvertedAlb"):
        s = r["mc200k"][k]
        print(
            f"| v1 ({k}) | - | - | {cell(s['mixes'])} | {cell(s['singles'])} | {cell(s['wedge'])} | {s['obj76']:.2f} | {s['obj00']:.2f} | 0.935 | 0.6 | 0 |"
        )
for var in ("A0", "A1", "A2", "A3", "A3d"):
    for met in ("de76", "de00"):
        g = [r for r in fits if r["variant"] == var and r["metric"] == met]
        if not g:
            continue
        b = min(g, key=lambda r: r["objective"])
        s = b["hi"]
        p = b["params"]
        fr = [k for k, v in b["free"].items() if v]
        rb = f"{p['rback']:.3f}" if b["free"]["rback"] else "-"
        print(
            f"| {var} | {met} | mut+{'+'.join(fr) or '-'} | {cell(s['mixes'])} | {cell(s['singles'])} | {cell(s['wedge'])} | {s['obj76']:.2f} | {s['obj00']:.2f} | {rb} | {p['ri']:.3f} | {p['deposit']:.4f} |"
        )
print()
print("starts (fit objective of the metric, hi-fi obj, evals, seconds):")
for r in sorted(fits, key=lambda r: (r["variant"], r["metric"], r["start"])):
    print(
        f"{r['variant']} {r['metric']} s{r['start']}: obj {r['objective']:.3f} hi76 {r['hi']['obj76']:.3f} hi00 {r['hi']['obj00']:.3f} mixes {cell(r['hi']['mixes'])} evals {r['evals']} {r['seconds']:.0f}s"
    )

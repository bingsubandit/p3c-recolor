import json, collections, numpy as np

rows = collections.defaultdict(dict)
for l in open("sim.jsonl"):
    r = json.loads(l)
    for k, v in r.items():
        if isinstance(v, dict) and "med" in v and k != "nofit":
            rows[(r["design"], k)][r["truth"]] = v
        if k == "nofit":
            rows[("no fit (base model)", "-")][r["truth"]] = v
print(
    "| Design | fit | truth 1 | truth 2 | truth 3 | mean of medians | black-in-colour (mean) | tops (mean) |"
)
print("|---|---|---|---|---|---|---|---|")
for (d, k), t in sorted(rows.items()):
    cells = [
        f"{t[i]['med']:.2f} / {t[i]['p90']:.2f}" if i in t else "–" for i in (1, 2, 3)
    ]
    m = np.mean([t[i]["med"] for i in t])
    wk = np.mean([t[i].get("wallK", np.nan) for i in t])
    tp = np.mean([t[i].get("top", np.nan) for i in t])
    print(f"| {d} | {k} | " + " | ".join(cells) + f" | {m:.2f} | {wk:.2f} | {tp:.2f} |")

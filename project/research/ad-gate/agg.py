import json, glob, sys, statistics as st

d = sys.argv[1]
rows = []
for f in sorted(glob.glob(d + "/**/ad_gate_*.json", recursive=True)):
    rows.append(json.load(open(f)))
order = [
    "F:wall:0",
    "F:skinK:0",
    "F:skinW:0",
    "T:top:0",
    "T:top:1",
    "F:wall:1",
    "F:skinK:1",
    "F:skinW:1",
    "F:roofF:0",
    "F:roofF:1",
    "T:roofT:0",
    "T:roofT:1",
    "T:wedgeK:0:1",
    "T:wedgeW:0:1",
]
rows.sort(key=lambda r: order.index(r["class"]))
print(
    "(a) |AD-MC|/sd at 200k, 4 seeds (z per channel RGB: seed1 | max|z| over seeds | pooled z of 4 seeds); MC value"
)
for r in rows:
    a = r["a"]
    s = a["seeds"]
    z1 = [round(x, 2) for x in s[0]["z"]]
    mx = [round(max(abs(q["z"][c]) for q in s), 2) for c in range(3)]
    pz = [round(x, 2) for x in a["pooledZ"]]
    print(
        f"{r['class']:14s} exact={r['exact']!s:5s} z1={z1} max4={mx} pooled={pz} AD={[round(x,4) for x in a['ad']]}"
    )
print(
    "\n(b) gap = MC - AD over 8 draws, 200k: mean |gap| per channel, mean gap/sd(rms z), FD gradient: |grad gap|/|grad AD| mean/max over draws,channels"
)
for r in rows:
    b = r["b"]
    gaps = [[abs(x["mc"] - x["ad"]) for x in d["base"]] for d in b]
    mg = [st.mean(g[c] for g in gaps) for c in range(3)]
    zs = [(x["mc"] - x["ad"]) / x["sd"] for d in b for x in d["base"]]
    rz = (sum(z * z for z in zs) / len(zs)) ** 0.5
    ratios = [
        c["normGap"] / c["normAd"] for d in b for c in d["chans"] if c["normAd"] > 0
    ]
    ratm = [
        c["normGap"] / c["normMc"] for d in b for c in d["chans"] if c["normMc"] > 0
    ]
    sg = [c["normGap"] for d in b for c in d["chans"]]
    print(
        f"{r['class']:14s} mean|gap|={[round(x,4) for x in mg]} rms z={rz:.1f} |dgap|/|dAD| mean={st.mean(ratios):.3f} max={max(ratios):.3f}  |dgap|/|dMC| mean={st.mean(ratm):.3f} max={max(ratm):.3f}  |dgap| mean={st.mean(sg):.4f} max={max(sg):.4f}"
    )
print("\n(c) anchored ESS/N, min over 8 draws and 3 channels (mean in brackets)")
keys = [
    "mut-10%",
    "mut-5%",
    "mut+5%",
    "mut+10%",
    "ri-10%",
    "ri-5%",
    "ri+5%",
    "ri+10%",
    "both-10%",
    "both-5%",
    "both+5%",
    "both+10%",
]
print("class".ljust(14), " ".join(k.ljust(11) for k in keys))
for r in rows:
    e = r["ess"]
    print(
        f"{r['class']:14s}",
        " ".join(f"{e[k]['min']:.2f}({e[k]['mean']:.2f})".ljust(11) for k in keys),
    )
print(
    "\n(d) speed, ms per row-channel (cold layer cache): AD median/p90, kernel 4000 photons median"
)
for r in rows:
    s = r["speed"]
    print(
        f"{r['class']:14s} AD {s['adMsMedian']:.2f} / {s['adMsP90']:.2f}   MC4000 {s['mc4000MsMedian']:.1f}"
    )

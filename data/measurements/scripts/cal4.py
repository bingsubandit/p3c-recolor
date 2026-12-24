import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
exec(open("cal2.py").read().split("# paper y for 403")[0])
old = {
    "c70d9b10": dict(xs=cfg["c70d9b10"]["xs"], y=1000, py=1150),
    "403c3c6f": dict(xs=cfg["403c3c6f"]["xs"], y=855, py=1150),
}
# old measure.py: face median of a[y-12:y+12, x-22:x+22]; W-nub norm. paper (neutralK): a[1150*s-20:+20, x-50:x+50]  (403 paper y unknown -> use y+150 ~ below plate)
R = {}
for p, o in old.items():
    im = load(p)
    A = np.asarray(im)
    face = [(x * S - 22, o["y"] * S - 12, x * S + 22, o["y"] * S + 12) for x in o["xs"]]
    paper = [
        (
            max(0, x * S - 50),
            (o["py"] if p == "c70d9b10" else 1040 / S) * S - 20,
            x * S + 50,
            (o["py"] if p == "c70d9b10" else 1040 / S) * S + 20,
        )
        for x in o["xs"]
    ]
    overlay(
        im,
        face + paper,
        f"cal_{p}_overlay_origgeom.png",
        colors=["red"] * 13 + ["cyan"] * 13,
        scale=0.9,
        crop=(0, int(o["y"] * S) - 170, 2016, int(o["y"] * S) + 330),
    )
    v = [lin3(sample(A, b, "median")) for b in face]
    pw = [lin3(sample(A, b, "median")) for b in paper]
    K, W = v[11], v[12]
    for m in ("W only", "W+K"):
        labs = [
            lab_lin(
                v[i] / W * 0.85
                if m == "W only"
                else (v[i] - K) / (W - K) * (0.85 - Kb) + Kb
            )
            for i in range(13)
        ]
        e = [de00(labs[i], pred[i]) for i in range(11)]
        print(
            p,
            m,
            round(float(np.median(e)), 2),
            [round(x, 1) for x in labs[0]],
            [round(x, 1) for x in labs[10]],
        )

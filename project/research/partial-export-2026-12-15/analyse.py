import json, glob, statistics as st
import numpy as np

allimp = []
allbetween = []
wq = []
n = 0
ch = 0
casesum = {}
fulls = {}
for f in sorted(glob.glob("r_*.jsonl")):
    for l in open(f):
        o = json.loads(l)
        if o["kind"] == "full":
            fulls[o["case"]] = o
            continue
        c = casesum.setdefault(o["case"], dict(n=0, ch=0, imp=[], part=[], pal=[]))
        c["part"].append(o["partSec"])
        nb = int(o["partVersion"].split("+ ")[-1].split(" ")[0])
        chp = 0
        for r in o["rows"]:
            c["n"] += 1
            n += 1
            if not r["same"]:
                c["ch"] += 1
                ch += 1
                chp += 1
                imp = r["deExportedTrue"] - r["deFull"]
                c["imp"].append(imp)
                allimp.append(imp)
                allbetween.append(r["deBetween"])
            # quick vs true for exported recipe
            wq.append(
                (
                    r["deExportedTrue"] - r["deExportedQuick"],
                    r["deExportedTrue"] > r["deExportedQuick"] + 1e-9,
                    r["same"],
                )
            )
        c["pal"].append(
            (o["palette"][:14], len(o["rows"]), chp, nb, round(o["partSec"], 1))
        )
for k, c in casesum.items():
    imp = np.array(c["imp"])
    print(
        k,
        "colours",
        c["n"],
        "changed",
        c["ch"],
        "median imp %.2f p90 %.2f <1: %d"
        % (np.median(imp), np.percentile(imp, 90), (imp < 1).sum()),
        "part s mean %.1f full s %.0f" % (np.mean(c["part"]), fulls[k]["fullSec"]),
        fulls[k]["startTable"][:40],
    )
    print("   ", c["pal"])
a = np.array(allimp)
b = np.array(allbetween)
print(
    "ALL colours",
    n,
    "changed",
    ch,
    "imp median %.2f p90 %.2f mean %.2f min %.2f max %.2f, share<1.0: %.0f%% (%d), share<2: %.0f%%, negative(full worse): %d"
    % (
        np.median(a),
        np.percentile(a, 90),
        a.mean(),
        a.min(),
        a.max(),
        100 * (a < 1).mean(),
        (a < 1).sum(),
        100 * (a < 2).mean(),
        (a < 0).sum(),
    ),
)
print("between median %.2f p90 %.2f" % (np.median(b), np.percentile(b, 90)))
w = np.array([x[0] for x in wq])
wo = np.array([x[1] for x in wq])
print(
    "exported recipes with TRUE dE > QUICK dE:",
    wo.sum(),
    "of",
    len(wq),
    "median excess among them %.2f max %.2f" % (np.median(w[wo]), w.max()),
    "among changed only",
    sum(1 for x in wq if x[1] and not x[2]),
)
print("timing partial mean", np.mean([t for c in casesum.values() for t in c["part"]]))

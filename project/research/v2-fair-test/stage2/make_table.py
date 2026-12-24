"""Stage 2 scorer: reads fair2_<ARM>_<FOLD>.json, applies the pre-registered rule (plan section 7, 14). usage: score2.py DIR OUT_MD OUT_JSON"""

import json, sys, os
import numpy as np

D, OUT_MD, OUT_JSON = sys.argv[1:4]
FOLDS = ["P1r1", "P1r2", "P1r3", "WDG", "V1", "V2"]
ARMS = ["R0", "J", "Ta", "Tc", "TcS"]
NAME = {"R0": "R0", "J": "J", "Ta": "T-a", "Tc": "T-c", "TcS": "T-c+S"}
data = {}
for a in ARMS:
    for f in FOLDS:
        p = f"{D}/fair2_{a}_{f}.json"
        if os.path.exists(p):
            data[a, f] = json.load(open(p))
arms = [a for a in ARMS if all((a, f) in data for f in FOLDS)]
med = {a: [data[a, f]["best"]["median"] for f in FOLDS] for a in arms}
p90 = {a: [data[a, f]["best"]["p90"] for f in FOLDS] for a in arms}
M = {a: float(np.mean(med[a])) for a in arms}
P = {a: float(np.mean(p90[a])) for a in arms}
per = {
    a: [np.array([x["d"] for x in data[a, f]["best"]["per"]]) for f in FOLDS]
    for a in arms
}
ids = {a: [[x["id"] for x in data[a, f]["best"]["per"]] for f in FOLDS] for a in arms}
for a in arms:
    for i in range(6):
        assert ids[a][i] == ids[arms[0]][i], "unit ids differ"


def boot(A, B, n=10000, seed=20261211):
    rng = np.random.default_rng(seed)
    out = np.empty(n)
    for k in range(n):
        fs = rng.integers(0, 6, 6)
        ms_a, ms_b = [], []
        for f in fs:
            m = len(per[A][f])
            ix = rng.integers(0, m, m)
            ms_a.append(np.median(per[A][f][ix]))
            ms_b.append(np.median(per[B][f][ix]))
        out[k] = np.mean(ms_a) - np.mean(ms_b)
    return float(np.percentile(out, 5)), float(np.percentile(out, 95))


def rule(A, B):
    lo, hi = boot(A, B)
    worst = max(med[B][i] - med[A][i] for i in range(6))
    c = [M[B] <= M[A] - 0.3, lo > 0, P[B] <= P[A] + 0.5, worst <= 1.0]
    return dict(
        A=A,
        B=B,
        dM=M[A] - M[B],
        ci90=[lo, hi],
        dP=P[B] - P[A],
        worstFold=worst,
        checks=c,
        beats=all(c),
    )


pairs = {}
for B in arms:
    for A in ("R0", "Tc"):
        if A in arms and A != B:
            pairs[f"{B} vs {A}"] = rule(A, B)
# start spread, rback, convergence
spread, conv = {}, {}
for a in arms:
    spread[a] = {}
    for f in FOLDS:
        d = data[a, f]
        ok = [o < 1e3 or a == "J" for o in d["startObjectives"]]
        spread[a][f] = dict(
            medians=d["startMedian"],
            p90=d["startP90"],
            rback=d["startRback"],
            obj=d["startObjectives"],
            chosen=d["chosenByTrainingObjective"],
            stop=[s["stopReason"] for s in d["starts"]],
            iters=[s["iterations"] for s in d["starts"]],
            seconds=[s["seconds"] for s in d["starts"]],
        )
# convergence: a start "fails" if its training objective is > 2x the fold's best (cold-start failures) (reported, not a rule)
fails = {}
for a in arms:
    n = tot = 0
    for f in FOLDS:
        o = data[a, f]["startObjectives"]
        tot += 4
        n += sum(1 for x in o if (x > 1.5 * min(o)))
    fails[a] = (n, tot)
# M per start index (spread of held-out M across the start choice): M if every fold used start k, and min/max over starts per fold
mstart = {
    a: [float(np.mean([data[a, f]["startMedian"][k] for f in FOLDS])) for k in range(4)]
    for a in arms
}
res = dict(M=M, P=P, med=med, p90=p90, pairs=pairs, mStartIdx=mstart, fails=fails)
json.dump(res, open(OUT_JSON, "w"), indent=1)
L = []
L.append(
    "## Held-out score (chosen start = lowest training objective), common scorer\n"
)
L.append("| arm | M | P | " + " | ".join(FOLDS) + " |")
L.append("| --- | --- | --- | " + " | ".join("---" for _ in FOLDS) + " |")
for a in arms:
    L.append(
        f"| {NAME[a]} | {M[a]:.2f} | {P[a]:.2f} | "
        + " | ".join(f"{m:.2f} / {p:.2f}" for m, p in zip(med[a], p90[a]))
        + " |"
    )
L.append("\nFold cells are median / p90 dE00.\n")
L.append("## Rule (plan section 7), B against A\n")
L.append(
    "| B vs A | M_A - M_B | 90% CI | P_B - P_A | worst fold (B - A) | M<=-0.3 | CI>0 | P<=+0.5 | fold<=1.0 | B beats A |"
)
L.append("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for k, r in pairs.items():
    c = r["checks"]
    L.append(
        f"| {NAME[r['B']]} vs {NAME[r['A']]} | {r['dM']:+.2f} | [{r['ci90'][0]:+.2f}, {r['ci90'][1]:+.2f}] | {r['dP']:+.2f} | {r['worstFold']:+.2f} | {c[0]} | {c[1]} | {c[2]} | {c[3]} | **{r['beats']}** |"
    )
L.append(
    "\n## Start spread per fold (held-out median per start 0 to 3, rback per start, training objective; * = chosen)\n"
)
for a in arms:
    L.append(f"### {NAME[a]}\n")
    L.append(
        "| fold | held-out median per start | rback per start | training objective | stop | iterations |"
    )
    L.append("| --- | --- | --- | --- | --- | --- |")
    for f in FOLDS:
        s = spread[a][f]
        ch = s["chosen"]
        mm = " / ".join(
            f"{x:.2f}{'*' if i == ch else ''}" for i, x in enumerate(s["medians"])
        )
        rb = " / ".join(f"{x:.3f}" for x in s["rback"])
        ob = " / ".join(f"{x:.4g}" for x in s["obj"])
        L.append(
            f"| {f} | {mm} | {rb} | {ob} | {', '.join(s['stop'])} | {', '.join(map(str, s['iters']))} |"
        )
    L.append(
        f"\nSpread of held-out M over starts (all folds on start k = 0..3): {', '.join(f'{x:.2f}' for x in mstart[a])}. Starts with training objective > 1.5 x the fold's best: {fails[a][0]} of {fails[a][1]}.\n"
    )
L.append(
    "## Per-photo K/W reference ratio, held out (measured y_K / y_W vs predicted R_K / R_W of the chosen start, mean over r, g, b)\n"
)
L.append("| arm | fold | photo | measured | predicted |")
L.append("| --- | --- | --- | --- | --- |")
for a in arms:
    for f in FOLDS:
        for r in data[a, f]["best"]["refs"]:
            L.append(
                f"| {NAME[a]} | {f} | {r['photo']} | {np.mean(r['measuredKoverW']):.4f} | {np.mean(r['predictedKoverW']):.4f} |"
            )
open(OUT_MD, "w").write("\n".join(L) + "\n")
print("\n".join(L[:40]))

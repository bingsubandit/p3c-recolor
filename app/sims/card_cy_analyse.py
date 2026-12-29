#!/usr/bin/env python3
"""Analysis of card_cy_cell.sim.ts, fixed in project/research/card-cy-cell-prereg-2026-12.md.

python3 card_cy_analyse.py pilot DIR             # blinded: spreads, the size n and the validity check, no comparison
python3 card_cy_analyse.py final DIR SPREADS.json  # the rule
"""

import glob
import json
import math
import statistics as st
import sys

GROUPS = ["C+Y", "M+Y", "C+M", "C+M+Y", "white", "black"]
WORLDS = ["three", "spectral", "green"]
GAIN = 0.15
Z95, Z80 = 1.645, 0.842


def tq(p, n):
    """Student t quantile, n - 1 degrees of freedom (Cornish-Fisher on the normal quantile)."""
    z, v = {0.95: Z95, 0.8: Z80}[p], n - 1
    return z + (z**3 + z) / (4 * v) + (5 * z**5 + 16 * z**3 + 3 * z) / (96 * v * v)


def load(d):
    """per set: measure[(world, arm)][group or 'mean' or 'worst']"""
    sets = []
    for f in sorted(glob.glob(d + "/cy_*.json")):
        x, m, g = json.load(open(f)), {}, []
        for o in x["out"]:
            by = {
                k: st.mean(c["de"] for c in o["cells"] if c["g"] == k) for k in GROUPS
            }
            by["mean"] = st.mean(by.values())
            by["worst"] = max(c["de"] for c in o["cells"])
            by["tail"] = {
                k: max(c["de"] for c in o["cells"] if c["g"] == k) for k in GROUPS
            }
            m[o["world"], o["arm"]] = by
            if o["arm"] == "now" and o["world"] == "green":
                g = [c["green"] for c in o["cells"] if c["r"] == "1:0.35|3:0.65"][0]
        sets.append(
            dict(
                i=x["i"], strength=tuple(x["strength"]), fault=x["fault"], m=m, green=g
            )
        )
    return sets


def pooled(s, arm, k):
    return st.mean(s["m"][w, arm][k] for w in WORLDS)


def spreads(sets):
    """s_g: what one more reading of the same card changes, sd over noise draws, averaged over worlds in rms."""
    out = {}
    for k in GROUPS + ["mean", "worst"]:
        v = [
            (s["m"][w, "again"][k] - s["m"][w, "now"][k]) ** 2 / 2
            for s in sets
            for w in WORLDS
        ]
        out[k] = math.sqrt(st.mean(v))
    return out


def pilot(d):
    sets = load(d)
    s = spreads(sets)
    need = {}
    for arm in ("swap", "add"):
        for k in GROUPS + ["worst"]:
            sd = st.stdev([pooled(x, arm, k) - pooled(x, "now", k) for x in sets])
            n = 4
            while n < 400 and (tq(0.95, n) + tq(0.8, n)) * sd / math.sqrt(n) > s[k]:
                n += 4
            need[f"{arm} {k}"] = [round(sd, 3), n]
        sd = st.stdev([pooled(x, arm, "C+Y") - pooled(x, "now", "C+Y") for x in sets])
        n = 4
        while n < 400 and (tq(0.95, n) + tq(0.8, n)) * sd / math.sqrt(n) > GAIN:
            n += 4
        need[f"{arm} C+Y gain"] = [round(sd, 3), n]
    most = max(v[1] for k, v in need.items() if not k.endswith("worst"))
    n = min(96, max(32, max(v[1] for v in need.values())))
    print("sets", len(sets), "\nspread s_g", {k: round(v, 3) for k, v in s.items()})
    print("sd of the difference, sets needed", json.dumps(need))
    g = [x["green"] for x in sets]
    print(
        "validity: ln green predicted/true, cyan 35 + yellow 65, card now, world green: mean %.3f, by set"
        % st.mean(g),
        [round(v, 2) for v in g],
    )
    print("fault size reached", [round(x["fault"], 2) for x in sets])
    print(
        "n =", n, "| STOP, no verdict" if most > 96 or st.mean(g) < 0.15 else "| go on"
    )
    json.dump(dict(s=s, n=n, valid=st.mean(g)), open(d + "/spreads.json", "w"))


def final(d, sp):
    sets, s = load(d), json.load(open(sp))["s"]
    n = len(sets)
    up = lambda v: st.mean(v) + tq(0.95, n) * st.stdev(v) / math.sqrt(n)
    print("sets", n, "validity %.3f" % st.mean(x["green"] for x in sets))
    print(
        "mean dE00 pooled over the three truths; change against the card now (one-sided 95 % upper limit); allowed worsening s_g"
    )
    diff = {}
    for k in GROUPS + ["mean", "worst"]:
        r = f"{k:6s} estimate {st.mean(pooled(x,'estimate',k) for x in sets):5.2f} now {st.mean(pooled(x,'now',k) for x in sets):5.2f}"
        for arm in ("swap", "add"):
            v = diff[arm, k] = [pooled(x, arm, k) - pooled(x, "now", k) for x in sets]
            r += f" | {arm} {st.mean(v):+.3f} ({up(v):+.3f})"
        print(r, f"| s {s[k]:.3f}")
    print("\nby truth")
    for w in WORLDS:
        for k in GROUPS + ["mean", "worst"]:
            print(
                f"{w:9s}{k:6s} now {st.mean(x['m'][w,'now'][k] for x in sets):5.2f}",
                *[
                    f"{a} {st.mean(x['m'][w,a][k]-x['m'][w,'now'][k] for x in sets):+.3f}"
                    for a in ("swap", "add")
                ],
            )
    print("\nby true strength (cyan, yellow in ln 2)")
    for q in sorted({x["strength"] for x in sets}):
        sub = [x for x in sets if x["strength"] == q]
        print(
            q,
            len(sub),
            *[
                f"{a} {k} {st.mean(pooled(x,a,k)-pooled(x,'now',k) for x in sub):+.3f}"
                for a in ("swap", "add")
                for k in ("C+Y", "M+Y", "mean")
            ],
        )
    print("\nworst recipe of the group, mean over sets")
    for k in GROUPS:
        t = lambda a: st.mean(
            st.mean(x["m"][w, a]["tail"][k] for w in WORLDS) for x in sets
        )
        print(
            f"{k:6s} now {t('now'):.2f} swap {t('swap')-t('now'):+.3f} add {t('add')-t('now'):+.3f}"
        )
    ok = {}
    for arm in ("swap", "add"):
        m = {k: st.mean(diff[arm, k]) for k in GROUPS}
        c = {
            "1 mean over groups falls": up(diff[arm, "mean"]) < 0,
            "2 C+Y falls, by 0.15 or more": up(diff[arm, "C+Y"]) < 0
            and m["C+Y"] <= -GAIN,
            "3 no other group worse than s_g": all(
                up(diff[arm, k]) < s[k] for k in GROUPS[1:]
            ),
            "4 worst recipe not worse than s": up(diff[arm, "worst"]) < s["worst"],
            "5 no group worse than s_g in any truth": all(
                st.mean(x["m"][w, arm][k] - x["m"][w, "now"][k] for x in sets) < s[k]
                for w in WORLDS
                for k in GROUPS
            ),
            "6 C+Y gain larger than any loss": -m["C+Y"]
            > max(m[k] for k in GROUPS[1:]),
        }
        ok[arm] = all(c.values())
        print("\n", arm, "passes" if ok[arm] else "does not pass", json.dumps(c))
    v = [a - b for a, b in zip(diff["add", "mean"], diff["swap", "mean"])]
    better = up(v) < 0
    print(f"\nadd against swap, mean over the groups {st.mean(v):+.3f} ({up(v):+.3f})")
    print(
        "RECOMMENDED:",
        "add"
        if ok["add"] and (better or not ok["swap"])
        else "swap"
        if ok["swap"]
        else "the card stays",
    )


if __name__ == "__main__":
    pilot(sys.argv[2]) if sys.argv[1] == "pilot" else final(sys.argv[2], sys.argv[3])

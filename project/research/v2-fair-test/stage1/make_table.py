#!/usr/bin/env python3
"""Tables of the Stage 1 fits from fair1_<VARIANT>.json (python3 -I make_table.py DIR > table.md)."""

import json, sys, os

d = sys.argv[1]
order = ["R0", "J", "Ta", "Tc", "TcS", "Tc_b", "Tc_c", "TcS_b", "TcS_c"]
FOLDS = ["P1r1", "P1r2", "P1r3", "WDG", "V1", "V2"]
rows = {}
for v in order:
    p = os.path.join(d, f"fair1_{v}.json")
    if os.path.exists(p):
        rows[v] = json.load(open(p))


def f3(x):
    return " / ".join(f"{a:.3g}" for a in x)


def lum(v):
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


print(
    "## In-sample score on the common scorer (NOT a selection result: every window was in the fit)\n"
)
print(
    "| fit | chosen start | training objective (start spread) | M | P | "
    + " | ".join(FOLDS)
    + " | stop |"
)
print("|" + "---|" * (6 + len(FOLDS)))
for v, r in rows.items():
    b = r["best"]
    sc = b["score"]
    so = r["startObjectives"]
    print(
        f"| {v} | {r['chosenByTrainingObjective']} | {b['objective']:.4g} ({min(so):.4g} to {max(so):.4g}) | "
        f"{sc['M']:.2f} | {sc['P']:.2f} | "
        + " | ".join(f"{sc['folds'][f]['median']:.2f}" for f in FOLDS)
        + f" | {b['stopReason']} |"
    )
print("\nStart spread of M / P (all four starts, each scored in-sample):\n")
for v, r in rows.items():
    print(
        f"- {v}: M {f3(r['startM'])}; P {f3(r['startP'])}; objectives {f3(r['startObjectives'])}"
    )
print("\n## Fitted values of the chosen start\n")
print(
    "| fit | rback | deposit | K mut (r/g/b) | K alb (r/g/b) | predicted pure W wall (r/g/b) | bare W top | bare K |"
)
print("|" + "---|" * 8)
for v, r in rows.items():
    b = r["best"]
    print(
        f"| {v} | {b['rback']:.4f} | {b['deposit']:.5f} | {f3(b['kMut'])} | {f3(b['kAlb'])} | "
        f"{f3(b['whiteWallR'])} | {f3(b['whiteTopR'])} | {f3(b['blackBareR'])} |"
    )
print("\n## Sensitivity rows of the in-sample score (M / P)\n")
print("| fit | K0 0.0255 (default) | K0 0.01 | K0 0.05 | pair footing |")
print("|---|---|---|---|---|")
for v, r in rows.items():
    s = r["best"]["sensitivity"]
    sc = r["best"]["score"]
    print(
        f"| {v} | {sc['M']:.2f} / {sc['P']:.2f} | {s['K0_0_01']['M']:.2f} / {s['K0_0_01']['P']:.2f} | "
        f"{s['K0_0_05']['M']:.2f} / {s['K0_0_05']['P']:.2f} | {s['pairFooting']['M']:.2f} / {s['pairFooting']['P']:.2f} |"
    )
print(
    "\n## All optics of the chosen start (mut and albedo, r/g/b per filament C M Y K W)\n"
)
for v, r in rows.items():
    b = r["best"]
    print(
        f"- {v}: mut "
        + "; ".join(f3(m) for m in b["mut"])
        + " | alb "
        + "; ".join(f3(m) for m in b["alb"])
    )
print(
    "\n## Stage-1 photometric terms of the T fits (field exp(a u + b u^2) per photo, from the W references)\n"
)
for v in ["Ta", "Tc"]:
    if v in rows:
        fl = rows[v]["best"]["fields"]
        print(
            f"- {v}: "
            + "; ".join(
                f"{k}: a {x['a']:.3f}, b {x['b']:.3f}"
                for k, x in fl.items()
                if x["terms"]
            )
        )
if "J" in rows:
    j = rows["J"]["best"]
    print("\n## J nuisance terms and model-error scales\n")
    print(
        "- tau: "
        + json.dumps({k: round(x, 4) for k, x in (j.get("tau") or {}).items()})
    )
    nu = j.get("nuisance") or {}
    print("- nuisance: " + "; ".join(f"{k} {x:.4g}" for k, x in sorted(nu.items())))

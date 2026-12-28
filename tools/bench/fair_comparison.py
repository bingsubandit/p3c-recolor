#!/usr/bin/env python3
"""The other colour-mixing formulas with the same calibration data as ours.

    python3 tools/bench/fair_comparison.py                   # card, then score
    python3 tools/bench/fair_comparison.py card              # fits on the Dec 13 card; never opens job 1
    python3 tools/bench/fair_comparison.py score             # scores the fits of `card` on job 1
    python3 tools/bench/fair_comparison.py set JOB.json OUT.json   # the same variants for any filament set
    python3 tools/bench/fair_comparison.py summary IN.json OUT.json  # statistics and paired intervals (evalScore.ts)

Variants, objective, starts and seeds are registered in project/research/fair-comparison-prereg-2026-12-28.md.
Every formula is the one of tools/bench (bmm.py, prusa.py, baselines.py); only its input colours or, for Prusa (b),
its constants change. No colour value is printed.

JOB: {"hex": {slot: "#rrggbb"}, "td": {slot: mm}, "black": slot, "white": slot,
      "captureSets": {id: [{"c": [slots], "r": [ratios], "rel": [3]}]}, "recipes": [{"c": [...], "r": [...]}]}
OUT: per arm (and capture set) `lin` per recipe with the arm's own `refK` and `refW`: the fields of a freeze file.

IN: {"groups": {name: {"ours": [dE00], "theirs": {arm: [dE00]}}}}, one value per recipe.
OUT: {name: {"ours": statistics, "theirs": {arm: statistics and "oursMinusTheirs"}}}.

Scale. A card cell is rel = (cell - K) / (W - K) per channel. A prediction becomes rel with its own black and white,
and both sides go through the scorer's convention, lin = max(1e-5, rel (0.85 - 0.02) + 0.02)
(app/src/lib/benchmark/score.ts). A measured solid enters a formula by the inverse of the first step, as an 8-bit hex.
"""

import hashlib
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import baselines as BL  # noqa: E402
import prusa as PR  # noqa: E402
from bmm import blend_color_multi  # noqa: E402
from colorlib import (  # noqa: E402
    de00,
    gam,
    hex_lin,
    lab_of_hex,
    lab_of_lin,
    percentile,
)

PROD = "data/benchmark/production"
TARGETS = f"{PROD}/targets/dec13/targets-v4.json"
TARGETS_SHA = "86c1ab94772d6f14e986ef0456707918113c7a7946647a40db662abd1c2d093b"
REFIT = f"{PROD}/comparators/prusa-refit-fitting-set.json"
SCORE = f"{PROD}/eval-2b/score-backing-assumed"
SCORE_SHA = "b6f00e612bad0d5483a6982b742c9ca65ff5701800e81cfbcd280cf1469352d8"
OUT = f"{PROD}/eval-2b/fair-comparison"

PAIRS = {
    "pairA": ("APC_0056.dng", "APC_0060.dng"),
    "pairB": ("APC_0057.dng", "APC_0059.dng"),
}
IMAGEMAP = dict(order="interleave", h=0.04, D=24, lkind="Lstar")  # as tools/bench.py
BK, BW, FLOOR = 0.02, 0.85, 1e-5
N_BOOT, SEED = 10000, 20261228


class FilamentSet:
    """Slots with the hexes and TDs a customer has; black and white are the references and are never fitted."""

    def __init__(self, hexes, td, black, white):
        self.hex = {int(k): v.lower() for k, v in hexes.items()}
        self.td = {int(k): v for k, v in td.items()}
        self.black, self.white = black, white
        self.free = [s for s in sorted(self.hex) if s not in (black, white)]


# the built-in set of job 1 (app/src/lib/publishedFilaments.ts; cyan, magenta and yellow publish neither hex nor TD,
# their hexes are the FOGRA39 stand-ins the estimate also starts from)
BUILTIN = FilamentSet(
    {1: "#0097da", 2: "#d80b7b", 3: "#f7e000", 4: "#0d110e", 5: "#ffffff"},
    {4: 0.7, 5: 5},
    4,
    5,
)


def load(rel, sha=None):
    with open(os.path.join(ROOT, rel), "rb") as f:
        raw = f.read()
    if sha and hashlib.sha256(raw).hexdigest() != sha:
        sys.exit(f"{rel}: not the frozen file")
    return json.loads(raw)


def save(name, doc):
    os.makedirs(os.path.join(ROOT, OUT), exist_ok=True)
    with open(os.path.join(ROOT, OUT, name), "w") as f:
        json.dump(doc, f, indent=1)
        f.write("\n")


def mean(x):
    return sum(x) / len(x)


# ---- scale ------------------------------------------------------------------------------------------------


def lab_to_lin(lab):
    """app/src/lib/color.ts labToLin, clipped to [0, 1]."""
    L, a, b = lab
    fy = (L + 16) / 116
    eps, kappa = 216 / 24389, 24389 / 27

    def inv(t):
        return t**3 if t**3 > eps else (116 * t - 16) / kappa

    x, y, z = inv(fy + a / 500) * 0.95047, inv(fy), inv(fy - b / 200) * 1.08883
    rgb = (
        3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
        -0.969266 * x + 1.8760108 * y + 0.041556 * z,
        0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
    )
    return [min(1.0, max(0.0, v)) for v in rgb]


def rel_lab(rel):
    return lab_of_lin(*[max(FLOOR, r * (BW - BK) + BK) for r in rel])


def hex_of_rel(fs, rel):
    k, w = hex_lin(fs.hex[fs.black]), hex_lin(fs.hex[fs.white])
    lin = [k[i] + rel[i] * (w[i] - k[i]) for i in range(3)]
    return "#" + "".join(f"{round(255 * gam(v)):02x}" for v in lin)


# ---- formulas: (colours by slot, slots, ratios, constants, set) -> Lab ------------------------------------


def f_bambu(cols, c, r, P, fs):
    # integer percents, as tools/bench/comparators.py
    pct = [round(q * 100) for q in r]
    return lab_of_hex(blend_color_multi([cols[i] for i in c], pct))


def f_prusa(cols, c, r, P, fs):
    return PR.predict([(cols[i], q) for i, q in zip(c, r)], P or PR.PUBLISHED)


def f_yn2(cols, c, r, P, fs):
    return BL.yn2([(cols[i], q) for i, q in zip(c, r)])


def f_imagemap(cols, c, r, P, fs):
    # published TD of the filament; without one the formula's own fallback from the colour it is given
    td = {cols[i].lower(): fs.td[i] for i in c if i in fs.td}
    return BL.imagemap([(cols[i], q) for i, q in zip(c, r)], td, **IMAGEMAP)


FORMULAS = {"bambu": f_bambu, "prusa": f_prusa, "pp_yn2": f_yn2, "imagemap": f_imagemap}


def predict_lin(arm, fs, c, r):
    lab = FORMULAS[arm["formula"]](arm["colours"], c, r, arm.get("constants"), fs)
    return lab_to_lin(lab)


def predict_labs(arm, fs, recipes):
    """Predictions in the scorer's Lab: formula, clip, the arm's own black and white, convention."""
    k = predict_lin(arm, fs, [fs.black], [1.0])
    w = predict_lin(arm, fs, [fs.white], [1.0])
    out = []
    for c, r in recipes:
        p = predict_lin(arm, fs, c, r)
        out.append(rel_lab([(p[i] - k[i]) / (w[i] - k[i]) for i in range(3)]))
    return out


def errors_on(arm, fs, rows):
    pred = predict_labs(arm, fs, [(c, r) for c, r, _ in rows])
    return [de00(rel_lab(rel), p) for (_, _, rel), p in zip(rows, pred)]


# ---- the variants: a function of the card's cells only ----------------------------------------------------


def fit_constants(fs, cols, mixes, start):
    """The existing refit (`prusa._descent` on the mean dE00) from a given start, on the scorer's scale."""

    def obj(v):
        arm = dict(formula="prusa", colours=cols, constants=dict(zip(PR.KEYS, v)))
        try:
            e = mean(errors_on(arm, fs, mixes))
        except (ArithmeticError, ValueError, TypeError):
            return math.inf
        return e if math.isfinite(e) else math.inf

    return dict(zip(PR.KEYS, PR._descent(obj, [start[k] for k in PR.KEYS])))


def _moves(n):
    out = [((i, d),) for i in range(n) for d in (1, -1)]
    for i in range(n):
        for j in range(i + 1, n):
            if i // 3 == j // 3:
                out += [((i, d), (j, e)) for d in (1, -1) for e in (1, -1)]
    return out


def fit_colours(formula, fs, rows, starts, constants=None):
    """Free 8-bit colours of the free filaments: least sum of dE00^2, lmmap's data term (no prior). Pattern search
    with steps 32, 16 .. 1 over single channels and channel pairs of a filament, from each start; the best is kept."""
    n = 3 * len(fs.free)

    def colours(v):
        cols = dict(fs.hex)
        for m, f in enumerate(fs.free):
            cols[f] = "#" + "".join(f"{u:02x}" for u in v[3 * m : 3 * m + 3])
        return cols

    cache = {}

    def cost(v):
        t = tuple(v)
        if t not in cache:
            arm = dict(formula=formula, colours=colours(t), constants=constants)
            cache[t] = sum(e * e for e in errors_on(arm, fs, rows))
        return cache[t]

    best, best_x = math.inf, None
    for s in starts:
        x = [int(s[f][i : i + 2], 16) for f in fs.free for i in (1, 3, 5)]
        step = 32
        while step:
            moved = False
            for m in _moves(n):
                y = list(x)
                for i, d in m:
                    y[i] = min(255, max(0, y[i] + d * step))
                if cost(y) < cost(x) - 1e-9:
                    x, moved = y, True
            if not moved:
                step //= 2
        if cost(x) < best:
            best, best_x = cost(x), x
    return colours(best_x)


def calibrated_arms(fs, rows):
    """Every registered variant from one capture set. rows = [(slots, ratios, rel)] of the card's cells."""
    refit = load(REFIT)["constants"]
    mixes = [x for x in rows if len(x[0]) > 1]
    solid = {c[0]: hex_of_rel(fs, rel) for c, _, rel in rows if len(c) == 1}
    measured = {**fs.hex, **{s: h for s, h in solid.items() if s in fs.free}}
    forms = {n: (n, None) for n in FORMULAS}
    forms["prusa-refit"] = ("prusa", refit)
    arms = {}
    for name, (formula, P) in forms.items():
        arms[f"{name}:a"] = dict(formula=formula, colours=measured, constants=P)
        for key, data in (("c", rows), ("c-mixes", mixes)):
            cols = fit_colours(formula, fs, data, [fs.hex, measured], P)
            arms[f"{name}:{key}"] = dict(formula=formula, colours=cols, constants=P)
    starts = {"published": PR.PUBLISHED, "fitting-set": refit}
    loo = {}
    for s, P0 in starts.items():
        e = []
        for i, held in enumerate(mixes):
            P = fit_constants(fs, measured, mixes[:i] + mixes[i + 1 :], P0)
            arm = dict(formula="prusa", colours=measured, constants=P)
            e += errors_on(arm, fs, [held])
        loo[s] = mean(e)
    pick = min(starts, key=lambda s: loo[s])  # a tie goes to the published start
    for s, P0 in starts.items():
        P = fit_constants(fs, measured, mixes, P0)
        arms[f"prusa:b-from-{s}"] = dict(formula="prusa", colours=measured, constants=P)
    arms["prusa:b"] = {**arms[f"prusa:b-from-{pick}"], "start": pick, "loo": loo}
    for arm in arms.values():
        arm["cardMixesMeanDE00"] = mean(errors_on(arm, fs, mixes))
    return arms


def blind_arms(fs):
    refit = load(REFIT)["constants"]
    arms = {n: dict(formula=n, colours=fs.hex, constants=None) for n in FORMULAS}
    arms["prusa-refit"] = dict(formula="prusa", colours=fs.hex, constants=refit)
    return arms


# ---- the Dec 13 card and job 1 ----------------------------------------------------------------------------


def card(pair):
    """The 16 cells as lmmap got them: the median (here the mean) of the pair's one or two readings."""
    pieces = load(f"{PROD}/pieces.json")["pieces"]
    piece = next(p for p in pieces if p["pieceId"] == "card-2026-12-13")
    recipe = {r["regionId"]: r["recipeIntended"] for r in piece["regions"]}
    out = []
    for reg in load(TARGETS, TARGETS_SHA)["regions"]:
        obs = [o["rel"] for o in reg["perPhoto"] if o["photo"] in PAIRS[pair]]
        q = recipe[reg["regionId"]]
        rel = [mean([o[k] for o in obs]) for k in range(3)]
        out.append((q["comps"], q["ratios"], rel))
    if len(out) != 16:
        sys.exit(f"{pair}: {len(out)} cells")
    return out


def stage_card():
    out = {p: calibrated_arms(BUILTIN, card(p)) for p in PAIRS}
    for pair, arms in out.items():
        for k, x in arms.items():
            extra = f" start {x['start']}, left out {x['loo']}" if "loo" in x else ""
            print(f"{pair} {k:26s} card mixes {x['cardMixesMeanDE00']:.2f}{extra}")
    save("card-fits.json", {"targetsSha256": TARGETS_SHA, "pairs": out})


def stats(e):
    return dict(
        mean=mean(e),
        median=percentile(e, 50),
        p90=percentile(e, 90),
        worst=max(e),
        under5=sum(x < 5 for x in e),
        n=len(e),
    )


def paired(ours, theirs):
    """Ours minus theirs over the recipes: mean, percentile bootstrap 95 %, recipes where ours is nearer."""
    d = [a - b for a, b in zip(ours, theirs)]
    rnd = random.Random(SEED)
    n = len(d)
    m = [mean([d[rnd.randrange(n)] for _ in range(n)]) for _ in range(N_BOOT)]
    return dict(
        diff=mean(d),
        lo=percentile(m, 2.5),
        hi=percentile(m, 97.5),
        wins=sum(x < 0 for x in d),
        n=n,
    )


def print_table(title, ours, rows):
    print(f"\n{title}")
    print(
        f"| Method | Mean | Median | p90 | Worst | Under 5 | {ours} minus it (95 %) | {ours} nearer |"
    )
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for k, x in rows.items():
        p, tail = x.get("oursMinusTheirs"), " | "
        if p:
            tail = f"{p['diff']:+.2f} ({p['lo']:+.2f} to {p['hi']:+.2f}) | {p['wins']}/{p['n']}"
        nums = " | ".join(f"{x[q]:.2f}" for q in ("mean", "median", "p90", "worst"))
        print(f"| {k} | {nums} | {x['under5']}/{x['n']} | {tail} |")


def stage_score():
    fits = load(f"{OUT}/card-fits.json")
    if fits["targetsSha256"] != TARGETS_SHA:
        sys.exit("card-fits.json is from other targets")
    s = load(f"{SCORE}/job1_score.json", SCORE_SHA)
    readings = load(f"{SCORE}/readings.json")["combined"]
    v2 = load(f"{PROD}/eval-2b/freeze-3/recipes-v2.json")
    recipes = [(q["c"], q["r"]) for q in v2["unseen"] + v2["repeats"]]
    measured = {}
    for name in "AB":
        for x in readings[name]:
            i = int(x["cell"][4:]) - 1
            measured[s["cellRecipe"][name][i]] = rel_lab(x["rel"])

    def score(arm):
        pred = predict_labs(arm, BUILTIN, recipes)
        return [de00(measured[i], p) for i, p in enumerate(pred)]

    ours = {a: [mean(sum(r, [])) for r in s["errors"][a]] for a in s["errors"]}
    ours["estimate"] = s["estimate"]
    blind = {k: score(a) for k, a in blind_arms(BUILTIN).items()}
    # control: the scorer's own numbers for the frozen comparators
    for k in ("prusa", "prusa-refit", "bambu"):
        off = max(abs(a - b) for a, b in zip(blind[k], s["referenceErrors"][k]))
        if off > 1e-3:
            sys.exit(f"{k}: differs from the registered score by {off}")
    pairs = fits["pairs"]
    cal = {}
    for k in pairs["pairA"]:
        cal[k] = [mean(e) for e in zip(*(score(_slots(p[k])) for p in pairs.values()))]

    doc = {"bootstrap": dict(n=N_BOOT, seed=SEED, unit="recipe", interval="95 %")}
    parts = (
        ("withoutCalibration", "estimate", blind),
        (
            "withCalibration",
            "lmmap",
            {"lmeb": ours["lmeb"], "coord": ours["coord"], **cal},
        ),
    )
    for sub, n in (("seeded24", 24), ("all28", 28)):
        doc[sub] = {}
        for part, us, others in parts:
            rows = {us: stats(ours[us][:n])}
            for k, e in others.items():
                d = paired(ours[us][:n], e[:n])
                rows[k] = {**stats(e[:n]), "oursMinusTheirs": d}
            doc[sub][part] = rows
            print_table(f"{sub}, {part}", us, rows)
    # added after the scoring (not registered): lmmap against the uncalibrated formulas, each formula against itself
    # without the card, and the four dark recipes apart (the first four of the 24)
    doc["addedAfterScoring"] = {
        "lmmapMinusUncalibrated": {
            sub: {k: paired(ours["lmmap"][:n], e[:n]) for k, e in blind.items()}
            for sub, n in (("seeded24", 24), ("all28", 28))
        },
        "calibratedMinusOwnUncalibrated24": {
            k: paired(e[:24], blind[k.split(":")[0]][:24]) for k, e in cal.items()
        },
        "meanDark4AndOther20": {
            k: [mean(e[:4]), mean(e[4:24])] for k, e in {**ours, **blind, **cal}.items()
        },
    }
    doc["perRecipeDE00"] = {**ours, **blind, **cal}
    save("results.json", doc)


def _slots(arm):
    return {**arm, "colours": {int(k): v for k, v in arm["colours"].items()}}


def stage_set(job_path, out_path):
    with open(job_path) as f:
        job = json.load(f)
    fs = FilamentSet(job["hex"], job.get("td", {}), job["black"], job["white"])

    def frozen(arm):
        return dict(
            lin=[predict_lin(arm, fs, q["c"], q["r"]) for q in job["recipes"]],
            refK=predict_lin(arm, fs, [fs.black], [1.0]),
            refW=predict_lin(arm, fs, [fs.white], [1.0]),
        )

    out = {"withoutCalibration": {k: frozen(a) for k, a in blind_arms(fs).items()}}
    out["withCalibration"] = {
        cs: {
            k: frozen(a)
            for k, a in calibrated_arms(
                fs, [(x["c"], x["r"], x["rel"]) for x in rows]
            ).items()
        }
        for cs, rows in job["captureSets"].items()
    }
    with open(out_path, "w") as f:
        json.dump(out, f)


def stage_summary(in_path, out_path):
    with open(in_path) as f:
        groups = json.load(f)["groups"]
    out = {}
    for name, g in groups.items():
        theirs = {
            k: {**stats(e), "oursMinusTheirs": paired(g["ours"], e)}
            for k, e in g["theirs"].items()
        }
        out[name] = dict(ours=stats(g["ours"]), theirs=theirs)
    with open(out_path, "w") as f:
        json.dump(out, f)


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["set"] and len(a) == 3:
        stage_set(a[1], a[2])
    elif a[:1] == ["summary"] and len(a) == 3:
        stage_summary(a[1], a[2])
    elif a in ([], ["card"], ["score"]):
        if a != ["score"]:
            stage_card()
        if a != ["card"]:
            stage_score()
    else:
        sys.exit(__doc__)

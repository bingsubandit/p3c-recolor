#!/usr/bin/env python3
"""Standing accuracy benchmark: every colour-mixing method on every dataset (goal 4 in docs/goals.md).

    python3 tools/bench.py [--full] [--check] [--out data/benchmark]
    npm --prefix app run bench            # same thing

Scores CIEDE2000 (median, p90, mean) of seven methods on the measured swatches:

  ours_uncal   light model from published data only (hex + default TD; app/src/lib/filaments.ts)
  ours_cal     the app's fitted optics (app/tests/fixtures/historical/model_cone.json and recipes.json) on the
               ledger; on Prusa's sets, per-filament extinction fitted on the training folds (4-fold CV)
  bambu        Bambu Studio FilamentMixer (polynomial on hex; tools/bench/bmm.py)
  prusa        Prusa ColorMix as published (Yule-Nielsen n=3 + corrections)
  pp_yn2       clean-room baseline: PaintPort Yule-Nielsen n=2 on hex (tools/bench/baselines.py)
  imagemap     clean-room baseline: ImageMap TD-alpha over-compositing (mapping chosen on the Prusa fitting set)
  prusa_refit  the same formula with its eleven constants refitted (ledger: on the model test print;
               Prusa sets: 4-fold CV on the set itself)

Datasets: our measurement ledger (data/measurements/measurements.json) and Prusa's open data
(data/benchmark/prusa/*.jsonl). Writes data/benchmark/results.json and results.md. Deterministic: fixed
Monte Carlo seeds, fixed CV folds. --check exits 1 when ours_cal on the held-out check print is worse than
data/benchmark/thresholds.json allows.
"""

import argparse
import json
import os
import random
import re
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(HERE, "bench"))

import prusa as PR  # noqa: E402
import baselines as BL  # noqa: E402
from bmm import blend_color_multi  # noqa: E402
from colorlib import (  # noqa: E402
    de00,
    gam,
    hex_lin,
    lab_of_hex,
    lab_of_lin,
    lin,
    hex_rgb,
    median,
    percentile,
)

METHODS = [
    "ours_uncal",
    "ours_cal",
    "bambu",
    "prusa",
    "prusa_refit",
    "pp_yn2",
    "imagemap",
]
# diagnostics: none now (the black patch was removed on 2026-12-10; older results.md rows keep the no-patch columns)
EXTRA = []
METHOD_NAMES = {
    "ours_uncal": "Ours, uncalibrated",
    "ours_cal": "Ours, calibrated",
    "bambu": "Bambu FilamentMixer",
    "prusa": "Prusa ColorMix (published)",
    "prusa_refit": "Prusa ColorMix (refit)",
    "pp_yn2": "PaintPort Yule-Nielsen n=2 (baseline)",
    "imagemap": "ImageMap TD over-compositing (baseline)",
}
# photon budgets: fast keeps CI within its job limit; --full is the high-accuracy run. evalPhotons / invPhotons /
# fitPhotons drive only the Prusa calibrated (CV) rows. At 2000 / 1000 / 500 they were a seed lottery (fitting-set
# median 6.5-10.7 across seeds); 20000 / 30000 / 2000 brings the seed spread to ~0.3. Chosen on Prusa's fitting
# set only (research/prusa-cal-regression.md).
CFG = {
    "fast": dict(evalPhotons=20000, invPhotons=30000, fitPhotons=2000, sweeps=2,
                 factors=[0.4, 0.7, 1.4, 2.5], prusaAngle=90, uncalPhotons=20000, uncalInvPhotons=30000),
    "full": dict(evalPhotons=20000, invPhotons=30000, fitPhotons=4000, sweeps=3,
                 factors=[0.25, 0.5, 0.7, 1.4, 2, 4], prusaAngle=90, uncalPhotons=20000, uncalInvPhotons=30000),
}  # fmt: skip
CV_FOLDS = 4
CV_SEED = 1
# The filaments of the app's built-in CMYKW set (shipped table), slot order C, M, Y, K, W
LEDGER_HEXES = ["#0086D6", "#EC008C", "#F4EE2A", "#000000", "#FFFFFF"]
SLOT = {"C": 0, "M": 1, "Y": 2, "K": 3, "W": 4}


# ---------------------------------------------------------------------------------------------
# hex-based methods


def tohex(lin_rgb):
    return "#%02X%02X%02X" % tuple(round(gam(min(1, c)) * 255) for c in lin_rgb)


def bambu_predict(parts):
    """Bambu Studio's mixed-filament swatch colour; weights are integer percents as in the slicer."""
    hx = blend_color_multi([h for h, _ in parts], [round(q * 100) for _, q in parts])
    return lab_of_hex(hx)


# ImageMap layer mapping, chosen on Prusa's fitting set only (data/benchmark/baselines-prereg.md)
IMAGEMAP_MAPPING = dict(order="interleave", h=0.04, D=24, lkind="Lstar")


def hex_methods(parts, td=None):
    return {
        "bambu": bambu_predict(parts),
        "prusa": PR.predict(parts),
        "pp_yn2": BL.yn2(parts),
        "imagemap": BL.imagemap(parts, td, **IMAGEMAP_MAPPING),
    }


# ---------------------------------------------------------------------------------------------
# datasets


def parse_mix(text):
    """'Y+K 2%K' -> [('Y', .98), ('K', .02)]; 'C+Y 25/75'; 'Sky C25 W75'; 'C+M+Y equal'; 'C'."""
    t = text.strip()
    m = re.fullmatch(r"([CMYKW])\+([CMYKW]) (\d+)%([CMYKW])", t)
    if m:  # the letter after % is the dosed filament
        a, b, p = m.group(1), m.group(2), int(m.group(3)) / 100
        return [(k, p if k == m.group(4) else 1 - p) for k in (a, b)]
    m = re.fullmatch(r"([CMYKW])\+([CMYKW]) (\d+)/(\d+)", t)
    if m:
        return [
            (m.group(1), int(m.group(3)) / 100),
            (m.group(2), int(m.group(4)) / 100),
        ]
    if t == "C+M+Y equal":
        return [("C", 1 / 3), ("M", 1 / 3), ("Y", 1 / 3)]
    toks = re.findall(r"\b([CMYKW])(\d+)\b", t)
    if toks and re.fullmatch(r"[A-Za-z]+( [CMYKW]\d+)+", t):
        return [(k, int(v) / 100) for k, v in toks]
    if re.fullmatch(r"[CMYKW]", t):
        return [(t, 1.0)]
    return None


def ledger_datasets():
    """Rows of the measurement ledger that are a known recipe with a measured Lab under a valid
    normalisation (see data/measurements/README.md). Returns a list of dataset dicts."""
    rows = json.load(open(os.path.join(ROOT, "data/measurements/measurements.json")))
    out = []

    # 1. calibration check: 11 mixes the model never saw. Re-measured IMG_2774 face boxes (original box
    # geometry); 'paper' and 'paper+K' are the two normalisations the legend's pass figures use.
    recipes = {}
    for r in rows:
        if r["print"] == "P3C calibration check" and "normalization" in r["photo"]:
            m = re.match(r"(\d+) (\w+)", r["swatch"])
            recipes[m.group(2)] = (r["recipe"], parse_mix(r["recipe"]))
    for variant, label in (
        ("paper (x0.9), original box geometry", "paper"),
        ("paper+K, original box geometry", "paper+K"),
    ):
        items = []
        for r in rows:
            if (
                r["print"] == "P3C calibration check"
                and r["photo"].startswith("c70d9b10")
                and r.get("variant") == variant
            ):
                n, name = re.match(r"(\d+) (\w+)", r["swatch"]).groups()
                if int(n) <= 11:
                    items.append(
                        dict(id=r["swatch"], recipe=recipes[name][0],
                             mix=recipes[name][1], lab=r["measured"]["lab"], in_sample=False)
                    )  # fmt: skip
        out.append(
            dict(
                name="ledger-check-print" if label == "paper" else "ledger-check-print-paperK",
                title=f"Calibration check print, {label} normalisation",
                desc="11 unseen mixes (IMG_2774 face boxes, re-measured Dec 3). Held out: the shipped "
                "optics were fitted before this print existed.",
                angle=90, rows=items,
            )
        )  # fmt: skip

    # 2. model test print overhead photo (IMG_2751, white nub x0.85): the data the optics were fitted to
    items = []
    for r in rows:
        if r["print"] == "P3C model test print" and r["photo"] == "IMG_2751 (overhead)":
            m = re.match(r"(Row \d \(\w+\)) #(\d+)", r["swatch"])
            mix = parse_mix(r["recipe"])
            if mix is None or r["recipe"] == "W" or r["recipe"].startswith("W "):
                continue  # walls over cores, 2-wall rows and the white nubs that define the normalisation
            items.append(
                dict(id=f"{m.group(1)} #{m.group(2)}", recipe=r["recipe"], mix=mix,
                     lab=r["measured"]["lab"], in_sample=True)
            )  # fmt: skip
    out.append(
        dict(name="ledger-model-test", title="Model test print (overhead photo)",
             desc="Solid swatches of the first test print: singles C, M, Y, K and 24 mixes. The shipped optics "
             "were fitted to these (in-sample for ours_cal); prusa_refit is also fitted to the mixes.",
             angle=90, rows=items)
    )  # fmt: skip

    # 3. quick black with C and M (IMG_2768): the 20% and 50% rows fitted the black patch, 5% did not
    items = []
    for r in rows:
        if r["print"] == "P3C quick black with C and M":
            mix = parse_mix(r["recipe"])
            pct = int(re.search(r"(\d+)%", r["recipe"]).group(1))
            items.append(
                dict(id=r["swatch"], recipe=r["recipe"], mix=mix, lab=r["measured"]["lab"],
                     in_sample=pct >= 20)
            )  # fmt: skip
    out.append(
        dict(name="ledger-quick-black", title="Quick black with C and M",
             desc="C+K and M+K at 5, 20 and 50% K. The 20/50% rows were used to fit the black patch "
             "(marked in-sample); the 5% rows were not.", angle=90, rows=items)
    )  # fmt: skip
    for ds in out:
        for it in ds["rows"]:
            it.setdefault("recipe", it["id"])
            it["parts"] = [(LEDGER_HEXES[SLOT[k]], q) for k, q in it["mix"]]
    return out


def prusa_tds():
    """Published TD by Prusa filament name (data/benchmark/prusa/filament-td.json; source recorded there)."""
    return json.load(open(os.path.join(ROOT, "data/benchmark/prusa/filament-td.json")))[
        "td"
    ]


def prusa_name(note):
    """'3 - Prusament PLA Simply Green' -> 'Simply Green' (the key of filament-td.json)."""
    n = re.sub(r"^\d+\s*-\s*", "", note).strip()
    if n.startswith(("Prusament", "PLA")):
        n = n.replace("Prusament PLA ", "").replace("PLA ", "", 1)
    return n


def prusa_datasets():
    out = []
    td_by_name = prusa_tds()
    for fname, title, in_sample in (
        ("fitting-set", "Prusa fitting set (mixes)", True),
        ("holdout-set", "Prusa 15-filament holdout (mixes)", False),
    ):
        path = os.path.join(ROOT, "data/benchmark/prusa", fname + ".jsonl")
        items = []
        td_by_hex = {}
        for i, line in enumerate(open(path)):
            r = json.loads(line)
            if len(r["combinations"]) < 2:
                name = prusa_name(r.get("note", ""))
                if name in td_by_name:
                    td_by_hex[r["hex"].lower()] = td_by_name[name]
                continue
            lab = [r["lab"]["L"], r["lab"]["a"], r["lab"]["b"]]
            items.append(
                dict(id=f"{fname}:{i}", recipe=r.get("note") or r["hex"], lab=lab, in_sample=in_sample,
                     parts=[(c["hex"].lower(), c["ratio"]) for c in r["combinations"]])
            )  # fmt: skip
        out.append(
            dict(name="prusa-" + fname.split("-")[0], title=title,
                 desc=("The set Prusa's constants were fitted on: in-sample for prusa. " if in_sample
                       else "Filaments and mixes Prusa's constants never saw: held out for prusa. ")
                 + "ours_cal and prusa_refit are 4-fold cross-validated on the set's own mixes (each "
                 "prediction comes from a fit that excluded that mix).",
                 angle=90, rows=items, cv=True, td=td_by_hex)
        )  # fmt: skip
    return out


# ---------------------------------------------------------------------------------------------


def stats(errs):
    return dict(
        n=len(errs),
        median=median(errs),
        p90=percentile(errs, 90),
        mean=sum(errs) / len(errs),
    )


def main():
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument(
        "--full",
        action="store_true",
        help="more photons and a finer calibration search (slow)",
    )
    ap.add_argument(
        "--check", action="store_true", help="exit 1 when the CI threshold is violated"
    )
    ap.add_argument("--out", default=os.path.join(ROOT, "data/benchmark"))
    ap.add_argument("--threads", type=int, default=0)
    args = ap.parse_args()
    mode = "full" if args.full else "fast"
    cfg = CFG[mode]
    t0 = time.time()

    led = ledger_datasets()
    prs = prusa_datasets()
    datasets = led + prs

    # CV folds for the Prusa sets (same recipe as the prior prusa_refit.py: seed 1, shuffled, idx[f::4])
    for ds in prs:
        idx = list(range(len(ds["rows"])))
        random.seed(CV_SEED)
        random.shuffle(idx)
        ds["folds"] = [sorted(idx[f::CV_FOLDS]) for f in range(CV_FOLDS)]

    # light-model side (node) in the background while Python does the hex methods
    job = dict(
        cfg=cfg,
        ledger=dict(rows=[
            dict(comps=[SLOT[k] for k, _ in it["mix"]], ratios=[q for _, q in it["mix"]], angle=ds["angle"])
            for ds in led for it in ds["rows"]
        ]),
        prusa=[
            dict(name=ds["name"], folds=ds["folds"], td=ds["td"],
                 rows=[dict(hex=[h for h, _ in it["parts"]], ratios=[q for _, q in it["parts"]], lab=it["lab"])
                       for it in ds["rows"]])
            for ds in prs
        ],
    )  # fmt: skip
    tmp = tempfile.mkdtemp(prefix="bench-")
    jpath, opath = os.path.join(tmp, "job.json"), os.path.join(tmp, "out.json")
    json.dump(job, open(jpath, "w"))
    cmd = ["npx", "tsx", "scripts/bench_ours.ts", jpath, opath] + (
        [str(args.threads)] if args.threads else []
    )
    proc = subprocess.Popen(cmd, cwd=os.path.join(ROOT, "app"))

    # hex methods
    for ds in datasets:
        for it in ds["rows"]:
            it["pred"] = hex_methods(it["parts"], ds.get("td"))

    # prusa refit: ledger = fitted on the model-test mixes; Prusa sets = 4-fold CV
    test_print = next(d for d in led if d["name"] == "ledger-model-test")
    fit_rows = [
        (it["parts"], it["lab"]) for it in test_print["rows"] if len(it["parts"]) > 1
    ]
    P_led = PR.refit(fit_rows)
    for ds in led:
        for it in ds["rows"]:
            it["pred"]["prusa_refit"] = (
                PR.predict(it["parts"], P_led)
                if len(it["parts"]) > 1
                else it["pred"]["prusa"]
            )
    for ds in prs:
        for fold in ds["folds"]:
            held = set(fold)
            train = [
                (it["parts"], it["lab"])
                for i, it in enumerate(ds["rows"])
                if i not in held
            ]
            P = PR.refit(train)
            for i in fold:
                ds["rows"][i]["pred"]["prusa_refit"] = PR.predict(
                    ds["rows"][i]["parts"], P
                )
    print(f"[bench] hex methods done in {time.time() - t0:.0f}s", file=sys.stderr)

    if proc.wait() != 0:
        sys.exit("bench_ours.ts failed")
    ours = json.load(open(opath))
    k = 0
    for ds in led:
        for it in ds["rows"]:
            it["pred"]["ours_cal"] = ours["ledger"][k]["cal"]
            it["pred"]["ours_uncal"] = ours["ledger"][k]["uncal"]
            k += 1
    for ds, o in zip(prs, ours["prusa"]):
        for i, it in enumerate(ds["rows"]):
            it["pred"]["ours_cal"] = o["cal_cv"][i]
            it["pred"]["ours_uncal"] = o["uncal"][i]
        ds["fold_scales"] = o["fold_scales"]

    # ---- score
    summary, out_ds = [], {}
    for ds in datasets:
        rows_out = []
        for it in ds["rows"]:
            preds = {}
            for m in METHODS + EXTRA:
                if m not in it["pred"]:
                    continue  # no CV fit with the patch off on Prusa's sets
                p = it["pred"][m]
                preds[m] = dict(
                    lab=[round(x, 2) for x in p], dE00=round(de00(it["lab"], p), 3)
                )
            rows_out.append(
                dict(id=it["id"], recipe=it["recipe"],
                     mix=[[k, round(q, 4)] for k, q in it.get("mix", [])] or None,
                     hex=[h for h, _ in it["parts"]], ratios=[round(q, 4) for _, q in it["parts"]],
                     measured_lab=[round(x, 2) for x in it["lab"]], in_sample=it["in_sample"], predictions=preds)
            )  # fmt: skip
        subsets = {"all": rows_out}
        if any(r["in_sample"] for r in rows_out) and any(
            not r["in_sample"] for r in rows_out
        ):
            subsets["held_out"] = [r for r in rows_out if not r["in_sample"]]
            subsets["in_sample"] = [r for r in rows_out if r["in_sample"]]
        for sub, rs in subsets.items():
            for m in METHODS + EXTRA:
                if m not in rs[0]["predictions"]:
                    continue
                s = stats([r["predictions"][m]["dE00"] for r in rs])
                summary.append(dict(dataset=ds["name"], subset=sub, method=m, **{a: round(b, 3) if isinstance(b, float) else b for a, b in s.items()}))  # fmt: skip
        out_ds[ds["name"]] = dict(title=ds["title"], description=ds["desc"], angle_deg=ds["angle"],
                                  cross_validated=bool(ds.get("cv")), rows=rows_out)  # fmt: skip
        if ds.get("fold_scales"):
            out_ds[ds["name"]]["fold_extinction_scales"] = ds["fold_scales"]

    meta = dict(mode=mode, config=cfg, cv=dict(folds=CV_FOLDS, seed=CV_SEED), metric="CIEDE2000",
                seconds=round(time.time() - t0, 1))  # fmt: skip
    os.makedirs(args.out, exist_ok=True)
    json.dump(
        dict(meta=meta, summary=summary, datasets=out_ds),
        open(os.path.join(args.out, "results.json"), "w"),
        indent=1,
    )
    open(os.path.join(args.out, "results.md"), "w").write(
        markdown(meta, summary, out_ds)
    )
    print(table(summary, "all"))

    # ---- CI gate
    th = json.load(open(os.path.join(ROOT, "data/benchmark/thresholds.json")))
    cur = next(
        s
        for s in summary
        if s["dataset"] == "ledger-check-print"
        and s["subset"] == "all"
        and s["method"] == "ours_cal"
    )
    limit = th["check_print_ours_cal_median_max"]
    status = "OK" if cur["median"] <= limit else "FAIL"
    print(
        f"[bench] {status}: ours_cal median on the check print = {cur['median']:.2f} (limit {limit}) in {time.time() - t0:.0f}s"
    )
    if args.check and status == "FAIL":
        sys.exit(1)


def table(summary, subset):
    lines = []
    for name in dict.fromkeys(s["dataset"] for s in summary):
        lines.append(name)
        for s in summary:
            if s["dataset"] == name and s["subset"] == subset:
                lines.append(
                    f"  {METHOD_NAMES[s['method']]:30s} n={s['n']:3d} median {s['median']:5.2f}  p90 {s['p90']:5.2f}"
                )
    return "\n".join(lines)


def markdown(meta, summary, ds):
    L = ["# Colour-mixing accuracy benchmark", "",
         "Generated by `python3 tools/bench.py` (or `npm --prefix app run bench`); do not edit by hand. "
         f"Metric: CIEDE2000 between the measured Lab and each method's prediction. Mode: `{meta['mode']}` "
         f"({json.dumps(meta['config'])}).", "",
         "Methods: **Ours, uncalibrated** = light model from hex + default TD only. **Ours, calibrated** = the "
         "shipped fitted optics on the ledger; on Prusa's sets, per-filament extinction fitted by 4-fold CV. "
         "**Bambu FilamentMixer** = polynomial on hex. **Prusa ColorMix** = published formula; "
         "**refit** = its constants refitted (ledger: on the model test print; Prusa sets: 4-fold CV).", ""]  # fmt: skip
    for name, d in ds.items():
        L += [f"## {d['title']} (`{name}`)", "", d["description"], ""]
        for sub in ("all", "held_out", "in_sample"):
            ss = [s for s in summary if s["dataset"] == name and s["subset"] == sub]
            if not ss:
                continue
            L += [
                f"Subset: **{sub.replace('_', '-')}**",
                "",
                "| Method | n | median | p90 | mean |",
                "|---|---|---|---|---|",
            ]
            L += [
                f"| {METHOD_NAMES[s['method']]} | {s['n']} | {s['median']:.2f} | {s['p90']:.2f} | {s['mean']:.2f} |"
                for s in ss
            ]
            L.append("")
        ms = [m for m in METHODS + EXTRA if m in d["rows"][0]["predictions"]]
        L += ["<details><summary>Per-swatch dE00</summary>", "",
              "| swatch | in-sample | measured Lab | " + " | ".join(METHOD_NAMES[m] for m in ms) + " |",
              "|---|---|---|" + "---|" * len(ms)]  # fmt: skip
        for r in d["rows"]:
            lab = " ".join(f"{x:.1f}" for x in r["measured_lab"])
            L.append(f"| {r['recipe'][:40]} | {'yes' if r['in_sample'] else 'no'} | {lab} | "
                     + " | ".join(f"{r['predictions'][m]['dE00']:.1f}" for m in ms) + " |")  # fmt: skip
        L += ["", "</details>", ""]
    L += tk2_section()
    return "\n".join(L)


def tk2_section():
    """Static section from data/benchmark/tk2_blind_test.json (numbers of the translucent-black blind test,
    copied from project/research/tk-blind-test.md, not recomputed here)."""
    p = os.path.join(ROOT, "data/benchmark/tk2_blind_test.json")
    if not os.path.exists(p):
        return []
    t = json.load(open(p))

    def cell(v):
        return "n/a" if v is None else f"{v[0]:.1f} / {v[1]:.1f}"

    L = [f"## {t['title']} (`tk2-blind-test`)", "",
         f"**{t['status']}.** {t['note']}", "",
         f"Source: {t['source']}. {t['n']} mixes: {t['mixes']}. Median / p90 dE00.", "",
         "| Method | No black patch | Black patch on |", "|---|---|---|"]  # fmt: skip
    L += [
        f"| {r['method']} | {cell(r['no_patch'])} | {cell(r['patch'])} |"
        for r in t["rows"]
    ]
    return L + [""]


if __name__ == "__main__":
    main()

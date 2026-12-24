"""Lateral-bleed coupon A: readings, normalisation, D1/D3 and the pre-registered table.  Nothing here is tuned.
Usage (repo root): python3 -I data/measurements/scripts/bleed_verdict.py ANALYSIS.json OUT.json
ANALYSIS.json comes from bleed_analyze.py.  Normalisation (predictions.md): median linear RGB of the window, per channel
multiplied by (1D value of the W block / reading of the W block of the same photo and height class (face)).
D1 = dE00(normalised reading, 1D value of the window), D3 = dE00(normalised reading, 3D value on the 1D scale)."""

import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
LL = os.path.join(REPO, "project", "test-prints", "lateral-leakage")
PRED = json.load(open(os.path.join(LL, "predictions.json")))["windows"]
MIN_EDGE_PX = 2.0
MIN_PX = 30
CRIT = {  # name -> window id suffix without height
    "pin1.1": "A|W pin 1.1 [C|C]|inset",
    "pin3CC": "A|W pin 3 [C|C]|inset",
    "pin6CC": "A|W pin 6 [C|C]|inset",
    "pin12CC_inset": "A|W pin 12 [C|C]|inset",
    "pin3MM": "A|W pin 3 [M|M]|inset",
    "pin3YY": "A|W pin 3 [Y|Y]|inset",
    "ctl_W12c3": "A|W pin 12 [C|C]|centre3",
    "ctl_Kpin": "A|K pin 3 [C|M]|inset",
    "ctl_Kblock": "A|K block|centre6",
    "Wblock": "A|W block|centre6",
}


def main():
    ana = json.load(open(sys.argv[1]))
    rows = []
    for key, face in ana["faces"].items():
        h = "top" if face["face"] == "top" else "wall"
        wref = face["windows"]["A|W block|centre6|" + h]
        wref_rgb = wref["rgb"]
        wref_1d = PRED["A|W block|centre6|" + h]["model_1d"]["lin"]
        fac = [wref_1d[c] / wref_rgb[c] for c in range(3)]
        for wid, w in face["windows"].items():
            p = PRED[wid]
            raw = w["rgb"]
            norm = [raw[c] * fac[c] for c in range(3)]
            readable = bool(w["npx"] >= MIN_PX and w["min_edge_px"] >= MIN_EDGE_PX)
            rows.append(
                dict(
                    face=key,
                    photo=face["photo"],
                    height=h,
                    id=wid,
                    npx=w["npx"],
                    min_edge_px=w["min_edge_px"],
                    readable=readable,
                    raw_lin=raw,
                    norm_lin=norm,
                    lin_1d=p["model_1d"]["lin"],
                    lin_3d=p["model_3d"]["lin_on_1d_scale"],
                    pred_D1=p["pred_bleed_dE00"],
                    ratio_to_W_block=[raw[c] / wref_rgb[c] for c in range(3)],
                    ratio_3d=p["model_3d"]["ratio_to_W_block"],
                )
            )
    pairs = []
    for r in rows:
        pairs.append([r["norm_lin"], r["lin_1d"]])
        pairs.append([r["norm_lin"], r["lin_3d"]])
    with tempfile.TemporaryDirectory() as td:
        a = os.path.join(td, "in.json")
        b = os.path.join(td, "out.json")
        json.dump(pairs, open(a, "w"))
        subprocess.run(
            ["npx", "tsx", "../data/measurements/scripts/bleed_de.ts", a, b],
            cwd=os.path.join(REPO, "app"),
            check=True,
        )
        de = json.load(open(b))
    for i, r in enumerate(rows):
        r["D1"] = round(de[2 * i], 3)
        r["D3"] = round(de[2 * i + 1], 3)
    # the table, per face
    verdicts = {}
    for key in ana["faces"]:
        h = "top" if ana["faces"][key]["face"] == "top" else "wall"
        R = {r["id"]: r for r in rows if r["face"] == key}
        g = lambda n: R[CRIT[n] + "|" + h]
        ctl = {n: g(n) for n in ("ctl_W12c3", "ctl_Kpin", "ctl_Kblock")}
        ctl_ok = all(v["D1"] <= 1.5 and v["readable"] for v in ctl.values())
        crit_read = all(
            g(n)["readable"]
            for n in ("pin1.1", "pin3CC", "pin3MM", "pin6CC", "pin12CC_inset")
        )
        d1 = {
            n: g(n)["D1"]
            for n in ("pin1.1", "pin3CC", "pin6CC", "pin12CC_inset", "pin3MM")
        }
        nobleed = (
            ctl_ok
            and crit_read
            and d1["pin3CC"] <= 1.5
            and d1["pin3MM"] <= 1.5
            and d1["pin6CC"] <= 1.5
            and d1["pin1.1"] <= 2.3
        )
        d3lt = all(g(n)["D3"] < g(n)["D1"] for n in ("pin1.1", "pin3CC", "pin3MM"))
        red = {n: g(n)["ratio_to_W_block"][0] for n in ("pin1.1", "pin3CC")}
        steps = [
            d1["pin1.1"] - d1["pin3CC"],
            d1["pin3CC"] - d1["pin6CC"],
            d1["pin6CC"] - d1["pin12CC_inset"],
        ]
        box = (
            ctl_ok
            and crit_read
            and d1["pin1.1"] >= 6.0
            and d1["pin3CC"] >= 3.0
            and d1["pin3MM"] >= 3.0
            and d3lt
            and all(v < 1 for v in red.values())
            and all(s >= 1.0 for s in steps)
        )
        word = (
            "NO SIGNIFICANT BLEED"
            if nobleed
            else ("BLEED NEEDS THE BOX KERNEL" if box else "INCONCLUSIVE")
        )
        if not ctl_ok:
            word = "PRINT/PHOTO UNUSABLE (control fails) -> INCONCLUSIVE"
        verdicts[key] = dict(
            verdict=word,
            controls={
                n: dict(D1=v["D1"], readable=v["readable"]) for n, v in ctl.items()
            },
            controls_ok=ctl_ok,
            criterion_windows_readable=crit_read,
            D1=d1,
            D3_lt_D1=d3lt,
            red_ratio=red,
            width_steps=[round(s, 2) for s in steps],
            no_bleed_cells=dict(
                pin3CC=d1["pin3CC"] <= 1.5,
                pin3MM=d1["pin3MM"] <= 1.5,
                pin6CC=d1["pin6CC"] <= 1.5,
                pin1_1=d1["pin1.1"] <= 2.3,
            ),
            box_cells=dict(
                pin1_1_ge6=d1["pin1.1"] >= 6.0,
                pin3CC_ge3=d1["pin3CC"] >= 3.0,
                pin3MM_ge3=d1["pin3MM"] >= 3.0,
                D3_lt_D1=d3lt,
                red_lt1=all(v < 1 for v in red.values()),
                falls_with_width=all(s >= 1.0 for s in steps),
            ),
        )
    json.dump(
        dict(rows=rows, verdicts=verdicts),
        open(sys.argv[2], "w"),
        indent=1,
        sort_keys=True,
    )


if __name__ == "__main__":
    main()

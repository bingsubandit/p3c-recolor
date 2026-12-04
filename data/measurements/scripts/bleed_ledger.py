"""Append the lateral-bleed coupon A photo measurements to measurements.json and data/measurements/README.md (idempotent).
Usage (repo root): python3 -I data/measurements/scripts/bleed_ledger.py VERDICT.json ANALYSIS.json"""

import json
import os
import subprocess
import sys

MARK = "## Lateral-bleed coupon A"
PRINT = "Lateral-bleed coupon A"
PHOTO = {
    "1": "APC_0001 (overhead)",
    "2": "APC_0002 (overhead)",
    "4": "APC_0004 (side, wall view)",
    "5": "APC_0005 (side, oblique wall + top)",
    "6": "APC_0006 (oblique, wall + top)",
}
SRC = [
    "data/photos/APC_000%s.dng (GPS stripped)",
    "data/measurements/scripts/bleed_run.sh -> bleed_decode.ts, bleed_analyze.py, bleed_verdict.py",
    "project/measurements/overlays/bleedA_APC_000%s_windows.png",
]


def f3(v):
    return " ".join("%.4f" % x for x in v)


def write_ledger(led, path):
    """Write the ledger without ever leaving a half-written file: dump to a temp file, format it
    in the repo's sudsy layout (needs npx and, the first time, the network; a failure only warns and
    leaves valid unformatted JSON that `sudsy format` fixes later), then replace the real file."""
    tmp = path + ".tmp.json"
    with open(tmp, "w") as fh:
        json.dump(led, fh, indent=1)
    try:
        subprocess.run(
            ["npx", "@sudsylint/sudsy@0.0.4", "format", tmp], check=True, timeout=300
        )
    except (OSError, subprocess.SubprocessError) as e:
        print(
            "WARNING: sudsy format failed (%s); wrote unformatted JSON, run `npx @sudsylint/sudsy@0.0.4 format %s`"
            % (e, path),
            file=sys.stderr,
        )
    os.replace(tmp, path)


def main():
    ver = json.load(open(sys.argv[1]))
    ana = json.load(open(sys.argv[2]))
    led = json.load(open("data/measurements/measurements.json"))
    led = [e for e in led if e.get("print") not in (PRINT, PRINT + " (exploratory)")]
    for r in ver["rows"]:
        n = r["photo"]
        led.append(
            dict(
                print=PRINT,
                date="2026-12-04",
                photo=PHOTO[n],
                face=r["face"],
                swatch=r["id"].split("|", 1)[1],
                recipe=None,
                measured=dict(
                    lin=[round(x, 6) for x in r["raw_lin"]],
                    lin_normalised=[round(x, 6) for x in r["norm_lin"]],
                ),
                predicted=dict(lin_1d=r["lin_1d"], lin_3d_on_1d_scale=r["lin_3d"]),
                dE=r["D1"],
                dE_D3=r["D3"],
                predicted_D1=r["pred_D1"],
                window_pixels=r["npx"],
                min_edge_px=r["min_edge_px"],
                readable=r["readable"],
                normalisation="per channel x (1D value of the W block window / median linear RGB of the W block window of the same photo and face)",
                source=[SRC[0] % n, SRC[1], SRC[2] % n],
            )
        )
    expl = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else None
    if expl:
        for r in expl["rows"]:
            led.append(
                dict(
                    print=PRINT + " (exploratory)",
                    date="2026-12-04",
                    photo=r["label"],
                    face=r["face"],
                    swatch=r["id"].split("|", 1)[1],
                    recipe=None,
                    measured=dict(
                        lin=[round(x, 6) for x in r["raw"]],
                        lin_normalised=[round(x, 6) for x in r["norm"]],
                        lin_light_corrected=[round(x, 6) for x in r["corr"]],
                    ),
                    predicted=dict(lin_1d=r["lin_1d"], lin_3d_on_1d_scale=r["lin_3d"]),
                    dE=r["D1_corr"],
                    dE_D3=r["D3_corr"],
                    dE_D1_uncorrected=r["D1_norm"],
                    window_pixels=r["npx"],
                    exploratory=True,
                    normalisation="EXPLORATORY post hoc: W block set to its 1D value, then divided by the white paper beside the strip at the same position (relative to the paper beside the W block)",
                    source=["data/measurements/scripts/bleed_exploratory.py"],
                )
            )
    write_ledger(led, "data/measurements/measurements.json")
    txt = open("data/measurements/README.md").read()
    if MARK in txt:
        txt = txt[: txt.index(MARK)].rstrip() + "\n"
    o = [
        "",
        MARK + " (photos, 2026-12-04)",
        "",
        "- Print: `project/test-prints/lateral-leakage/print-A/P3C lateral leakage coupon A.3mf`, slot 4 = Overture opaque black (Maia). Pre-registered protocol: `project/test-prints/lateral-leakage/predictions.md`.",
        "- Photos (iPhone 16 main camera, Lightroom DNG, GPS stripped with `scripts/strip_gps_dng.py`): `data/photos/APC_0001.dng`, `APC_0002.dng` (overhead; top face), `APC_0004.dng` (side, wall), `APC_0005.dng` and `APC_0006.dng` (oblique, wall and top). Decode: app reader (`bleed_decode.ts`), Bayer 2x2 binned, BlackLevel 528, WhiteLevel 4095, AsShotNeutral about (0.45, 1, 0.545), ColorMatrix1/2 interpolated, Bradford to D65, linear sRGB, Orientation 6 (rotate 90 deg), whole sensor kept (bottom 96 rows of the decoded image are the black margin outside the 4032 px active area); no tone curve or BaselineExposure.",
        "- Method: `scripts/bleed_run.sh` (decode, `bleed_analyze.py`, `bleed_verdict.py`, dE00 from `app/src/lib/color.ts`). Face homographies from the four outer corners (hand-read edge columns, refined by LM on detected unit boundaries); window pixel centres inside the mapped window; median linear RGB. Normalisation: per channel x (1D value of the W block window / reading of the W block window of the same photo and face). D1 = dE00(normalised, 1D), D3 = dE00(normalised, 3D on the 1D scale). `readable` = at least 30 px and every pixel centre at least 2 px inside its own part. Unit windows (centre6 = the whole 6 mm unit) touch the part edge, so they are not readable and are listed as measured only.",
        '- Machine-readable: `measurements.json` (print "%s", one entry per window and face), `data/measurements/bleedA_verdict.json`, `bleedA_analysis.json`; overlays `project/measurements/overlays/bleedA_APC_000N_windows.png`.'
        % PRINT,
        "",
    ]
    for key, face in ana["faces"].items():
        o += [
            "### %s (%s, %s face; px/mm along %.1f, across %.1f; boundary fit rms %.1f px)"
            % (
                key,
                PHOTO[face["photo"]],
                face["face"],
                face["px_per_mm_along"],
                face["px_per_mm_across"],
                face["rms_boundary_px"],
            ),
            "",
            "| Window | px | min edge px | readable | raw lin RGB | normalised lin RGB | D1 | D3 | predicted D1 |",
            "|---|---|---|---|---|---|---|---|---|",
        ]
        for r in ver["rows"]:
            if r["face"] == key:
                o.append(
                    "| %s | %d | %.2f | %s | %s | %s | %.2f | %.2f | %.2f |"
                    % (
                        r["id"].split("|", 1)[1].rsplit("|", 1)[0].replace("|", "\\|"),
                        r["npx"],
                        r["min_edge_px"],
                        "yes" if r["readable"] else "no",
                        f3(r["raw_lin"]),
                        f3(r["norm_lin"]),
                        r["D1"],
                        r["D3"],
                        r["pred_D1"],
                    )
                )
        o.append("")
    extra = open(sys.argv[4]).read() if len(sys.argv) > 4 else ""
    open("data/measurements/README.md", "w").write(txt + "\n".join(o) + "\n" + extra)


if __name__ == "__main__":
    main()

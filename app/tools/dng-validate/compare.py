"""Independent decoder check of the DNG reader (dump.ts writes the files and our output).
Usage: python3 compare.py DIR     Needs: pip install rawpy tifffile imagecodecs numpy

A. raw samples: tifffile + imagecodecs (own SOF3 codec) and LibRaw (rawpy.raw_image) against the
   formula the writer used (exact, integer).
B. black/white/white-balance path: our output vs a numpy reference built from the tifffile samples
   ((s-black)/(white-black), 2x2 binning for Bayer, neutral scaling), for files without ColorMatrix.
D. colour step against an independent numpy+colour-science implementation of the DNG spec
   (CM interpolated by 1/T between illuminants 21 = 6504 K and 17 = 2856 K, camera neutral -> xy -> CCT,
   Bradford adaptation to D65, sRGB matrix), fed with the tifffile samples.
C. full colour path: our output vs LibRaw postprocess (gamma 1, no auto bright, camera WB, sRGB,
   half_size = 2x2 binning for Bayer; raw colour space when no ColorMatrix). Pixels >= 0.97 skipped.
"""

import json, sys, warnings, numpy as np, rawpy, tifffile

warnings.filterwarnings("ignore")
import colour

d = sys.argv[1]
meta = json.load(open(f"{d}/meta.json"))
H, W = 64, 96
yy, xx = np.mgrid[0:H, 0:W]


def formula(m, c):
    return np.floor(
        0.5
        + m["lo"]
        + (m["hi"] - m["lo"]) * (0.15 + 0.5 * (xx / 96 + yy / 64) / 2 + 0.1 * c)
    )


def stat(a):
    a = np.asarray(a)
    return f"max {a.max():.5f} med {np.median(a):.5f}"


for name, m in meta.items():
    ours = (
        np.fromfile(f"{d}/{name}.ours.f32", np.float32)
        .reshape(m["h"], m["w"], 3)
        .astype(np.float64)
    )
    bayer = m["layout"] == "bayer"
    out = [f"{name}"]
    # A
    with tifffile.TiffFile(f"{d}/{name}.dng") as t:
        page = t.pages[0].pages[0] if t.pages[0].subifds else t.pages[0]
        try:
            samples = page.asarray().astype(np.float64)
        except Exception as e:
            print(name, "| tifffile/imagecodecs FAIL:", str(e)[:90])
            samples = None
    if samples is None:
        samples = (
            formula(m, 0) if bayer else np.stack([formula(m, c) for c in range(3)], -1)
        )
    if bayer:
        exp = formula(m, 0)
        eq = np.abs(samples - exp).max()
    else:
        exp = np.stack([formula(m, c) for c in range(3)], -1)
        eq = np.abs(samples - exp).max()
    out.append(f"A tifffile samples vs formula maxdiff {eq:g}")
    try:
        with rawpy.imread(f"{d}/{name}.dng") as r:
            r.unpack()
            ri = r.raw_image.astype(np.float64)
            ri = ri[..., :3] if ri.ndim == 3 else ri
            out.append(f"libraw samples maxdiff {np.abs(ri - exp).max():g}")
    except Exception as e:
        out.append(f"libraw samples FAIL ({str(e)[:40]})")
    # B (no colour matrix only)
    has_cm = "ColorMatrix1" in m["tagsUsed"]
    blk = m["black"]
    wl = m["white"]
    n = np.array(m["neutral"])
    g = n[1] / n
    if not has_cm:
        if bayer:
            s = (samples - blk[0]) / (wl - blk[0])
            ref = np.zeros((H // 2, W // 2, 3))
            ref[..., 0] = s[0::2, 0::2]
            ref[..., 1] = (s[0::2, 1::2] + s[1::2, 0::2]) / 2
            ref[..., 2] = s[1::2, 1::2]
        else:
            b = np.array(blk if len(blk) == 3 else [blk[0]] * 3)
            ref = (samples - b) / (wl - b)
        ref = np.maximum(ref * g, 0)
        out.append("B numpy " + stat(np.abs(ref - ours)))
    # D
    if has_cm:
        cm1 = np.array(m["cm1"]).reshape(3, 3)
        cm2 = np.array(m["cm2"]).reshape(3, 3)
        T1, T2 = 2856.0, 6504.0

        def cam_from(T):
            w = np.clip((1 / T - 1 / T2) / (1 / T1 - 1 / T2), 0, 1)
            return (
                w * cm2 + (1 - w) * cm1
            )  # illum 17 (2856 K) goes with cm2, 21 (6504 K) with cm1

        T = 5000.0
        for _ in range(30):
            xyz_w = np.linalg.solve(cam_from(T), n)
            xy = colour.XYZ_to_xy(xyz_w)
            T = float(colour.xy_to_CCT(xy, method="McCamy 1992"))
            T = min(max(T, 2285.0), 7800.0)
        c2x = np.linalg.inv(cam_from(T))
        wxyz = c2x @ n
        cat = colour.adaptation.matrix_chromatic_adaptation_VonKries(
            wxyz / wxyz[1], np.array([0.95047, 1, 1.08883]), "Bradford"
        )
        M = colour.RGB_COLOURSPACES["sRGB"].matrix_XYZ_to_RGB @ cat @ c2x
        if bayer:
            s = (samples - blk[0]) / (wl - blk[0])
            cam = np.zeros((H // 2, W // 2, 3))
            cfa = m["cfa"]
            cell = {
                0: s[0::2, 0::2],
                1: s[0::2, 1::2],
                2: s[1::2, 0::2],
                3: s[1::2, 1::2],
            }
            for c in range(3):
                parts = [cell[k] for k in range(4) if cfa[k] == c]
                cam[..., c] = sum(parts) / len(parts)
        else:
            b = np.array(blk if len(blk) == 3 else [blk[0]] * 3)
            cam = (samples - b) / (wl - b)
        ref = np.maximum(cam @ M.T, 0)
        out.append(f"D numpy-spec {stat(np.abs(ref - ours))} (T={T:.0f}K)")
    # C
    try:
        with rawpy.imread(f"{d}/{name}.dng") as r:
            lr = (
                r.postprocess(
                    gamma=(1, 1),
                    no_auto_bright=True,
                    output_bps=16,
                    use_camera_wb=True,
                    output_color=rawpy.ColorSpace.sRGB
                    if has_cm
                    else rawpy.ColorSpace.raw,
                    highlight_mode=rawpy.HighlightMode.Clip,
                    half_size=bayer,
                    adjust_maximum_thr=0.0,
                ).astype(np.float64)
                / 65535
            )
        ok = (lr < 0.97).all(-1) & (ours < 0.97).all(-1)
        df = np.abs(lr - ours)[ok]
        out.append(f"C libraw ({'CM' if has_cm else 'WB'}) {stat(df)} n={df.size}")
    except Exception as e:
        out.append(f"C libraw FAIL ({str(e)[:40]})")
    print(" | ".join(out))

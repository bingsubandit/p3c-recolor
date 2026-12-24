"""Compare our reader on a real DNG with LibRaw (rawpy).
Usage: python3 real_compare.py FILE.dng OURS.f32 W H [layout]
  OURS.f32 from `npx tsx tools/dng-validate/decode_one.ts FILE 2400 OURS.f32` (W, H as it printed).
LibRaw: gamma 1, no auto bright, camera WB, sRGB, 16 bit, half_size for Bayer, visible area (margins
cropped, no rotation), box-averaged down to our grid. Prints raw differences (colour pipelines differ by design: LibRaw
uses one matrix and no Bradford step) and the residual after the best 3x3 matrix fit of ours to LibRaw,
which removes colour-matrix choices and leaves levels / linearisation / layout errors.
"""

import sys, warnings, numpy as np, rawpy

warnings.filterwarnings("ignore")
f, o, W, H = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
ours = np.fromfile(o, np.float32).reshape(H, W, 3).astype(np.float64)
with rawpy.imread(f) as r:
    bayer = r.raw_type == rawpy.RawType.Flat
    s = r.sizes
    lr = (
        r.postprocess(
            gamma=(1, 1),
            no_auto_bright=True,
            output_bps=16,
            use_camera_wb=True,
            output_color=rawpy.ColorSpace.sRGB,
            highlight_mode=rawpy.HighlightMode.Clip,
            half_size=bayer,
            adjust_maximum_thr=0.0,
            user_flip=0,
        ).astype(np.float64)
        / 65535
    )
    lm, tm = (s.left_margin, s.top_margin) if bayer else (0, 0)
    sh = 2 if bayer else 1
    full = (s.raw_height, s.raw_width)
lm //= sh
tm //= sh
# ours covers the whole sensor at scale sf = full / ours; LibRaw covers the visible area at 1/sh
sf = full[1] / sh / W
if abs(sf - round(sf)) > 1e-6:
    sf = round(sf)
k = int(round(sf))
Hh, Ww = lr.shape[:2]
# box-downsample LibRaw by k, aligned so that LibRaw pixel (0,0) is ours pixel (tm/k, lm/k) (margins are multiples of k here)
ho, wo = Hh // k, Ww // k
d = lr[: ho * k, : wo * k].reshape(ho, k, wo, k, 3).mean((1, 3))
oy, ox = tm // k, lm // k
a = ours[oy : oy + ho, ox : ox + wo]
d = d[: a.shape[0], : a.shape[1]]
ok = (a < 0.97).all(-1) & (d < 0.97).all(-1) & (d > 0.01).all(-1)
diff = np.abs(a - d)[ok]
A = a[ok]
B = d[ok]
M, *_ = np.linalg.lstsq(A, B, rcond=None)
res = np.abs(A @ M - B)
print(
    f"{f.split('/')[-2]:12s} {'bayer' if bayer else 'linear':6s} grid {a.shape[1]}x{a.shape[0]} margins({lm},{tm}) used {ok.mean()*100:.0f}% | raw diff max {diff.max():.4f} med {np.median(diff):.4f} | after 3x3 fit max {res.max():.4f} med {np.median(res):.4f} | fit M diag {np.round(np.diag(M),3).tolist()}"
)

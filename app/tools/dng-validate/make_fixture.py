"""Build the tiny real-data regression fixture from Apple iPhone 12 Pro ProRAW (raw.pixls.us, CC0):
app/tests/fixtures/dng/iphone12pro-crop.dng + .golden.json.
Usage: python3 make_fixture.py REAL.dng OUTDIR     Needs: pip install rawpy tifffile imagecodecs numpy colour-science
The 12-bit codes of a 48x32 crop (taken from the file by tifffile) are re-encoded with libjpeg-turbo lossless
(independent of our encoder) in a container with the real tags (LinearizationTable, ColorMatrix1/2,
AsShotNeutral, ...). Golden values: LibRaw's own (linearised) samples run through an independent numpy+
colour-science implementation of the DNG colour step.
"""

import json, sys, warnings, numpy as np, tifffile, imagecodecs, rawpy, colour

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from encoder_check import tiff

warnings.filterwarnings("ignore")
src, out = sys.argv[1], sys.argv[2]
X0, Y0, W, H = 1500, 1200, 48, 32
with tifffile.TiffFile(src) as t:
    sub = t.pages[0].pages[0]
    g = {tg.code: tg.value for tg in sub.tags.values()}
    g0 = {tg.code: tg.value for tg in t.pages[0].tags.values()}
    codes = sub.asarray()[Y0 : Y0 + H, X0 : X0 + W].astype(np.uint16)
lin = list(g[50712])
neutral = g0[50728]
cm1, cm2 = g0[50721], g0[50722]
ill1, ill2 = g0[50778], g0[50779]
fl = lambda v: [
    v[i] / v[i + 1] for i in range(0, len(v), 2)
]  # tifffile gives RATIONAL arrays as num, den pairs
jpeg = imagecodecs.jpeg8_encode(
    np.ascontiguousarray(codes), lossless=True, predictor=1, bitspersample=12
)
ents = [
    (254, 4, [0]),
    (256, 4, [W]),
    (257, 4, [H]),
    (258, 3, [12] * 3),
    (259, 3, [7]),
    (262, 3, [34892]),
    (277, 3, [3]),
    (284, 3, [1]),
    (274, 3, [6]),  # Orientation: the real file is portrait, LibRaw flip=6
    (273, 4, []),
    (278, 4, [H]),
    (279, 4, []),
    (271, 2, "Apple"),
    (272, 2, "iPhone 12 Pro (crop)"),
    (50706, 1, [1, 4, 0, 0]),
    (50712, 3, lin),
    (50714, 3, [0, 0, 0]),
    (50717, 4, [65535] * 3),
    (50728, 5, fl(neutral)),
    (50721, 10, fl(cm1)),
    (50722, 10, fl(cm2)),
    (50778, 3, [ill1]),
    (50779, 3, [ill2]),
]
# rationals are written as num/1e6, so use the values the file ends up holding
data = tiff(True, ents, [jpeg])
fn = f"{out}/iphone12pro-crop.dng"
open(fn, "wb").write(data)
with rawpy.imread(fn) as r:
    r.unpack()
    lr = r.raw_image[..., :3].astype(np.float64) / 65535
with tifffile.TiffFile(fn) as t:
    g2 = {tg.code: tg.value for tg in t.pages[0].tags.values()}
n = np.array(fl(g2[50728]))
n = n / n[1]
cm1 = np.array(fl(g2[50721])).reshape(3, 3)
cm2 = np.array(fl(g2[50722])).reshape(3, 3)
# illuminants of Apple files: ill1 = D65 (21), ill2 = A (17) or similar; read them from the file
K = {17: 2856, 21: 6504, 20: 5500, 19: 6774, 18: 4874, 23: 5003, 3: 2850}
T1, T2 = K[g2[50778]], K[g2[50779]]
if T1 > T2:
    T1, T2, cm1, cm2 = T2, T1, cm2, cm1


def cam_from(T):
    w = np.clip((1 / T - 1 / T2) / (1 / T1 - 1 / T2), 0, 1)
    return w * cm1 + (1 - w) * cm2


T = 5000.0
for _ in range(30):
    xy = colour.XYZ_to_xy(np.linalg.solve(cam_from(T), n))
    T = min(max(float(colour.xy_to_CCT(xy, method="McCamy 1992")), T1 * 0.8), T2 * 1.2)
c2x = np.linalg.inv(cam_from(T))
wx = c2x @ n
cat = colour.adaptation.matrix_chromatic_adaptation_VonKries(
    wx / wx[1], np.array([0.95047, 1, 1.08883]), "Bradford"
)
M = colour.RGB_COLOURSPACES["sRGB"].matrix_XYZ_to_RGB @ cat @ c2x
gold = np.maximum(lr @ M.T, 0)
json.dump(
    {
        "source": "Apple iPhone 12 Pro ProRAW IMG_1361.DNG, raw.pixls.us (CC0)",
        "crop": [X0, Y0, W, H],
        "width": W,
        "height": H,
        "step": 4,
        "linear_srgb": np.round(gold[::4, ::4], 5).tolist(),
        "T": T,
    },
    open(f"{out}/iphone12pro-crop.golden.json", "w"),
)
print(len(data), "bytes", W, H, "T", T, "golden max", gold.max())

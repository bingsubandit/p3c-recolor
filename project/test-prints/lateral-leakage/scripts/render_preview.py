"""Top-view preview PNG of lateral-leakage coupon A, drawn from the layout in lateral_coupon_layout.py (no 3MF read).

Same placement as lateral_coupon_make.py build(): piece x origin (256 - length) / 2, base at y 8..28, features 6 mm
behind the base front (y 14..22), all features z 1..7.  Colours: C cyan, M magenta, Y yellow, W white, K black.
Usage (from the repo root): python3 project/test-prints/lateral-leakage/scripts/render_preview.py [out.png]
"""

import os, sys
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(REPO, "project", "calibration", "generators"))
import lateral_coupon_layout as L

OUT = (
    sys.argv[1]
    if len(sys.argv) > 1
    else os.path.join(
        REPO, "project", "test-prints", "lateral-leakage", "print-A", "preview.png"
    )
)
COL = {"C": "#00aeef", "M": "#ec008c", "Y": "#fff200", "W": "#ffffff", "K": "#1a1a1a"}
PIECE = "A"
UY0 = 8.0 + L.FRONT  # feature front, y
ln = L.length(PIECE)
rx0 = (256 - ln) / 2  # piece origin on the bed, x

fig, ax = plt.subplots(figsize=(16, 4.6))
# base: 1 mm K plate, 20 mm deep, with 0.6 mm side margins
bx0, bx1 = rx0 - L.MARGIN_X, rx0 + ln + L.MARGIN_X
ax.add_patch(
    Rectangle(
        (bx0, 8.0), bx1 - bx0, L.BASE_D, facecolor="#4d4d4d", edgecolor="black", lw=0.8
    )
)
for f in L.features(PIECE):
    x0, x1 = rx0 + f["x0"], rx0 + f["x1"]
    ax.add_patch(
        Rectangle(
            (x0, UY0), x1 - x0, L.UD, facecolor=COL[f["mat"]], edgecolor="black", lw=0.6
        )
    )
    w = x1 - x0
    if f["kind"] == "pin":
        txt, fs = f"{f['mat']} pin {w:g}", 7
    elif f["kind"] == "blk":
        txt, fs = f"{f['mat']} block {w:g}", 8
    else:
        txt, fs = f"{f['mat']} unit", 7
    col = "white" if f["mat"] in ("K",) else "black"
    ax.text(
        (x0 + x1) / 2,
        UY0 + L.UD / 2,
        txt,
        rotation=90,
        ha="center",
        va="center",
        fontsize=fs,
        color=col,
    )
ax.set_xlim(bx0 - 2, bx1 + 2)
ax.set_ylim(6, 30)
ax.set_aspect("equal")
ax.set_xlabel("x (mm)")
ax.set_ylabel("y (mm)")
ax.set_title(
    f"P3C lateral leakage coupon A, top view: {len(L.features(PIECE)) + 1} parts "
    f"(18 features + K base), {bx1 - bx0:.1f} x {L.BASE_D:g} x {L.Z_TOP:g} mm, every feature 7 mm tall (z 1-7 on a 1 mm base). "
    f"W block, C units with W pins 1.1 / 3 / 6 / 12, K pin 3, M and Y units with W pin 3, K block. "
    f"Layout: lateral_coupon_layout.py",
    fontsize=8,
)
plt.tight_layout()
os.makedirs(os.path.dirname(OUT), exist_ok=True)
plt.savefig(OUT, dpi=110)
print(
    "wrote",
    OUT,
    "parts",
    len(L.features(PIECE)) + 1,
    "base %.1f x %.1f" % (bx1 - bx0, L.BASE_D),
)

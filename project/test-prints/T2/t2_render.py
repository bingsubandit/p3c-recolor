# Top-view render of T2 from layout.json (flat colours; hatched = mixed slot, circles = light traps). Usage:
#   python3 t2_render.py layout.json out.png
import json
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle, Circle

lay = json.load(open(sys.argv[1]))
hexes = lay["slots"]
mixed = lay["mixed"]


def colour(slot):
    s = str(slot)
    if s in hexes:
        return hexes[s]
    comps, pct = mixed[s]["components"], mixed[s]["percent"]
    return hexes[str(comps[0])]


fig, axes = plt.subplots(2, 1, figsize=(13, 11))
for ax, pc in zip(axes, ("A", "B")):
    b = lay["pieces"][pc]
    ax.add_patch(Rectangle((b[0], b[1]), b[2] - b[0], b[3] - b[1], fc="#444", ec="k"))
    for u in lay["units"]:
        if u["piece"] != pc:
            continue
        s = str(u["slot"])
        isb = s in mixed
        fc = colour(u["slot"])
        ax.add_patch(
            Rectangle(
                (u["x0"], u["y0"]),
                u["x1"] - u["x0"],
                u["y1"] - u["y0"],
                fc=fc,
                ec="k",
                hatch="//" if isb else None,
            )
        )
        core = u.get("core")
        if core in ("W", "K"):
            ax.add_patch(
                Rectangle(
                    (u["x0"] + 1.26, u["y0"] + 1.26),
                    9.48,
                    5.48,
                    fc=hexes["5" if core == "W" else "4"],
                    ec="none",
                )
            )
        if u["role"] == "top-view tile":
            ax.add_patch(Rectangle((u["x0"], u["y0"]), 12, 8, fc="#ffffff", ec="k"))
            ax.add_patch(
                Rectangle(
                    (u["x0"] + 1, u["y0"] + 1),
                    10,
                    6,
                    fc="#e8e8e8",
                    ec="k",
                    hatch="..",
                    lw=0.5,
                )
            )
        if "traps" in u:
            tx, ty = u["traps"]["top"]
            ax.add_patch(Circle((tx, ty), 1.25, fc="w", ec="r"))
            fx, fz = u["traps"]["front"]
            ax.plot([fx - 1.25, fx + 1.25], [u["y0"] + 0.3] * 2, "r-", lw=3)
        ax.text(
            (u["x0"] + u["x1"]) / 2,
            u["y1"] + 0.4,
            u["label"],
            ha="center",
            va="bottom",
            fontsize=6.5,
            rotation=0,
        )
    ax.set_title(
        f"T2 piece {pc} ({b[2]-b[0]:.0f} x {b[3]-b[1]:.0f} mm), top view (cores drawn as a cut-away, the cap hides them); hatched = mixed slot, red = light traps (circle top, bar front)"
    )
    ax.set_xlim(b[0] - 3, b[2] + 3)
    ax.set_ylim(b[1] - 3, b[3] + 6)
    ax.set_aspect("equal")
plt.tight_layout()
plt.savefig(sys.argv[2], dpi=110)

"""Preview PNG of the lateral-leakage coupon: top view (bed) and front views (from -y) of every piece.
Usage: python3 render.py "<A>.3mf" "<C>.3mf" out.png"""

import zipfile, re, sys, json
import numpy as np, matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection


def load(src):
    z = zipfile.ZipFile(src)
    cols = json.loads(z.read("Metadata/project_settings.config"))["filament_colour"]
    sub = z.read("3D/Objects/object_100.model").decode()
    ms = z.read("Metadata/model_settings.config").decode()
    slots = {
        int(a): int(b)
        for a, b in re.findall(
            r'<part id="(\d+)".*?key="extruder" value="(\d+)"', ms, re.S
        )
    }
    tris = []
    for oid, body in re.findall(
        r'<object id="(\d+)" type="model">(.*?)</object>', sub, re.S
    ):
        V = np.array(
            re.findall(r'<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"', body), float
        )
        F = np.array(
            re.findall(r'<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"', body), int
        )
        for f in F:
            tris.append((V[f], cols[slots[int(oid)] - 1]))
    return tris


def draw(ax, tris, proj, depth, facing, xlim, ylim, title):
    items = []
    for P, c in tris:
        n = np.cross(P[1] - P[0], P[2] - P[0])
        if facing(n) <= 1e-9:
            continue
        items.append((depth(P.mean(0)), proj(P), c))
    items.sort(key=lambda t: t[0])
    ax.add_collection(
        PolyCollection(
            [i[1] for i in items], facecolors=[i[2] for i in items], edgecolors="none"
        )
    )
    ax.set_facecolor("#b8b8b8")
    ax.set_xlim(*xlim)
    ax.set_ylim(*ylim)
    ax.set_aspect("equal")
    ax.set_title(title, fontsize=9)


abc, c3, out = load(sys.argv[1]), load(sys.argv[2]), sys.argv[3]
fig, axs = plt.subplots(
    3, 1, figsize=(16, 9), gridspec_kw={"height_ratios": [1.0, 0.5, 0.5]}
)
draw(
    axs[0],
    abc,
    lambda P: P[:, :2],
    lambda c: c[2],
    lambda n: n[2],
    (60, 196),
    (0, 36),
    "Top view, file 1 (piece A y 8-28; prime tower not drawn)",
)
draw(
    axs[1],
    abc,
    lambda P: P[:, [0, 2]],
    lambda c: -c[1],
    lambda n: -n[1],
    (60, 196),
    (0, 9),
    "Piece A front view: W block, C units with W pins 1.1 / 3 / 6 / 12, K pin 3, M and Y units with W pins 3, K block",
)
draw(
    axs[2],
    c3,
    lambda P: P[:, [0, 2]],
    lambda c: -c[1],
    lambda n: -n[1],
    (60, 196),
    (0, 9),
    "Piece C (file 2, slot 4 = translucent black, drawn dark grey): front view",
)
plt.tight_layout()
plt.savefig(out, dpi=100)

import zipfile, re, sys, json
import numpy as np, matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection

src, out = sys.argv[1], sys.argv[2]
z = zipfile.ZipFile(src)
ps = json.loads(z.read("Metadata/project_settings.config"))
cols = ps["filament_colour"]
sub = z.read("3D/Objects/object_100.model").decode()
ms = z.read("Metadata/model_settings.config").decode()
slots = {
    int(a): int(b)
    for a, b in re.findall(r'<part id="(\d+)".*?key="extruder" value="(\d+)"', ms, re.S)
}
tris = []
for oid, body in re.findall(
    r'<object id="(\d+)" type="model">(.*?)</object>', sub, re.S
):
    V = np.array(
        re.findall(r'<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"', body), float
    )
    F = np.array(re.findall(r'<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"', body), int)
    for f in F:
        tris.append((V[f], cols[slots[int(oid)] - 1]))


def draw(ax, proj, depth, facing, xlim, ylim, title):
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


fig, axs = plt.subplots(
    3, 1, figsize=(16, 15), gridspec_kw={"height_ratios": [1.2, 0.4, 0.9]}
)
draw(
    axs[0],
    lambda P: P[:, :2],
    lambda c: c[2],
    lambda n: n[2],
    (0, 256),
    (0, 256),
    "Top view (bed 256 x 256; prime tower not drawn)",
)
axs[0].add_patch(plt.Rectangle((0, 0), 256, 256, fill=False, ec="k", lw=0.5))
axs[0].add_patch(plt.Rectangle((98, 120), 60, 60, fill=False, ec="r", ls="--", lw=0.7))
axs[0].text(100, 150, "prime tower (approx)", color="r", fontsize=8)
axs[0].add_patch(
    plt.Rectangle((68, 84), 160, 16, fill=False, ec="gray", ls=":", lw=0.7)
)
axs[0].text(72, 90, "reserved: photometric ladder", color="gray", fontsize=8)
for lab, y in (("piece A", 30.5), ("piece B", 58.5), ("piece C (wedge strip)", 80.5)):
    axs[0].text(2, y - 4, lab, fontsize=8, color="k")
draw(
    axs[1],
    lambda P: P[:, [0, 2]],
    lambda c: -c[1],
    lambda n: -n[1],
    (0, 256),
    (0, 15),
    "Front view (from -y)",
)
draw(
    axs[2],
    lambda P: P[:, [0, 2]],
    lambda c: -c[1],
    lambda n: -n[1],
    (60, 130),
    (0, 14),
    "Front view of piece A (from -y): pins alternate white / black; each unit has a K and a W skin half side by side (K half next to the black pin)",
)
axs[0].set_ylim(0, 190)
plt.tight_layout()
plt.savefig(out, dpi=110)

"""Preview PNG of the lateral-leakage coupon: top view (bed) and front views (from -y) of every piece.
Usage: python3 render.py "<A1 A2 B>.3mf" "<C>.3mf" out.png"""
import zipfile, re, sys, json
import numpy as np, matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.collections import PolyCollection


def load(src):
    z = zipfile.ZipFile(src)
    cols = json.loads(z.read('Metadata/project_settings.config'))['filament_colour']
    sub = z.read('3D/Objects/object_100.model').decode(); ms = z.read('Metadata/model_settings.config').decode()
    slots = {int(a): int(b) for a, b in re.findall(r'<part id="(\d+)".*?key="extruder" value="(\d+)"', ms, re.S)}
    tris = []
    for oid, body in re.findall(r'<object id="(\d+)" type="model">(.*?)</object>', sub, re.S):
        V = np.array(re.findall(r'<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"', body), float)
        F = np.array(re.findall(r'<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"', body), int)
        for f in F: tris.append((V[f], cols[slots[int(oid)] - 1]))
    return tris


def draw(ax, tris, proj, depth, facing, xlim, ylim, title):
    items = []
    for P, c in tris:
        n = np.cross(P[1] - P[0], P[2] - P[0])
        if facing(n) <= 1e-9: continue
        items.append((depth(P.mean(0)), proj(P), c))
    items.sort(key=lambda t: t[0])
    ax.add_collection(PolyCollection([i[1] for i in items], facecolors=[i[2] for i in items], edgecolors='none'))
    ax.set_facecolor('#b8b8b8'); ax.set_xlim(*xlim); ax.set_ylim(*ylim); ax.set_aspect('equal'); ax.set_title(title, fontsize=9)


abc, c3, out = load(sys.argv[1]), load(sys.argv[2]), sys.argv[3]
fig, axs = plt.subplots(5, 1, figsize=(16, 17), gridspec_kw={'height_ratios': [1.5, 0.5, 0.5, 0.5, 0.4]})
draw(axs[0], abc, lambda P: P[:, :2], lambda c: c[2], lambda n: n[2], (60, 196), (0, 90),
     'Top view, file 1 (pieces from the bottom: A1 y 8-28, A2 y 36-56, B y 64-84; prime tower not drawn)')
draw(axs[1], abc, lambda P: P[:, [0, 2]], lambda c: -c[1], lambda n: -n[1], (60, 196), (0, 14),
     'Front view of all three (from -y; piece A1 is in front, hides the others in the lower view; see below)')
for ax, (nm, y0, y1) in zip(axs[2:4], (('A1 (W block, C units, W pins 1.1 / 3 / 6 / 12, K pin 3, K block)', 0, 30), ('A2 and B', 30, 90))):
    sel = [(P, c) for P, c in abc if y0 <= P[:, 1].min() < y1]
    draw(ax, sel, lambda P: P[:, [0, 2]], lambda c: -c[1], lambda n: -n[1], (60, 196), (0, 14), 'Front view of ' + nm)
draw(axs[4], c3, lambda P: P[:, [0, 2]], lambda c: -c[1], lambda n: -n[1], (60, 196), (0, 14),
     'Piece C (file 2, slot 4 = translucent black, drawn dark grey): front view')
plt.tight_layout(); plt.savefig(out, dpi=100)

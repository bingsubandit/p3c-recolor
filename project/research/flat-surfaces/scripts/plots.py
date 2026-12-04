import json, numpy as np, sys, matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

sys.path.insert(0, ".")
from mctop import lab, de, NAMES
from scipy.spatial import cKDTree

PAL = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]
TXT = "#191919"
T2 = "#666666"
plt.rcParams.update(
    {
        "font.size": 10,
        "axes.edgecolor": "#bbbbbb",
        "axes.labelcolor": TXT,
        "xtick.color": T2,
        "ytick.color": T2,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.grid": True,
        "grid.color": "#eeeeee",
        "lines.linewidth": 2,
    }
)
E1 = json.load(open("e1.json"))
wall = np.load("wall_lab.npy")
T = np.load("e5_toplab.npy")
S = np.array([lab(c) for c in np.load("e2_rgb.npy")])
d_swap, _ = cKDTree(T).query(wall)
d_stack, _ = cKDTree(S).query(wall)
series = [
    ("Same recipe, 0.2 mm layers (today)", np.array([x["de_default_0.2"] for x in E1])),
    ("Same recipe, best sublayer order", np.array([x["de_best_0.2"] for x in E1])),
    ("Same recipe, 0.08 mm top layers", np.array([x["de_default_0.08"] for x in E1])),
    ("Swapped palette recipe on top", d_swap),
    ("Free 1-3 layer stack over white", d_stack),
]
fig, ax = plt.subplots(figsize=(8, 4.6))
xs = np.linspace(0, 30, 301)
for i, (n, v) in enumerate(series):
    y = [(v <= x).mean() * 100 for x in xs]
    ax.plot(xs, y, color=PAL[i], label=n)
ax.axvline(5, color="#999999", lw=1, ls="--")
ax.text(5.3, 3, "ΔE 5", color=T2)
ax.set_xlabel("ΔE (CIELAB) between flat-top colour and the wall colour it should match")
ax.set_ylabel("% of wall colours within ΔE")
ax.set_xlim(0, 30)
ax.set_ylim(0, 101)
ax.legend(frameon=False, loc="lower right")
ax.set_title(
    "Flat tops: how close can each strategy get to the wall colour? (model)",
    loc="left",
    color=TXT,
)
fig.tight_layout()
fig.savefig("fig1_top_vs_wall.png", dpi=150)
# fig2 hiding
R = json.load(open("e4.json"))
d = {(x["f"], x["d"], x["base"]): np.array(x["rgb"]) for x in R}
fig, ax = plt.subplots(figsize=(7, 4.2))
for i, f in enumerate(range(5)):
    th = sorted(set(x["d"] for x in R if x["f"] == f))
    y = [de(d[(f, t, 3)], d[(f, t, 4)]) for t in th]
    ax.plot(th, y, color=PAL[i], marker="o", ms=4)
    ax.text(
        th[-1] + 0.02,
        y[-1],
        {0: "Cyan", 1: "Magenta", 2: "Yellow", 3: "Black", 4: "White"}[f],
        color=TXT,
        va="center",
    )
ax.axhline(2, color="#999999", lw=1, ls="--")
ax.text(0.62, 3.5, "ΔE 2 ≈ fully hiding", color=T2)
ax.set_xlabel("top slab thickness (mm)")
ax.set_ylabel("ΔE: slab over black vs over white")
ax.set_xlim(0, 1.15)
ax.set_title(
    "How much of what is underneath shows through (fitted optics)",
    loc="left",
    color=TXT,
)
fig.tight_layout()
fig.savefig("fig2_hiding.png", dpi=150)
# fig3 stripe profiles
R3 = json.load(open("e3.json"))
fig, axs = plt.subplots(1, 2, figsize=(9, 3.8), sharey=False)
for ax, (A, B) in zip(axs, [(0, 2), (3, 4)]):
    for i, w in enumerate((0.42, 0.84, 1.68)):
        r = [x for x in R3 if x["spec"][:6] == ["stripe", A, B, w, 2, 0.5]][0]
        p = np.array(r["prof"])
        ci = 2 if A == 0 else 0
        L = [lab(p[:, k])[ci] for k in range(p.shape[1])]
        n = len(L)
        x = (np.arange(n) + 0.5) / n
        ax.plot(x, L, color=PAL[i], label="line width %.2f mm" % w)
    ax.axvline(0.5, color="#bbbbbb", lw=1)
    ax.set_title(
        "%s | %s lines, top 2 layers"
        % ({0: "Cyan", 3: "Black"}[A], {2: "Yellow", 4: "White"}[B]),
        loc="left",
        color=TXT,
    )
    ax.set_xlabel("position across one period (fraction)")
axs[0].set_ylabel("b* (yellow +, blue -)")
axs[1].set_ylabel("L*")
axs[1].tick_params(labelleft=True)
axs[1].legend(frameon=False, loc="lower right")
fig.tight_layout()
fig.savefig("fig3_stripes.png", dpi=150)
print("ok")

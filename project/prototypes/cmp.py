import json, sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad"
)
from bmm import blend_color_multi


def h2r(h):
    h = h.lstrip("#")
    return [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def gam(c):
    c = max(0, min(1, c))
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def lab(rgb):
    r, g, b = [lin(x) for x in rgb]
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(X / 0.95047), f(Y), f(Z / 1.08883)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def yn(parts, n):
    return [
        gam(sum(w * lin(h2r(hx)[i]) ** (1 / n) for hx, w in parts) ** n)
        for i in range(3)
    ]


def de(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** 0.5


rows = [
    json.loads(l)
    for f in ["src/pm/data/fitting-set.jsonl", "src/pm/data/holdout-set.jsonl"]
    for l in open(f)
]
bases = {}
for r in rows:
    if len(r["combinations"]) == 1:
        bases[r["combinations"][0]["hex"].lower()] = r["note"]
print("measured mixes containing a dark (L<25) base:")
for r in rows:
    cs = r["combinations"]
    if len(cs) < 2:
        continue
    if not any(lab(h2r(c["hex"]))[0] < 25 for c in cs):
        continue
    parts = [(c["hex"], c["ratio"]) for c in cs]
    m = lab(h2r(r["hex"]))
    p1 = lab(yn(parts, 1))
    p3 = lab(yn(parts, 3))
    pb = lab(
        h2r(
            blend_color_multi(
                [c["hex"] for c in cs], [round(c["ratio"] * 100) for c in cs]
            )
        )
    )
    print(
        f"{(r.get('note') or '+'.join(c['hex']+'@'+str(c['ratio']) for c in cs))[:40]:40s} meas L={m[0]:5.1f} | dE linear {de(m,p1):5.1f} YN3 {de(m,p3):5.1f} Bambu {de(m,pb):5.1f} | L lin {p1[0]:.0f} YN3 {p3[0]:.0f} Bambu {pb[0]:.0f}"
    )

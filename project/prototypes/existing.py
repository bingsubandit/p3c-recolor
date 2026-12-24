import sys, math, statistics as st, numpy as np

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/models",
)
sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad"
)
mod = sys.argv[1] if len(sys.argv) > 1 else "photofit"
p = __import__(mod)
from bmm import blend_color_multi
from common import lab_lin, gam, lin, de, h2r


def tohex(l):
    return "#%02X%02X%02X" % tuple(round(gam(min(1, c)) * 255) for c in l)


def yn(parts, n=3):
    return [sum(r * b[i] ** (1 / n) for b, r in parts) ** n for i in range(3)]


def prusa(parts):
    if max(r for _, r in parts) >= 0.9999:
        return lab_lin(*parts[0][0])
    L, a, b = lab_lin(*yn(parts))
    Ls = [lab_lin(*c)[0] for c, _ in parts]
    gap = max(Ls) - min(Ls)
    N = len(parts)
    w = max(0, min(1, N**N * math.prod(r for _, r in parts))) * 1.375
    dL = -0.0477 * gap - 2.112 + (-0.06 * (gap - 15) if gap > 15 else 0)
    L2 = L + dL * w
    C = math.hypot(a, b)
    if C >= 0.01:
        nC = max(0, C + (0.278 * L2 - 15.58) * w)
        a, b = a * nC / C, b * nC / C
    C = math.hypot(a, b)
    if C >= 1:
        h = (math.degrees(math.atan2(b, a)) + 360) % 360
        dd = abs(h - 210)
        if dd < 30:
            h2 = math.radians((h + 10.38 * (1 - dd / 30) * w) % 360)
            a, b = C * math.cos(h2), C * math.sin(h2)
    return (L2, a, b)


def bambu(parts):
    hx = blend_color_multi(
        [tohex(c) for c, _ in parts], [round(r * 100) for _, r in parts]
    )
    return lab_lin(*[lin(x) for x in h2r(hx)])


mix = [it for it in p.items if it[3] < 0]
core = [it for it in p.items if it[3] >= 0]
for nm, f in (
    ("Bambu / FullSpectrum Studio", bambu),
    ("Prusa ColorMix v7", prusa),
    ("Yule-Nielsen n=3", lambda q: lab_lin(*yn(q))),
    ("Linear average", lambda q: lab_lin(*yn(q, 1))),
):
    e = [
        de(f([(p.base[c], r) for c, r in zip(it[1], it[2])]), lab_lin(*it[5]))
        for it in mix
    ]
    ec = [de(lab_lin(*p.base[it[1][0]]), lab_lin(*it[5])) for it in core]
    print(
        f"{nm:28s} mixes median {st.median(e):5.1f} mean {st.mean(e):5.1f} p90 {sorted(e)[int(.9*len(e))]:5.1f} | cores median {st.median(ec):.1f}"
    )
mu = np.full((5, 3), 10.0)
alb = p.invert(mu, 0.5)
e = [p.score(p.mc_pred(it, mu, alb, 0.5), it[5]) for it in mix]
ec = [p.score(p.mc_pred(it, mu, alb, 0.5), it[5]) for it in core]
print(
    f'{"Light sim, uncalibrated":28s} mixes median {st.median(e):5.1f} mean {st.mean(e):5.1f} p90 {sorted(e)[int(.9*len(e))]:5.1f} | cores median {st.median(ec):.1f}'
)

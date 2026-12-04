# Two-flux Kubelka-Munk surrogate of mctop for laterally uniform stacks (fitted to MC)
import numpy as np, json, math

M = json.load(open("/home/claude/fs-app/app/src/assets/model_cone.json"))
MUT = np.array(M["mut"])
ALB = np.array(M["albedo"])
RB = M["rback"]
RI = M["ri"]
PAR = dict(kK=2.0, kS=0.75, s=1.0, ri=RI)


def layer(R0, K, S, d):
    if S < 1e-9:
        return R0 * math.exp(-2 * K * d)
    a = 1 + K / S
    b = math.sqrt(a * a - 1)
    x = b * S * d
    if x > 30:
        cth = 1.0
    else:
        cth = 1 / math.tanh(x)
    return (1 - R0 * (a - b * cth)) / (a - R0 + b * cth)


def refl(lay, base=4, depth=1.2, p=None):
    """lay: list of (filament,thickness) top-down; base fills to depth; mirror RB below."""
    p = p or PAR
    out = np.zeros(3)
    z = sum(t for _, t in lay)
    full = list(lay) + ([(base, depth - z)] if depth - z > 1e-9 else [])
    for c in range(3):
        R = RB
        for f, t in reversed(full):
            mua = MUT[f, c] * (1 - ALB[f, c])
            mus = MUT[f, c] * ALB[f, c]
            R = layer(R, p["kK"] * mua, max(1e-12, p["kS"] * mus), t)
        ri = p["ri"]
        out[c] = p["s"] * (1 - ri) * R / (1 - ri * R)
    return out

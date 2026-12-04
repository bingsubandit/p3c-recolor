"""Window averages from the row runs versus the laterally infinite slabs; raw and pin-normalised dE00.
Usage: python3 analyze.py [pin_inset] [seam_inset] [edge_inset] [wall_col_lo] [wall_col_hi]"""

import sys, os, glob, numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mc3d import dE

UW, H = 10.5, 5.25
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results")
PIN_IN = (
    float(sys.argv[1]) if len(sys.argv) > 1 else -1
)  # -1: 0.15 for 1.1 mm pins, 0.5 otherwise
SEAM = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
EDGE = float(sys.argv[3]) if len(sys.argv) > 3 else 0.5
C0 = float(sys.argv[4]) if len(sys.argv) > 4 else 2.0
C1 = float(sys.argv[5]) if len(sys.argv) > 5 else 8.5


def load(s, r, P):
    f = f"{D}/row_{s}_{r}_{P}.npz"
    if not os.path.exists(f):
        return None
    z = np.load(f)
    esc = (
        z["esc"].sum(-1) - z["esc"][..., 3]
    )  # (ch, rect, bin), back (+y) exits not counted
    return esc, z["cnt"], float(z["per"])


def win(dat, rect, a, b):
    esc, cnt, per = dat
    nb = esc.shape[-1]
    c = (np.arange(nb) + 0.5) * per / nb
    m = (c > a) & (c < b)
    return esc[:, rect, m].sum(-1) / cnt[:, rect, m].sum(-1)


def windows(dat, P):
    pi = PIN_IN if PIN_IN >= 0 else (0.15 if P < 2 else 0.5)
    xa, xb = P, 2 * P + UW
    out = {}
    for name, rect in (("Low", 0), ("Mid", 1), ("Top", 2)):
        out["pinK" + name] = win(dat, rect, pi, P - pi)
        out["pinW" + name] = win(dat, rect, P + UW + pi, 2 * P + UW - pi)
    sk = (
        win(dat, 0, xa + EDGE, xa + H - SEAM)
        + win(dat, 0, xb + H + SEAM, xb + UW - EDGE)
    ) / 2
    sw = (
        win(dat, 0, xa + H + SEAM, xa + UW - EDGE)
        + win(dat, 0, xb + EDGE, xb + H - SEAM)
    ) / 2
    out["skinK"], out["skinW"] = sk, sw
    out["wall"] = (
        win(dat, 1, xa + C0, xa + C1) + win(dat, 1, xb + UW - C1, xb + UW - C0)
    ) / 2
    out["top"] = (
        win(dat, 2, xa + C0, xa + C1) + win(dat, 2, xb + UW - C1, xb + UW - C0)
    ) / 2
    return out


def norm(raw, kf, wf, ki, wi):
    return ki + (raw - kf) / (wf - kf) * (wi - ki)


def rel(a, b):
    return " ".join("%+5.1f" % v for v in 100 * (a / b - 1))


if __name__ == "__main__":
    print(
        f'pin inset {PIN_IN if PIN_IN >= 0 else "0.15/0.5"}  seam {SEAM}  edge {EDGE}  wall/top column {C0}-{C1}'
    )
    print("dE00 raw (rel % r g b) | dE00 after pin normalisation")
    for s in ["normal", "TK", "TT"]:
        for r in ["C", "M", "Y", "C80K20", "K10W90", "W", "K"]:
            S = f"{D}/slab_{s}_{r}.npz"
            if not os.path.exists(S):
                continue
            ref = dict(np.load(S))
            for P in [1.1, 2.5, 3.0, 5.0]:
                dat = load(s, r, P)
                if dat is None:
                    continue
                w = windows(dat, P)
                refmap = {
                    "pinKLow": "pinK",
                    "pinKMid": "pinK",
                    "pinWLow": "pinW",
                    "pinWMid": "pinW",
                    "pinKTop": "pinTopKbase",
                    "pinWTop": "pinTopWbase",
                    "skinK": "skinK",
                    "skinW": "skinW",
                    "wall": "wall",
                    "top": "top",
                }
                line = [f"{s:6s} {r:7s} P={P:3.1f}"]
                for k in ["pinKLow", "pinWLow", "pinWMid", "pinWTop", "pinKMid"]:
                    line.append(
                        f"{k} {dE(w[k], ref[refmap[k]]):5.2f} ({rel(w[k], ref[refmap[k]])})"
                    )
                print("  ".join(line))
                line = ["                       "]
                for k, pk in (
                    ("skinK", "Low"),
                    ("skinW", "Low"),
                    ("wall", "Mid"),
                    ("top", "Top"),
                ):
                    rk = refmap[k]
                    n = norm(
                        w[k],
                        w["pinK" + pk],
                        w["pinW" + pk],
                        ref[refmap["pinK" + pk]],
                        ref[refmap["pinW" + pk]],
                    )
                    line.append(
                        f"{k} {dE(w[k], ref[rk]):5.2f} ({rel(w[k], ref[rk])}) n{dE(n, ref[rk]):5.2f}"
                    )
                tt = 0.5 * (ref["topTrueK"] + ref["topTrueW"])
                line.append(f'top-vs-trueCol {dE(w["top"], tt):5.2f}')
                print("  ".join(line))

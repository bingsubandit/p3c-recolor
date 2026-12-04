import sys, os, numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mc3d import dE
from wedge import groups, STEPS
from analyze import rel

D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results")
lo, hi = (
    int(a) for a in (sys.argv[1:3] if len(sys.argv) > 2 else (20, 40))
)  # bins of 0.1 mm in the 6 mm tile
print(f"window bins {lo}-{hi} of 60 (x {lo/10:.1f}-{hi/10:.1f} mm in the tile)")
for s in ["normal", "TK", "TT"]:
    f = f"{D}/wedge_{s}_strip.npz"
    if not os.path.exists(f):
        continue
    z = np.load(f)
    esc = z["esc"].sum(-1)[..., lo:hi].sum(-1)
    cnt = z["cnt"][..., lo:hi].sum(-1)
    R = esc / cnt  # (ch, rect)
    ref = np.load(f"{D}/wedge_{s}_ref.npz")["ref"]  # (group*tile, ch, half)
    gs = groups(s)
    for gi, g in enumerate(gs):
        line = [f"{s:6s} {g}"]
        for ti, t in enumerate(STEPS):
            for hi_, h in enumerate("KW"):
                r = R[:, (gi * 5 + ti) * 2 + hi_]
                rr = ref[gi * 5 + ti, :, hi_]
                k0, w0 = R[:, (gi * 5) * 2], R[:, (gi * 5) * 2 + 1]
                k0i, w0i = ref[gi * 5, :, 0], ref[gi * 5, :, 1]
                nrm = k0i + (r - k0) / (w0 - k0) * (w0i - k0i)
                line.append(f"t{t}{h} {dE(r, rr):4.1f}/n{dE(nrm, rr):4.1f}")
        print("  ".join(line))

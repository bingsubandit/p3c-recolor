import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

th = eval(sys.argv[1]) if len(sys.argv) > 1 else {}
for s in ("CK", "PH", "PF"):
    F, MX, k = SETS[s]
    e, P = evaluate(P_base(th), F, MX, k, ret_pred=True)
    sc = 1 / WL if k == "prusa" else 1
    PL = np.array([lab(p * sc) for p in P])
    ML = np.array([m["lab"] for m in MX])
    dL = PL[:, 0] - ML[:, 0]
    Cp = np.hypot(PL[:, 1], PL[:, 2])
    Cm = np.hypot(ML[:, 1], ML[:, 2])
    print(
        s,
        "median dE %.1f  mean dL %+.1f  median dL %+.1f  mean dC %+.1f"
        % (np.median(e), dL.mean(), np.median(dL), (Cp - Cm).mean()),
    )
    if s == "CK":
        for m, p, x in zip(MX, PL, e):
            print(
                "  %-7s meas %5.1f %6.1f %6.1f  pred %5.1f %6.1f %6.1f  dE %.1f"
                % (m["name"], *m["lab"], *p, x)
            )
    else:
        # by whether mix includes a white (L>85) or dark (L<30) filament
        Lf = {h: lab(hexlin(h))[0] for h in F}
        for nm, cond in (
            ("has white", lambda m: any(Lf[h] > 85 for h in m["hex"])),
            ("has dark", lambda m: any(Lf[h] < 30 for h in m["hex"])),
            ("neither", lambda m: not any(Lf[h] > 85 or Lf[h] < 30 for h in m["hex"])),
        ):
            I = [i for i, m in enumerate(MX) if cond(m)]
            if I:
                print(
                    "  %-9s n=%3d median dE %.1f mean dL %+.1f mean dC %+.1f"
                    % (nm, len(I), np.median(e[I]), dL[I].mean(), (Cp - Cm)[I].mean())
                )

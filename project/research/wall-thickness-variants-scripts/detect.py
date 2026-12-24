import sys, numpy as np
from fis2 import Jac
import feats2 as F
from wm import lab
from sim3 import de00

for st in sys.argv[1:]:
    JB = Jac(f"jac_{st}.pkl")
    for f, nm in zip(range(5), "CMYKW"):
        row = []
        for t in (0.2, 0.4, 0.8, 1.6):
            a = F.feat(F.SOLOS[f], f"wdgK{t}")["spec"]
            b = F.feat(F.SOLOS[f], f"wdgW{t}")["spec"]
            row.append(
                de00(lab(JB.R0[JB.si[a]]), lab(JB.R0[JB.si[b]]))
                if JB.has(a)
                else np.nan
            )
        sk = []
        for t in (0.42,):
            a = F.feat(F.SOLOS[f], f"skK{t}")["spec"]
            b = F.feat(F.SOLOS[f], f"skW{t}")["spec"]
            sk.append(
                de00(lab(JB.R0[JB.si[a]]), lab(JB.R0[JB.si[b]]))
                if JB.has(a)
                else np.nan
            )
        print(
            st,
            nm,
            "wedge K/W dE00 0.2/0.4/0.8/1.6:",
            " ".join(f"{x:5.1f}" for x in row),
            " | side skin 0.42 K/W:",
            " ".join(f"{x:5.1f}" for x in sk),
        )

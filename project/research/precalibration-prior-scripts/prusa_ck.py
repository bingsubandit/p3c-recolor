import sys, os

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from ev import *

S = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/"
src = (
    open(S + "prusa_cmp.py")
    .read()
    .split("meas=dict")[0]
    .replace("sys.path.insert(0,'models')", "sys.path.insert(0,'%smodels')" % S)
    .replace("open('val/", "open('%sval/" % S)
)
exec(src)
for XN, XX in (("CK", CK_MIX), ("MT", MT_MIX)):
    for nm, sc in (("abs", 1.0), ("x0.85 white-normalised", WL)):
        e = []
        for m in XX:
            L = prusa(list(zip(m["hex"], m["ratios"])))
            l = linfromlab(L) * sc
            e.append(de00(m["lab"], lab(l)))
        print(
            "Prusa on",
            XN,
            nm,
            "median %.1f p90 %.1f" % (np.median(e), np.percentile(e, 90)),
            " ".join("%.0f" % x for x in e),
        )
for s, (F, MX) in (("PF", (PF_FIL, PF_MIX)), ("PH", (PH_FIL, PH_MIX))):
    e = [de00(m["lab"], prusa(list(zip(m["hex"], m["ratios"])))) for m in MX]
    print("Prusa", s, "median %.1f p90 %.1f" % (np.median(e), np.percentile(e, 90)))

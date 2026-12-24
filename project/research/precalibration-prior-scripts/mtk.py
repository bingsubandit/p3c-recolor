import sys

sys.path.insert(
    0,
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/prior",
)
from priors import *

F, MX, k = SETS["MT"]
eo = evaluate(P_base({}), F, MX, k, photons=20000)
en = evaluate(P_feat({"b": [1.12, -0.4, 0.0, -0.375]}), F, MX, k, photons=20000)
for g in ("Y+K", "K+W"):
    I = [i for i, m in enumerate(MX) if m["name"].startswith(g)]
    print(g, "old median %.1f new %.1f" % (np.median(eo[I]), np.median(en[I])))
I = [i for i, m in enumerate(MX) if "K" not in m["name"]]
print("no-K old %.1f new %.1f" % (np.median(eo[I]), np.median(en[I])))
for h, td in (
    ("#ffffff", 5),
    ("#0086d6", None),
    ("#0d110e", 0.7),
    ("#ec008c", None),
    ("#f4ee2a", None),
):
    print(
        h,
        round(
            math.exp(feat_mu({"hex": h, "td": td}, [math.log(3.06), -0.4, 0, -0.375])),
            2,
        ),
    )

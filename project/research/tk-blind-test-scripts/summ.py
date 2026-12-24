import json, sys, numpy as np

sys.path.insert(0, "/home/claude/fs-app/tools/bench")
from colorlib import median, percentile
from data import MIXES, group
from lib import de00


def summarize(path, show=True):
    O = json.load(open(path))
    res = {}
    for name, rec in O.items():
        for p in ["patch", "nopatch"]:
            e = [de00(rec["preds"][i][p]["lab"], m["lab"]) for i, m in enumerate(MIXES)]
            g = {}
            for m, x in zip(MIXES, e):
                g.setdefault(group(m["name"]), []).append(x)
            res[(name, p)] = dict(
                all=e,
                med=median(e),
                p90=percentile(e, 90),
                groups={k: median(v) for k, v in g.items()},
            )
            if show:
                print(
                    f"{name:32s} {p:8s} med {median(e):5.1f} p90 {percentile(e,90):5.1f} | "
                    + " ".join(f"{k} {median(v):.1f}" for k, v in g.items())
                )
        if show:
            print(
                "   K alone lin",
                np.round(rec["preds"][-1]["nopatch"]["lin"], 4),
                "K optics",
                np.round(rec["optics"][3]["mut"], 2),
                np.round(rec["optics"][3]["alb"], 3),
            )
    return res


if __name__ == "__main__":
    summarize(sys.argv[1])

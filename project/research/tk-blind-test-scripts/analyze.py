import sys, json, numpy as np
from lib import *
from tkfit import MEAS, NUBS, GAINV
from multiprocessing import Pool


def model(kmut, kalb):
    mu = MU0.copy()
    al = AL0.copy()
    mu[K] = kmut
    al[K] = kalb
    return mu, al


def _tile(a):
    kmut, kalb, t, k, ch = a
    mu, al = model(kmut, kalb)
    return tile(mu, al, t, k, ch, N=20000, seed=900 + ch)


def wedge_table(kmut, kalb, pool):
    keys = [(t, k, s) for t in TH for k, s in enumerate("YMCW")]
    vals = pool.map(
        _tile, [(kmut, kalb, t, k, ch) for t, k, s in keys for ch in range(3)]
    )
    P = {}
    for i, (t, k, s) in enumerate(keys):
        P[(t, s)] = np.array(vals[3 * i : 3 * i + 3]) * GAINV
    return P


def nubs(kmut, kalb, rbs=(0.0, 0.5, 0.896, 1.0)):
    mu, al = model(kmut, kalb)
    o = {}
    o["solid D9 rb0"] = np.array(
        [wall1(mu, al, [K], [0.2], 9.0, c, N=40000, rb=0.0) for c in range(3)]
    )
    for rb in rbs:
        o[f"3w D1.2 rb{rb}"] = np.array(
            [wall1(mu, al, [K], [0.2], 1.2, c, N=40000, rb=rb) for c in range(3)]
        )
    return o


def report(kmut, kalb, tag):
    with Pool(4) as p:
        P = wedge_table(kmut, kalb, p)
    rows = []
    errs = []
    for t in TH:
        row = [t]
        for s in "YMCW":
            e = de00(lab(P[(t, s)]), lab(MEAS[(t, s)]))
            row.append(
                (
                    lab(P[(t, s)]).round(1).tolist(),
                    lab(MEAS[(t, s)]).round(1).tolist(),
                    round(e, 1),
                )
            )
            if t > 0:
                errs.append(e)
        # contrast colour strip vs W strip
        row.append(
            {
                s: (
                    round(de00(lab(P[(t, s)]), lab(P[(t, "W")])), 1),
                    round(de00(lab(MEAS[(t, s)]), lab(MEAS[(t, "W")])), 1),
                )
                for s in "YMC"
            }
        )
        rows.append(row)
    N = nubs(kmut, kalb)
    out = dict(
        tag=tag,
        kmut=list(kmut),
        kalb=list(kalb),
        wedge=rows,
        wedge_med=float(np.median(errs)),
        wedge_p90=float(np.percentile(errs, 90)),
        P={f"{t}|{s}": P[(t, s)].tolist() for t in TH for s in "YMCW"},
        nubs={
            k: dict(lin=v.tolist(), lab=lab(v).round(1).tolist()) for k, v in N.items()
        },
        nub_meas={
            k: dict(lin=v.tolist(), lab=lab(v).round(1).tolist())
            for k, v in NUBS.items()
        },
    )
    json.dump(out, open(f"an_{tag}.json", "w"), indent=1)
    print(
        tag,
        "wedge dE00 med",
        round(out["wedge_med"], 1),
        "p90",
        round(out["wedge_p90"], 1),
    )
    for r in rows:
        print(
            r[0],
            " | ".join(f"{x[0]} vs {x[1]} dE {x[2]}" for x in r[1:5]),
            " contrast(pred,meas)",
            r[5],
        )
    for k, v in out["nubs"].items():
        print(k, v)
    print("meas", out["nub_meas"])


if __name__ == "__main__":
    kmut = json.loads(sys.argv[1])
    kalb = json.loads(sys.argv[2])
    report(kmut, kalb, sys.argv[3])

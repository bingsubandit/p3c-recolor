import sys, json, numpy as np
import tkfit as F
from multiprocessing import Pool

F.NPH = 1500
MU = np.exp(np.linspace(np.log(0.1), np.log(30), 12))
AL = 1 - np.exp(np.linspace(np.log(0.95), np.log(0.01), 10))


def job(a):
    ch, m, al = a
    return (
        ch,
        m,
        al,
        F.loss_ch([np.log(m), np.log(al / (1 - al))], ch, 0, None, F.GAINV[ch]),
    )


if __name__ == "__main__":
    with Pool(4) as p:
        res = p.map(job, [(c, m, a) for c in range(3) for m in MU for a in AL])
    json.dump(res, open("grid.json", "w"))
    for c in range(3):
        r = sorted([x for x in res if x[0] == c], key=lambda x: x[3])[:6]
        print(c, [(round(m, 2), round(a, 3), round(l, 2)) for _, m, a, l in r])

import sys

sys.path.insert(
    0, "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/w"
)
exec(open("cal2.py").read().split("# paper y for 403")[0])
p = "c70d9b10"
c = cfg[p]
im = load(p)
A = np.asarray(im)
xs = c["xs"]


def run(face, paper, stat):
    v = [lin3(sample(A, face(x), stat)) for x in xs]
    pw = [lin3(sample(A, paper(x), stat)) for x in xs]
    n = [v[i] / pw[i] * 0.9 for i in range(13)]
    Kn = n[11]
    n2 = [(n[i] - Kn) / (0.9 - Kn) * (0.9 - Kb) + Kb for i in range(13)]
    r = []
    for ls in (n, n2):
        labs = [lab_lin(l) for l in ls]
        r.append(
            round(float(np.median([de00(labs[i], pred[i]) for i in range(11)])), 2)
        )
    return r, round(lab_lin(n[11])[0], 1)


# old geometry: face center y=1000*S ±12, x±22 ; paper y=1150*S, h±20, w±50 (slices: [y-h:y+h] [x-w:x+w])
of = lambda x: (x * S - 22, 1000 * S - 12, x * S + 22, 1000 * S + 12)
op = lambda x: (max(0, x * S - 50), 1150 * S - 20, x * S + 50, 1150 * S + 20)
for stat in ("median", "p"):
    print("old geom", stat, run(of, op, stat))
# paper boxes tried
for pyy in (1100, 1130, 1148, 1170, 1200):
    pp = lambda x: (x * S - 45, pyy, x * S + 45, pyy + 40)
    nf = lambda x: (x * S - 30, 1006 - 16, x * S + 30, 1006 + 16)
    print("new face, paper y", pyy, run(nf, pp, "median"))

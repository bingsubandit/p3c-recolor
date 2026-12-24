import sys, json, numpy as np, math

sys.path.insert(0, ".")
from mctop import lab, de, NAMES
from scielab import texture_dE, filt2d

R = json.load(open("e3.json"))
sol = {
    (r["spec"][1], r["spec"][4]): np.array(r["mean"])
    for r in R
    if r["spec"][0] == "solid"
}


def MS(f):
    return 2.6 * (0.0192 + 0.114 * f) * math.exp(-((0.114 * f) ** 1.1))


def csf_lum(f):
    return 200 * MS(f) / 0.98


def csf_chr(f, S0):
    return S0 * math.exp(-f / 2.3)


M_XYZ = np.array(
    [[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]
)
M_OPP = np.array([[0.279, 0.72, -0.107], [-0.449, 0.29, -0.077], [0.086, -0.59, 0.501]])


def visib(prof, period, dist):
    O = M_OPP @ (M_XYZ @ prof)
    n = prof.shape[1]
    F = np.fft.rfft(O, axis=1) / n
    mm_deg = dist * math.tan(math.radians(1))
    v2 = 0
    for k in range(1, n // 2):
        f = k / period * mm_deg  # cycles/deg
        aL = 2 * abs(F[0, k]) / O[0].mean()
        aRG = 2 * abs(F[1, k]) / O[0].mean()
        aBY = 2 * abs(F[2, k]) / O[0].mean()
        v2 += (
            (aL * csf_lum(f)) ** 2
            + (aRG * csf_chr(f, 150)) ** 2
            + (aBY * csf_chr(f, 100)) ** 2
        )
    return math.sqrt(v2)


rows = []
for r in R:
    s = r["spec"]
    if s[0] != "stripe":
        continue
    _, A, B, w, Np, frac = s
    prof = np.array(r["prof"])
    mean = np.array(r["mean"])
    fa = frac
    md = fa * sol[(A, Np)] + (1 - fa) * sol[(B, Np)]
    # Yule-Nielsen n per channel: mean^(1/n)=fa*RA^(1/n)+(1-fa)*RB^(1/n)
    ns = []
    for c in range(3):
        best = None
        for n in np.linspace(1, 8, 141):
            e = abs(
                mean[c] ** (1 / n)
                - (
                    fa * sol[(A, Np)][c] ** (1 / n)
                    + (1 - fa) * sol[(B, Np)][c] ** (1 / n)
                )
            )
            if best is None or e < best[0]:
                best = (e, n)
        ns.append(best[1])
    # modulation: dE between the centres of the A and B lines vs. between the solids
    nb = prof.shape[1]
    per = r["period"]
    nA = int(round(fa * nb))
    cA = prof[:, nA // 2 - 1 : nA // 2 + 1].mean(1) if nA >= 2 else prof[:, 0]
    cB = prof[:, nA + (nb - nA) // 2 - 1 : nA + (nb - nA) // 2 + 1].mean(1)
    row = dict(
        pair=NAMES[A] + "/" + NAMES[B],
        w=w,
        Np=Np,
        frac=round(fa, 2),
        period=per,
        mean=mean.round(3).tolist(),
        MD=md.round(3).tolist(),
        dE_mean_vs_MD=de(mean, md),
        yn=ns,
        dE_solids=de(sol[(A, Np)], sol[(B, Np)]),
        dE_lines=de(cA, cB),
        tex30=texture_dE(prof, per, 300)[0],
        tex60=texture_dE(prof, per, 600)[0],
        vis30=visib(prof, per, 300),
        vis60=visib(prof, per, 600),
    )
    rows.append(row)
json.dump(rows, open("e3rows.json", "w"), indent=0)
print(
    "pair  w   Np frac  dE(mean,MD)  YN-n(rgb)   dE solids  dE line-centres  ratio  vis30 vis60"
)
for x in rows:
    print(
        "%-4s %.2f %d %.2f   %5.1f   %s   %5.1f  %5.1f  %.2f  %6.1f %6.1f"
        % (
            x["pair"],
            x["w"],
            x["Np"],
            x["frac"],
            x["dE_mean_vs_MD"],
            "/".join("%.1f" % n for n in x["yn"]),
            x["dE_solids"],
            x["dE_lines"],
            x["dE_lines"] / x["dE_solids"],
            x["vis30"],
            x["vis60"],
        )
    )
for r in R:
    s = r["spec"]
    if s[0] == "checker":
        H = np.array(r["prof2"])
        print(
            "checker",
            NAMES[s[1]],
            NAMES[s[2]],
            s[3],
            s[4],
            np.round(r["mean"], 3),
            "contrast dE centre",
            de(H[:, 4, 4], H[:, 12, 4]),
            "vis(s-cielab mean dE)30/60",
            filt2d(H, r["period"], 300)[0],
            filt2d(H, r["period"], 600)[0],
        )

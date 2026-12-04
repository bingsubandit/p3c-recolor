import numpy as np, math

M_XYZ = np.array(
    [[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]
)
M_OPP = np.array([[0.279, 0.72, -0.107], [-0.449, 0.29, -0.077], [0.086, -0.59, 0.501]])
KER = [
    ([1.00327, 0.114416, -0.117686], [0.05, 0.225, 7.0]),
    ([0.616725, 0.383275], [0.0685, 0.826]),
    ([0.567885, 0.432115], [0.0920, 0.6451]),
]


def labXYZ(X):
    Xn = np.array([0.95047, 1, 1.08883])
    t = X / Xn[:, None]
    f = np.where(t > 0.008856, np.cbrt(np.maximum(t, 0)), 7.787 * t + 16 / 116)
    return np.stack([116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])])


def filt1d(rgb_prof, period_mm, dist_mm):
    """rgb_prof: (3,n) linear RGB over one period (periodic, 1D stripes). returns Lab (3,n) after S-CIELAB filtering"""
    n = rgb_prof.shape[1]
    X = M_XYZ @ rgb_prof
    O = M_OPP @ X
    f = np.fft.fftfreq(n, d=period_mm / n)  # cycles/mm
    mm_per_deg = dist_mm * math.tan(math.radians(1))
    Of = np.zeros_like(O)
    for c, (w, s) in enumerate(KER):
        F = np.fft.fft(O[c])
        acc = np.zeros(n)
        for wj, sj in zip(w, s):
            h = sj * mm_per_deg
            acc += wj * np.real(np.fft.ifft(F * np.exp(-((math.pi * h * f) ** 2))))
        Of[c] = acc / sum(w) * 1.0 if False else acc
    # renormalise so the DC (mean) is preserved
    for c, (w, s) in enumerate(KER):
        Of[c] += O[c].mean() - Of[c].mean()
    Xf = np.linalg.solve(M_OPP, Of)
    return labXYZ(Xf)


def texture_dE(rgb_prof, period_mm, dist_mm):
    L = filt1d(rgb_prof, period_mm, dist_mm)
    m = labXYZ((M_XYZ @ rgb_prof).mean(1, keepdims=True))
    d = np.linalg.norm(L - m, axis=0)
    return float(d.mean()), float(d.max())


def filt2d(rgb, period_mm, dist_mm):
    n1, n2 = rgb.shape[1:]
    X = np.einsum("ij,jab->iab", M_XYZ, rgb)
    O = np.einsum("ij,jab->iab", M_OPP, X)
    fx = np.fft.fftfreq(n1, d=period_mm / n1)[:, None]
    fy = np.fft.fftfreq(n2, d=period_mm / n2)[None, :]
    mm_per_deg = dist_mm * math.tan(math.radians(1))
    Of = np.zeros_like(O)
    for c, (w, s) in enumerate(KER):
        F = np.fft.fft2(O[c])
        acc = np.zeros((n1, n2))
        for wj, sj in zip(w, s):
            h = sj * mm_per_deg
            acc += wj * np.real(
                np.fft.ifft2(F * np.exp(-((math.pi * h) ** 2) * (fx**2 + fy**2)))
            )
        Of[c] = acc + (O[c].mean() - acc.mean())
    Xf = np.einsum("ij,jab->iab", np.linalg.inv(M_OPP), Of)
    L = labXYZ(Xf.reshape(3, -1))
    m = labXYZ(X.reshape(3, -1).mean(1, keepdims=True))
    d = np.linalg.norm(L - m, axis=0)
    return float(d.mean()), float(d.max())

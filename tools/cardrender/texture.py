"""Surface texture of the printed card, as statistics only: per patch kind the 2-D power spectrum of ln intensity
(folded to |f_u|, |f_v|, 0.5 cycles/mm bins) and the quantiles of its standardised values; and synthesis of a
random field with both. Noise (flat spectrum) is subtracted using the DNG noise model."""

import numpy as np
from scipy.ndimage import map_coordinates
from scipy.stats import norm

import stats

PPM = 14.0  # rectification grid, px per mm (about the camera's own)
DF, NF = 0.5, 15  # spectrum bins: 0 .. 7.5 cycles/mm
LEVELS = np.linspace(0.0025, 0.9975, 41)


def rectify(p, u0, u1, v0, v1):
    u = u0 + (np.arange(int((u1 - u0) * PPM)) + 0.5) / PPM
    v = v0 + (np.arange(int((v1 - v0) * PPM)) + 0.5) / PPM
    uu, vv = np.meshgrid(u, v)
    x, y = stats.project(p.hm, uu.ravel(), vv.ravel())
    g = map_coordinates(p.a[..., 1], [y, x], order=3, mode="nearest").reshape(uu.shape)
    return uu, vv, g


def measure(photos):
    """{kind: {psd, quantiles}} pooled over the patches of all photos."""
    acc = {}
    for p in photos:
        for kind, u0, u1, v0, v1 in stats.windows():
            uu, vv, g = rectify(p, u0, u1, v0, v1)
            k = np.ones(g.size, bool)
            e = stats.residual(
                uu.ravel(), vv.ravel(), k, np.repeat(g.ravel()[:, None], 3, 1)
            )[:, 1].reshape(g.shape)
            e -= e.mean()
            noise = (
                np.median(p.noise_var(np.repeat(g.ravel()[::7, None], 3, 1))[:, 1])
                / g.mean() ** 2
            )
            win = np.outer(np.hanning(g.shape[0]), np.hanning(g.shape[1]))
            spec = (
                np.abs(np.fft.fft2(e * win)) ** 2 / (win**2).sum()
            )  # white noise of variance s: flat at s
            fu = np.abs(np.fft.fftfreq(g.shape[1], 1 / PPM))
            fv = np.abs(np.fft.fftfreq(g.shape[0], 1 / PPM))
            iu = np.minimum((np.meshgrid(fu, fv)[0] / DF).round().astype(int), NF - 1)
            iv = np.minimum((np.meshgrid(fu, fv)[1] / DF).round().astype(int), NF - 1)
            a = acc.setdefault(kind, [np.zeros((NF, NF)), np.zeros((NF, NF)), []])
            np.add.at(
                a[0], (iv, iu), spec - noise * 0.8
            )  # .8: interpolation removes part of the noise
            np.add.at(a[1], (iv, iu), 1)
            a[2].append(e.ravel() / e.std())
    return {
        kind: dict(
            psd=np.maximum(s / np.maximum(n, 1), 0).tolist(),
            quantiles=np.quantile(np.concatenate(q), LEVELS).tolist(),
        )
        for kind, (s, n, q) in acc.items()
    }


def field(rng, model, shape, step):
    """A random field of ln intensity on a grid of `step` mm with the model's spectrum and marginals."""
    ny, nx = shape
    fu = np.abs(np.fft.rfftfreq(nx, step))
    fv = np.abs(np.fft.fftfreq(ny, step))
    psd = np.array(model["psd"])
    gu, gv = np.meshgrid(fu, fv)
    s = map_coordinates(psd, [gv / DF, gu / DF], order=1, mode="nearest")
    s[(gu > (NF - 1) * DF) | (gv > (NF - 1) * DF)] = 0
    s[0, 0] = 0
    # a spectrum in units of the rectification grid: the same density on a grid of another step
    s = s / (PPM * step) ** 2
    x = np.fft.irfft2(np.fft.rfft2(rng.standard_normal(shape)) * np.sqrt(s), shape)
    sd = x.std()
    if sd == 0:
        return x
    q = np.array(model["quantiles"])
    y = np.interp(norm.cdf(x / sd), LEVELS, q)
    return (y - y.mean()) / y.std() * sd

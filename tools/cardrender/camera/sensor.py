"""The sensor, effects 11 to 15 and 17, on a BGGR mosaic in codes above black."""

import numpy as np
from scipy.ndimage import convolve

import params as p

CFA = np.array(
    [[2, 1], [1, 0]]
)  # colour index (0 R, 1 G, 2 B) by (row % 2, column % 2): BGGR
SITES = ((0, 0, 2), (0, 1, 1), (1, 0, 1), (1, 1, 0))  # (row, column, colour)


def at_iso(table, iso):
    """A table by ISO, linear in log ISO between measured values; none outside them."""
    keys = sorted(table)
    if not keys[0] <= iso <= keys[-1]:
        raise ValueError(
            f"ISO {iso} is outside the measured range {keys[0]} to {keys[-1]}"
        )
    x = np.log(keys)
    v = np.array([table[k] for k in keys], float)
    if v.ndim == 1:
        return float(np.interp(np.log(iso), x, v))
    return np.array([np.interp(np.log(iso), x, v[:, i]) for i in range(v.shape[1])])


def noise_terms(iso):
    """(b, read) per colour before the green filter: photon variance b m codes^2 and read-noise sigma in codes.
    The measured constant also holds the fixed offsets; green was measured after the filter."""
    k2 = np.array([1.0, p.GREEN_K2, 1.0])
    b = np.array(p.NOISE_B125) * at_iso(p.GAIN, 125) / at_iso(p.GAIN, iso) / k2
    a = at_iso(p.NOISE_A, iso) / k2
    return b, np.sqrt(np.maximum(a - p.OFFSET**2, 0))


def fixed_maps(shape):
    """Pixel gain differences and fixed offsets (12, 14), before the green filter. Green's measured values are those
    after the filter, as for its noise."""
    rng = np.random.default_rng(p.MAP_SEED)
    gain = rng.standard_normal(shape, "f4") * np.float32(p.PRNU)
    offset = rng.standard_normal(shape, "f4") * np.float32(p.OFFSET)
    up = np.float32(1 / np.sqrt(p.GREEN_K2))
    for dy, dx, c in SITES:
        if c == 1:
            gain[dy::2, dx::2] *= up
    return gain, offset


def green_filter(m):
    out = convolve(m, p.GREEN_KERNEL.astype("f4"), mode="mirror")
    for dy, dx, c in SITES:
        if c != 1:
            out[dy::2, dx::2] = m[dy::2, dx::2]
    return out


def rendered_spectrum(shape, sigma):
    """Spectrum, on one Bayer plane, of white render noise after the lens spread and the pixel box, per unit of the
    variance it has before the spread: |sinc * Gaussian|^2 summed over the pixel grid's aliases and averaged over the
    plane's."""
    fy = np.fft.fftfreq(shape[0]) / 2  # cycles per sensor px
    fx = np.fft.fftfreq(shape[1]) / 2

    def along(f):
        return (
            sum(
                np.sinc(f + half + k) ** 2
                * np.exp(-4 * np.pi**2 * sigma**2 * (f + half + k) ** 2)
                for half in (0, 0.5)
                for k in (-1, 0, 1)
            )
            / 2
        )

    return np.outer(along(fy), along(fx))


def rest_field(shape, sigma, ratio, rng):
    """Unit white noise minus what the render's own noise already holds: Gaussian with the spectrum
    1 - ratio * rendered_spectrum at each place (ratio: a number or an array of `shape`), so that both together are
    white with the sensor's variance. It is a mix of two independent fields, one white and one with the spectrum
    1 - rendered_spectrum."""
    keep = np.sqrt(np.clip(1 - rendered_spectrum(shape, sigma), 0, 1))
    short = np.fft.ifft2(np.fft.fft2(rng.standard_normal(shape)) * keep).real
    white = rng.standard_normal(shape)
    return (np.sqrt(ratio) * short + np.sqrt(1 - ratio) * white).astype("f4")


def expose(m, iso, rng, noise=True, filter_signal=True, rendered=None):
    """m: noiseless mosaic in codes above black. Returns the file's codes. The green filter was measured on flat areas;
    filter_signal=False lets it act on the noise alone.

    `rendered`: (ratio, [R, G, B] spread sigma) where m comes with render noise of `ratio` (rows, columns, 3 by
    colour; or one number per colour, at most 1) times the sensor's random variance (photon and read) per pixel before the spread. Only the rest is then added, as Gaussian
    noise (25 electrons and more at the black patches, so the Poisson's skew is below 0.2)."""
    m = m.astype("f4", copy=True)
    clean = None if filter_signal else m.copy()
    if noise:
        b, read = noise_terms(iso)
        gain, offset = fixed_maps(m.shape)
        for dy, dx, c in SITES:
            v = m[dy::2, dx::2]
            if rendered is None:
                electrons = rng.poisson(np.maximum(v, 0) / b[c])
                v = electrons.astype("f4") * np.float32(b[c]) * (1 + gain[dy::2, dx::2])
                v += rng.standard_normal(v.shape, "f4") * np.float32(read[c])
            else:
                ratio = np.broadcast_to(np.float32(rendered[0]), (*m.shape, 3))
                ratio, sigma = ratio[dy::2, dx::2, c], rendered[1][c]
                sd = np.sqrt(b[c] * np.maximum(v, 0) + read[c] ** 2).astype("f4")
                v = v * (1 + gain[dy::2, dx::2])
                v += sd * rest_field(v.shape, sigma, ratio, rng)
            m[dy::2, dx::2] = v + offset[dy::2, dx::2]
    m = green_filter(m) if filter_signal else clean + green_filter(m - clean)
    return np.clip(np.round(m + p.BLACK), 0, p.WHITE).astype("<u2")

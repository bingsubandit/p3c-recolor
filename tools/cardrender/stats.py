"""Statistics of a card photo in linear light (green), the list of the generator's criterion (README.md).
A photo is (rgb[h, w, 3] linear sRGB as the app's RAW decode gives it, corners, camera->sRGB matrix, noise profile)."""

import numpy as np

import card

LAY = card.layout()
W, H = LAY["width"], LAY["height"]


def homography(corners):
    a = []
    for (u, v), c in zip([(0, 0), (W, 0), (W, H), (0, H)], corners):
        x, y = (c["x"], c["y"]) if isinstance(c, dict) else c
        a += [
            [u, v, 1, 0, 0, 0, -u * x, -v * x, x],
            [0, 0, 0, u, v, 1, -u * y, -v * y, y],
        ]
    a = np.array(a, float)
    return np.r_[np.linalg.solve(a[:, :8], a[:, 8]), 1].reshape(3, 3)


def project(hm, u, v):
    q = hm @ np.stack([u, v, np.ones_like(u)])
    return q[0] / q[2], q[1] / q[2]


class Photo:
    def __init__(self, rgb, corners, cm, noise):
        self.a = rgb
        self.hm = homography(corners)
        self.hi = np.linalg.inv(self.hm)
        self.m = np.array(cm).reshape(3, 3)
        self.noise = noise

    def box(self, u0, u1, v0, v1):
        """(u, v, inside mask, rgb, grid shape) of the pixels of a card rectangle."""
        x, y = project(
            self.hm,
            np.array([u0, u1, u1, u0], float),
            np.array([v0, v0, v1, v1], float),
        )
        h, w = self.a.shape[:2]
        x0, x1 = max(int(x.min()), 0), min(int(np.ceil(x.max())), w - 1)
        y0, y1 = max(int(y.min()), 0), min(int(np.ceil(y.max())), h - 1)
        gy, gx = np.mgrid[y0 : y1 + 1, x0 : x1 + 1]
        u, v = project(self.hi, gx.ravel() + 0.0, gy.ravel() + 0.0)
        k = (u >= u0) & (u <= u1) & (v >= v0) & (v <= v1)
        return u, v, k, self.a[y0 : y1 + 1, x0 : x1 + 1].reshape(-1, 3), gx.shape

    def median(self, u0, u1, v0, v1):
        _, _, k, i, _ = self.box(u0, u1, v0, v1)
        return float(np.median(i[k, 1])) if k.sum() > 5 else np.nan

    def noise_var(self, rgb):
        """Variance of each output channel from the DNG noise model (in camera colour, two greens averaged)."""
        cam = np.maximum(rgb @ np.linalg.inv(self.m).T, 0)
        s, o = self.noise
        return (s * cam + o) * np.array([1, 0.5, 1]) @ (self.m.T**2)


def windows():
    """(kind, u0, u1, v0, v1) of the flat patches."""
    out = [
        ("cell", c["u0"] + 1, c["u1"] - 1, c["v0"] + 1, c["v1"] - 1)
        for c in LAY["cells"]
    ]
    for s in LAY["strips"]:
        inset = 0.75 if s["kind"] == "black" else 1.0
        for r in (0, 1):
            out.append(
                (
                    s["kind"],
                    s["u0"] + inset,
                    s["u1"] - inset,
                    H / 2 * r + 1,
                    H / 2 * r + H / 2 - 1,
                )
            )
    return out


def residual(u, v, k, i):
    """ln intensity minus a fitted 2-D quadratic, per channel."""
    a, b = u - u[k].mean(), v - v[k].mean()
    basis = np.stack([np.ones_like(a), a, b, a * b, a * a, b * b], 1)
    y = np.log(np.maximum(i, 1e-4))
    return y - basis @ np.linalg.lstsq(basis[k], y[k], rcond=None)[0]


def texture(p):
    rows = {}
    for kind, u0, u1, v0, v1 in windows():
        u, v, k, i, _ = p.box(u0, u1, v0, v1)
        if k.sum() < 40:
            continue
        e = residual(u, v, k, i)[k, 1]
        e = e - e.mean()
        sd = e.std()
        nz = np.sqrt(np.median(p.noise_var(i[k])[:, 1])) / i[k, 1].mean()
        key = np.floor(u[k] - u0).astype(int) * 100 + np.floor(v[k] - v0).astype(int)
        _, inv, ct = np.unique(key, return_inverse=True, return_counts=True)
        mu = np.bincount(inv, e) / ct
        ok = ct > 0.8 * ct.max()
        block = mu[ok].std(ddof=1) if ok.sum() > 3 else np.nan
        per = (block / sd) ** 2 * np.median(ct)
        amp = lambda f: np.hypot(
            (e * np.cos(2 * np.pi * v[k] * f)).mean(),
            (e * np.sin(2 * np.pi * v[k] * f)).mean(),
        ) * np.sqrt(2)
        line = max(amp(f) for f in np.linspace(4.6, 5.4, 41))
        rows.setdefault(kind, []).append(
            (100 * np.sqrt(max(0, sd**2 - nz**2)), 100 * block, per, 100 * line)
        )
    out = {}
    for kind, r in rows.items():
        x = np.nanmedian(np.array(r), 0)
        out["texture_" + kind], out["line_" + kind] = x[0], x[3]
        if kind == "white":
            out["block_white"], out["perSample_white"] = x[1], x[2]
    return out


def profile(p):
    """White strips: level at the top and near the foot, and the slope along the card."""
    whites = [s for s in LAY["strips"] if s["kind"] == "white"]
    at = lambda s, v: p.median(s["u0"] + 1.5, s["u1"] - 1.5, v - 0.25, v + 0.25)
    mid = [np.nanmedian([at(s, v) for v in np.arange(8.25, 12, 0.5)]) for s in whites]
    out = {
        "top_white": 100
        * (np.mean([at(s, 0.25) / m for s, m in zip(whites, mid)]) - 1),
        "foot_white": 100
        * (np.mean([at(s, H - 2.25) / m for s, m in zip(whites, mid)]) - 1),
    }
    centre = [(s["u0"] + s["u1"]) / 2 for s in whites]
    level = [np.log(p.median(s["u0"] + 1.5, s["u1"] - 1.5, 3, H - 3)) for s in whites]
    out["slope"] = abs(100 * np.polyfit(centre, level, 1)[0]) * 100
    return out


def edges(p):
    """White/black and strip/cell edges: 10-90 % width, position off the plan, white level near an edge."""
    widths, pos, near = [], [], []
    bins = np.arange(-2.2, 2.21, 0.05)
    c = (bins[1:] + bins[:-1]) / 2
    for s in LAY["strips"]:
        for r in (0, 1):
            v0, v1 = H / 2 * r + 3, H / 2 * r + H / 2 - 3
            for side in (0, 1):
                e0 = s["u0"] if side == 0 else s["u1"]
                sg = 1 if side == 0 else -1  # inside the strip is positive
                if not 1 < e0 < W - 1:
                    continue
                u, v, k, i, _ = p.box(e0 - 2.2, e0 + 2.2, v0, v1)
                d = (u[k] - e0) * sg
                y = i[k, 1]
                idx = np.digitize(d, bins)
                pr = np.array(
                    [
                        y[idx == j].mean() if (idx == j).sum() > 3 else np.nan
                        for j in range(1, len(bins))
                    ]
                )
                lo, hi = np.nanmedian(pr[(c < -1) & (c > -2)]), np.nanmedian(
                    pr[(c > 1) & (c < 1.45)]
                )
                if not (
                    np.isfinite(lo) and np.isfinite(hi) and abs(np.log(hi / lo)) > 0.35
                ):
                    continue
                t = (pr - lo) / (hi - lo)

                def cross(x):
                    j = [n for n in range(1, len(t)) if t[n - 1] < x <= t[n]]
                    if not j:
                        return np.nan
                    n = min(j, key=lambda n: abs(c[n]))
                    return c[n - 1] + (x - t[n - 1]) / (t[n] - t[n - 1]) * 0.05

                if s["kind"] == "white":
                    widths.append(cross(0.9) - cross(0.1))
                pos.append(cross(0.5) * sg)
            if s["kind"] == "white":
                cen = p.median(s["u0"] + 2.5, s["u1"] - 2.5, v0, v1)
                for side in (0, 1):
                    at = lambda x, y: p.median(
                        *(
                            (s["u0"] + x, s["u0"] + y)
                            if side == 0
                            else (s["u1"] - y, s["u1"] - x)
                        ),
                        v0,
                        v1,
                    ) / cen
                    near.append([at(0.5, 0.75), at(1, 1.5)])
    pos = np.array(pos)
    near = np.nanmedian(np.array(near), 0)
    return {
        "edge_width": np.nanmedian(widths),
        "edge_rms": np.nanstd(pos),
        "near_05": near[0],
        "near_10": near[1],
    }


def all_stats(p):
    out = {**texture(p), **profile(p), **edges(p)}
    return {k: float(v) for k, v in out.items()}

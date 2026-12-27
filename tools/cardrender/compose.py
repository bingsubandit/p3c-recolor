"""One photo = transport x light + printed surface + camera. All settings of a photo are a plain dict (scenes.py)."""

import numpy as np
from scipy.ndimage import (
    gaussian_filter,
    gaussian_filter1d,
    map_coordinates,
    uniform_filter1d,
)

import camera
import card
import texture

LAY = card.layout()
W, H, D = LAY["width"], LAY["height"], LAY["depth"]
FINE = 0.05  # mm, grid of the printed surfaces
F_RAW = 2900.0  # focal length in sensor px (about the iPhone's main camera)
N_REFR = 1.459
EL, AZ = card.EL, card.AZ


def bin_directions():
    """Centre direction of every sky bin (card coordinates: x along, y into the card, z up)."""
    el = np.arcsin((np.arange(EL) + 0.5) / EL)
    az = (np.arange(AZ) + 0.5) * 2 * np.pi / AZ
    return np.array(
        [
            [np.cos(e) * np.sin(a), -np.cos(e) * np.cos(a), np.sin(e)]
            for e in el
            for a in az
        ]
    )


def sky(component):
    """Radiance (3, bins) of one light: 'overcast' = floor + height above the horizon; else a lobe about (az, el)."""
    d = bin_directions()
    colour = np.array(component["colour"])[:, None]
    if component["kind"] == "overcast":
        return colour * component["power"] * (0.4 + 0.6 * d[:, 2])
    az, el = np.radians(component["az"]), np.radians(component["el"])
    axis = np.array([np.cos(el) * np.sin(az), -np.cos(el) * np.cos(az), np.sin(el)])
    lobe = np.exp((d @ axis - 1) / (1 - np.cos(np.radians(component["width"]))))
    return colour * component["power"] * lobe / max(lobe.mean(), 1e-9) * 0.25


def fresnel(ci):
    ct = np.sqrt(1 - (1 - ci**2) / N_REFR**2)
    a = (ci - N_REFR * ct) / (ci + N_REFR * ct)
    b = (N_REFR * ci - ct) / (N_REFR * ci + ct)
    return 0.5 * (a * a + b * b)


def reflection(light, pitch, rib, ground, tilt=0.0):
    """First reflection (3,) off the face: normals tilted up to +-rib degrees, seen from `pitch` degrees above."""
    p = np.radians(pitch)
    d = np.array([0, np.cos(p), -np.sin(p)])
    total = np.zeros(3)
    alphas = np.radians(tilt) + np.radians(rib) * (2 * (np.arange(64) + 0.5) / 64 - 1)
    for al in alphas:
        n = np.array([0, -np.cos(al), np.sin(al)])
        ci = -(d @ n)
        if ci <= 0:
            continue
        e = d + 2 * ci * n
        if e[2] >= 0:
            i = min(int(EL * e[2]), EL - 1)
            a = np.arctan2(e[0], -e[1]) % (2 * np.pi)
            # the view is along azimuth 0, between the two bins beside it
            j = int(AZ * a / (2 * np.pi)) % AZ
            total += (
                fresnel(ci)
                * (light[:, i * AZ + j] + light[:, i * AZ + (-j - 1) % AZ])
                / 2
            )
        else:
            total += fresnel(ci) * ground * light.mean(1)
    return total / len(alphas)


# A printed wall is a stack of rounded beads, one per 0.2 mm layer: its normal swings up and down by about this much.
BEAD_TILT = 10.0


def irradiance(light, tilt):
    """Light falling on a facet tilted by `tilt` degrees (positive = upward), summed over the sky and channels."""
    a = np.radians(tilt)
    return float(
        (
            light.sum(0)
            * np.maximum(bin_directions() @ np.array([0, -np.cos(a), np.sin(a)]), 0)
        ).sum()
    )


def bilinear(grid, row, col):
    return np.stack(
        [
            map_coordinates(grid[..., c], [row, col], order=1, mode="nearest")
            for c in range(3)
        ],
        -1,
    )


def boundaries():
    return sorted({e for s in LAY["strips"] for e in (s["u0"], s["u1"])})


def kind_map(u, v, printed):
    """0 cell, 1 white, 2 black at printed positions."""
    kind = np.zeros((len(v), len(u)), "i1")
    nominal = boundaries()
    where = dict(zip(nominal, printed))
    for s in LAY["strips"]:
        kind[:, (u >= where[s["u0"]]) & (u < where[s["u1"]])] = (
            1 if s["kind"] == "white" else 2
        )
    return kind


class Scene:
    def __init__(self, transport, tex, settings):
        self.t, self.tex, self.s = transport, tex, settings
        self.rng = np.random.default_rng(settings["seed"])
        self.lights = [(sky(c), c["gradient"] / 100) for c in settings["lights"]]
        self.u = (np.arange(int(round(W / FINE))) + 0.5) * FINE
        nominal = np.array(boundaries(), float)
        printed = (
            nominal
            + np.r_[0, self.rng.normal(0, settings["offset"], len(nominal) - 2), 0]
        )
        self.printed = np.maximum.accumulate(printed)
        self.nominal = nominal
        self.scale = 1.0

    def along(self, gradient, u):
        return np.exp(gradient * (u - W / 2) / 100)

    def lit(self, name, tu, tv):
        """transport x lights -> linear (nz, nx, 3), Monte Carlo noise smoothed."""
        t = self.t[name]
        u = (np.arange(t.shape[1]) + 0.5) * tu
        out = np.zeros(t.shape[:3], "f4")
        for light, g in self.lights:
            for c in range(3):
                out[..., c] += (t[:, :, c] @ light[c].astype("f4")) * self.along(
                    g, u
                ).astype("f4")
        half = out.shape[0] // 2
        for rows in (slice(0, half), slice(half, None)):
            out[rows] = gaussian_filter1d(out[rows], 0.7, axis=0, mode="nearest")
        return gaussian_filter1d(out, 0.5 * 0.1 / tu, axis=1, mode="nearest")

    def face(self):
        s = self.s
        e = self.lit("face", 0.1, 0.25)
        if s["defect"].get("back"):
            e = e[:, ::-1]
        v = (np.arange(int(round(H / FINE))) + 0.5) * FINE
        ut = np.interp(self.u, self.printed, self.nominal)
        rr, cc = np.meshgrid(v / 0.25 - 0.5, ut / 0.1 - 0.5, indexing="ij")
        f = bilinear(e, rr, cc).astype("f4")
        # the height profile of the layers: the facet's tilt at each height, the phase wandering slowly along the card
        z = H - v
        phase = gaussian_filter1d(
            self.rng.standard_normal(len(self.u)), 80, mode="wrap"
        )
        wave = np.sin(2 * np.pi * z[:, None] / 0.2 + 0.6 * phase[None, :] / phase.std())
        tilts = np.linspace(-BEAD_TILT, BEAD_TILT, 13)
        refl, shade = 0, 0
        for light, g in self.lights:
            along = self.along(g, self.u).astype("f4")
            table = np.array(
                [reflection(light, s["pitch"], s["rib"], s["ground"], t) for t in tilts]
            )
            refl = (
                refl
                + np.stack(
                    [
                        np.interp(wave * BEAD_TILT, tilts, table[:, c]).astype("f4")
                        for c in range(3)
                    ],
                    -1,
                )
                * along[None, :, None]
            )
            shade = (
                shade
                + np.interp(
                    wave * BEAD_TILT, tilts, [irradiance(light, t) for t in tilts]
                ).astype("f4")
                * along[None, :]
            )
        shade = shade / shade.mean(0, keepdims=True) - 1
        f += refl
        kind = kind_map(self.u, v, self.printed)
        ln = np.zeros(kind.shape, "f4")
        for k, name in enumerate(("cell", "white", "black")):
            x = (
                texture.field(self.rng, self.tex["texture"][name], kind.shape, FINE)
                * self.tex["texture_gain"][name]
                * s["texture_scale"]
            )
            # how much of the facet's own light stays in place: much in opaque filament, little in white
            x += self.tex["shade"][name] * s["line_scale"] * shade
            ln[kind == k] = x[kind == k]
        f *= np.exp(ln - ln.var() / 2)[..., None]
        white = np.median(f[int(5 / FINE) : int(15 / FINE)][:, kind[0] == 1][..., 1])
        self.scale = s["level"] / white
        f *= self.scale
        d = s["defect"]
        uu, vv = np.meshgrid(self.u, v)
        if "glare" in d:
            g = d["glare"]
            f += (
                g["k"]
                * s["level"]
                * np.exp(-((uu - g["u"]) ** 2 + (vv - g["v"]) ** 2) / g["r"] ** 2)
            )[..., None].astype("f4")
        if "sheen" in d:  # an even brightening of one black strip section, k of the white level
            g = d["sheen"]
            strip = [t for t in LAY["strips"] if t["kind"] == "black"][g["strip"]]
            where = dict(zip(boundaries(), self.printed))
            inside = lambda x, a, b: np.clip((x - a) / 0.5 + 0.5, 0, 1) * np.clip(
                (b - x) / 0.5 + 0.5, 0, 1
            )
            patch = inside(uu, where[strip["u0"]], where[strip["u1"]]) * inside(
                vv, g["row"] * H / 2, (g["row"] + 1) * H / 2
            )
            f += (g["k"] * s["level"] * patch)[..., None].astype("f4")
        if "shadow" in d:
            g = d["shadow"]
            a = np.radians(g["angle"])
            dist = (uu - g["u"]) * np.cos(a) + (vv - H / 2) * np.sin(a)
            f *= (1 - g["k"] / (1 + np.exp(-np.clip(dist / g["soft"], -30, 30))))[
                ..., None
            ].astype("f4")
        return f

    def top(self):
        e = self.lit("top", 0.2, 0.25) * self.scale
        u = self.u[::2]
        y = (np.arange(int(round(D / FINE))) + 0.5) * FINE
        ut = np.interp(u, self.printed, self.nominal)
        # rows of the transport run from the back to the front edge; here y = 0 is the front edge
        rr, cc = np.meshgrid((D - y) / 0.25 - 0.5, ut / 0.2 - 0.5, indexing="ij")
        f = bilinear(e, rr, cc).astype("f4")
        # the first reflection off the flat top, seen at a grazing angle: the sky behind the card, low down
        p = np.radians(max(self.s["pitch"], 1))
        for light, g in self.lights:
            back = (
                fresnel(np.sin(p))
                * (
                    light[:, int(EL * np.sin(p)) * AZ + AZ // 2 - 1]
                    + light[:, int(EL * np.sin(p)) * AZ + AZ // 2]
                )
                / 2
            )
            f += (back.astype("f4") * self.scale) * self.along(g, u).astype("f4")[
                None, :, None
            ]
        return f

    def truth(self):
        """Light leaving an infinitely wide patch of each patch's material, in the light at its place."""
        mats = self.t["material"]

        def patch(box, u):
            v = np.zeros(3)
            for light, g in self.lights:
                v += (
                    (self.t["wide"][mats[box]] * light).sum(1)
                    + reflection(
                        light, self.s["pitch"], self.s["rib"], self.s["ground"]
                    )
                ) * self.along(g, u)
            return (v * self.scale).tolist()

        n = len(LAY["strips"])
        cells = [
            patch(n + i, (c["u0"] + c["u1"]) / 2) for i, c in enumerate(LAY["cells"])
        ]
        out = {"cells": cells}
        for kind in ("black", "white"):
            box = next(i for i, s in enumerate(LAY["strips"]) if s["kind"] == kind)
            out[kind] = [patch(box, (c["u0"] + c["u1"]) / 2) for c in LAY["cells"]]
        return out

    def pose(self):
        s = self.s
        pitch, yaw, roll = (np.radians(s[k]) for k in ("pitch", "yaw", "roll"))
        dist = F_RAW / (2 * s["ppm"])
        target = np.array([W / 2, 0, H / 2])
        back = np.array(
            [np.sin(yaw) * np.cos(pitch), -np.cos(yaw) * np.cos(pitch), np.sin(pitch)]
        )
        eye = target + dist * back
        fwd = -back
        right = np.cross(fwd, [0, 0, 1])
        right /= np.linalg.norm(right)
        down = np.cross(fwd, right)
        right, down = right * np.cos(roll) + down * np.sin(roll), down * np.cos(
            roll
        ) - right * np.sin(roll)
        centre = np.array(
            [camera.WIDTH / 2 + s["shift"][0], camera.HEIGHT / 2 + s["shift"][1]]
        )
        return eye, np.stack([right, down, fwd]), centre

    def project(self, p):
        eye, rot, centre = self.pose()
        q = rot @ (np.asarray(p, float) - eye)
        return F_RAW * q[:2] / q[2] + centre

    def render(self, ss=2):
        """Linear sRGB image of the sensor grid (HEIGHT, WIDTH, 3), before blur and noise."""
        s = self.s
        face, top = self.face(), self.top()
        level = s["level"]
        eye, rot, centre = self.pose()
        ground = np.array(s["background"]) * level
        img = np.empty((camera.HEIGHT, camera.WIDTH, 3), "f4")
        shade = gaussian_filter(self.rng.standard_normal((31, 41)), 1.5)
        shade = map_coordinates(
            shade / shade.std(),
            np.meshgrid(
                np.linspace(0, 30, camera.HEIGHT),
                np.linspace(0, 40, camera.WIDTH),
                indexing="ij",
            ),
            order=1,
        )
        img[:] = ground.astype("f4")
        mid = int(np.clip(self.project((W / 2, 0, H / 2))[1], 0, camera.HEIGHT))
        img[:mid] = np.array(s["far"], "f4") * level  # the table behind the card
        img *= np.exp(0.05 * shade.astype("f4"))[..., None]
        corners = [
            self.project(p)
            for x in (-2, W + 2)
            for p in ((x, -4, -1.5), (x, D + 4, 0), (x, 0, H), (x, D, H))
        ]
        lo = np.maximum(np.floor(np.min(corners, 0)).astype(int) - 4, 0)
        hi = np.minimum(
            np.ceil(np.max(corners, 0)).astype(int) + 4, [camera.WIDTH, camera.HEIGHT]
        )
        if np.any(hi <= lo):
            return img
        foot = np.array(s["foot"], "f4") * level
        for y0 in range(lo[1], hi[1], 200):
            y1 = min(y0 + 200, hi[1])
            nx = hi[0] - lo[0]
            xs = lo[0] + (np.arange(nx * ss) + 0.5) / ss
            ys = y0 + (np.arange((y1 - y0) * ss) + 0.5) / ss
            px, py = np.meshgrid(xs, ys)
            d = (
                ((px - centre[0]) / F_RAW)[..., None] * rot[0]
                + ((py - centre[1]) / F_RAW)[..., None] * rot[1]
                + rot[2]
            )
            d = d.astype("f4")
            col = np.repeat(np.repeat(img[y0:y1, lo[0] : hi[0]], ss, 0), ss, 1)
            best = np.full(px.shape, np.inf, "f4")

            def plane(axis, value, inside):
                with np.errstate(divide="ignore", invalid="ignore"):
                    t = (value - eye[axis]) / d[..., axis]
                p = [eye[i] + t * d[..., i] for i in range(3)]
                k = (t > 0) & (t < best) & inside(*p)
                best[k] = t[k]
                return k, p[0][k], p[1][k], p[2][k]

            k, _, _, _ = plane(
                2,
                0,
                lambda x, y, z: (x >= -2) & (x <= W + 2) & (y >= -4) & (y <= D + 4),
            )
            col[k] = foot
            # the foot block's front side, 1.5 mm down to the sheet it stands on
            k, _, _, _ = plane(
                1, -4, lambda x, y, z: (x >= -2) & (x <= W + 2) & (z >= -1.5) & (z < 0)
            )
            col[k] = foot
            k, x, y, _ = plane(
                2, H, lambda x, y, z: (x >= 0) & (x < W) & (y >= 0) & (y < D)
            )
            col[k] = bilinear(top, y / FINE - 0.5, x / (2 * FINE) - 0.5)
            k, x, _, z = plane(
                1, 0, lambda x, y, z: (x >= 0) & (x < W) & (z >= 0) & (z < H)
            )
            col[k] = bilinear(face, (H - z) / FINE - 0.5, x / FINE - 0.5)
            img[y0:y1, lo[0] : hi[0]] = col.reshape(y1 - y0, ss, nx, ss, 3).mean((1, 3))
        return img

    def raw(self):
        """12-bit Bayer codes of this photo."""
        s = self.s
        img = self.render()
        inv = np.linalg.inv(camera.TO_SRGB).astype("f4")

        def plane(c):
            x = np.maximum(img @ inv[c], 0)
            x = gaussian_filter(x, s["blur"])
            motion = s["defect"].get("motion", 0)
            if motion:
                x = uniform_filter1d(x, int(motion), axis=1)
            if s["fringe"] and c != 1:
                x = map_coordinates(
                    x,
                    np.indices(x.shape)
                    + np.array([0, (1 - c) * s["fringe"]])[:, None, None],
                    order=1,
                    mode="nearest",
                )
            return x

        planes = {c: plane(c) for c in range(3)}
        noise = tuple(v * s["noise"] for v in camera.NOISE)
        return camera.mosaic(planes.__getitem__, self.rng, noise)


def phone_form(linear):
    """The camera app's picture from the linear one: tone curve, sharpening, 8 bit. UNVALIDATED: no real JPEG exists."""
    x = np.clip(linear, 0, 1)
    x = np.where(
        x <= 0.0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055
    )
    x = x + 0.1 * np.sin(2 * np.pi * x) * -0.5  # a gentle S curve
    x = x + 0.6 * (x - gaussian_filter(x, (1.2, 1.2, 0)))
    return np.clip(np.round(x * 255), 0, 255).astype("u1")

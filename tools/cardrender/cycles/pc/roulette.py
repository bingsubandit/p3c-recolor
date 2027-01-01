"""The fault of Blender 5.3 on graphics cards, simulated (STEPS.md, "The PC package"): the kernel holds the chance
with which roulette lets a path live as a 16-bit float there. Gives, per cent, how much too dark that makes the
check's white scenes at Blender's own roulette. The value of the white slab in channel 1 is the fault the check
expects of a graphics card (expected.json, "slab-white-roulette").

A path of a box of plastic in a glass shell walks as in the render and carries, beside its true weight, the factor by
which roulette changes its expected weight: roulette at bounce b > 1 lets a path live with chance
p = sqrt(throughput) and divides by p as rounded to 16 bits, so each turn multiplies the expectation by p / half(p).
The difference from the true weight, summed over the same paths, has little noise.

python roulette.py [paths]"""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from check_scenes import BLACK, CAP, IOR, WHITE  # noqa: E402

# what the graphics card of the run of Jan 1 gave against the processor, per cent: slab, seam's white, beside the seam
MEASURED = {"slab ch1": -0.41, "white ch1": -0.44, "white-seam ch1": -0.23}


def fresnel(cos, eta):
    """Unpolarised reflectance of a ray in glass of index `eta` against air."""
    sin2 = (1 - cos**2) * eta**2
    out = np.ones_like(cos)
    ok = sin2 < 1
    c, t = cos[ok], np.sqrt(1 - sin2[ok])
    rs, rp = (eta * c - t) / (eta * c + t), (c - eta * t) / (c + eta * t)
    out[ok] = (rs**2 + rp**2) / 2
    return out


def bias(size, split, sigma, albedo, region, paths, seed=1):
    """Per cent by which the expected radiance is off, seen along the normal on x in `region`. A box `size` with
    the first plastic at x < split and the second beyond (split None: one plastic); sky all around, black below. With
    two plastics each is a solid of its own inside the shell, and crossing its faces is one more turn of roulette."""
    rng = np.random.default_rng(seed)
    size = np.array(size)
    sigma, albedo = np.array(sigma), np.array(albedo)
    y = size[1] * np.array((0.4, 0.6))
    x = np.empty((paths, 3))
    x[:, 0] = rng.uniform(*region, paths)
    x[:, 1] = rng.uniform(*y, paths)
    x[:, 2] = size[2]
    d = np.tile((0.0, 0.0, -1.0), (paths, 1))
    m = np.zeros(paths, int) if split is None else (x[:, 0] > split).astype(int)
    b = np.ones(paths, int)
    weight = np.ones(paths)
    through = np.ones(paths)
    factor = np.ones(paths)
    true, off = 0.0, 0.0

    def roulette(which):
        p = np.sqrt(through[which])
        # (a path below 1e-4 has under 1e-8 of its weight left and p would round to nothing: left out)
        turn = (b[which] > 1) & (p < 1) & (p > 1e-4)
        stored = np.where(turn, p.astype("f4").astype("f2").astype("f8"), 1.0)
        factor[which] *= np.where(turn, p / stored, 1.0)
        through[which] /= stored

    while len(b):
        everyone = np.arange(len(b))
        roulette(everyone)
        bounds = np.tile(np.array(((0, 0, 0), size), float), (len(b), 1, 1))
        if split is not None:
            bounds[m == 0, 1, 0] = split
            bounds[m == 1, 0, 0] = split
        face = np.where(d > 0, bounds[:, 1], bounds[:, 0])
        with np.errstate(divide="ignore", invalid="ignore"):
            away = np.where(d != 0, (face - x) / d, np.inf)
        axis = away.argmin(1)
        edge = away[everyone, axis]
        free = -np.log(1 - rng.random(len(b))) / sigma[m]
        hit = free >= edge
        x += np.where(hit, edge, free)[:, None] * d
        # scattered
        s = np.flatnonzero(~hit)
        through[s] *= albedo[m[s]]
        weight[s] *= albedo[m[s]]
        u, turn = rng.uniform(-1, 1, len(s)), rng.uniform(0, 2 * np.pi, len(s))
        ring = np.sqrt(1 - u**2)
        d[s] = np.stack((ring * np.cos(turn), ring * np.sin(turn), u), 1)
        b[s] += 1
        # at a face: of the shell, or between the two plastics
        h = np.flatnonzero(hit)
        x[h, axis[h]] = face[h, axis[h]]
        between = np.zeros(len(b), bool)
        if split is not None:
            roulette(h)
            between[h] = (axis[h] == 0) & (face[h, 0] == split)
            m[between] ^= 1
            roulette(np.flatnonzero(between))
        shell = np.flatnonzero(hit & ~between)
        a = axis[shell]
        back = rng.random(len(shell)) < fresnel(np.abs(d[shell, a]), IOR)
        r = shell[back]
        d[r, axis[r]] *= -1
        b[r] += 1
        if split is not None:
            roulette(r)
        gone = np.zeros(len(b), bool)
        gone[shell[~back]] = True
        seen = gone & (d[:, 2] > 0)
        true += weight[seen].sum()
        off += (factor[seen] - 1) @ weight[seen]
        keep = ~gone & (b <= CAP)
        x, d, m, b, weight, through, factor = (
            v[keep] for v in (x, d, m, b, weight, through, factor)
        )
    first = float(fresnel(np.ones(1), 1 / IOR)[0])
    return 100 * (1 - first) * off / (paths * first + (1 - first) * true)


def scenes():
    """The check's white scenes in every channel: name, and the arguments of bias()."""
    for c in range(3):
        white = (WHITE["sigma"][c], WHITE["albedo"][c])
        black = (BLACK["sigma"][c], BLACK["albedo"][c])
        yield (
            f"slab ch{c}",
            ((60, 60, 6), None, [white[0]], [white[1]], (29, 31)),
        )
        for name, region in (("white", (3, 6)), ("white-seam", (9, 10))):
            pair = ((20, 10, 6), 10, [white[0], black[0]], [white[1], black[1]])
            yield f"{name} ch{c}", (*pair, region)


def main():
    paths = int(sys.argv[1]) if len(sys.argv) > 1 else 200_000
    for name, scene in scenes():
        measured = MEASURED.get(name)
        print(
            f"{name:15}{bias(*scene, paths):8.3f}"
            + (f"   the card {measured:+.2f}" if measured else ""),
            flush=True,
        )


if __name__ == "__main__":
    main()

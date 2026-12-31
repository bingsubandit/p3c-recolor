#!/usr/bin/env python3
"""Adding-doubling solution of the test slabs: the radiance seen along the normal of a flat, infinite, homogeneous
slab (isotropic scattering, smooth Fresnel surfaces) under a uniform sky of radiance 1, over nothing that reflects.

The transfer equation in optical depth, mu dI/dtau = -I + albedo/2 * integral of I, is taken at Gauss points in mu,
split at the critical angle (total internal reflection), with the normal direction added at weight 0. A layer of
optical depth tau / 2^k starts from the midpoint rule and is doubled k times; the two surfaces are then added.
`python exact.py` prints the test slabs at two resolutions (the difference is the convergence error)."""

import numpy as np

IOR = 1.459


def fresnel_inside(mu, n=IOR):
    """Unpolarised reflectance of the surface seen from inside at cosine mu."""
    s2 = n * n * (1 - mu * mu)
    out = np.ones_like(mu)
    ok = s2 < 1
    ct = np.sqrt(1 - s2[ok])
    rs = (n * mu[ok] - ct) / (n * mu[ok] + ct)
    rp = (mu[ok] - n * ct) / (mu[ok] + n * ct)
    out[ok] = 0.5 * (rs**2 + rp**2)
    return out


def radiance(sigma_t, albedo, depth, streams=48, doublings=30, n=IOR):
    critical = np.sqrt(1 - 1 / n**2)
    x, w = np.polynomial.legendre.leggauss(streams)
    x, w = (x + 1) / 2, w / 2
    mu = np.concatenate([critical * x, critical + (1 - critical) * x, [1.0]])
    weight = np.concatenate([critical * w, (1 - critical) * w, [0.0]])
    m, eye = len(mu), np.eye(len(mu))
    h = sigma_t * depth / 2**doublings
    scatter = albedo / 2 * np.tile(weight, (m, 1))
    # midpoint rule across the thin layer: M (out - in) / h = -mean(own) + scatter (mean(own) + mean(other))
    a = (eye - scatter) / mu[:, None]
    b = scatter / mu[:, None]
    system = np.block([[eye + h / 2 * a, -h / 2 * b], [-h / 2 * b, eye + h / 2 * a]])
    given = np.block([[eye - h / 2 * a, h / 2 * b], [h / 2 * b, eye - h / 2 * a]])
    both = np.linalg.solve(system, given)
    t, r = both[:m, :m], both[:m, m:]
    for _ in range(doublings):
        step = t @ np.linalg.inv(eye - r @ r)
        r, t = r + step @ r @ t, step @ t
    f = np.diag(fresnel_inside(mu, n))
    below = np.linalg.solve(
        eye - f @ r, f @ t
    )  # upward light entering at the bottom, per downward at the top
    rb = r + t @ below
    source = n * n * (1 - np.diag(f))
    down = np.linalg.solve(eye - f @ rb, source)
    up = rb @ down
    r0 = ((n - 1) / (n + 1)) ** 2
    return float(r0 + (1 - r0) * up[-1] / n**2)


# the test slabs: (name, extinction 1/mm, albedo, depth mm), as check_scenes.py builds them
def slabs():
    white = ([7.5, 10.0, 16.0], [0.99928, 0.99936, 0.99936])
    six = [(7.5, 0.9993, 1.2), (16, 0.9994, 6), (1.62, 0.99999, 6)]
    six += [(18.7, 0.5624, 1.2), (1.88, 0.46, 1.2), (21.3, 0.271, 1.2)]
    out = {f"white6mm-ch{c}": (white[0][c], white[1][c], 6.0) for c in range(3)}
    out.update({f"slab{i}": v for i, v in enumerate(six)})
    return out


if __name__ == "__main__":
    for name, args in slabs().items():
        coarse, fine = radiance(*args, 48, 28), radiance(*args, 96, 32)
        print(
            f"{name:14s} {fine:.6f}  change from half the streams {abs(fine / coarse - 1):.1e}"
        )

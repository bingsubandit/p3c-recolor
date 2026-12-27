"""The settings of one photo, drawn from a seed. Ranges: README.md, "Ranges"."""

import numpy as np


def base(seed):
    r = np.random.default_rng([7, seed])
    u = r.uniform
    warm = lambda k: [1 + k, 1, 1 - 1.3 * k]
    fall = float(
        r.choice([-1, 1]) * u(3, 45)
    )  # the light's change along the card, %/100 mm: a near lamp or window
    lights = [
        dict(
            kind="overcast",
            power=u(0.1, 0.8),
            colour=warm(u(-0.03, 0.03)),
            gradient=fall + u(-6, 6),
        )
    ]
    for _ in range(int(r.integers(1, 3))):
        lights.append(
            dict(
                kind="lobe",
                az=u(-120, 120),
                el=u(15, 85),
                width=u(20, 70),
                power=u(0.4, 2),
                colour=warm(u(-0.05, 0.05)),
                gradient=fall + u(-10, 10),
            )
        )
    near = [[0.7, 0.78, 0.95], [1.1, 1.3, 1.8], [0.05, 0.06, 0.09], [0.55, 0.5, 0.45]][
        int(r.integers(4))
    ]
    far = [[0.52, 0.39, 0.26], near, [0.02, 0.02, 0.022], [0.75, 0.73, 0.69]][
        int(r.integers(4))
    ]
    return dict(
        seed=seed,
        family="normal",
        lights=lights,
        pitch=u(4, 22),
        yaw=u(-6, 6),
        roll=u(-3, 3),
        ppm=u(13, 15.5),
        shift=[u(-60, 60), u(-200, 200)],
        rib=u(8, 30),
        ground=u(0.05, 0.4),
        offset=0.27,
        texture_scale=float(np.exp(r.normal(0, 0.12))),
        line_scale=float(np.exp(r.normal(0, 0.2))),
        level=u(0.2, 0.5),
        blur=u(0.9, 1.6),
        fringe=u(-0.6, 0.6),
        noise=float(np.exp(r.normal(0, 0.25))),
        background=near,
        far=far,
        foot=[0.05, 0.05, 0.052],
        defect={},
    )


BAD = ("sheen", "glare", "shadow", "overexposed", "blurred", "cut", "back")
FAMILIES = ("normal", "coloured", "mixed", "noisefree") + BAD
SERIES = ("sheen", "blur", "glare", "shadow", "level", "noise", "gradient")


def draw(seed, family="normal"):
    s = base(seed)
    r = np.random.default_rng([11, seed])
    u = r.uniform
    s["family"] = family
    if family == "coloured":  # one strongly coloured light, its colour changing along the card with the white one
        c = [u(0.3, 1.6) for _ in range(3)]
        s["lights"].append(
            dict(
                kind="lobe",
                az=u(-90, 90),
                el=u(20, 60),
                width=u(30, 60),
                power=u(0.5, 1.5),
                colour=c,
                gradient=float(r.choice([-1, 1]) * u(60, 200)),
            )
        )
    elif family == "mixed":  # warm from one end, cool from the other
        a, b = [1.25, 1, 0.65], [0.8, 0.98, 1.3]
        g = u(50, 150)
        s["lights"] = [
            dict(kind="lobe", az=-70, el=35, width=50, power=1, colour=a, gradient=-g),
            dict(kind="lobe", az=70, el=45, width=50, power=1, colour=b, gradient=g),
        ]
    elif family == "noisefree":  # no sensor noise and a print without texture
        s.update(noise=0, texture_scale=0, line_scale=0)
    elif family == "sheen":  # a sheen on one section (one row) of one black strip, mild to strong
        k = float(np.exp(u(np.log(0.02), np.log(0.4))))
        s["defect"] = {
            "sheen": dict(strip=int(r.integers(5)), row=int(r.integers(2)), k=k)
        }
    elif family == "glare":
        s["defect"] = {"glare": dict(u=u(5, 114), v=u(2, 18), r=u(2, 8), k=u(0.3, 2))}
    elif family == "shadow":
        s["defect"] = {
            "shadow": dict(
                u=u(20, 100), angle=u(-30, 30), soft=u(0.1, 1), k=u(0.35, 0.8)
            )
        }
    elif family == "overexposed":
        s["level"] = u(0.95, 1.8)
    elif family == "blurred":
        if u() < 0.5:
            s["blur"] = u(4, 10)
        else:
            s["defect"] = {"motion": u(9, 30)}
    elif family == "cut":
        s["shift"] = [float(r.choice([-1, 1]) * u(350, 900)), s["shift"][1]]
    elif family == "back":
        s["defect"] = {"back": True}
    return s


def series(factor, step, steps=8, seed=1):
    """One photo of a series in which only `factor` gets worse; everything else is that of `seed`."""
    s = base(seed)
    x = step / (steps - 1)
    s["family"] = f"series-{factor}"
    s["step"] = step
    if factor == "blur":
        s["blur"] = 1.0 + 6 * x
    elif factor == "sheen":  # the middle black strip, top row
        s["defect"] = {"sheen": dict(strip=2, row=0, k=0.4 * x)}
    elif factor == "glare":
        s["defect"] = {"glare": dict(u=45, v=10, r=5, k=2.5 * x)}
    elif factor == "shadow":
        s["defect"] = {"shadow": dict(u=60, angle=0, soft=0.3, k=0.85 * x)}
    elif factor == "level":
        s["level"] = 0.25 * 8**x
    elif factor == "noise":
        s["noise"] = 60**x
    elif factor == "gradient":
        s["lights"] = [dict(c, gradient=250 * x) for c in s["lights"]]
    return s

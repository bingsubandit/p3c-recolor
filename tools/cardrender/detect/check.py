"""The check of a listed scene before any render, from geometry alone (draw.listed): what should be readable is wholly in
the picture and wide enough for the finder, what is held over the card hides what its level says and nothing else, and
no lamp stands between the camera and the card. Also which of the card's white strips the camera sees, for the exposure."""

import numpy as np

import nocard
import stage

# the finder searches cards from this share of the picture's width up (cardDetectV2.ts, minCardFraction)
LEAST_SHARE = 0.15
# "end" cover: nothing hidden further from that end than the end strip and one cell; at least this share of the end
# strip hidden. "middle": between these shares of the face hidden, neither end strip. Of the scenes without a readable
# card: the whole end strip (this share of it), and between these shares of the face.
END_REACH, END_PART, MIDDLE_PART, END_WHOLE, HALF = (
    13.0,
    0.3,
    (0.05, 0.4),
    0.9,
    (0.35, 0.75),
)


def face_points(plan):
    u = np.arange(0.5, plan["width"], 1.0)
    z = np.arange(0.5, plan["height"], 1.0)
    uu, zz = np.meshgrid(u, z)
    return np.stack([uu.ravel(), np.zeros(uu.size), zz.ravel()], 1)


def hidden(eye, points, parts):
    """Which of the points the camera at `eye` does not see for the meshes `parts` (quads)."""
    out = np.zeros(len(points), bool)
    ray = points - eye
    for part in parts:
        v, f = np.asarray(part["verts"], float), np.asarray(part["faces"])
        tris = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]])
        for chunk in range(0, len(tris), 500):
            a, b, c = (v[tris[chunk : chunk + 500, k]] for k in range(3))
            e1, e2, s = b - a, c - a, eye - a
            q = np.cross(s, e1)
            p = np.cross(ray[:, None], e2[None])
            det = np.einsum("nmk,mk->nm", p, e1)
            det = np.where(np.abs(det) < 1e-12, np.inf, det)
            i = np.einsum("nmk,mk->nm", p, s) / det
            j = ray @ q.T / det
            t = np.einsum("mk,mk->m", e2, q)[None] / det
            hit = (i >= 0) & (j >= 0) & (i + j <= 1) & (t > 0) & (t < 1)
            out |= hit.any(1)
    return out


def in_picture(cam, points, margin=0):
    """Which points are in front of the camera and in the picture, `margin` px from its edges."""
    depth = (np.asarray(points) - cam["eye"]) @ np.array(cam["rows"])[2]
    xy = stage.project(cam, points)
    size = np.array([cam["width"], cam["height"]])
    return (depth > 0) & (xy > margin).all(1) & (xy < size - margin).all(1)


def lamps_in_view(cam, lamps):
    """The drawn lamps that would stand between the camera and the card: the middle in the picture and nearer than the
    card. (One beyond the card may be in the picture; the render shows no lamp itself.)"""
    card = np.linalg.norm(stage.TARGET - cam["eye"])
    out = []
    for name, q in lamps.items():
        centre = stage.lamp_quad(q)["centre"]
        if (
            in_picture(cam, [centre])[0]
            and np.linalg.norm(np.subtract(centre, cam["eye"])) < card
        ):
            out.append(name)
    return out


def parts_of(draw, cam, plan):
    if not draw.get("cover"):
        return []
    return [nocard.cover(draw["cover"], cam, plan, draw["seed"])]


def problems(draw, level):
    """What is wrong with a listed draw (`level`: its cover level); empty if nothing."""
    plan = stage.card_of(draw)
    cam = stage.camera(draw["view"], plan)
    what = draw.get("what")
    out = [f"{name} in view" for name in lamps_in_view(cam, draw["lamps"])]
    if not what:
        if not in_picture(cam, stage.outline(plan), stage.MARGIN / 2).all():
            out.append("the card is not wholly in the picture")
        top = stage.project(
            cam, [(0, 0, plan["height"]), (plan["width"], 0, plan["height"])]
        )
        if np.linalg.norm(top[1] - top[0]) < LEAST_SHARE * stage.WIDTH:
            out.append("the card is narrower than the finder searches")
    parts = parts_of(draw, cam, plan)
    points = face_points(plan)
    gone = hidden(np.array(cam["eye"]), points, parts)
    u, width = points[:, 0], plan["width"]
    strip = plan["strips"][0]["u1"]
    ends = [u < strip, u > width - strip]
    if what == "card-end-hidden":
        if max(gone[e].mean() for e in ends) < END_WHOLE:
            out.append("no end strip is wholly hidden")
    elif what == "card-half-hidden":
        if not HALF[0] <= gone.mean() <= HALF[1]:
            out.append(f"{gone.mean():.2f} of the face is hidden, not about half")
    elif what:
        pass
    elif level == "end":
        near = [u < END_REACH, u > width - END_REACH]
        side = int(gone[ends[1]].mean() > gone[ends[0]].mean())
        if gone[ends[side]].mean() < END_PART or (gone & ~near[side]).any():
            out.append("the cover does not hide just one end")
    elif level == "middle":
        middle = MIDDLE_PART[0] <= gone.mean() <= MIDDLE_PART[1]
        if not middle or (gone & (ends[0] | ends[1])).any():
            out.append("the cover does not hide just the middle")
    elif gone.any():
        out.append("something hides the card")
    return out


def white_strips(draw, cam, plan):
    """The white strips the camera sees at least half of: their outlines' middles, in the app's pixel convention."""
    height = plan["height"]
    out = []
    parts = parts_of(draw, cam, plan)
    for s in plan["strips"]:
        if s["kind"] != "white":
            continue
        u0, u1 = s["u0"], s["u1"]
        if draw.get("turned"):
            u0, u1 = plan["width"] - u1, plan["width"] - u0
        uu, zz = np.meshgrid(
            np.linspace(u0 + 1, u1 - 1, 5), np.linspace(2, height - 2, 9)
        )
        points = np.stack([uu.ravel(), np.zeros(uu.size), zz.ravel()], 1)
        seen = ~hidden(np.array(cam["eye"]), points, parts) & in_picture(cam, points)
        if seen.mean() >= 0.5:
            good = points[seen]
            out.append((stage.project(cam, good) - 0.5).tolist())
    return out

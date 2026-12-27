"""Printed geometry from the slicer's own settings, as triangle meshes (mm, z up).

A line's cross-section is the slicer's flow model, a rectangle with half-round ends: stacked layers leave a groove
of radius height/2 at every layer boundary; two outer loops side by side leave a groove of radius width/2 at their
join, and a loop's corner is rounded with that radius. That the print keeps this shape is an assumption."""

import numpy as np

WIDTH, SPACING = 0.42, 0.42 - 0.2 * (
    1 - np.pi / 4
)  # outer wall and top lines, from the sliced file


def groove(dist, r):
    """Depth of the gap beside a half-round end of radius r, at `dist` from the join."""
    d = np.clip(dist, 0, r)
    return r - np.sqrt(np.maximum(r * r - (r - d) ** 2, 0))


def stack(z, heights):
    """Layer grooves at height z (any shape) for one layer made of `heights` (bottom up), repeating."""
    total = sum(heights)
    p = np.mod(z, total)
    out = np.zeros(np.shape(z))
    lo = 0.0
    for h in heights:
        k = (p >= lo) & (p <= lo + h)
        out = np.where(k, groove(np.minimum(p - lo, lo + h - p), h / 2), out)
        lo += h
    return out


def knots(lo, hi, fine, coarse, windows):
    """Grid lines from lo to hi: `fine` spacing inside the windows, `coarse` elsewhere."""
    out = [np.arange(lo, hi, coarse), [hi]]
    for a, b in windows:
        a, b = max(a, lo), min(b, hi)
        if b > a:
            out.append(np.arange(a, b, fine))
    v = np.unique(np.round(np.concatenate(out), 5))
    return v[(v >= lo) & (v <= hi)]


def top_grooves(x, y, box, angle, r):
    """Top face: one outer wall ring, inside it parallel lines at `angle` degrees. 0 on the outline itself."""
    x0, x1, y0, y1 = box
    edge = np.minimum(np.minimum(x - x0, x1 - x), np.minimum(y - y0, y1 - y))
    a = np.radians(angle)
    s = np.mod(-x * np.sin(a) + y * np.cos(a), SPACING)
    lines = groove(np.minimum(s, SPACING - s), r)
    ring = groove(np.abs(edge - SPACING), r)
    return np.where(
        edge > SPACING, np.maximum(lines, ring), np.where(edge > SPACING - r, ring, 0)
    )


def grid_faces(n0, n1, start, flip):
    i = np.arange(n0 * n1).reshape(n0, n1) + start
    a, b, c, d = i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]
    f = np.concatenate(
        [np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)]
    )
    return f[:, ::-1] if flip else f


def ridged_box(box, kx, ky, kz, front, side, top):
    """A printed block [x0, x1] x [y0, y1] x [z0, z1] with its relief.

    front(x, z) / side(y, z) give the depth of the relief on the faces y = y0, y1 and x = x0, x1, top(x, y) on the
    face z = z1. Every vertex is a function of its place on the block only, so the faces share their edges exactly.
    Returns {name: (vertices, triangles)} with outward normals."""
    x0, x1, y0, y1, z0, z1 = box

    def vertex(x, y, z, on_top):
        near0 = np.clip(1 - (x - x0) / 0.5, 0, 1)
        near1 = np.clip(1 - (x1 - x) / 0.5, 0, 1)
        d = side(y, z)
        X = x + d * near0 - d * near1
        f = front(x, z)
        Y = y0 + f + (y - y0) / (y1 - y0) * (y1 - y0 - 2 * f)
        Z = z - (top(x, Y) if on_top else 0)
        return np.stack([X, Y, Z], -1)

    faces = {}
    for name, a, b, make, flip in (
        ("front", kz, kx, lambda p, q: (q, np.full_like(q, y0), p, False), False),
        ("back", kz, kx, lambda p, q: (q, np.full_like(q, y1), p, False), True),
        ("left", kz, ky, lambda p, q: (np.full_like(q, x0), q, p, False), True),
        ("right", kz, ky, lambda p, q: (np.full_like(q, x1), q, p, False), False),
        ("top", ky, kx, lambda p, q: (q, p, np.full_like(q, z1), True), False),
        ("bottom", ky, kx, lambda p, q: (q, p, np.full_like(q, z0), False), True),
    ):
        p, q = np.meshgrid(a, b, indexing="ij")
        v = vertex(*make(p, q)).reshape(-1, 3)
        faces[name] = (v, grid_faces(len(a), len(b), 0, flip))
    return faces


def join(parts):
    v, f, n = [], [], 0
    for verts, tris in parts:
        v.append(verts)
        f.append(tris + n)
        n += len(verts)
    return np.concatenate(v), np.concatenate(f)


def write_ply(path, verts, tris):
    with open(path, "wb") as out:
        out.write(
            (
                f"ply\nformat binary_little_endian 1.0\nelement vertex {len(verts)}\n"
                "property float x\nproperty float y\nproperty float z\n"
                f"element face {len(tris)}\nproperty list uchar int vertex_indices\nend_header\n"
            ).encode()
        )
        out.write(np.asarray(verts, "<f4").tobytes())
        rec = np.zeros(len(tris), dtype=[("n", "u1"), ("i", "<i4", 3)])
        rec["n"], rec["i"] = 3, tris
        out.write(rec.tobytes())

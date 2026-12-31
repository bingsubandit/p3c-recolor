"""The printed blocks of a scene file: their meshes with the surface relief, as files, and which plastic is where."""

import os

import numpy as np

import geometry as g

N_REFR = 1.459
# the medium's grid: x along the face, z in height; the finer z only where a cell has a plastic per sub-layer
GRID_X, GRID_Z, GRID_Z_SUBLAYERS = 0.05, 0.05, 0.01


def sublayer_rows(cells, z0, z1):
    """Heights of the mesh rows that a cell of several sub-layers needs within [z0, z1]: every sub-layer boundary
    and the middle of every bead."""
    rows = []
    for _, _, c, e, _, heights in cells:
        lo, hi, total = max(c, z0), min(e, z1), sum(heights)
        if len(heights) < 2 or hi <= lo:
            continue
        edges = np.r_[0, np.cumsum(heights)]
        phases = np.r_[edges[:-1], (edges[:-1] + edges[1:]) / 2]
        layers = np.arange(np.floor(lo / total), np.ceil(hi / total) + 1)
        v = (layers[:, None] * total + phases).ravel()
        rows.append(v[(v >= lo - 1e-9) & (v <= hi + 1e-9)])
    return np.round(np.concatenate(rows), 5) if rows else np.zeros(0)


def material_grid(cells, box):
    """Which material is where, on a grid along x and z (constant through the depth), rows bottom up. A cell is
    [x0, x1, z0, z1, material, sublayer heights bottom up]; its material is one index, or one per sub-layer, each
    then filling its own height of every layer (layers counted from z = 0, as the relief)."""
    x0, x1, _, _, z0, z1 = box
    dz = GRID_Z_SUBLAYERS if any(np.ndim(c[4]) for c in cells) else GRID_Z
    nx = max(int(round((x1 - x0) / GRID_X)), 1)
    nz = max(int(round((z1 - z0) / dz)), 1)
    xs = x0 + (np.arange(nx) + 0.5) * (x1 - x0) / nx
    zs = z0 + (np.arange(nz) + 0.5) * (z1 - z0) / nz
    mat = np.full((nz, nx), np.ravel(cells[-1][4])[0])
    for a, b, c, e, m, heights in cells:
        rows, cols = (zs >= c) & (zs < e), (xs >= a) & (xs < b)
        if not np.ndim(m):
            mat[np.ix_(rows, cols)] = m
            continue
        phase = np.mod(zs, sum(heights))
        edges = np.r_[0, np.cumsum(heights)]
        for one, lo, hi in zip(m, edges[:-1], edges[1:], strict=True):
            mat[np.ix_(rows & (phase >= lo) & (phase < hi), cols)] = one
    return mat


def build(spec, tmp):
    """Meshes and media volumes of the scene file, as files; returns the list of shapes and volumes."""
    parts = []
    for i, blk in enumerate(spec["blocks"]):
        box = blk["box"]
        x0, x1, y0, y1, z0, z1 = box
        cells = blk.get("cells") or [[x0, x1, z0, z1, blk.get("material", 0), [0.2]]]
        window = blk.get("window", [[x0, x1], [y0, y1], [z0, z1]])
        fine = blk.get("fine", 0.5)
        seams = (
            sorted({e for c in cells for e in c[:2]} | {x0, x1})
            if blk.get("relief", True)
            else []
        )
        kx = g.knots(
            x0,
            x1,
            min(fine * 3, 0.5),
            0.5,
            [window[0]] if blk.get("relief", True) else [],
        )
        kx = np.unique(
            np.r_[
                kx, seams, [e + d for e in seams for d in np.linspace(-0.21, 0.21, 17)]
            ]
        )
        kx = kx[(kx >= x0) & (kx <= x1)]
        ky = g.knots(
            y0, y1, fine * 3, 0.5, [window[1]] if blk.get("relief", True) else []
        )
        kz = g.knots(z0, z1, fine, 0.5, [window[2]] if blk.get("relief", True) else [])
        if blk.get("relief", True):
            kz = np.unique(np.r_[kz, sublayer_rows(cells, *window[2])])
            kz = kz[(kz >= z0) & (kz <= z1)]

        def front(x, z, cells=cells, seams=seams, on=blk.get("relief", True)):
            x, z = np.broadcast_arrays(x, z)
            d = np.zeros(x.shape)
            if not on:
                return d
            for a, b, c, e, _, heights in cells:
                k = (x >= a) & (x <= b) & (z >= c) & (z <= e)
                d = np.where(k, g.stack(z, heights), d)
            for s in seams:
                d = np.maximum(d, g.groove(np.abs(x - s), g.WIDTH / 2))
            return d

        def side(y, z, cells=cells, on=blk.get("relief", True)):
            return g.stack(z, cells[-1][5]) if on else np.zeros(np.shape(z))

        def top(
            x,
            y,
            box=(x0, x1, y0, y1),
            angle=blk.get("top_angle", 45),
            on=blk.get("relief", True),
        ):
            return g.top_grooves(x, y, box, angle, 0.1) if on else np.zeros(np.shape(x))

        faces = g.ridged_box(box, kx, ky, kz, front, side, top)
        dark = set(blk.get("absorbing", ["bottom"]))
        shell = g.join([v for k, v in faces.items() if k not in dark])
        g.write_ply(os.path.join(tmp, f"shell{i}.ply"), *shell)
        g.write_ply(
            os.path.join(tmp, f"dark{i}.ply"), *g.join([faces[k] for k in sorted(dark)])
        )
        if blk.get("cavity"):
            a, b, c, d, e, f = blk["cavity"]
            inner = g.ridged_box(
                blk["cavity"],
                np.array([a, b]),
                np.array([c, d]),
                np.array([e, f]),
                lambda x, z: np.zeros(np.broadcast(x, z).shape),
                lambda y, z: np.zeros(np.shape(z)),
                lambda x, y: np.zeros(np.shape(x)),
            )
            v, t = g.join(list(inner.values()))
            g.write_ply(os.path.join(tmp, f"cavity{i}.ply"), v, t[:, ::-1])
        parts.append(dict(index=i, block=blk, grid=material_grid(cells, box)))
    return parts

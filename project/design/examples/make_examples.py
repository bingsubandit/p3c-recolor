#!/usr/bin/env python3
"""Writes the self-made example models in app/public/examples and their preview pictures (same bytes every run).

    pip install -r project/design/lighthouse/requirements.txt
    python3 project/design/examples/make_examples.py

lighthouse.3mf itself comes from ../lighthouse/make_lighthouse.py; only its preview is drawn here. Every mesh is
closed and nothing overhangs; units are mm, z is up, the front faces -y.
"""

import json
import math
import struct
import sys
import zipfile
import zlib
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lighthouse"))
import make_lighthouse as lighthouse  # noqa: E402

OUT = Path(__file__).resolve().parents[3] / "app/public/examples"


class Part:
    """One closed mesh. `colours` is one hex colour per triangle; `painted=False` makes it a solid part."""

    def __init__(self, painted: bool = True):
        self.painted = painted
        self.verts: list = []
        self.tris: list = []
        self.colours: list = []
        self._ids: dict = {}

    def vertex(self, p) -> int:
        key = tuple(round(float(c), 4) + 0.0 for c in p)
        if key not in self._ids:
            self._ids[key] = len(self.verts)
            self.verts.append(key)
        return self._ids[key]

    def face(self, points, colour: str) -> None:
        """A convex face, counter-clockwise seen from outside."""
        ids = [self.vertex(p) for p in points]
        for k in range(1, len(ids) - 1):
            self.tris.append((ids[0], ids[k], ids[k + 1]))
            self.colours.append(colour)


def blocks(xs, ys, zs, inside, colour, painted: bool = True) -> Part:
    """The surface of the grid cells for which `inside(centre)` holds; `colour(face centre, outward normal)`."""
    part = Part(painted)
    lines = [list(xs), list(ys), list(zs)]
    size = [len(v) - 1 for v in lines]
    mid = lambda a, i: (lines[a][i] + lines[a][i + 1]) / 2
    full = {
        (i, j, k)
        for i in range(size[0])
        for j in range(size[1])
        for k in range(size[2])
        if inside((mid(0, i), mid(1, j), mid(2, k)))
    }
    for cell in sorted(full):
        for axis in range(3):
            u, v = (axis + 1) % 3, (axis + 2) % 3
            for side in (0, 1):
                beside = list(cell)
                beside[axis] += 1 if side else -1
                if tuple(beside) in full:
                    continue
                quad = []
                for du, dv in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    p = [0.0, 0.0, 0.0]
                    p[axis] = lines[axis][cell[axis] + side]
                    p[u] = lines[u][cell[u] + du]
                    p[v] = lines[v][cell[v] + dv]
                    quad.append(p)
                normal = [0, 0, 0]
                normal[axis] = 1 if side else -1
                centre = [sum(c) / 4 for c in zip(*quad)]
                part.face(quad if side else quad[::-1], colour(centre, normal))
    return part


# ---- slopes: the same colour stripes over faces every 15 degrees, and over a curved ramp ---------------------------

STRIPES = ["#C8352B", "#8C8A87", "#D9A07C", "#7A4A2B"]  # red, grey, skin, brown
STRIPE = 10.0
FACET = 9.0
WALL = 10.0
# tilt of each face's normal from straight up, between the wall (90) and the flat top (0)
TILTS = [75, 60, 45, 30, 15]


def extrude(part: Part, profile, x0: float) -> None:
    """A convex (y, z) profile, counter-clockwise seen from +x, striped along x from `x0`."""
    xs = [x0 + STRIPE * i for i in range(len(STRIPES) + 1)]
    n = len(profile)
    for (xa, xb), colour in zip(zip(xs, xs[1:]), STRIPES):
        for i in range(n):
            (ya, za), (yb, zb) = profile[i], profile[(i + 1) % n]
            part.face([(xa, ya, za), (xa, yb, zb), (xb, yb, zb), (xb, ya, za)], colour)
    # end caps: fans from the bottom back corner, which sees every edge of the profile
    back = max(range(n), key=lambda i: (profile[i][0], -profile[i][1]))
    loop = profile[back:] + profile[:back]
    part.face([(xs[-1], y, z) for y, z in loop], STRIPES[-1])
    part.face([(xs[0], y, z) for y, z in reversed(loop)], STRIPES[0])


def slopes() -> list[Part]:
    y, z = 0.0, WALL
    faceted = [(0.0, 0.0), (0.0, WALL)]
    for tilt in TILTS:
        y += FACET * math.cos(math.radians(tilt))
        z += FACET * math.sin(math.radians(tilt))
        faceted.append((y, z))
    top, depth = z, y + FACET
    radius = top - WALL
    curved = [(0.0, 0.0)] + [
        (
            radius * (1 - math.cos(math.radians(d))),
            WALL + radius * math.sin(math.radians(d)),
        )
        for d in range(0, 91, 3)
    ]
    part = Part()
    for profile, x0 in ((faceted, 0.0), (curved, STRIPE * len(STRIPES) + 4.0)):
        # counter-clockwise from +x: along the base to the back, up, then forward and down the slope
        loop = [(0.0, 0.0), (depth, 0.0), (depth, top)] + profile[::-1][:-1]
        extrude(part, loop, x0)
    return [part]


# ---- colours: the same chart on the top and on the front wall ------------------------------------------------------

CHART = [
    ["#D9261C", "#FFD000", "#2E9E44", "#1F5FC4"],  # hues
    ["#F4A7A1", "#FFEB99", "#A6DDAF", "#9DC0F0"],  # light tints
    ["#6E1511", "#8A6D00", "#15502A", "#0F2F66"],  # dark shades
    ["#F5F4EF", "#B8B7B4", "#6A6967", "#1A1A1A"],  # greys
]
PATCH, BORDER = 9.0, 1.5


def colour_chart() -> list[Part]:
    lines = [0.0]
    for _ in range(4):
        lines += [lines[-1] + BORDER, lines[-1] + BORDER + PATCH]
    lines.append(lines[-1] + BORDER)
    side = lines[-1]

    def cell(a):
        k = int(a // (PATCH + BORDER))
        return k if k < 4 and a - k * (PATCH + BORDER) > BORDER else None

    def colour(c, n):
        if n[2] > 0:
            i, j = cell(c[0]), cell(side - c[1])
        elif n[1] < 0:
            i, j = cell(c[0]), cell(side - c[2])
        else:
            i = j = None
        return CHART[3][0] if i is None or j is None else CHART[j][i]

    return [blocks(lines, lines, lines, lambda c: True, colour)]


# ---- details: stripes and squares of decreasing width, on the wall and on the top ----------------------------------

WIDTHS = [3.0, 2.0, 1.2, 0.8, 0.4]
WHITE, NAVY, RED = "#F5F4EF", "#16336E", "#C8352B"


def details() -> list[Part]:
    stripes, squares, x = [], [], 3.0
    for w in WIDTHS:
        squares.append((x, w))
        for _ in range(3):
            stripes.append((x, x + w))
            x += 2 * w
        x += 2.0
    width, depth, height = round(x + 1.0, 4), 30.0, 30.0
    xs = {0.0, width}
    for a, b in stripes:
        xs |= {round(a, 4), round(b, 4)}
    for a, w in squares:
        xs |= {round(a, 4), round(a + w, 4)}
    marks = [(5.0, w) for _, w in squares]
    ys = {0.0, depth, 12.0} | {round(12.0 - 4.0 - w, 4) for _, w in squares} | {8.0}
    zs = {0.0, height, 14.0} | {round(5.0 + w, 4) for _, w in marks} | {5.0}

    def colour(c, n):
        top, front = n[2] > 0, n[1] < 0
        if not (top or front):
            return WHITE
        # along: z up the wall, y back over the top
        along = c[1] if top else c[2]
        if along > (12.0 if top else 14.0):
            return NAVY if any(a < c[0] < b for a, b in stripes) else WHITE
        low = 8.0 if top else 5.0
        for a, w in squares:
            inside = low - w < along < low if top else low < along < low + w
            if a < c[0] < a + w and inside:
                return RED
        return WHITE

    return [blocks(sorted(xs), sorted(ys), sorted(zs), lambda c: True, colour)]


# ---- window: a plain frame and a pane, each its own solid part ----------------------------------------------

FRAME, PANE = "#7A2E22", "#4F8FD0"


def window() -> list[Part]:
    xs = [0.0, 4.0, 10.0, 50.0, 56.0, 60.0]
    ys = [0.0, 5.0, 8.0, 11.0, 16.0]
    zs = [0.0, 4.0, 10.0, 42.0, 48.0]
    # the pane is 1.2 mm in the middle of the 6 mm wall
    glass = [7.4, 8.6]

    def opening(c):
        return 10 < c[0] < 50 and 10 < c[2] < 42

    def frame(c):
        sill = c[2] < 4
        wall = 4 < c[0] < 56 and 5 < c[1] < 11
        return sill or (wall and not opening(c))

    return [
        blocks(xs, ys, zs, frame, lambda c, n: FRAME, painted=False),
        blocks(
            [10.0, 50.0],
            glass,
            [10.0, 42.0],
            lambda c: True,
            lambda c, n: PANE,
            painted=False,
        ),
    ]


# ---- textured: a beach ball with a flat base, as GLB with its texture inside ---------------------------------------


def png(rgba: np.ndarray) -> bytes:
    h, w, n = rgba.shape
    raw = b"".join(b"\0" + rgba[y].tobytes() for y in range(h))

    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data))
        )

    head = struct.pack(">IIBBBBB", w, h, 8, 6 if n == 4 else 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", head)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def ball_texture() -> np.ndarray:
    gores = ["#D9261C", "#F5F4EF", "#FFC21A", "#F5F4EF", "#1F6FD1", "#F5F4EF"]
    w, h = 384, 192
    img = np.zeros((h, w, 3), np.uint8)
    for x in range(w):
        c = np.array([int(gores[x * 6 // w][i : i + 2], 16) for i in (1, 3, 5)])
        for y in range(h):
            # the gores deepen towards the bottom, so the texture has a soft gradient
            img[y, x] = np.round(c * (1.0 - 0.3 * max(0.0, y / h - 0.45)))
    img[: h // 12] = (31, 111, 209)
    return img


def ball():
    """(positions, uvs, triangles): a sphere cut flat below, z up."""
    seg, rings = 48, 24
    bottom = -math.radians(55)
    pos, uv, tris = [], [], []
    lats = [bottom + (math.pi / 2 - bottom) * k / rings for k in range(rings + 1)]
    for lat in lats:
        for i in range(seg + 1):
            a = 2 * math.pi * (i % seg) / seg
            pos.append(
                (
                    math.cos(lat) * math.cos(a),
                    math.cos(lat) * math.sin(a),
                    math.sin(lat),
                )
                if lat < math.pi / 2 - 1e-9
                else (0.0, 0.0, 1.0)
            )
            uv.append((i / seg, 0.5 - lat / math.pi))
    for k in range(rings):
        for i in range(seg):
            a, b = k * (seg + 1) + i, k * (seg + 1) + i + 1
            c, d = b + seg + 1, a + seg + 1
            tris.append((a, b, c))
            if k < rings - 1:
                tris.append((a, c, d))
    centre = len(pos)
    pos.append((0.0, 0.0, math.sin(bottom)))
    uv.append((0.5, 0.99))
    for i in range(seg):
        tris.append((centre, i + 1, i))
    return np.array(pos), np.array(uv), np.array(tris)


def write_glb(out: Path) -> None:
    pos, uv, tris = ball()
    # glTF is y up with the front towards +z
    up = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], axis=1).astype("<f4")
    chunks = [
        up.tobytes(),
        uv.astype("<f4").tobytes(),
        tris.astype("<u2").tobytes(),
        png(ball_texture()),
    ]
    views, blob = [], b""
    for data in chunks:
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)})
        blob += data + b"\0" * (-len(data) % 4)
    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [
            {
                "primitives": [
                    {
                        "attributes": {"POSITION": 0, "TEXCOORD_0": 1},
                        "indices": 2,
                        "material": 0,
                    }
                ]
            }
        ],
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}],
        "textures": [{"source": 0}],
        "images": [{"bufferView": 3, "mimeType": "image/png"}],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": len(up),
                "type": "VEC3",
                "min": [float(v) for v in up.min(axis=0)],
                "max": [float(v) for v in up.max(axis=0)],
            },
            {"bufferView": 1, "componentType": 5126, "count": len(uv), "type": "VEC2"},
            {
                "bufferView": 2,
                "componentType": 5123,
                "count": tris.size,
                "type": "SCALAR",
            },
        ],
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
    }
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    out.write_bytes(
        struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob))
        + struct.pack("<I4s", len(text), b"JSON")
        + text
        + struct.pack("<I4s", len(blob), b"BIN\0")
        + blob
    )


# ---- 3MF ------------------------------------------------------------------------------------------------------------


def write_3mf(out: Path, name: str, parts: list[Part]) -> None:
    colours = list(dict.fromkeys(c for p in parts for c in p.colours))
    num, head = lighthouse.num, lighthouse.HEAD
    objects, config = [], []
    for k, part in enumerate(parts, 1):
        v = "\n".join(
            f'<vertex x="{num(x)}" y="{num(y)}" z="{num(z)}"/>'
            for x, y, z in part.verts
        )
        t = "\n".join(
            f'<triangle v1="{a}" v2="{b}" v3="{c}"'
            + (
                f' paint_color="{lighthouse.paint(colours.index(col) + 1)}"'
                if part.painted
                else ""
            )
            + "/>"
            for (a, b, c), col in zip(part.tris, part.colours)
        )
        objects.append(
            f'<object id="{k}" type="model">\n<mesh>\n<vertices>\n{v}\n</vertices>\n<triangles>\n{t}\n</triangles>\n</mesh>\n</object>'
        )
        config.append(
            f'    <part id="{k}" subtype="normal_part">\n      <metadata key="name" value="{name} {k}"/>\n'
            f'      <metadata key="extruder" value="{colours.index(part.colours[0]) + 1}"/>\n    </part>'
        )
    top = 1
    if len(parts) > 1:
        top = len(parts) + 1
        comps = "".join(f'<component objectid="{k}"/>\n' for k in range(1, top))
        objects.append(
            f'<object id="{top}" type="model">\n<components>\n{comps}</components>\n</object>'
        )
    pts = np.array([v for p in parts for v in p.verts])
    mid = (pts.min(axis=0) + pts.max(axis=0)) / 2
    move = f"{num(128 - mid[0])} {num(128 - mid[1])} {num(-pts[:, 2].min())}"
    body = "\n".join(objects)
    model = (
        f'{head}<model unit="millimeter" xml:lang="en-US" {lighthouse.NS}>\n<metadata name="Application">BambuStudio-02.00.00.00</metadata>\n'
        f'<resources>\n{body}\n</resources>\n<build>\n<item objectid="{top}" transform="1 0 0 0 1 0 0 0 1 {move}" printable="1"/>\n</build>\n</model>\n'
    )
    settings = (
        f'{head}<config>\n  <object id="{top}">\n    <metadata key="name" value="{name}"/>\n'
        f'    <metadata key="extruder" value="1"/>\n'
        + ("\n".join(config) + "\n" if len(parts) > 1 else "")
        + "  </object>\n</config>\n"
    )
    files = {
        "[Content_Types].xml": f'{head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        ' <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        ' <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n</Types>\n',
        "_rels/.rels": f'{head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        ' <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>\n',
        "3D/3dmodel.model": model,
        "Metadata/project_settings.config": json.dumps({"filament_colour": colours}),
        "Metadata/model_settings.config": settings,
    }
    with zipfile.ZipFile(out, "w") as z:
        for entry, text in files.items():
            info = zipfile.ZipInfo(entry, (2024, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            info.create_system = 3
            z.writestr(info, text.encode(), compresslevel=9)


# ---- previews: a small software render with flat shading ------------------------------------------------------------

THUMB_W, THUMB_H, SUPER = 240, 180, 3


def render(verts, tris, colour_of, turn: float, pitch: float) -> np.ndarray:
    """RGBA picture seen from the front, turned by `turn` degrees and from `pitch` degrees above.
    `colour_of(triangle, barycentric weights (n, 3))` gives the sRGB colours."""
    a, p = math.radians(turn), math.radians(pitch)
    right = np.array([math.cos(a), math.sin(a), 0.0])
    ahead = np.array(
        [-math.sin(a) * math.cos(p), math.cos(a) * math.cos(p), -math.sin(p)]
    )
    upward = np.cross(right, ahead)
    v = np.asarray(verts, float)
    xy = np.stack([v @ right, v @ upward], axis=1)
    depth = v @ ahead
    lo, hi = xy.min(axis=0), xy.max(axis=0)
    w, h = THUMB_W * SUPER, THUMB_H * SUPER
    scale = 0.94 * min(w / (hi - lo)[0], h / (hi - lo)[1])
    sx = w / 2 + (xy[:, 0] - (lo + hi)[0] / 2) * scale
    sy = h / 2 - (xy[:, 1] - (lo + hi)[1] / 2) * scale
    light = np.array([-0.35, -0.5, 0.8])
    light /= np.linalg.norm(light)
    img = np.zeros((h, w, 4))
    zbuf = np.full((h, w), np.inf)
    for t, (i, j, k) in enumerate(tris):
        n = np.cross(v[j] - v[i], v[k] - v[i])
        if n @ ahead >= 0:
            continue
        shade = 0.55 + 0.5 * max(0.0, float(n @ light) / float(np.linalg.norm(n)))
        x0, x1 = max(int(min(sx[[i, j, k]])), 0), min(int(max(sx[[i, j, k]])) + 2, w)
        y0, y1 = max(int(min(sy[[i, j, k]])), 0), min(int(max(sy[[i, j, k]])) + 2, h)
        area = (sx[j] - sx[i]) * (sy[k] - sy[i]) - (sx[k] - sx[i]) * (sy[j] - sy[i])
        if x0 >= x1 or y0 >= y1 or abs(area) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        w1 = ((gx - sx[i]) * (sy[k] - sy[i]) - (sx[k] - sx[i]) * (gy - sy[i])) / area
        w2 = ((sx[j] - sx[i]) * (gy - sy[i]) - (gx - sx[i]) * (sy[j] - sy[i])) / area
        w0 = 1 - w1 - w2
        z = w0 * depth[i] + w1 * depth[j] + w2 * depth[k]
        hit = (w0 >= -1e-9) & (w1 >= -1e-9) & (w2 >= -1e-9)
        hit &= z < zbuf[y0:y1, x0:x1]
        if not hit.any():
            continue
        zbuf[y0:y1, x0:x1][hit] = z[hit]
        rgb = colour_of(t, np.stack([w0[hit], w1[hit], w2[hit]], axis=1))
        img[y0:y1, x0:x1][hit] = np.concatenate(
            [np.clip(rgb * min(shade, 1.0), 0, 255), np.full((hit.sum(), 1), 255.0)],
            axis=1,
        )
    cells = img.reshape(THUMB_H, SUPER, THUMB_W, SUPER, 4)
    alpha = cells[..., 3].mean(axis=(1, 3))
    rgb = (cells[..., :3] * cells[..., 3:] / 255).mean(axis=(1, 3))
    rgb = rgb / np.maximum(alpha / 255, 1e-9)[..., None]
    out = np.dstack([rgb, alpha])
    # few levels, so the pictures stay a few kilobytes
    return (np.round(np.clip(out, 0, 255) / 5) * 5).astype(np.uint8)


def rgb_of(hexes):
    table = [np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], float) for h in hexes]
    return lambda t, bary: np.broadcast_to(table[t], (len(bary), 3))


def preview(name: str, parts: list[Part], turn: float, pitch: float) -> None:
    verts, tris, hexes = [], [], []
    for p in parts:
        tris += [[i + len(verts) for i in t] for t in p.tris]
        verts += p.verts
        hexes += p.colours
    (OUT / "thumbs" / f"{name}.png").write_bytes(
        png(render(verts, tris, rgb_of(hexes), turn, pitch))
    )


def preview_ball() -> None:
    pos, uv, tris = ball()
    tex = ball_texture()
    h, w, _ = tex.shape

    def colour(t, bary):
        at = bary @ uv[tris[t]]
        x = np.clip((at[:, 0] * w).astype(int), 0, w - 1)
        y = np.clip((at[:, 1] * h).astype(int), 0, h - 1)
        return tex[y, x].astype(float)

    (OUT / "thumbs/beach-ball.png").write_bytes(png(render(pos, tris, colour, 20, 25)))


def main() -> None:
    (OUT / "thumbs").mkdir(parents=True, exist_ok=True)
    verts, tris, names = lighthouse.build()
    (OUT / "thumbs/lighthouse.png").write_bytes(
        png(
            render(
                verts,
                tris,
                rgb_of([lighthouse.COLOURS[n] for n in names]),
                -15,
                18,
            )
        )
    )
    for name, parts, turn, pitch in (
        ("slopes", slopes(), -35, 28),
        ("colours", colour_chart(), -25, 35),
        ("details", details(), -15, 35),
        ("window", window(), -25, 20),
    ):
        write_3mf(OUT / f"{name}.3mf", name, parts)
        preview(name, parts, turn, pitch)
    write_glb(OUT / "beach-ball.glb")
    preview_ball()
    for f in sorted(OUT.rglob("*")):
        if f.is_file():
            print(f"{f.relative_to(OUT)}: {f.stat().st_size} bytes")


if __name__ == "__main__":
    main()

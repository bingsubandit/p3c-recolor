"""What a scene is: the listed item, its draw, the scene specification and the things around the card, as the renderer
gets them. make_package.py stores these from the Linux route; the PC compares its own before rendering."""

import contextlib
import gzip
import json
from unittest import mock

import numpy as np

# millimetres and shares: far below any picture's effect, above the last-bit differences of two maths libraries
REL, ABS = 1e-7, 1e-6


def plain(x):
    return json.loads(json.dumps(x, default=lambda v: v.tolist()))


def of(draw, spec, parts):
    around = []
    for p in parts:
        v = np.asarray(p["verts"], float)
        around.append(
            dict(
                {k: x for k, x in p.items() if k not in ("verts", "faces")},
                vertices=len(v),
                faces=len(p["faces"]),
                lo=v.min(0),
                hi=v.max(0),
                mean=v.mean(0),
                square=(v * v).mean(0),
            )
        )
    return plain(dict(draw=draw, spec=spec, around=around))


def difference(a, b, at="scene"):
    """Where a and b differ, None where they are the same."""
    if isinstance(a, dict) and isinstance(b, dict):
        if a.keys() != b.keys():
            return f"{at}: other fields"
        pairs = [(a[k], b[k], f"{at}.{k}") for k in a]
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return f"{at}: {len(a)} and {len(b)} entries"
        pairs = [(x, y, f"{at}[{i}]") for i, (x, y) in enumerate(zip(a, b))]
    elif isinstance(a, float) or isinstance(b, float):
        close = abs(a - b) <= max(ABS, REL * max(abs(a), abs(b)))
        return None if close else f"{at}: {a} and {b}"
    else:
        return None if a == b else f"{at}: {a!r} and {b!r}"
    return next((d for x, y, w in pairs if (d := difference(x, y, w))), None)


def expected(items):
    """{scene: {redraws: description}} of every draw render.chosen can take, without Blender."""
    import render
    import views

    seen = []

    def prepare(draw, spec, tmp, parts=None):
        seen.append(of(draw, spec, parts or []))
        return mock.MagicMock()

    out = {}
    with mock.patch.object(views, "prepare", prepare):
        with mock.patch.object(render.nocard, "pose", lambda *a: None):
            with mock.patch.object(
                render.surface, "random_walk", contextlib.nullcontext
            ):
                for item in items:
                    made, first = out.setdefault(item["scene"], {}), 0
                    for _ in range(render.EXPOSE + 1):
                        try:
                            draw, _, _ = render.prepared(item, "unused", first=first)
                        except ValueError:
                            break
                        made[str(draw["redraws"])] = seen.pop()
                        first = draw["redraws"] + 1
    return out


def save(path, data):
    with gzip.GzipFile(path, "wb", mtime=0) as f:
        f.write(json.dumps(data).encode())


def load(path):
    with gzip.open(path) as f:
        return json.load(f)

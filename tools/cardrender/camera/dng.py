"""A Bayer DNG with the tags the app's decoder reads, taken from the photo's own."""

import struct

import numpy as np

import params as p


def _rationals(values, signed):
    fmt = "<ii" if signed else "<II"
    return b"".join(struct.pack(fmt, int(round(x * 1000000)), 1000000) for x in values)


def _vignette_opcode(v):
    params = struct.pack(">7d", *v["k"], v["cx"], v["cy"])
    return struct.pack(">IIIII", 1, 3, 0x01030000, 0, len(params)) + params


def write(path, raw, tags):
    h, w = raw.shape
    short = lambda *v: struct.pack(f"<{len(v)}H", *v)
    long = lambda *v: struct.pack(f"<{len(v)}I", *v)
    entries = [
        (254, 4, 1, long(0)),
        (256, 4, 1, long(w)),
        (257, 4, 1, long(h)),
        (258, 3, 1, short(16)),
        (259, 3, 1, short(1)),
        (262, 3, 1, short(32803)),
        (273, 4, 1, None),
        (274, 3, 1, short(int(tags.get("Orientation", 1)))),
        (277, 3, 1, short(1)),
        (278, 4, 1, long(h)),
        (279, 4, 1, long(w * h * 2)),
        (33421, 3, 2, short(2, 2)),
        (33422, 1, 4, bytes([2, 1, 1, 0])),
        (34855, 3, 1, short(int(tags["ISO"]))),
        (50706, 1, 4, bytes([1, 3, 0, 0])),
        (50714, 3, 1, short(p.BLACK)),
        (50717, 3, 1, short(p.WHITE)),
    ]
    for tag, key in (
        (50721, "ColorMatrix1"),
        (50722, "ColorMatrix2"),
        (50723, "CameraCalibration1"),
        (50724, "CameraCalibration2"),
    ):
        if key in tags:
            entries.append((tag, 10, 9, _rationals(tags[key], True)))
    for tag, key in ((50727, "AnalogBalance"), (50728, "AsShotNeutral")):
        if key in tags:
            entries.append((tag, 5, 3, _rationals(tags[key], False)))
    for tag, key in (
        (50778, "CalibrationIlluminant1"),
        (50779, "CalibrationIlluminant2"),
    ):
        if key in tags:
            entries.append((tag, 3, 1, short(int(tags[key]))))
    opcodes = _vignette_opcode(tags["Vignette"])
    entries.append((51022, 7, len(opcodes), opcodes))
    entries.sort(key=lambda e: e[0])

    start = 8 + 2 + 12 * len(entries) + 4
    extra = b""
    fields = []
    for tag, typ, count, data in entries:
        if data is not None and len(data) > 4:
            fields.append((tag, typ, count, long(start + len(extra))))
            extra += data + b"\0" * (len(data) % 2)
        else:
            fields.append(
                (tag, typ, count, None if data is None else data.ljust(4, b"\0"))
            )
    strip = long(start + len(extra))
    ifd = struct.pack("<H", len(fields))
    ifd += b"".join(
        struct.pack("<HHI", t, ty, c) + (strip if v is None else v)
        for t, ty, c, v in fields
    )
    with open(path, "wb") as f:
        f.write(b"II*\0" + long(8) + ifd + long(0) + extra)
        f.write(np.ascontiguousarray(raw, "<u2").tobytes())

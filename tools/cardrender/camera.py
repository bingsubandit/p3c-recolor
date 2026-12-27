"""The camera of the generator: tags of an iPhone ProRAW-off Bayer DNG (read from the header of one owner photo:
camera calibration, no picture content) and a minimal uncompressed DNG writer."""

import struct

import numpy as np

WIDTH, HEIGHT = 4032, 3024
BLACK, WHITE = 528, 4095
NEUTRAL = (0.393241, 1.0, 0.622114)
CM1 = (
    1.368439,
    -0.652183,
    -0.265952,
    -0.402541,
    1.458359,
    -0.039165,
    -0.037647,
    0.159268,
    0.598792,
)
CM2 = (
    1.00969,
    -0.372822,
    -0.141589,
    -0.389618,
    1.279998,
    0.087111,
    -0.098218,
    0.223354,
    0.449554,
)
ILLUM1, ILLUM2 = 17, 21
NOISE = (2.41181e-4, 1.1589e-6)  # NoiseProfile S, O in normalised units
# camera RGB (before white balance) -> linear sRGB, as the app's decoder derives it from these tags
TO_SRGB = np.array(
    [
        3.17623,
        -0.20225,
        -0.09627,
        -0.45383,
        1.35327,
        -0.31219,
        0.07305,
        -0.56239,
        2.44706,
    ]
).reshape(3, 3)
CHANNEL = np.array([[2, 1], [1, 0]])  # BGGR


def mosaic(cam, rng, noise=NOISE):
    """cam(c) -> plane: camera values 0..1 of one colour on the sensor grid. Returns noisy 12-bit codes."""
    raw = np.empty((HEIGHT, WIDTH), "f4")
    for dy in (0, 1):
        for dx in (0, 1):
            raw[dy::2, dx::2] = cam(int(CHANNEL[dy, dx]))[dy::2, dx::2]
    s, o = noise
    raw += rng.standard_normal(raw.shape, "f4") * np.sqrt(
        s * np.maximum(raw, 0) + o
    ).astype("f4")
    return np.clip(np.round(raw * (WHITE - BLACK) + BLACK), 0, WHITE).astype("<u2")


def write_dng(path, raw):
    rat = lambda v, signed: b"".join(
        struct.pack("<ii" if signed else "<II", int(round(x * 1000000)), 1000000)
        for x in v
    )
    short = lambda *v: struct.pack(f"<{len(v)}H", *v)
    long = lambda *v: struct.pack(f"<{len(v)}I", *v)
    h, w = raw.shape
    tags = [
        (254, 4, 1, long(0)),
        (256, 4, 1, long(w)),
        (257, 4, 1, long(h)),
        (258, 3, 1, short(16)),
        (259, 3, 1, short(1)),
        (262, 3, 1, short(32803)),
        (273, 4, 1, None),
        (274, 3, 1, short(1)),
        (277, 3, 1, short(1)),
        (278, 4, 1, long(h)),
        (279, 4, 1, long(w * h * 2)),
        (33421, 3, 2, short(2, 2)),
        (33422, 1, 4, bytes(int(c) for c in CHANNEL.ravel())),
        (50706, 1, 4, bytes([1, 3, 0, 0])),
        (50714, 3, 1, short(BLACK)),
        (50717, 3, 1, short(WHITE)),
        (50721, 10, 9, rat(CM1, True)),
        (50722, 10, 9, rat(CM2, True)),
        (50728, 5, 3, rat(NEUTRAL, False)),
        (50778, 3, 1, short(ILLUM1)),
        (50779, 3, 1, short(ILLUM2)),
    ]
    start = 8 + 2 + 12 * len(tags) + 4
    extra, entries = b"", []
    for tag, typ, count, data in tags:
        if tag == 273:
            entries.append((tag, typ, count, None))
        elif len(data) <= 4:
            entries.append((tag, typ, count, data.ljust(4, b"\0")))
        else:
            entries.append((tag, typ, count, long(start + len(extra))))
            extra += data + b"\0" * (len(data) % 2)
    ifd = (
        struct.pack("<H", len(tags))
        + b"".join(
            struct.pack("<HHI", t, ty, c)
            + (v if v is not None else long(start + len(extra)))
            for t, ty, c, v in entries
        )
        + long(0)
    )
    with open(path, "wb") as f:
        f.write(b"II*\0" + long(8) + ifd + extra)
        f.write(raw.tobytes())

"""Independent ENCODER check: DNGs made with imagecodecs (libjpeg-turbo lossless SOF3, LJPEG) and tifffile,
container written here with struct (not our TS writer), known random pixels (tifffile is used by compare.py as a third decoder). Our reader must give back
(s - black) / (white - black) exactly (LinearRaw) or its 2x2 binning (Bayer), no ColorMatrix, neutral 1.
Usage: python3 encoder_check.py gen DIR ; (cd app && npx tsx tools/dng-validate/decode.ts DIR) ; python3 encoder_check.py check DIR
Needs: pip install tifffile imagecodecs numpy
"""

import json, struct, sys, warnings, numpy as np, imagecodecs

warnings.filterwarnings("ignore")


def tiff(le, entries, chunks):
    """entries: (tag, type, values); chunk offsets/counts are filled in (tag 324/325 tiles, 273/279 strips)."""
    e = "<" if le else ">"
    body = bytearray(b"\0" * 8)
    offs, cnts = [], []
    for c in chunks:
        offs.append(len(body))
        cnts.append(len(c))
        body += c
        if len(body) & 1:
            body += b"\0"
    fm = {1: "B", 2: "c", 3: "H", 4: "I", 5: "I", 7: "B", 10: "i", 12: "d"}
    sz = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 10: 8}
    ents = []
    for tag, typ, vals in entries:
        if tag in (324, 273):
            vals = offs
        if tag in (325, 279):
            vals = cnts
        ents.append((tag, typ, vals))
    ents.sort()
    ifd = len(body)
    ext = bytearray()
    table = struct.pack(e + "H", len(ents))
    data_at = ifd + 2 + 12 * len(ents) + 4
    for tag, typ, vals in ents:
        if typ == 2:
            raw = vals.encode() + b"\0"
            n = len(raw)
        elif typ in (5, 10):
            raw = b"".join(
                struct.pack(
                    e + ("II" if typ == 5 else "ii"), int(round(v * 1e6)), 1000000
                )
                for v in vals
            )
            n = len(vals)
        else:
            raw = b"".join(struct.pack(e + fm[typ], v) for v in vals)
            n = len(vals)
        if len(raw) <= 4:
            field = raw + b"\0" * (4 - len(raw))
        else:
            field = struct.pack(e + "I", data_at + len(ext))
            ext += raw
            if len(ext) & 1:
                ext += b"\0"
        table += struct.pack(e + "HHI", tag, typ, n) + field
    table += b"\0\0\0\0" + ext
    out = bytearray(body) + table
    out[0:8] = (b"II" if le else b"MM") + struct.pack(e + "HI", 42, ifd)
    return bytes(out)


def ljpeg(tile, comps, bits, pred):
    """tile (h, w) uint16 -> lossless JPEG bytes with `comps` interleaved across the row (DNG/LibRaw convention)."""
    h, w = tile.shape
    return imagecodecs.jpeg8_encode(
        np.ascontiguousarray(tile.reshape(h, w // comps, comps)),
        lossless=True,
        predictor=pred,
        bitspersample=bits,
    )


CASES = []


def case(name, **kw):
    CASES.append((name, kw))


for pred in range(1, 8):
    case(
        f"lin_p{pred}_tiles_le_16bit",
        layout="linear",
        pred=pred,
        tile=32,
        le=True,
        bits=16,
    )
case("lin_p1_tiles_be_16bit", layout="linear", pred=1, tile=32, le=False, bits=16)
case(
    "lin_p6_strips_be_12bit",
    layout="linear",
    pred=6,
    rows=16,
    le=False,
    bits=12,
    black=64,
    white=4095,
)
case(
    "lin_p1_strips_le_16bit_black",
    layout="linear",
    pred=1,
    rows=24,
    le=True,
    bits=16,
    black=1024,
    white=60000,
)
case("lin_raw_tiles_be", layout="linear", comp=1, tile=32, le=False, bits=16)
case("lin_raw_8bit_strips", layout="linear", comp=1, rows=64, le=True, bits=8)
for comps in (1, 2, 4):
    for pred in (1, 5):
        case(
            f"bay{comps}c_p{pred}_tiles_le_14bit",
            layout="bayer",
            comps=comps,
            pred=pred,
            tile=32,
            le=True,
            bits=14,
            black=512,
            white=16383,
        )
case(
    "bay2c_p1_strips_be_16bit_grbg",
    layout="bayer",
    comps=2,
    pred=1,
    rows=16,
    le=False,
    bits=16,
    cfa=[1, 0, 2, 1],
)
case(
    "bay1c_p7_tiles_be_16bit_bggr",
    layout="bayer",
    comps=1,
    pred=7,
    tile=32,
    le=False,
    bits=16,
    cfa=[2, 1, 1, 0],
)

W, H = 96, 64


def make(name, kw, d):
    rng = np.random.default_rng(sum(map(ord, name)))
    bits = kw["bits"]
    bayer = kw["layout"] == "bayer"
    spp = 1 if bayer else 3
    shape = (H, W) if bayer else (H, W, 3)
    s = rng.integers(0, 2**bits, shape).astype(np.uint16)
    s.flat[:6] = [
        0,
        2**bits - 1,
        0,
        2**bits - 1,
        1,
        2**bits - 2,
    ]  # extremes: largest differences
    s[8:24, 8:40] = (s[8:24, 8:40] // 64 + 2 ** (bits - 1)).astype(
        np.uint16
    )  # a smooth-ish block
    le = kw["le"]
    tile = kw.get("tile")
    rows = kw.get("rows", H)
    black = kw.get("black", 0)
    white = kw.get("white", 2**bits - 1)
    tw, th = (tile, tile) if tile else (W, rows)
    chunks = []
    for ty in range(0, H, th):
        for tx in range(0, W, tw):
            ch = (
                th if tile else min(th, H - ty)
            )  # tiles are padded, the last strip is short
            t = np.zeros((ch, tw, spp), np.uint16)
            sub = s.reshape(H, W, spp)[ty : ty + ch, tx : tx + tw]
            t[: sub.shape[0], : sub.shape[1]] = sub
            t = t[..., 0] if bayer else t
            comp = kw.get("comp", 7)
            if comp == 7:
                if bayer:
                    chunks.append(ljpeg(t, kw["comps"], bits, kw["pred"]))
                else:
                    chunks.append(
                        imagecodecs.jpeg8_encode(
                            np.ascontiguousarray(t),
                            lossless=True,
                            predictor=kw["pred"],
                            bitspersample=bits,
                        )
                    )
            else:
                dt = ("<" if le else ">") + ("u2" if bits > 8 else "u1")
                chunks.append(t.astype(dt).tobytes())
    comp = kw.get("comp", 7)
    ents = [
        (254, 4, [0]),
        (256, 4, [W]),
        (257, 4, [H]),
        (258, 3, [bits if comp == 7 else (16 if bits > 8 else 8)] * spp),
        (259, 3, [comp]),
        (262, 3, [32803 if bayer else 34892]),
        (277, 3, [spp]),
        (284, 3, [1]),
        (50706, 1, [1, 4, 0, 0]),
        (50714, 3, [black]),
        (50717, 4, [white]),
        (50728, 5, [1, 1, 1]),
    ]
    if comp == 1 and bits not in (8, 16):
        raise SystemExit("bad case")
    if tile:
        ents += [(322, 4, [tw]), (323, 4, [th]), (324, 4, []), (325, 4, [])]
    else:
        ents += [(273, 4, []), (278, 4, [th]), (279, 4, [])]
    if bayer:
        ents += [(33421, 3, [2, 2]), (33422, 1, kw.get("cfa", [0, 1, 1, 2]))]
    open(f"{d}/{name}.dng", "wb").write(tiff(le, ents, chunks))
    if bayer:
        x = (s.astype(np.float64) - black) / (white - black)
        cfa = kw.get("cfa", [0, 1, 1, 2])
        cell = [x[0::2, 0::2], x[0::2, 1::2], x[1::2, 0::2], x[1::2, 1::2]]
        exp = np.stack(
            [
                sum(cell[k] for k in range(4) if cfa[k] == c)
                / sum(1 for k in range(4) if cfa[k] == c)
                for c in range(3)
            ],
            -1,
        )
    else:
        exp = (s.astype(np.float64) - black) / (white - black)
    np.save(f"{d}/{name}.expected.npy", np.maximum(exp, 0))


def gen(d):
    import os

    os.makedirs(d, exist_ok=True)
    for n, kw in CASES:
        make(n, kw, d)
    print("generated", len(CASES), "cases in", d)


def check(d):
    dec = json.load(open(f"{d}/decoded.json"))
    worst = 0
    rows = []
    for n, r in dec.items():
        ex = np.load(f"{d}/{n}.expected.npy")
        if not r["ok"]:
            rows.append(f"{n:36s} FAIL {r['code']} {r['msg'][:50]}")
            worst = 1
            continue
        o = np.fromfile(f"{d}/{n}.ours.f32", np.float32).reshape(r["h"], r["w"], 3)
        df = np.abs(o - ex)
        rows.append(f"{n:36s} max {df.max():.2e} med {np.median(df):.2e}")
    print("\n".join(rows))


if __name__ == "__main__":
    {"gen": gen, "check": check}[sys.argv[1]](sys.argv[2])

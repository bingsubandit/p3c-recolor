"""Remove GPS from a DNG: drop tag 34853 from IFD0 and zero the GPS IFD (entries and out-of-line values) in place.
The file size, every other offset and the pixel data stay byte-identical.
Usage: python3 -I strip_gps_dng.py IN.dng OUT.dng"""

import struct
import sys

SIZES = {
    1: 1,
    2: 1,
    3: 2,
    4: 4,
    5: 8,
    6: 1,
    7: 1,
    8: 2,
    9: 4,
    10: 8,
    11: 4,
    12: 8,
    13: 4,
    16: 8,
}


def strip(src):
    b = bytearray(src)
    e = "<" if b[:2] == b"II" else ">"
    off = struct.unpack(e + "I", b[4:8])[0]
    n = struct.unpack(e + "H", b[off : off + 2])[0]
    ents = [bytes(b[off + 2 + i * 12 : off + 14 + i * 12]) for i in range(n)]
    keep = [x for x in ents if struct.unpack(e + "H", x[:2])[0] != 34853]
    gps = [x for x in ents if struct.unpack(e + "H", x[:2])[0] == 34853]
    for g in gps:
        go = struct.unpack(e + "I", g[8:12])[0]
        gn = struct.unpack(e + "H", b[go : go + 2])[0]
        for i in range(gn):
            p = go + 2 + i * 12
            ty, c, v = struct.unpack(e + "HII", b[p + 2 : p + 12])
            sz = SIZES.get(ty, 1) * c
            if sz > 4:
                b[v : v + sz] = bytes(sz)
        b[go : go + 2 + gn * 12 + 4] = bytes(2 + gn * 12 + 4)
    nxt = bytes(b[off + 2 + n * 12 : off + 6 + n * 12])
    new = struct.pack(e + "H", len(keep)) + b"".join(keep) + nxt + bytes(12 * len(gps))
    b[off : off + len(new)] = new
    return bytes(b), len(gps)


if __name__ == "__main__":
    data, k = strip(open(sys.argv[1], "rb").read())
    open(sys.argv[2], "wb").write(data)
    print(sys.argv[1], "gps tags removed:", k)

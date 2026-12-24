"""Layout of the lateral-leakage test print (shared by lateral_coupon_make.py, the 1D and 3D prediction scripts).

Pieces (each on its own 1.0 mm K base, 20 mm deep, 0.6 mm side margins, features 6 mm behind the base front):
  A   one piece: W block, C units with W pins 1.1/3/6/12 and a K pin 3, M units with a W pin 3, Y units with a W pin 3, K block
  C   translucent black (slot 4 = SUNLU TK), separate 3MF.  (Piece B, vertical skin-over-core coupling, was dropped
      before printing: the coupon tests side-to-side bleed only.)
Feature kinds: 'blk' (solid, 15 mm), 'pin' (solid), 'unit' (10.5 mm wide, solid in one filament: no skin over cores, no cavity).  Every feature is a plain box: 6 mm vertical wall (z 1-7), flat top, 8 mm deep.  x positions are relative to the piece's first feature.
"""

UW, UD = 6.0, 8.0  # unit width, depth (8 mm kept: white is translucent)
Z_BASE, Z_TOP = 1.0, 7.0  # 1 mm K base, 6 mm vertical wall, flat top at z 7
MARGIN_X, BASE_D, FRONT = (
    0.6,
    20.0,
    6.0,
)  # base 20 deep: 6 mm front margin, 8 mm features, 6 behind
BLOCK_W = 15.0

#   (kind, material, width)       material: W K C M Y ('K' = slot 4: opaque black, or TK in piece C)
PIECES = {
    "A": [
        ("blk", "W", BLOCK_W),
        ("unit", "C"),
        ("pin", "W", 1.1),
        ("unit", "C"),
        ("pin", "W", 3.0),
        ("unit", "C"),
        ("pin", "W", 6.0),
        ("unit", "C"),
        ("pin", "W", 12.0),
        ("unit", "C"),
        ("pin", "K", 3.0),
        ("unit", "M"),
        ("pin", "W", 3.0),
        ("unit", "M"),
        ("unit", "Y"),
        ("pin", "W", 3.0),
        ("unit", "Y"),
        ("blk", "K", BLOCK_W),
    ],
    "C": [
        ("blk", "W", BLOCK_W),
        ("unit", "W"),
        ("pin", "K", 3.0),
        ("unit", "W"),
        ("pin", "K", 12.0),
        ("unit", "W"),
        ("pin", "K", 3.0),
        ("unit", "C"),
        ("pin", "K", 3.0),
        ("unit", "M"),
        ("pin", "K", 3.0),
        ("unit", "Y"),
        ("blk", "K", BLOCK_W),
    ],
}
PIECE_OPTICS = {"A": "normal", "C": "TK"}  # what slot 4 is
SLOT = {"C": 1, "M": 2, "Y": 3, "K": 4, "W": 5}


def features(piece):
    """List of dicts with x0, x1 (relative to the first feature), kind, mat, label, kleft (units)."""
    out, x, cnt = [], 0.0, {}
    P = PIECES[piece]
    for i, f in enumerate(P):
        kind, mat = f[0], f[1]
        w = f[2] if len(f) > 2 else UW
        cnt[(kind, mat)] = cnt.get((kind, mat), 0) + 1
        nm = lambda c: "TK" if c == "K" and PIECE_OPTICS[
            piece
        ] == "TK" else c  # slot 4 shows as TK in piece C
        if kind == "unit":
            lab = f"{nm(mat)} unit {cnt[(kind, mat)]}"
        elif kind == "blk":
            lab = f"{nm(mat)} block"
        else:  # pin: name by width and the two neighbours
            nb = [nm(P[j][1]) if 0 <= j < len(P) else "-" for j in (i - 1, i + 1)]
            lab = f"{nm(mat)} pin {w:g} [{nb[0]}|{nb[1]}]"
        out.append(
            dict(kind=kind, mat=mat, x0=x, x1=x + w, label=lab, kleft=True, idx=i)
        )
        x += w
    # the K half of a unit is on its left; a piece with W units left of a K pin keeps that rule
    return out


def length(piece):
    return features(piece)[-1]["x1"]


def pin_inset(w):
    return 0.15 if w < 2.0 else 0.5


def windows(piece):
    """Sample windows (relative x range, height class).  Heights: low z2-4 (wall plane y=0), mid z6-8, top = flat top
    (plane z=13, y 4.8-7.2).  type names: pin_*, blk_*, unit wall/top, skinK/skinW."""
    ws = []
    for f in features(piece):
        x0, x1, k, m = f["x0"], f["x1"], f["kind"], f["mat"]
        if k in ("pin", "blk"):
            if k == "pin":
                a, b = x0 + pin_inset(x1 - x0), x1 - pin_inset(x1 - x0)
                spans = [("inset", a, b)]
                if x1 - x0 >= 6:
                    c = (x0 + x1) / 2
                    spans.append(("centre3", c - 1.5, c + 1.5))
            else:
                c = (x0 + x1) / 2
                spans = [("centre6", c - 3, c + 3)]
            for sname, a, b in spans:
                for h in ("wall", "top"):
                    ws.append(
                        dict(
                            id=f"{piece}|{f['label']}|{sname}|{h}",
                            piece=piece,
                            feat=f["label"],
                            kind=k,
                            mat=m,
                            width=x1 - x0,
                            span=sname,
                            h=h,
                            x0=a,
                            x1=b,
                            cls="solid_top" if h == "top" else "solid_wall",
                        )
                    )
        else:  # unit: one solid filament like a block (no skin/core or cavity), read at its centre
            c = (x0 + x1) / 2
            for h in ("wall", "top"):
                ws.append(
                    dict(
                        id=f"{piece}|{f['label']}|centre6|{h}",
                        piece=piece,
                        feat=f["label"],
                        kind="unit",
                        mat=m,
                        width=x1 - x0,
                        span="centre6",
                        h=h,
                        x0=c - 3,
                        x1=c + 3,
                        cls="solid_top" if h == "top" else "solid_wall",
                    )
                )
    return ws


if __name__ == "__main__":
    for p in PIECES:
        print(
            p,
            "features",
            len(features(p)),
            "length %.1f" % length(p),
            "base %.1f x %.1f" % (length(p) + 2 * MARGIN_X, BASE_D),
            "windows",
            len(windows(p)),
        )
        print("  ", [f["label"] for f in features(p)])

"""Layout of the lateral-leakage test print (shared by lateral_coupon_make.py, the 1D and 3D prediction scripts).

Pieces (each on its own 1.0 mm K base, 20 mm deep, 0.6 mm side margins, features 6 mm behind the base front):
  A1  lateral series with C neighbours, W block and K block       A2  M and Y neighbours, W block, K block
  B   vertical coupling (W skin and C skin over K|W cores)        C   translucent black (slot 4 = SUNLU TK), separate 3MF
Feature kinds: 'blk' (solid, 20 mm), 'pin' (solid), 'unit' (the v3 probe unit: 0.42 mm recipe skin over K|W core halves,
3-wall tower, 45 deg roof, flat top).  Every feature has the v3 outer profile (flush wall z1-9, 45 deg roof z9-13, flat
top y4-8), 8 mm deep.  x positions are relative to the piece's first feature.
"""

UW, UD, SKIN, HALF = 10.5, 8.0, 0.42, 5.25
Z_BASE, Z_K1, Z_RF, Z_TOP = 1.0, 5.0, 9.0, 13.0
MARGIN_X, BASE_D, FRONT = 0.6, 20.0, 6.0
BLOCK_W = 20.0

#   (kind, material, width)       material: W K C M Y ('K' = slot 4: opaque black, or TK in piece C)
PIECES = {
    'A1': [('blk', 'W', 20), ('unit', 'C'), ('pin', 'W', 1.1), ('unit', 'C'), ('pin', 'W', 3.0), ('unit', 'C'),
           ('pin', 'W', 6.0), ('unit', 'C'), ('pin', 'W', 12.0), ('unit', 'C'), ('pin', 'K', 3.0), ('unit', 'C'),
           ('blk', 'K', 20)],
    'A2': [('blk', 'W', 20), ('unit', 'M'), ('pin', 'W', 3.0), ('unit', 'M'), ('pin', 'K', 3.0), ('unit', 'Y'),
           ('pin', 'W', 3.0), ('unit', 'Y'), ('blk', 'K', 20)],
    'B': [('blk', 'W', 20), ('pin', 'K', 3.0), ('unit', 'W'), ('unit', 'C'), ('blk', 'K', 20)],
    'C': [('blk', 'W', 20), ('unit', 'W'), ('pin', 'K', 3.0), ('unit', 'W'), ('pin', 'K', 12.0), ('unit', 'W'),
          ('pin', 'K', 3.0), ('unit', 'C'), ('pin', 'K', 3.0), ('unit', 'M'), ('pin', 'K', 3.0), ('unit', 'Y'),
          ('blk', 'K', 20)],
}
PIECE_OPTICS = {'A1': 'normal', 'A2': 'normal', 'B': 'normal', 'C': 'TK'}   # what slot 4 is
SLOT = {'C': 1, 'M': 2, 'Y': 3, 'K': 4, 'W': 5}


def features(piece):
    """List of dicts with x0, x1 (relative to the first feature), kind, mat, label, kleft (units)."""
    out, x, cnt = [], 0.0, {}
    P = PIECES[piece]
    for i, f in enumerate(P):
        kind, mat = f[0], f[1]
        w = UW if kind == 'unit' else f[2]
        cnt[(kind, mat)] = cnt.get((kind, mat), 0) + 1
        nm = lambda c: 'TK' if c == 'K' and PIECE_OPTICS[piece] == 'TK' else c   # slot 4 shows as TK in piece C
        if kind == 'unit':
            lab = f'{nm(mat)} unit {cnt[(kind, mat)]}'
        elif kind == 'blk':
            lab = f'{nm(mat)} block'
        else:  # pin: name by width and the two neighbours
            nb = [nm(P[j][1]) if 0 <= j < len(P) else '-' for j in (i - 1, i + 1)]
            lab = f'{nm(mat)} pin {w:g} [{nb[0]}|{nb[1]}]'
        out.append(dict(kind=kind, mat=mat, x0=x, x1=x + w, label=lab, kleft=True, idx=i))
        x += w
    # the K half of a unit is on its left; a piece with W units left of a K pin keeps that rule
    return out


def length(piece):
    return features(piece)[-1]['x1']


def pin_inset(w):
    return 0.15 if w < 2.0 else 0.5


def windows(piece):
    """Sample windows (relative x range, height class).  Heights: low z2-4 (wall plane y=0), mid z6-8, top = flat top
    (plane z=13, y 4.8-7.2).  type names: pin_*, blk_*, unit wall/top, skinK/skinW."""
    ws = []
    for f in features(piece):
        x0, x1, k, m = f['x0'], f['x1'], f['kind'], f['mat']
        if k in ('pin', 'blk'):
            if k == 'pin':
                a, b = x0 + pin_inset(x1 - x0), x1 - pin_inset(x1 - x0)
                spans = [('inset', a, b)]
                if x1 - x0 >= 6:
                    c = (x0 + x1) / 2
                    spans.append(('centre3', c - 1.5, c + 1.5))
            else:
                c = (x0 + x1) / 2
                spans = [('centre6', c - 3, c + 3)]
            for sname, a, b in spans:
                for h in ('low', 'mid', 'top'):
                    ws.append(dict(id=f"{piece}|{f['label']}|{sname}|{h}", piece=piece, feat=f['label'], kind=k, mat=m,
                                   width=x1 - x0, span=sname, h=h, x0=a, x1=b,
                                   cls='solid_top' if h == 'top' else 'solid_wall'))
        else:
            kx = (x0 + 0.5, x0 + HALF - 1.0) if f['kleft'] else (x0 + HALF + 1.0, x1 - 0.5)
            wx = (x0 + HALF + 1.0, x1 - 0.5) if f['kleft'] else (x0 + 0.5, x0 + HALF - 1.0)
            for nm, (a, b), core in (('skinK', kx, 'K'), ('skinW', wx, 'W')):
                ws.append(dict(id=f"{piece}|{f['label']}|{nm}", piece=piece, feat=f['label'], kind='unit', mat=m,
                               width=UW, span=nm, h='low', x0=a, x1=b, cls='skin', core=core))
            ws.append(dict(id=f"{piece}|{f['label']}|wall", piece=piece, feat=f['label'], kind='unit', mat=m, width=UW,
                           span='wall', h='mid', x0=x0 + 2.0, x1=x0 + 8.5, cls='unit_wall'))
            ws.append(dict(id=f"{piece}|{f['label']}|top", piece=piece, feat=f['label'], kind='unit', mat=m, width=UW,
                           span='top', h='top', x0=x0 + 2.0, x1=x0 + 8.5, cls='unit_top'))
    return ws


if __name__ == '__main__':
    for p in PIECES:
        print(p, 'features', len(features(p)), 'length %.1f' % length(p), 'base %.1f x %.1f' % (length(p) + 2 * MARGIN_X, BASE_D),
              'windows', len(windows(p)))
        print('  ', [f['label'] for f in features(p)])

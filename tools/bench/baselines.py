"""Two clean-room baseline predictors, written from the published equations only (project/research/prior-art-2026-12.md).
No source of either project was read. Pre-registration: data/benchmark/baselines-prereg.md.

  pp_yn2     PaintPort: Yule-Nielsen n=2 on linear-sRGB hex, R = (sum w_i lin(hex_i)^(1/2))^2. No free parameter.
  imagemap   ImageMap, TD-alpha mode: per-layer opacity a = 1 - 0.05^(2h/TD), front-to-back compositing of the
             hex colours over a backing of the equal mix of the swatch's filaments. The layer mapping (order,
             layer height h, depth D, lightness definition for the TD fallback) is a Config chosen on Prusa's
             fitting set only (tools/bench/select_imagemap.py at commit 68a8b26e).
"""

from colorlib import hex_lin, lab_of_lin

BLACK_TD = 0.1  # mm, fallback for black (#000000)


def yn2(parts):
    """parts = [(hex, ratio)] -> Lab. Ratios are normalised."""
    s = sum(q for _, q in parts)
    lin = [sum(q / s * hex_lin(h)[i] ** 0.5 for h, q in parts) ** 2 for i in range(3)]
    return lab_of_lin(*lin)


def lightness(hexc, kind):
    """kind 'Y' = relative luminance of linear sRGB; 'Lstar' = CIE L*/100. It is unverified which one the
    published fallback means, so the choice is part of the mapping selected on the fitting set."""
    r, g, b = hex_lin(hexc)
    y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b
    if kind == "Y":
        return y
    return lab_of_lin(r, g, b)[0] / 100


def td_of(hexc, td_table, kind):
    """Published TD when known (td_table keyed by lower-case hex), else the documented fallback:
    0.1 mm for black, else 0.1 + 2.9 * L^1.35 clamped to [0.12, 3]."""
    td = (td_table or {}).get(hexc.lower())
    if td is not None:
        return td
    if hexc.lower() == "#000000":
        return BLACK_TD
    return min(3.0, max(0.12, 0.1 + 2.9 * lightness(hexc, kind) ** 1.35))


def _counts(ratios, D):
    """Largest-remainder allocation of D layers."""
    s = sum(ratios)
    raw = [q / s * D for q in ratios]
    n = [int(x) for x in raw]
    rem = sorted(range(len(raw)), key=lambda i: (-(raw[i] - n[i]), i))
    for i in rem[: D - sum(n)]:
        n[i] += 1
    return n


def layer_sequence(parts, D, order):
    """Filament index per layer, top to bottom."""
    ratios = [q for _, q in parts]
    n = _counts(ratios, D)
    idx = list(range(len(parts)))
    if order == "listed":
        blocks = idx
    elif order == "listed_rev":
        blocks = idx[::-1]
    elif order == "ratio_desc":
        blocks = sorted(idx, key=lambda i: -ratios[i])
    elif order == "ratio_asc":
        blocks = sorted(idx, key=lambda i: ratios[i])
    elif order == "interleave":
        seq, c = [], [0] * len(parts)
        for k in range(D):
            i = max(idx, key=lambda i: (n[i] * (k + 1) / D - c[i], -i))
            c[i] += 1
            seq.append(i)
        return seq
    else:
        raise ValueError(order)
    return [i for i in blocks for _ in range(n[i])]


def imagemap(parts, td_table, order, h, D, lkind):
    """TD-alpha compositing in linear RGB -> Lab. Equal-mix backing = mean of the swatch's filament colours."""
    cols = [hex_lin(x) for x, _ in parts]
    tds = [td_of(x, td_table, lkind) for x, _ in parts]
    t = [0.05 ** (2 * h / td) for td in tds]  # transmittance per layer
    out, P = [0.0, 0.0, 0.0], 1.0
    for i in layer_sequence(parts, D, order):
        for c in range(3):
            out[c] += P * (1 - t[i]) * cols[i][c]
        P *= t[i]
    bg = [sum(c[k] for c in cols) / len(cols) for k in range(3)]
    return lab_of_lin(*[out[k] + P * bg[k] for k in range(3)])

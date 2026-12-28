"""Plain drawings of the two best designs: card.svg and holder.svg (sizes as in app/sims/transcal_plates.sim.ts, mm)."""

STEPS, CELL, WALL, REF = (0.8, 2, 4, 6), 12, 1.2, 6
INK = {"black": "#222222", "white": "#ffffff", "clear": "#a9d3ea", "open": "url(#h)"}


class Svg:
    def __init__(self, w, h):
        self.w, self.h, self.e = w, h, []

    def box(self, x, y, w, h, m):
        self.e.append(
            f'<rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" fill="{INK[m]}" stroke="#666" stroke-width="0.15"/>'
        )

    def text(self, x, y, s, anchor="start", size=3, weight="normal"):
        self.e.append(
            f'<text x="{x:.2f}" y="{y:.2f}" font-size="{size}" text-anchor="{anchor}" font-weight="{weight}">{s}</text>'
        )

    def line(self, x0, y0, x1, y1):
        self.e.append(
            f'<line x1="{x0:.2f}" y1="{y0:.2f}" x2="{x1:.2f}" y2="{y1:.2f}" stroke="#222" stroke-width="0.25"/>'
        )

    def key(self, x, y):
        for i, (m, s) in enumerate(
            (
                ("black", "black"),
                ("white", "white"),
                ("clear", "see-through filament"),
                ("open", "hole"),
            )
        ):
            self.box(x + (0, 18, 36, 78)[i], y, 5, 3, m)
            self.text(x + (0, 18, 36, 78)[i] + 6.5, y + 2.6, s)

    def save(self, name):
        head = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w * 7}" height="{self.h * 7}" font-family="Arial, sans-serif" fill="#111"><defs><pattern id="h" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1.6" height="1.6" fill="#fff"/><line x1="0" y1="0" x2="0" y2="1.6" stroke="#bbb" stroke-width="0.4"/></pattern></defs><rect width="100%" height="100%" fill="#fff"/>'
        open(name, "w").write(head + "\n".join(self.e) + "</svg>\n")


def card():
    s = Svg(150, 112)
    s.text(6, 7, "Design 1: one-piece card", size=4.5, weight="bold")
    s.text(
        6, 12, "Printed face down, so the side you photograph is flat. No loose parts."
    )
    ox, oy = 34, 22
    cols, x = [], WALL
    for c in (None, 0, 1, None, 2, 3, None):
        w = REF if c is None else CELL
        cols.append((x, w, c))
        x += w + WALL
    rows = [oy + WALL + i * (CELL + WALL) for i in range(3)]
    s.box(ox, oy, x, 3 * CELL + 4 * WALL, "black")
    for cx, w, c in cols:
        if c is None:
            s.box(ox + cx, rows[1], w, CELL, "white")
            s.box(ox + cx, rows[2], w, CELL, "open")
            continue
        for y in rows:
            s.box(ox + cx, y, w, CELL, "clear")
        s.text(ox + cx + w / 2, oy - 1.2, f"{STEPS[c]} mm", "middle")
    for y, a, b in zip(
        rows,
        ("over black", "over white", "open behind"),
        ("(black below)", "(white below)", "(light through)"),
    ):
        s.text(ox - 2, y + 6, a, "end")
        s.text(ox - 2, y + 9.5, b, "end", 2.4)
    s.text(ox + x + 2, oy + 4, "front view", size=2.6)
    s.text(ox + x + 2, oy + 8, f"{x:.1f} x {3 * CELL + 4 * WALL:.1f} mm", size=2.6)
    y0 = 75
    s.text(
        6,
        y0 - 5,
        "Cut through the middle row (the photographed side is up; heights drawn 2 x)",
        size=3,
    )
    for i, (cx, w, c) in enumerate(cols):
        t = 0 if c is None else STEPS[c]
        near = [0 if q is None else STEPS[q] for _, _, q in cols[max(0, i - 1) : i + 1]]
        s.box(ox + cx - WALL, y0, WALL, 2 * (max(near) + 1.6), "black")
        if c is not None:
            s.box(ox + cx, y0, w, 2 * t, "clear")
        s.box(ox + cx, y0 + 2 * t, w, 2, "white")
        s.box(ox + cx, y0 + 2 * (t + 1), w, 1.2, "black")
    s.box(ox + x - WALL, y0, WALL, 3.2, "black")
    s.key(12, 98)
    s.text(
        12,
        107,
        "Photo 1: the front in daylight. Photo 2 (optional): the card held against a white screen or a window with paper on it.",
        size=2.6,
    )
    s.save("card.svg")


def holder():
    s = Svg(150, 118)
    s.text(
        6,
        7,
        "Design 2: holder once, one step strip per filament",
        size=4.5,
        weight="bold",
    )
    s.text(
        6,
        12,
        "The strip fits one way only: the holder fills the corner that the strip lacks.",
    )
    slot = WALL + 0.4
    rim = REF + 2 * WALL
    length = 4 * CELL + 3 * slot + 0.4
    W, H = length + 2 * rim, 26.4 + 2 * rim
    ox, oy = 8, 20
    s.box(ox, oy, W, H, "black")
    for x in (WALL, W - WALL - REF):
        s.box(ox + x, oy + rim, REF, CELL, "white")
        s.box(ox + x, oy + rim + 14, REF, CELL, "open")
    s.e.append(
        f'<rect x="{ox + rim}" y="{oy + rim}" width="{length}" height="26.4" fill="#444" stroke="#999" stroke-width="0.2"/>'
    )
    s.box(ox + rim, oy + rim, 2.8, 2.8, "black")
    for i in range(4):
        s.box(ox + rim + 0.2 + i * (CELL + slot), oy + rim + 14, CELL, 11, "open")
    s.text(ox + W / 2, oy + H + 4.5, f"holder {W:.0f} x {H:.0f} x 1.6 mm", "middle")
    s.text(
        ox + W / 2,
        oy + rim + 8.5,
        '<tspan fill="#fff">black floor, 0.4 mm lower</tspan>',
        "middle",
        2.8,
    )
    sx, sy = 92, oy + rim
    for i, t in enumerate(STEPS):
        x = sx + i * (CELL + slot)
        if i:
            s.box(x - slot, sy, slot, 26, "clear")
            s.e[-1] = s.e[-1].replace(INK["clear"], "#dcedf6")
        if i == 0:
            s.e.append(
                f'<path d="M{x + 3} {sy}h{CELL - 3}v26h-{CELL}v-23h3z" fill="{INK["clear"]}" stroke="#666" stroke-width="0.15"/>'
            )
        else:
            s.box(x, sy, CELL, 26, "clear")
        s.text(x + CELL / 2, sy - 1.5, f"{t}", "middle")
    s.text(sx + 26, sy + 31, "strip 53 x 26 mm, steps in mm", "middle")
    y0 = 92
    s.text(6, 72, "Cut along the strip, over the black floor (heights drawn 2 x)")
    s.box(ox, y0, W, 0.8, "black")
    for x, w in ((0, rim), (W - rim, rim)):
        s.box(ox + x, y0 - 2.4, w, 3.2, "black")
    for i, t in enumerate(STEPS):
        x = ox + rim + 0.2 + i * (CELL + slot)
        s.box(x, y0 - 0.8 - 2 * t, CELL, 2 * t, "clear")
        if i:
            s.box(x - slot, y0 - 0.8 - 1.6, slot, 0.8, "clear")
    s.line(ox + W + 3, y0 - 0.4, ox + W + 8, y0 - 0.4)
    s.text(ox + W + 9, y0 + 0.6, "air gap 0.4 mm, set by two rails", size=2.8)
    s.key(12, 103)
    s.text(
        12,
        112,
        "Same two photos, holder on white paper. A strip printed standing fits too and shows what standing walls add.",
        size=2.6,
    )
    s.save("holder.svg")


card()
holder()

# Front view of the card with predicted colours and labels. Usage: python3 render_card.py layout.json out.png
import json, sys
from PIL import Image, ImageDraw, ImageFont

lay = json.load(open(sys.argv[1]))
s = 9  # px per mm
xs = [c["x0"] for c in lay["cells"]] + [st["x0"] for st in lay["strips"]]
xe = [c["x1"] for c in lay["cells"]] + [st["x1"] for st in lay["strips"]]
x0, x1 = min(xs), max(xe)
zs0 = min(c["z0"] for c in lay["cells"])
zs1 = max(c["z1"] for c in lay["cells"])
W = int((x1 - x0 + 16) * s)
H = int((zs1 - zs0 + 30) * s)
im = Image.new("RGB", (W, H), (236, 234, 228))
d = ImageDraw.Draw(im)
X = lambda x: int((x - x0 + 8) * s)
Z = lambda z: int((zs1 + 5 - z) * s)
try:
    f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
except Exception:
    f = ImageFont.load_default()
d.rounded_rectangle([X(x0 - 4), Z(zs0), X(x1 + 4), Z(zs0 - 1.5)], 6, fill=(20, 20, 20))
for st in lay["strips"]:
    d.rectangle(
        [X(st["x0"]), Z(zs1), X(st["x1"]), Z(zs0)],
        fill=(20, 20, 20) if st["kind"] == "black" else (240, 240, 240),
        outline=(120, 120, 120),
    )
for c in lay["cells"]:
    d.rectangle(
        [X(c["x0"]), Z(c["z1"]), X(c["x1"]), Z(c["z0"])],
        fill=c["hex"],
        outline=(120, 120, 120),
    )
    cx = (X(c["x0"]) + X(c["x1"])) // 2
    cy = (Z(c["z1"]) + Z(c["z0"])) // 2
    d.rectangle(
        [cx - 2 * s, cy - 2 * s, cx + 2 * s, cy + 2 * s], outline=(255, 214, 10)
    )  # measured patch
    lab = c["label"].replace(" · ", "\n").replace(" 100%", " 100%")
    d.multiline_text(
        (X(c["x0"]) + 3, Z(c["z1"]) + 2),
        f"#{c['index']}\n{lab}",
        fill=(255, 255, 255),
        font=f,
        stroke_width=1,
        stroke_fill=(0, 0, 0),
    )
im.save(sys.argv[2])
print(im.size)

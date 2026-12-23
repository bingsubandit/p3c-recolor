# Synthetic top view of the flat top print (layout.json): tile names and the four corners to click. The fills are the
# slicer's preview colours (mean of the filament hexes), not predictions. Usage: python3 flat_draw.py layout.json OUT.png
import json
import sys

from PIL import Image, ImageDraw, ImageFont

HEX = {
    1: (0, 134, 214),
    2: (236, 0, 140),
    3: (244, 238, 42),
    4: (0, 0, 0),
    5: (255, 255, 255),
}
S, PAD, HEAD = 18, 90, 130  # px per mm, border px
lay = json.load(open(sys.argv[1]))
w, h = lay["size"]
im = Image.new(
    "RGB", (int(w * S + 2 * PAD), int(h * S + 2 * PAD + HEAD)), (236, 236, 232)
)
d = ImageDraw.Draw(im)
font = lambda n: ImageFont.truetype("DejaVuSans.ttf", n)
X = lambda x: PAD + x * S
Y = lambda y: HEAD + PAD + (h - y) * S
box = lambda t: [X(t["x0"]), Y(t["y1"]), X(t["x1"]), Y(t["y0"])]
d.text(
    (PAD, 30),
    "Flat top test print, seen from above (88 x 76 x 2.6 mm)",
    fill=(20, 20, 20),
    font=font(38),
)
d.text(
    (PAD, 82),
    "R = wall recipe, S = top recipe. Red numbers = the four corners to click. Colours are only indicative.",
    fill=(60, 60, 60),
    font=font(24),
)
d.rounded_rectangle([X(0), Y(h), X(w), Y(0)], radius=3 * S, fill=(18, 18, 18))
for t in lay["white"]:
    d.rectangle(box(t), fill=(250, 250, 250))
for t in lay["tiles"]:
    c = tuple(round(sum(HEX[s][k] * r for s, r in t["recipe"])) for k in range(3))
    d.rectangle(box(t), fill=c)
    ink = (0, 0, 0) if sum(c) > 380 else (255, 255, 255)
    cx, cy = (X(t["x0"]) + X(t["x1"])) / 2, (Y(t["y0"]) + Y(t["y1"])) / 2
    name = "".join("CMYKW"[s - 1] + str(round(r * 100)) for s, r in t["recipe"])
    d.text((cx, cy - 18), name, fill=ink, font=font(23), anchor="mm")
    d.text(
        (cx, cy + 22),
        "" if t["half"] == "solo" else t["half"],
        fill=ink,
        font=font(30),
        anchor="mm",
    )
for n, (x, y) in enumerate(lay["clicks"]):
    d.ellipse([X(x) - 20, Y(y) - 20, X(x) + 20, Y(y) + 20], fill=(210, 30, 30))
    d.text((X(x), Y(y)), str(n + 1), fill=(255, 255, 255), font=font(26), anchor="mm")
im.save(sys.argv[2])

import sys, json, numpy as np
from PIL import Image, ImageDraw, ImageFont

pre, cx, cy, half, out = (
    sys.argv[1],
    int(sys.argv[2]),
    int(sys.argv[3]),
    int(sys.argv[4]),
    sys.argv[5],
)
zoom = int(sys.argv[6]) if len(sys.argv) > 6 else 4
pts = json.loads(sys.argv[7]) if len(sys.argv) > 7 else []
m = json.load(open(pre + ".json"))
w, h = m["width"], m["height"]
a = np.fromfile(pre + ".f32", dtype="<f4").reshape(h, w, 3)
g = np.percentile(a, 99.5)
x0, y0 = max(0, cx - half), max(0, cy - half)
x1, y1 = min(w, cx + half), min(h, cy + half)
c = np.clip(a[y0:y1, x0:x1] / g, 0, 1)
s = np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)
im = Image.fromarray((s * 255).astype("u1")).resize(
    ((x1 - x0) * zoom, (y1 - y0) * zoom), Image.LANCZOS
)
d = ImageDraw.Draw(im)
F = ImageFont.load_default(size=15)
step = 10 if half <= 60 else 20
for X in range((x0 // step + 1) * step, x1, step):
    d.line(
        [((X - x0) * zoom, 0), ((X - x0) * zoom, im.height)],
        fill=(255, 0, 0) if X % (step * 5) == 0 else (255, 160, 160),
        width=1,
    )
    d.text(
        ((X - x0) * zoom + 2, 2),
        str(X),
        fill=(255, 255, 0),
        font=F,
        stroke_width=2,
        stroke_fill=(0, 0, 0),
    )
for Y in range((y0 // step + 1) * step, y1, step):
    d.line(
        [(0, (Y - y0) * zoom), (im.width, (Y - y0) * zoom)],
        fill=(255, 0, 0) if Y % (step * 5) == 0 else (255, 160, 160),
        width=1,
    )
    d.text(
        (2, (Y - y0) * zoom + 2),
        str(Y),
        fill=(255, 255, 0),
        font=F,
        stroke_width=2,
        stroke_fill=(0, 0, 0),
    )
for p in pts:
    X, Y = (p[0] - x0) * zoom, (p[1] - y0) * zoom
    d.ellipse([X - 5, Y - 5, X + 5, Y + 5], outline=(0, 255, 0), width=2)
im.save(out)

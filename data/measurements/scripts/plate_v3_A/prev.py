import sys, json, numpy as np
from PIL import Image

pre, out, scale = (
    sys.argv[1],
    sys.argv[2],
    float(sys.argv[3]) if len(sys.argv) > 3 else 0.5,
)
m = json.load(open(pre + ".json"))
w, h = m["width"], m["height"]
a = np.fromfile(pre + ".f32", dtype="<f4").reshape(h, w, 3)
g = np.percentile(a, 99.5)
a = np.clip(a / g, 0, 1)
s = np.where(a <= 0.0031308, 12.92 * a, 1.055 * np.power(a, 1 / 2.4) - 0.055)
im = Image.fromarray((s * 255).astype("u1")).resize((int(w * scale), int(h * scale)))
im.save(out, quality=88)

from PIL import Image, ImageDraw
import numpy as np, json

im = Image.open(
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/photos/faec69a5-IMG_2751.jpeg"
).convert("RGB")
S = 2016 / 1200
rows = {
    "r3": (345, [153, 222, 290, 358, 427, 495, 563, 631, 699, 768, 836, 904, 971]),
    "r2": (417, [128, 201, 273, 347, 420, 494, 567, 640, 714, 787, 860, 933, 1007]),
    "r1": (507, [107, 186, 264, 343, 421, 500, 579, 657, 736, 815, 894, 972, 1055]),
}
a = np.asarray(im).astype(float)
d = ImageDraw.Draw(im)
out = {}
for r, (y, xs) in rows.items():
    for i, x in enumerate(xs):
        cx, cy = x * S, (y + 4) * S
        box = (int(cx - 20), int(cy - 8), int(cx + 20), int(cy + 24))
        reg = a[box[1] : box[3], box[0] : box[2]].reshape(-1, 3)
        out[f"{r}_{i+1}"] = {
            "median": np.median(reg, 0).tolist(),
            "p25": np.percentile(reg, 25, 0).tolist(),
            "p75": np.percentile(reg, 75, 0).tolist(),
        }
        d.rectangle(box, outline=(255, 0, 0), width=2)
json.dump(
    out,
    open(
        "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/samples.json",
        "w",
    ),
)
im.crop((100, 480, 1900, 980)).save(
    "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/photos/boxes.jpg"
)

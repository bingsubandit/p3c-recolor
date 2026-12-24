from PIL import Image, ImageDraw
import numpy as np, json

P = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/photos/"
S = 2016 / 1200
out = {}
spec = [
    (
        "e63f6860-IMG_2748.jpeg",
        "r1",
        400,
        [130, 215, 297, 377, 458, 535, 612, 687, 762, 833, 905, 977, 1045],
        False,
    ),
    (
        "80e3c392-IMG_2744.jpeg",
        "r2",
        560,
        [55, 127, 198, 270, 345, 420, 512, 605, 690, 785, 885, 985, 1095],
        True,
    ),
    (
        "cf0c0913-IMG_2749.jpeg",
        "r3",
        392,
        [105, 190, 272, 355, 437, 518, 598, 678, 758, 836, 913, 990, 1068],
        False,
    ),
]
for f, r, y, xs, rev in spec:
    im = Image.open(P + f).convert("RGB")
    a = np.asarray(im).astype(float)
    d = ImageDraw.Draw(im)
    if rev:
        xs = xs[::-1]
    for i, x in enumerate(xs):
        box = (
            int((x - 12) * S),
            int((y - 6) * S),
            int((x + 12) * S),
            int((y + 14) * S),
        )
        reg = a[box[1] : box[3], box[0] : box[2]].reshape(-1, 3)
        out[f"{r}_{i+1}"] = {"median": np.median(reg, 0).tolist()}
        d.rectangle(box, outline=(255, 0, 0), width=3)
    im.resize((1200, 900)).crop((0, int(y - 80), 1200, int(y + 60))).save(
        P + "chk_" + r + ".jpg"
    )
json.dump(
    out,
    open(
        "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/samples2.json",
        "w",
    ),
)

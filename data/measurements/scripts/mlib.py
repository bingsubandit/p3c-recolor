import glob, numpy as np
from PIL import Image, ImageOps, ImageDraw
from colorlib import lin as _lin, lab as _lab, de00


def load(prefix):
    f = glob.glob("/mnt/project-files/uploads/hearth/" + prefix + "*")[0]
    im = ImageOps.exif_transpose(Image.open(f)).convert("RGB")
    return im


def lum(px):
    return px @ np.array([0.2126, 0.7152, 0.0722])


def sample(A, box, stat="p"):
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    px = A[y0:y1, x0:x1].reshape(-1, 3).astype(float)
    if stat == "median":
        return np.median(px, 0)
    k = np.argsort(lum(px))
    n = len(k)
    return px[k[int(n * 0.1) : max(int(n * 0.5), int(n * 0.1) + 1)]].mean(0)


def lin3(c):
    return np.asarray(_lin(np.asarray(c, float)), float)


def lab_lin(l):
    r, g, b = np.clip(l, 1e-6, None)
    X = 0.4124 * r + 0.3576 * g + 0.1805 * b
    Y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    Z = 0.0193 * r + 0.1192 * g + 0.9505 * b
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(X / 0.9505), f(Y), f(Z / 1.089)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def overlay(im, boxes, path, colors=None, labels=None, scale=0.6, crop=None):
    ov = im.copy()
    d = ImageDraw.Draw(ov)
    for i, b in enumerate(boxes):
        c = colors[i] if colors else "red"
        d.rectangle(list(b), outline=c, width=3)
        if labels:
            d.text((b[0] + 2, b[1] - 12), str(labels[i]), fill="yellow")
    if crop:
        ov = ov.crop(crop)
    ov = ov.resize((int(ov.width * scale), int(ov.height * scale)))
    ov.save(path)

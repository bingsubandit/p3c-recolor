import sys, json, numpy as np

# usage: base2.py PRE x0 y0 x1 y1 [axis]  window around one piece (full-res px); axis 'v' piece long axis vertical (T) or 'h'
pre = sys.argv[1]
x0, y0, x1, y1 = map(int, sys.argv[2:6])
ax = sys.argv[6] if len(sys.argv) > 6 else "v"
thr = float(sys.argv[7]) if len(sys.argv) > 7 else 0.35
m = json.load(open(pre + ".json"))
w, h = m["width"], m["height"]
a = np.fromfile(pre + ".f32", dtype="<f4").reshape(h, w, 3)
L = a.mean(2)
if ax == "h":
    L = L.T
    x0, y0, x1, y1 = y0, x0, y1, x1  # work in (long axis = rows)
sub = L[y0:y1, x0:x1]
paper = np.percentile(sub, 90)
mask = sub < thr * paper


def lf(pts):  # robust line fit u = a + b*t
    t, u = pts[:, 0], pts[:, 1]
    for _ in range(4):
        b, a0 = np.polyfit(t, u, 1)
        r = u - (a0 + b * t)
        s = np.median(np.abs(r)) * 1.5 + 0.3
        k = np.abs(r) < 3 * s
        t, u = t[k], u[k]
    return a0, b, len(t)


H, W = mask.shape
rows = np.nonzero(mask.sum(1) > 0.3 * mask.sum(1).max())[0]
rtop, rbot = rows.min(), rows.max()
mid = slice(rtop + int(0.1 * (rbot - rtop)), rbot - int(0.1 * (rbot - rtop)))
left = []
right = []
for r in range(mid.start, mid.stop):
    c = np.nonzero(mask[r])[0]
    if len(c):
        left.append((r, c.min()))
        right.append((r, c.max()))
left = np.array(left, float)
right = np.array(right, float)
Lf = lf(left)
Rf = lf(right)  # x = a + b*row
# top/bottom edges: columns in side strips (outer 20% of width on each side)
cs = mask.sum(0)
cmin = np.nonzero(cs > 0.3 * cs.max())[0]
cl, cr = cmin.min(), cmin.max()
wd = cr - cl


def edge(cols, which):
    pts = []
    for c in cols:
        rr = np.nonzero(mask[:, c])[0]
        if len(rr):
            pts.append((c, rr.min() if which == "top" else rr.max()))
    return lf(np.array(pts, float))


cols_l = range(cl + int(0.09 * wd), cl + int(0.19 * wd))
cols_r = range(cr - int(0.19 * wd), cr - int(0.09 * wd))
cols = list(cols_l) + list(cols_r)
Tf = edge(cols, "top")
Bf = edge(cols, "bot")  # row = a + b*col


def inter(vl, hl):  # x=a+b*r ; r=c+d*x
    a_, b_ = vl
    c_, d_ = hl
    x = (a_ + b_ * c_) / (1 - b_ * d_)
    r = c_ + d_ * x
    return x, r


out = []
for vl, hl in [(Lf, Tf), (Lf, Bf), (Rf, Bf), (Rf, Tf)]:
    x, r = inter(vl[:2], hl[:2])
    out.append((x + x0, r + y0))
if ax == "h":
    out = [(q[1], q[0]) for q in out]
# order: for 'v' (x along image-down): fl=(left,top) fr=(left,bot) br=(right,bot) bl=(right,top)
print("fits n", Lf[2], Rf[2], Tf[2], Bf[2], "paper", round(float(paper), 3))
print(json.dumps([[round(float(a), 1), round(float(b), 1)] for a, b in out]))

import sys, json

sys.path.insert(0, "/tmp/claude-0/s/258095967343/scratchpad/v3tools")
from hom import *
import subprocess

# elev.py PRE tag basecorners(json 4) worldbase(json 4) world pts json [(x,y)] k cx cy
pre, tag = sys.argv[1], sys.argv[2]
px = json.loads(sys.argv[3])
wb = json.loads(sys.argv[4])
qs = json.loads(sys.argv[5])
k = float(sys.argv[6])
cx, cy = float(sys.argv[7]), float(sys.argv[8])
H = homog(wb, px)
for i, (X, Y) in enumerate(qs):
    p = proj(H, X, Y)
    e = p + k * (p - [cx, cy])
    print(tag, i, "pred", e.round(1))
    subprocess.run(
        [
            "python3",
            "-I",
            "/tmp/claude-0/s/258095967343/scratchpad/v3tools/crop.py",
            pre,
            str(int(e[0])),
            str(int(e[1])),
            "50",
            "/tmp/claude-0/s/258095967343/scratchpad/prev6/e_%s_%d.png" % (tag, i),
            "7",
        ]
    )

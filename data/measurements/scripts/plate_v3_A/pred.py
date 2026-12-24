import sys, json

sys.path.insert(0, "/tmp/claude-0/s/258095967343/scratchpad/v3tools")
from hom import *

# args: base px corners json (fl,fr,br,bl), world base corners
px = json.loads(sys.argv[1])
w = json.loads(sys.argv[2])
q = json.loads(sys.argv[3])
H = homog(w, px)
for X, Y in q:
    print(X, Y, proj(H, X, Y).round(1))

import sys, json

sys.path.insert(0, "/home/claude/fs-app/tools/bench")
sys.path.insert(0, "/home/claude/fs-app/tools")
from data import MIXES, group
from lib import de00
import numpy as np
from bmm import blend_color_multi
import prusa as PR
from colorlib import lab_of_hex

HEX = ["#0086D6", "#EC008C", "#F4EE2A", None, "#FFFFFF"]
out = {}
for khex in ["#000000", "#1A1A1A"]:
    H = list(HEX)
    H[3] = khex
    for meth in ["bambu", "prusa"]:
        res = []
        for m in MIXES:
            parts = [(H[c], q) for c, q in zip(m["comps"], m["ratios"])]
            if meth == "bambu":
                l = lab_of_hex(
                    blend_color_multi(
                        [h for h, _ in parts], [round(q * 100) for _, q in parts]
                    )
                )
            else:
                l = PR.predict(parts)
            res.append(dict(name=m["name"], lab=list(l), de=de00(l, m["lab"])))
        out[f"{meth} {khex}"] = res
json.dump(out, open("hexm.json", "w"))
for k, v in out.items():
    e = [r["de"] for r in v]
    print(k, round(float(np.median(e)), 1), round(float(np.percentile(e, 90)), 1))

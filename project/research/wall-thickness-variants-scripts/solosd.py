import sys, numpy as np
from fis2 import *
from designs import *

SET = sys.argv[1]
JB = Jac(f"jac_{SET}.pkl")
H = [h for h in F.HELD if h["kind"] == "solo" or h["rec"] in (F.SOLOS[3],)]
DS = {
    "V0": main(SET),
    "+2-loop skins": main(SET, VARS["+2-loop skins K/W"]),
    "+2.5mm skins+solid": main(SET, VARS["+2.5 mm skins +solid"]),
}
if SET != "S":
    DS["add-on D"] = addon(SET, "D full add-on")
    DS["add-on E"] = addon(SET, "E add-on, no mixes series")
geoms = ["cav1", "cav3", "cav6", "inf2", "solid", "thin0.84"]
print(SET, "per-solo prediction sd (Lab) for", geoms)
for dn, dz in DS.items():
    S = postcov(JB, dz(JB))
    sd = predsd(JB, S, H)
    for f in "CMYKW":
        i = [
            k
            for k, h in enumerate(H)
            if h["rec"] == F.SOLOS["CMYKW".index(f)] and h["geom"] in geoms
        ]
        print(f"{dn:20s} {f}: " + " ".join(f"{sd[k]:5.2f}" for k in i))

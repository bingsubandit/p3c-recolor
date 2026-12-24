import json, re

D = "/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/prusa/src/data/"
# published TD (OpenPrintTag == HueForge/Prusa table) for Prusament PLA; None = not published
TD = {
    "Jet Black": 0.3,
    "Pristine White": 5.1,
    "Azure Blue": 5.5,
    "Lipstick Red": 3.3,
    "Prusa Galaxy Black": 0.2,
    "Galaxy Green": 3.2,
    "Prusa Orange": 6.6,
    "Marble Grey": 3.5,
    "Blend Viva La Bronze": 1.9,
    "Simply Green": 3.0,
    "Army Green": 0.4,
    "Pineapple Yellow": 7.6,
    "Opal Green": 4.0,
    "Gentleman's Grey": 0.3,
    "Gravity Grey": 0.7,
    "Galaxy Purple": 4.7,
    "Pearl Mouse": 2.3,
    "Blend Royal Blue": 0.8,
    "Blend Ms. Pink": 4.1,
}


def fname(note):
    n = re.sub(r"^\d+\s*-\s*", "", note).strip()
    n = (
        n.replace("Prusament PLA ", "").replace("PLA ", "", 1)
        if n.startswith(("Prusament", "PLA"))
        else n
    )
    return n


def load(f):
    R = [json.loads(l) for l in open(D + f)]
    fil = {}  # hex -> dict
    for r in R:
        if "note" in r and len(r["combinations"]) == 1:
            nm = fname(r["note"])
            fil[r["hex"].lower()] = dict(
                hex=r["hex"].lower(),
                name=nm,
                td=TD.get(nm),
                lab=(r["lab"]["L"], r["lab"]["a"], r["lab"]["b"]),
            )
    mixes = []
    for r in R:
        if len(r["combinations"]) > 1:
            mixes.append(
                dict(
                    hex=[c["hex"].lower() for c in r["combinations"]],
                    ratios=[c["ratio"] for c in r["combinations"]],
                    lab=(r["lab"]["L"], r["lab"]["a"], r["lab"]["b"]),
                )
            )
    for m in mixes:
        for h in m["hex"]:
            assert h in fil, (f, h)
    return fil, mixes


# our calibration check print (W-nub x0.85 normalised Lab), published inputs
CK_FIL = {
    "#0086d6": dict(hex="#0086d6", name="Snapmaker C", td=None),
    "#ec008c": dict(hex="#ec008c", name="Snapmaker M", td=None),
    "#f4ee2a": dict(hex="#f4ee2a", name="Snapmaker Y", td=None),
    "#0d110e": dict(hex="#0d110e", name="Overture PLA Black", td=0.7),
    "#ffffff": dict(hex="#ffffff", name="Bambu PLA Basic Jade White", td=5.0),
}
H = ["#0086d6", "#ec008c", "#f4ee2a", "#0d110e", "#ffffff"]
meas = dict(
    Sky=(81, -13, -13),
    Pink=(73, 27, -6),
    Orange=(58, 36, 52),
    Leaf=(65, -36, 56),
    Purple=(38, 24, -31),
    Brown=(49, 11, 29),
    Olive=(59, -7, 42),
    Navy=(26, -2, -5),
    Forest=(30, -9, 7),
    Peach=(74, 12, 43),
    Teal=(58, -40, 33),
)
mix = dict(
    Sky=[(0, 0.25), (4, 0.75)],
    Pink=[(1, 0.2), (4, 0.8)],
    Orange=[(1, 0.3), (2, 0.7)],
    Leaf=[(0, 0.35), (2, 0.65)],
    Purple=[(0, 0.4), (1, 0.6)],
    Brown=[(0, 0.15), (1, 0.35), (2, 0.5)],
    Olive=[(0, 0.2), (1, 0.1), (2, 0.7)],
    Navy=[(0, 0.85), (1, 0.1), (3, 0.05)],
    Forest=[(0, 0.55), (2, 0.4), (3, 0.05)],
    Peach=[(1, 0.1), (2, 0.3), (4, 0.6)],
    Teal=[(0, 0.8), (2, 0.2)],
)
CK_MIX = [
    dict(
        name=k,
        hex=[H[s] for s, _ in mix[k]],
        ratios=[q for _, q in mix[k]],
        lab=meas[k],
    )
    for k in meas
]
PF_FIL, PF_MIX = load("fitting-set.jsonl")
PH_FIL, PH_MIX = load("holdout-set.jsonl")
if __name__ == "__main__":
    for n, F, Mx in (
        ("PF", PF_FIL, PF_MIX),
        ("PH", PH_FIL, PH_MIX),
        ("CK", CK_FIL, CK_MIX),
    ):
        print(n, len(F), len(Mx))
        [print("  ", f["hex"], f["name"], f["td"]) for f in F.values()]
# P3C model test print (IMG_2751 overhead, W nub x0.85), same five published filaments as CK
import re as _re

_SL = {"C": 0, "M": 1, "Y": 2, "K": 3, "W": 4}
MT_MIX = []
for _r in json.load(open("/home/claude/fs-app/data/measurements/measurements.json")):
    if _r["print"] != "P3C model test print" or not _r["photo"].startswith("IMG_2751"):
        continue
    rc = _r["recipe"]
    m = None
    if _re.fullmatch(r"([CMYKW])\+([CMYKW]) (\d+)/(\d+)", rc):
        a, b, p, q = _re.fullmatch(r"([CMYKW])\+([CMYKW]) (\d+)/(\d+)", rc).groups()
        m = ([a, b], [int(p) / 100, int(q) / 100])
    elif _re.fullmatch(r"([CMYKW])\+([CMYKW]) (\d+)%([CMYKW])", rc):
        a, b, p, c = _re.fullmatch(r"([CMYKW])\+([CMYKW]) (\d+)%([CMYKW])", rc).groups()
        o = b if c == a else a
        m = ([c, o], [int(p) / 100, 1 - int(p) / 100])
    elif rc == "C+M+Y equal":
        m = (["C", "M", "Y"], [1 / 3, 1 / 3, 1 / 3])
    if m:
        MT_MIX.append(
            dict(
                name=rc,
                hex=[H[_SL[x]] for x in m[0]],
                ratios=m[1],
                lab=tuple(_r["measured"]["lab"]),
            )
        )

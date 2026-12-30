"""model.json against photos.json: the predicted and measured A = (n white side - n black side) / n middle.

python report.py model.json [photos.json]

A cell-channel counts where its middle reading n is at least 0.15 (below, A is a ratio of noise). Per depth of the
model, over the cell-channels: the slope of measured on predicted A through the origin, and the correlation."""

import json
import sys

import numpy as np

import profiles

FLOOR = 0.15


def a_of(v):
    if "A" in v:
        return np.array(v["A"])
    return (np.array(v["white"]) - np.array(v["black"])) / np.array(v["middle"])


def main():
    with open(sys.argv[1]) as f:
        model = json.load(f)
    seen = None
    if len(sys.argv) > 2:
        with open(sys.argv[2]) as f:
            seen = json.load(f)
    cards = profiles.cards()
    rows = []
    for name, (_, cells) in cards.items():
        for i, cell in enumerate(cells):
            solid, wall = model[name]["solid"][i], model[name]["wall"][i]
            for c, channel in enumerate("rgb"):
                if solid["middle"][c] < FLOOR or wall["middle"][c] < FLOOR:
                    continue
                row = dict(
                    card=name,
                    cell=i + 1,
                    channel=channel,
                    slots=cell[3],
                    solid=a_of(solid)[c],
                    wall=a_of(wall)[c],
                )
                row["yellow"] = cell[3] == [2]
                row["side"] = 1 if solid["left_white"] else -1
                if seen:
                    each = np.array([a_of(p[i])[c] for p in seen[name].values()])
                    row["measured"], row["sd"], row["photos"] = (
                        np.median(each),
                        each.std(ddof=1),
                        len(each),
                    )
                rows.append(row)
    print(f"{len(rows)} cell-channels")
    for depth in ("solid", "wall"):
        p = np.array([r[depth] for r in rows])
        print(
            f"{depth}: predicted A median {np.median(p):.3f}, 90 % {np.quantile(p, 0.9):.3f}, over 0.05 in {(p > 0.05).sum()}"
        )
        if seen:
            m = np.array([r["measured"] for r in rows])
            print(
                f"   measured on predicted: slope {m @ p / (p @ p):.2f}, correlation {np.corrcoef(p, m)[0, 1]:.2f},"
                f" rms of measured - predicted {np.sqrt(np.mean((m - p) ** 2)):.3f}, of measured alone {np.sqrt(np.mean(m**2)):.3f}"
            )
    for r in rows:
        if r["yellow"] or (
            r["card"] != "D13" and 2 in r["slots"] and len(r["slots"]) == 2
        ):
            extra = (
                f" measured {r['measured']:.3f} sd {r['sd']:.3f} of {r['photos']}"
                if seen
                else ""
            )
            print(
                f"{r['card']} cell {r['cell']} {r['channel']} slots {r['slots']}: solid {r['solid']:.3f} wall {r['wall']:.3f}{extra}"
            )
    if seen:
        for side, label in ((1, "white on the left"), (-1, "white on the right")):
            d = [r["measured"] - r["wall"] for r in rows if r["side"] == side]
            print(f"measured - wall model, {label}: median {np.median(d):.3f}")


if __name__ == "__main__":
    main()

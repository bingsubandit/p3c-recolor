#!/usr/bin/env python3
"""What the finder made of the rendered scenes, and whether the made photos are like the real ones.

python summary.py stats PHOTOS READ OUT     # per photo noise and plainness of the decoded photos (render_pilot.sim.ts
                                            # with PIXELS set), beside the facts, shots and rows of one scene
python summary.py table SCENE_DIR...        # Markdown of the scenes, and the stop rule of the fault scenes

A SCENE_DIR holds facts.json (render.py), shots.json (shots.py), pilot.json (the finder's rows) and stats.json."""

import collections
import json
import os
import shutil
import sys

import numpy as np

import noise
import stage

# the app's DETECT_TOLERANCE_MM (cardDetectV2.ts): an accepted corner further off is wrong
TOLERANCE_MM = 0.9
# a placement within half a cell of the card (turned or not) is on the card; one further off is a miss of another kind
ON_CARD_MM = 5.0
# upside down if the outline's top edge has moved more than this share of the way from the face's top edge to the far
# edge of the top face: halfway between the right outline (0) and the one that takes the top face for the face (1)
UPSIDE_SHIFT = 0.5


def load(folder, name):
    with open(os.path.join(folder, name)) as f:
        return json.load(f)


def stats(photos, read, out):
    plan, made = stage.card(), {}
    turned = None
    for file in sorted(os.listdir(photos)):
        if not file.endswith(".truth.json"):
            continue
        name = file.replace(".truth.json", "")
        truth = load(photos, file)
        size = load(read, f"{name}.json")
        rgba = np.fromfile(os.path.join(read, f"{name}.rgba"), "u1")
        rgb = rgba.reshape(size["h"], size["w"], 4)[..., :3]
        if turned is None:
            turned = load(out, "facts.json")["draw"].get("turned", False)
        made[name] = noise.photo_stats(rgb, truth["corners"], plan, turned)
    with open(os.path.join(out, "stats.json"), "w") as f:
        json.dump(made, f, indent=1)
    shutil.copy(os.path.join(read, "pilot.json"), out)


def top_face(camera, plan):
    """The far edge of the card's top face, left then right, in the app's pixel convention."""
    depth, height = plan["size"]["depth"], plan["height"]
    points = [(0, depth, height), (plan["width"], depth, height)]
    return (stage.project(camera, points) - 0.5).tolist()


def top_shift(outline, face, far):
    """How far the outline's top edge has moved from the face's top edge towards the far edge of the top face, as a
    share of that way. A card read upside down has its top edge there (about 1) and its bottom edge on the foot; the
    finder puts the corners back into picture order, so their order does not show it."""
    top = np.mean(face[:2], 0)
    way = np.mean(far, 0) - top
    return float((np.mean(outline[:2], 0) - top) @ way / (way @ way))


def upside_down(row, face, far):
    """Whether the row's outline (accepted, or the refused search's best) reads the card upside down."""
    outline = row.get("corners") or row.get("candidate")
    if not outline or row["fit"]["mm"] > ON_CARD_MM:
        return False
    xy = [[c["x"], c["y"]] if isinstance(c, dict) else c for c in outline]
    return top_shift(xy, face, far) > UPSIDE_SHIFT


def scene_of(folder):
    facts, rows = load(folder, "facts.json"), load(folder, "pilot.json")
    shots, made = load(folder, "shots.json"), load(folder, "stats.json")
    accepted = [r for r in rows if r["found"]]
    extra = [e for r in rows for e in r.get("extra", [])]
    face = facts["truth"]["corners"]
    far = top_face(facts["camera"], stage.card())
    upside = lambda r: upside_down(r, face, far)
    median = lambda k: float(np.median([v[k] for v in made.values()])) if made else None
    return dict(
        scene=facts["scene"]["scene"],
        levels=facts["scene"]["levels"],
        photos=len(shots),
        left_out=sum(s["left_out"] for s in shots),
        render_noise=float(np.median([s["render_noise"] for s in shots])),
        samples=facts["samples"],
        found=len(accepted),
        wrong=sum(r["fit"]["mm"] > TOLERANCE_MM or upside(r) for r in accepted),
        upside_found=sum(upside(r) for r in accepted),
        upside_refused=sum(upside(r) for r in rows if not r["found"]),
        extra=len(extra),
        extra_wrong=sum(e["wrong"] for e in extra),
        extra_cases=collections.Counter(e["case"] for e in extra if e["wrong"]),
        reasons=collections.Counter(
            x for r in rows if not r["found"] for x in r["reasons"]
        ),
        seconds=facts["seconds"],
        stats={k: median(k) for k in noise.REAL},
    )


def stop_rule(scenes):
    """The plan's rule on the fault scenes: a touching cloth must make the finder read the card upside down somewhere,
    and a gap must not."""
    faults = [s for s in scenes if "-fault" in s["scene"]]
    upside = lambda s: s["upside_found"] + s["upside_refused"]
    touch = {s["scene"]: upside(s) for s in faults if s["levels"]["behind"] == "touch"}
    gap = {s["scene"]: upside(s) for s in faults if s["levels"]["behind"] == "gap"}
    if not touch or not gap:
        return None
    return dict(
        passed=any(touch.values()) and not any(gap.values()), touch=touch, gap=gap
    )


def table(folders):
    scenes = sorted((scene_of(f) for f in folders), key=lambda s: s["scene"])
    print(
        "| scene | behind, face, size | kept / left out | found | wrong | upside down (accepted, refused) |"
        " other cases wrong | render s |"
    )
    print("| --- | --- | --- | --- | --- | --- | --- | --- |")
    for s in scenes:
        v = s["levels"]
        print(
            f"| {s['scene']} | {v['behind']}, {v['face']}, {v['size']} |"
            f" {s['photos'] - s['left_out']} / {s['left_out']} | {s['found']} | {s['wrong']} |"
            f" {s['upside_found']}, {s['upside_refused']} | {s['extra_wrong']} of {s['extra']} |"
            f" {sum(s['seconds'].values()):.0f} |"
        )
    print(
        "\n| scene (median of its photos) |",
        " | ".join(noise.REAL),
        "| render noise | samples |",
    )
    print("| --- |" + " --- |" * (len(noise.REAL) + 2))
    print(
        "| real photos |",
        " | ".join(f"{a} to {b}" for a, b in noise.REAL.values()),
        "| | |",
    )
    for s in scenes:
        cells = []
        for k, (lo, hi) in noise.REAL.items():
            x = s["stats"][k]
            mark = "" if x is not None and lo <= x <= hi else " (outside)"
            cells.append(f"{x:.2f}{mark}" if x is not None else "-")
        print(
            f"| {s['scene']} |",
            " | ".join(cells),
            f"| {s['render_noise']:.2f} | {s['samples']} |",
        )
    for s in scenes:
        print(
            f"\n{s['scene']}: seconds {s['seconds']}; refusals {dict(s['reasons'])};"
            f" other cases wrong {dict(s['extra_cases'])}"
        )
    rule = stop_rule(scenes)
    if rule:
        print(
            f"\nStop rule: {'passed' if rule['passed'] else 'TRIGGERED'}; upside-down readings per scene:"
            f" touching {rule['touch']}, gap {rule['gap']}"
        )
    return scenes, rule


def main():
    command, *args = sys.argv[1:]
    if command == "stats":
        stats(*args)
    elif command == "table":
        table(args)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""What the finder made of the rendered scenes, and whether the made photos are like the real ones.

python summary.py stats PHOTOS READ OUT     # per photo noise and plainness of the decoded photos (render_pilot.sim.ts
                                            # with PIXELS set), beside the facts, shots and rows of one scene
python summary.py table [--expected JSON] SCENE_DIR...
                                            # Markdown of the scenes; of the twins, the regression check (exit 1: failed).
                                            # JSON: the names of the scenes that must have a reading; while one has none
                                            # the summary is incomplete, with no pass/fail verdict (exit 1)

A SCENE_DIR holds facts.json (render.py), shots.json (shots.py), pilot.json (the finder's rows) and stats.json."""

import collections
import json
import os
import shutil
import sys

import numpy as np

import noise
import shots
import stage
import twin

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
    facts, made = load(out, "facts.json"), {}
    plan = stage.card_of(facts["draw"])
    turned = facts["draw"].get("turned", False)
    for file in sorted(os.listdir(photos)):
        # a scene without a readable card has no patches to measure
        if not file.endswith(".truth.json") or facts["draw"].get("what"):
            continue
        name = file.replace(".truth.json", "")
        truth = load(photos, file)
        size = load(read, f"{name}.json")
        rgba = np.fromfile(os.path.join(read, f"{name}.rgba"), "u1")
        rgb = rgba.reshape(size["h"], size["w"], 4)[..., :3]
        made[name] = noise.photo_stats(rgb, truth["corners"], plan, turned)
    with open(os.path.join(out, "stats.json"), "w") as f:
        json.dump(made, f, indent=1)
    shutil.copy(os.path.join(read, "pilot.json"), out)


def top_face(camera, plan, offset=(0, 0, 0)):
    """The far edge of the card's top face, left then right, in the app's pixel convention; `offset`: of a second
    card."""
    depth, height = plan["size"]["depth"], plan["height"]
    points = np.array([(0, depth, height), (plan["width"], depth, height)]) + offset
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
    plan, truth = stage.card_of(facts["draw"]), facts["truth"]
    what = facts["draw"].get("what")
    faces = [(truth["corners"], top_face(facts["camera"], plan))]
    if "second" in truth:
        offset = (plan["width"] + stage.GAP_TWO, -8, 0)
        faces.append((truth["second"], top_face(facts["camera"], plan, offset)))
    # of two cards, a reading of either the right way up is not wrong
    unreadable = what if len(faces) == 1 else None
    upside = lambda r: not unreadable and upside_down(r, *faces[r.get("card", 0)])
    median = lambda k: float(np.median([v[k] for v in made.values()])) if made else None
    return dict(
        scene=facts["scene"]["scene"],
        levels=facts["scene"].get("levels"),
        what=what,
        photos=len(shots),
        rows=len(rows),
        left_out=sum(s["left_out"] for s in shots),
        redraws=facts["draw"].get("redraws", 0),
        dim=facts["draw"].get("dim", 0),
        white_out=sum(not s.get("in_range", True) for s in shots),
        render_noise=float(np.median([s["render_noise"] for s in shots])),
        samples=facts["samples"],
        found=len(accepted),
        # without a readable card every acceptance is wrong
        wrong=len(accepted)
        if unreadable
        else sum(r["fit"]["mm"] > TOLERANCE_MM or upside(r) for r in accepted),
        # accepted outlines the colour reading then refused; found and wrong above count them all the same
        colour_refused=collections.Counter(
            r["colourRefused"] for r in rows if "colourRefused" in r
        ),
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


def regression(scenes):
    """The check of twin.py's twins: at least three of the failing photos' twins must be read upside down somewhere
    and the gap twin nowhere. None unless all eight are there."""
    upside = {s["scene"]: s["upside_found"] + s["upside_refused"] for s in scenes}
    if not set(twin.NAMES) <= set(upside):
        return None
    failing = {n: upside[n] for n in twin.FAILING}
    passed = sum(v > 0 for v in failing.values()) >= 3 and upside[twin.GAP] == 0
    return dict(passed=passed, failing=failing, gap=upside[twin.GAP])


def verdict(s):
    """What a scene counts as. Without a row of a photo that was not left out, it has no reading. With fewer than shots.CLEAN clean photos (and any left out for noise) it is not judged,
    neither found nor missed. Else a scene with a readable card is found if most of its clean photos are; one without
    is "no card", and counts by its wrong acceptances alone."""
    clean = s["photos"] - s["left_out"]
    if not s["rows"] and clean:
        return "no reading"
    if s["left_out"] and clean < shots.CLEAN:
        return "not judged"
    if s["what"]:
        return "no card"
    return "found" if 2 * s["found"] > clean else "missed"


def counts(scenes):
    """{kind of scene: {verdict: scenes}} of the listed scenes, and under "wrong" those with any wrong acceptance,
    judged or not."""
    out = {}
    for s in scenes:
        if not s["levels"]:
            continue
        kind = s["scene"].split("-")[1].rstrip("0123456789")
        c = out.setdefault(kind, collections.Counter())
        c[verdict(s)] += 1
        c["wrong"] += s["wrong"] > 0
        c["colour refused"] += sum(s["colour_refused"].values())
    return out


def unread(name):
    """A listed scene without a scene folder, as far as the table and counts need it."""
    return dict(
        scene=name,
        absent=True,
        levels=name.startswith(("dev-", "locked-")),
        photos=1,
        rows=0,
        left_out=0,
        wrong=0,
        colour_refused={},
    )


def table(folders, expected=()):
    scenes = [scene_of(f) for f in folders]
    read = {s["scene"] for s in scenes}
    scenes += [unread(name) for name in expected if name not in read]
    scenes.sort(key=lambda s: s["scene"])
    incomplete = [s["scene"] for s in scenes if verdict(s) == "no reading"]
    if incomplete:
        print(
            f"**INCOMPLETE: {len(incomplete)} of {len(scenes)} expected scenes have no reading"
            f" ({', '.join(incomplete)}). No pass/fail verdict until each is re-run.**\n"
        )
    print(
        "| scene | behind, face, size | kept / left out | verdict | found | wrong | colour refused |"
        " upside down (accepted, refused) | other cases wrong | render s |"
    )
    print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    for s in scenes:
        if s.get("absent"):
            print(f"| {s['scene']} | - | - | no reading |" + " - |" * 6)
            continue
        v = s["levels"]
        named = f"{v['behind']}, {v['face']}, {v['size']}" if v else "twin"
        named = s["what"] or named
        print(
            f"| {s['scene']} | {named} |"
            f" {s['photos'] - s['left_out']} / {s['left_out']} | {verdict(s)} | {s['found']} | {s['wrong']} |"
            f" {sum(s['colour_refused'].values())} |"
            f" {s['upside_found']}, {s['upside_refused']} | {s['extra_wrong']} of {s['extra']} |"
            f" {sum(s['seconds'].values()):.0f} |"
        )
    for kind, c in sorted(counts(scenes).items()):
        print(
            f"\n{kind}: {c['found']} found, {c['missed']} missed, {c['no card']} without a card judged,"
            f" {c['not judged']} not judged; {c['wrong']} with a wrong acceptance;"
            f" {c['colour refused']} photos found whose colour reading refused"
            + (f"; {c['no reading']} with no reading" if c["no reading"] else "")
        )
    scenes_read = [s for s in scenes if not s.get("absent")]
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
    for s in scenes_read:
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
    for s in scenes_read:
        print(
            f"\n{s['scene']}: scene drawn again {s['redraws']} times ({s['dim']} for exposure); photos with the white out of range"
            f" {s['white_out']}; seconds {s['seconds']}; refusals {dict(s['reasons'])};"
            f" other cases wrong {dict(s['extra_cases'])};"
            f" colour reading refused {dict(s['colour_refused'])}"
        )
    check = None if incomplete else regression(scenes)
    if check:
        print(
            f"\nRegression check: {'passed' if check['passed'] else 'FAILED'}; upside-down readings of the failing"
            f" photos' twins {check['failing']}, of the gap twin {check['gap']}"
        )
    return scenes, check


def main():
    command, *args = sys.argv[1:]
    if command == "stats":
        stats(*args)
    elif command == "table":
        expected = []
        if args[:1] == ["--expected"]:
            expected, args = json.loads(args[1]), args[2:]
        # a pattern that matched no folder stays as it is
        scenes, check = table([a for a in args if os.path.exists(a)], expected)
        if any(verdict(s) == "no reading" for s in scenes):
            raise SystemExit(1)
        if check and not check["passed"]:
            raise SystemExit(1)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()

"""Her PC, inside the portable Blender: check that the graphics card gives the processor's known values, then render
the first real scenes (CYCLES.md, "Owner's decision"). Everything is written to ../results; nothing is sent anywhere.

blender -b --factory-startup -P app/run.py [-- --device CPU] [--check-only] [--samples N]
--device CPU and the other two are for testing this folder; she runs it without any."""

import json
import os
import platform
import sys
import tempfile
import time
import traceback

import numpy as np

APP = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(APP)
sys.path.insert(0, APP)

import cards as cd  # noqa: E402
import check  # noqa: E402
import furnace  # noqa: E402
import scene as sc  # noqa: E402

RESULTS, WORK = os.path.join(ROOT, "results"), os.path.join(ROOT, "work")
SEEDS, FIRST, T15 = 16, 101, 2.131
LIMIT, SE_LIMIT = 0.003, 0.001
# the first real scenes: fine samples per pixel (CYCLES.md) and samples per part
SCENES, SAMPLES, BATCH = ("card_0056", "t1_0048", "t1_0052"), 1024, 16
# a part of the card crop with two plastics in one block and ridges, decoded pixels within the crop
CARD_PATCH = (20, 30, 40, 40)


def say(text):
    print(text, file=sys.stderr, flush=True)


def head(adapters):
    """The first lines of the screen and of result.txt."""
    return [f"Graphics card: {cd.name(a)}" for a in adapters] or [
        "Graphics card: not known to this program"
    ]


def note(text):
    """Appends a line to results/result.txt."""
    os.makedirs(RESULTS, exist_ok=True)
    with open(os.path.join(RESULTS, "result.txt"), "a") as f:
        f.write(text + "\n")


def write(name, data):
    os.makedirs(RESULTS, exist_ok=True)
    with open(os.path.join(RESULTS, name), "w") as f:
        json.dump(data, f, indent=1)


def machine(cards, adapters):
    """Processor, memory and graphics card; nothing else about the computer."""
    memory = None
    if platform.system() == "Windows":
        import ctypes

        kb = ctypes.c_ulonglong()
        ctypes.windll.kernel32.GetPhysicallyInstalledSystemMemory(ctypes.byref(kb))
        memory = round(kb.value / 1024**2)
    return dict(
        graphics=cards,
        adapters=adapters,
        processor=platform.processor(),
        cores=os.cpu_count(),
        memory_gb=memory,
    )


def measure(kind, name, tmp, hiprt):
    """SEEDS renders of one test scene on `kind`: a list of values per region."""
    if name in ("slab-white", "slab-black"):
        case = next(
            c
            for c in check.cases("slabs")
            if c["name"] == ("white6mm-ch1" if name == "slab-white" else "slab3")
        )
        scene, regions = check.cycles_scene(case, 0), check.REGIONS["slab"]
    elif name in ("seam-white", "seam-dark"):
        case = next(
            c
            for c in check.cases("white" if name == "seam-white" else "dark")
            if c["name"].endswith("ch1")
        )
        scene, regions = check.cycles_scene(case, 0), check.REGIONS[case["kind"]]
        if name == "seam-white":  # twice the deciding runs' samples, so that 16 seeds keep its error below the limit
            case = dict(case, spp=2048)
    elif name == "rough-furnace":
        scene, case = furnace.slab(0.2, "MULTI_GGX", 768, 0)
        furnace.look(scene, "out", 0)
        regions = dict(all=(0, 16))
    else:
        with open(os.path.join(APP, "scenes", "card_0056.json")) as f:
            spec = json.load(f)
        scene = sc.build(spec, 0.2, tmp)
        cam = spec["camera"]
        x, y = cam["crop"][0] + CARD_PATCH[0], cam["crop"][1] + CARD_PATCH[1]
        sc.film(
            scene, spec, cam["width"], cam["height"], cam["f"], (x, y, *CARD_PATCH[2:])
        )
        case, regions = dict(spp=4096), dict(all=(0, CARD_PATCH[2]))
    use(scene, kind, hiprt)
    values, start = [], time.time()
    for k in range(SEEDS):
        image = sc.shot(scene, FIRST + k, case["spp"], tmp)[
            ..., 1 if name == "card-patch" else 0
        ]
        values.append([float(image[:, a:b].mean()) for a, b in regions.values()])
        spent = time.time() - start
        if spent > 120 and k + 1 < SEEDS:  # only the long check: say it is alive
            left = spent / (k + 1) * (SEEDS - k - 1) / 60
            say(f"   {k + 1} of {SEEDS}, about {left:.0f} minutes left in this check")
    return list(regions), values


def use(scene, kind, hiprt):
    cards = sc.device(scene, kind)
    if kind != "CPU":
        preferences().use_hiprt = hiprt
    return cards


def preferences():
    import bpy

    return bpy.context.preferences.addons["cycles"].preferences


def ray_tracing_settings(kind):
    """The values of hardware ray tracing to try, Blender's own first. One during whose check Blender died (or the
    window was closed) comes last."""
    if kind == "CPU":
        return [False]
    first = bool(preferences().use_hiprt)
    order = [first, not first]
    mark = os.path.join(RESULTS, "trying.json")
    if os.path.exists(mark):
        with open(mark) as f:
            order.sort(key=lambda v, bad=json.load(f)["hardware_ray_tracing"]: v == bad)
    return order


def check_until_passed(kind, tmp):
    """The check with each ray tracing setting until one passes; only that one renders."""
    tries = []
    for hiprt in ray_tracing_settings(kind):
        if kind != "CPU":
            say(f"Checking with hardware ray tracing {'on' if hiprt else 'off'} ...")
            write("trying.json", dict(hardware_ray_tracing=hiprt))
        rows = card_check(kind, hiprt, tmp)
        tries.append(dict(hardware_ray_tracing=hiprt, rows=rows))
        if all(r["ok"] for r in rows):
            break
    mark = os.path.join(RESULTS, "trying.json")
    if os.path.exists(mark):
        os.remove(mark)
    ok = all(r["ok"] for r in tries[-1]["rows"])
    return dict(passed=ok, device=kind, tries=tries, hardware_ray_tracing=hiprt)


def verdicts(name, regions, values, expected):
    out = []
    v = np.array(values)
    mean, se = v.mean(0), v.std(0, ddof=1) / np.sqrt(len(v)) / v.mean(0)
    for i, region in enumerate(regions):
        want = expected[name][region]
        diff = mean[i] / want["value"] - 1
        half = T15 * np.hypot(se[i], want["se"]) * (1 + diff)
        ok = bool(abs(diff) + half <= LIMIT and se[i] <= SE_LIMIT)
        out.append(
            dict(
                scene=name,
                region=region,
                value=float(mean[i]),
                expected=want["value"],
                diff_percent=float(100 * diff),
                half_percent=float(100 * half),
                ok=ok,
            )
        )
    return out


def card_check(kind, hiprt, tmp):
    with open(os.path.join(APP, "expected.json")) as f:
        expected = json.load(f)
    rows = []
    for k, name in enumerate(expected):
        say(f"Check {k + 1} of {len(expected)}: {name} ...")
        start = time.time()
        regions, values = measure(kind, name, tmp, hiprt)
        rows += verdicts(name, regions, values, expected)
        for r in rows[-len(regions) :]:
            say(
                f"   {r['region']}: {r['diff_percent']:+.2f} % {'ok' if r['ok'] else 'NOT OK'} ({time.time() - start:.0f} s)"
            )
    return rows


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    kind = args[args.index("--device") + 1] if "--device" in args else "HIP"
    for line in head(ADAPTERS):
        say(line)
    import bpy

    probe = check.cycles_scene(
        dict(kind="slab", depth=1.0, mat=dict(sigma=1.0, albedo=0.5), spp=1), 0
    )
    for name in ("max_bounces", "volume_bounces"):
        setattr(probe.cycles, name, check.CAP)
        assert getattr(probe.cycles, name) == check.CAP, (
            "the bounce limit of this Blender copy is not raised"
        )
    try:
        cards = sc.device(probe, kind)
    except RuntimeError as error:
        raise RuntimeError(cd.why_unusable(ADAPTERS) or str(error)) from error
    say(f"Rendering on: {', '.join(cards)}")
    write(
        "machine.json",
        dict(machine(cards, ADAPTERS), blender=bpy.app.version_string),
    )
    with tempfile.TemporaryDirectory() as tmp:
        passed = os.path.join(RESULTS, "check.json")
        old = None
        if os.path.exists(passed):
            with open(passed) as f:
                old = json.load(f)
        if not (old and old["passed"]):
            old = check_until_passed(kind, tmp)
            write("check.json", old)
        if not old["passed"]:
            raise RuntimeError(
                "The graphics card did not give the expected values. Nothing was rendered."
            )
    if kind != "CPU":
        preferences().use_hiprt = old["hardware_ray_tracing"]
        note(
            f"Check passed with hardware ray tracing {'on' if old['hardware_ray_tracing'] else 'off'}."
        )
    say(
        "The graphics card gives the expected values. Rendering the pictures; closing the window is safe."
    )
    if "--check-only" in args:
        return
    for name in SCENES:
        with open(os.path.join(APP, "scenes", f"{name}.json")) as f:
            spec = json.load(f)
        out = os.path.join(RESULTS, name)
        if os.path.exists(os.path.join(out, "facts.json")):
            continue
        samples = (
            int(args[args.index("--samples") + 1]) if "--samples" in args else SAMPLES
        )
        sc.run(
            spec,
            out,
            samples=samples,
            batch=BATCH,
            kind=kind,
            log=lambda s, n=name: say(f"{n}: {s}"),
            work=os.path.join(WORK, name),
        )
    note("Done.")
    say("Done. Please send back the folder named results.")


ADAPTERS = cd.adapters()
for stale in ("result.txt", "error.txt"):
    if os.path.exists(os.path.join(RESULTS, stale)):
        os.remove(os.path.join(RESULTS, stale))
for first in head(ADAPTERS):
    note(first)
try:
    main()
except Exception:
    text = traceback.format_exc()
    for private in (ROOT, os.path.expanduser("~"), tempfile.gettempdir()):
        text = text.replace(private, "...")
    os.makedirs(RESULTS, exist_ok=True)
    with open(os.path.join(RESULTS, "error.txt"), "w") as f:
        f.write("\n".join(head(ADAPTERS)) + "\n\n" + text)
    note("STOPPED. " + text.strip().splitlines()[-1])
    say("")
    say("STOPPED. " + text.strip().splitlines()[-1])
    say("Nothing else was tried. Please send back the folder named results.")
    raise SystemExit(1)

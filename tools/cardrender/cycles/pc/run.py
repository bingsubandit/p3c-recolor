"""The folder for the owner's PC, run by the portable Blender's own Python (CYCLES.md, "Owner's decision"). Each way of
starting it first checks that the graphics card gives the processor's known values; then

--time   (the default, run.bat) times the straight-on detection scene: seconds a sample for the whole picture,
--batch  (batch.bat) renders the scenes of batch.json as sums on disk, and goes on where it was after a stop.

Everything is written to results/; nothing is sent anywhere.

The scenes are those of the Linux route (detect/views.py), built and shot by its functions, at its size.

blender -b --factory-startup -P tools/cardrender/cycles/pc/run.py [-- --time|--batch|--check-only] [--device CPU]
For testing the folder only: --device CPU, --minutes M, --list FILE, --skip-check (processor only)."""

import hashlib
import inspect
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
import traceback

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CARDRENDER = os.path.abspath(os.path.join(HERE, "..", ".."))
ROOT = os.path.abspath(os.path.join(CARDRENDER, "..", ".."))
# site/ holds scipy, which the scene modules use and Blender's Python lacks
for folder in (
    "site",
    *(os.path.join(CARDRENDER, d) for d in ("cycles", "render", "detect")),
):
    sys.path.append(os.path.join(ROOT, folder))
sys.path.insert(0, HERE)

import blocks  # noqa: E402
import cards as cd  # noqa: E402
import check_scenes as check  # noqa: E402
import furnace  # noqa: E402
import scene as sc  # noqa: E402
import sums  # noqa: E402

import assets  # noqa: E402
import stage  # noqa: E402
import views  # noqa: E402

RESULTS, ASSETS = os.path.join(ROOT, "results"), os.path.join(ROOT, "assets")
SEEDS, FIRST, T15 = 16, 101, 2.131
LIMIT, SE_LIMIT = 0.003, 0.001
# a part of the card crop with two plastics in one block and ridges, decoded pixels within the crop
CARD_PATCH = (20, 30, 40, 40)
CARD_SCENE = os.path.join(CARDRENDER, "render", "scenes", "card_0056.json")
CARD_ALPHA, CARD_SPP = 0.2, 4096
# the timing test: minutes of sampling, the longest part (samples), seconds a part aims at, decoded pixels kept
# around the card in its sums
MINUTES, TIME_PART, PART_SECONDS, MARGIN = 5.0, 4, 20.0, 100
# a batch: samples a part, and the sample counts whose pictures are kept (the plan's step P3)
PART, KEEP = 4, (128, 256, 512, 1024)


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


def card_patch_scene():
    """A hash of what the card patch renders: the scene file (its materials included), its meshes and material grid as
    built from it, the roughness, window and samples, and the source of what makes the shaders and render settings.
    expected.json holds it beside the value measured with them."""
    with open(CARD_SCENE) as f:
        spec = json.load(f)
    what = dict(spec=spec, alpha=CARD_ALPHA, patch=CARD_PATCH, spp=CARD_SPP)
    what.update(constants=[blocks.N_REFR, check.IOR, check.CAP, sc.SENSOR_MM])
    h = hashlib.sha256(json.dumps(what, sort_keys=True).encode())
    for made_by in (
        check.cycles_scene,
        sc.add_mesh,
        sc.surface_material,
        sc.volume,
        sc.build,
        sc.film,
        sc.shot,
    ):
        h.update(inspect.getsource(made_by).encode())
    with tempfile.TemporaryDirectory() as tmp:
        for part in blocks.build(spec, tmp):
            h.update(part["grid"].astype("<i4").tobytes())
        for name in sorted(os.listdir(tmp)):
            verts, faces = sc.read_ply(os.path.join(tmp, name))
            # to 0.1 um: the last bits of a float are not the scene
            h.update(np.round(verts * 1e4).astype("<i8").tobytes())
            h.update(faces.astype("<i4").tobytes())
    return h.hexdigest()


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
        with open(CARD_SCENE) as f:
            spec = json.load(f)
        scene = sc.build(spec, CARD_ALPHA, tmp)
        cam = spec["camera"]
        x, y = cam["crop"][0] + CARD_PATCH[0], cam["crop"][1] + CARD_PATCH[1]
        sc.film(
            scene, spec, cam["width"], cam["height"], cam["f"], (x, y, *CARD_PATCH[2:])
        )
        case, regions = dict(spp=CARD_SPP), dict(all=(0, CARD_PATCH[2]))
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
    with open(os.path.join(HERE, "expected.json")) as f:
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


def announce_sleep(minutes):
    """A warning where Windows would sleep before the work is done. Nothing is changed."""
    if platform.system() != "Windows":
        return
    try:
        text = subprocess.run(
            ["powercfg", "/query", "SCHEME_CURRENT", "SUB_SLEEP", "STANDBYIDLE"],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=60,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return
    # the labels are in Windows' language: the last two numbers are the times when plugged in and on battery, seconds
    values = [int(v, 16) for v in re.findall(r"0x[0-9a-fA-F]+", text)]
    if len(values) < 2:
        return
    after = values[-2]
    if after and after < minutes * 60:
        say("")
        say(
            f"NOTE: this PC goes to sleep after {after // 60} minutes without use, and then this stops."
        )
        say(
            "Before you leave it: Settings > System > Power > Sleep: set 'Never' (and back again later)."
        )
        say("")


class Memory:
    """The most graphics memory this process holds, as Windows counts it, read once a second beside the render by a
    PowerShell of its own (the render keeps this Python busy)."""

    SCRIPT = (
        "$peak=0; while (Get-Process -Id {pid} -ErrorAction SilentlyContinue) {{ "
        "$now = (Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction "
        "SilentlyContinue | Where-Object Name -like 'pid_{pid}_*' | Measure-Object DedicatedUsage -Sum).Sum; "
        "if ($now -gt $peak) {{ $peak=$now; Set-Content -Path '{out}' -Value $peak }}; Start-Sleep 1 }}"
    )

    def __init__(self, tmp):
        self.out, self.process = os.path.join(tmp, "memory.txt"), None
        if platform.system() == "Windows":
            script = self.SCRIPT.format(
                pid=os.getpid(), out=self.out.replace("'", "''")
            )
            self.process = subprocess.Popen(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )

    def stop(self):
        """Megabytes, None where Windows gave no figure."""
        if self.process is None:
            return None
        self.process.terminate()
        self.process.wait()
        if not os.path.exists(self.out):
            return None
        with open(self.out, encoding="utf-8-sig") as f:
            return round(int(f.read().strip() or 0) / 2**20) or None


class Picture:
    """One detection scene (detect/views.py) ready to render."""

    def __init__(self, name, kind, hiprt, scale, tmp):
        self.name, self.scale, self.tmp = name, scale, tmp
        self.draw, self.spec = views.specification(name)
        for asset in {self.draw["hdri"], self.draw["ground"]}:
            suffix = ".hdr" if asset in assets.HDRIS else ".jpg"
            if not os.path.exists(os.path.join(ASSETS, asset + suffix)):
                raise RuntimeError(
                    f"The folder is not complete: assets/{asset}{suffix} is missing. Unpack it again."
                )
        self.blender = views.prepare(
            self.draw, self.spec, tmp, folder=ASSETS, kind=kind
        )
        self.cards = use(self.blender, kind, hiprt)
        self.blender.render.use_persistent_data = True
        self.blender.render.image_settings.exr_codec = "NONE"

    def render(self, seed, samples):
        """{light group: mean picture}."""
        get = views.shoot(self.blender, self.spec, self.tmp, samples, seed, self.scale)
        return {g: get(f"Combined_{g}") for g in stage.GROUPS}

    def facts(self, samples, seeds, seconds):
        """As views.run writes them, so that its readers take these pictures."""
        seed = seeds[0] - self.draw["seed"]
        facts = views.facts_of(self.draw, self.spec, samples, seed, self.scale, seconds)
        return dict(facts, seeds=seeds)


def save_groups(folder, groups, facts):
    """groups.npz and facts.json; facts.json last, its presence says both are whole."""
    os.makedirs(folder, exist_ok=True)
    temporary = os.path.join(folder, "groups.part.npz")
    np.savez_compressed(temporary, **{g: v.astype("f2") for g, v in groups.items()})
    os.replace(temporary, os.path.join(folder, "groups.npz"))
    with open(os.path.join(folder, "facts.json.part"), "w") as f:
        json.dump(facts, f, indent=1)
    os.replace(
        os.path.join(folder, "facts.json.part"), os.path.join(folder, "facts.json")
    )


def around_card(spec, scale):
    """[x0, y0, x1, y1] in the picture's pixels: the card and MARGIN decoded pixels around it."""
    corners = np.array(spec["truth"]["corners"])
    lo = np.maximum((corners.min(0) - MARGIN) * scale, 0).astype(int)
    size = np.array([spec["camera"]["width"], spec["camera"]["height"]]) * scale
    hi = np.minimum((corners.max(0) + MARGIN) * scale, size).astype(int)
    return [int(lo[0]), int(lo[1]), int(hi[0]), int(hi[1])]


def time_test(kind, hiprt, minutes, tmp):
    """Sample the line scene for `minutes`; sums after 4, 8, 16, ... samples are kept, so that noise against the
    sample count can be measured from them."""
    out = os.path.join(RESULTS, "time")
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    memory = Memory(tmp)
    say("")
    say("Timing test. 1. Building the scene, about a minute ...")
    start = time.time()
    scale = views.SCALE
    picture = Picture("line", kind, hiprt, scale, tmp)
    build = time.time() - start
    say(f"   built in {build:.0f} s")
    say(
        "2. The first sample. The program for the card is loaded or compiled now: this can take several"
    )
    say("   minutes with NOTHING new on the screen. Leave the window open.")
    box = around_card(picture.spec, scale)
    seeds, total, done, rows, keep = [], None, 0, [], TIME_PART

    def add(samples):
        nonlocal total, done
        seed = sums.seed_of(picture.draw["seed"], len(seeds))
        begun = time.time()
        part = picture.render(seed, samples)
        spent = time.time() - begun
        total = {
            g: v.astype("f4") * samples + (total[g] if total else 0)
            for g, v in part.items()
        }
        seeds.append(seed)
        done += samples
        return spent

    first = add(1)
    say(f"   first sample after {first:.0f} s")
    say(f"3. Sampling for {minutes:g} minutes ...")
    begun, each = time.time(), first
    while True:
        samples = max(1, min(TIME_PART, round(PART_SECONDS / each), keep - done))
        spent = add(samples)
        each = spent / samples
        rows.append(dict(samples=samples, seconds=spent))
        if done == keep:
            x0, y0, x1, y1 = box
            np.savez_compressed(
                os.path.join(out, f"sum_{done:05d}.npz"),
                **{g: (v[y0:y1, x0:x1] / done).astype("f2") for g, v in total.items()},
            )
            keep *= 2
        left = minutes - (time.time() - begun) / 60
        say(
            f"   {done} samples, {each:.2f} s each, about {max(left, 0):.0f} minutes left"
        )
        if left <= 0:
            break
    sampled = sum(r["samples"] for r in rows)
    seconds_each = sum(r["seconds"] for r in rows) / sampled
    say("4. Saving ...")
    save_groups(
        out,
        {g: v / done for g, v in total.items()},
        picture.facts(
            done,
            seeds,
            dict(build=build, render=first + sum(r["seconds"] for r in rows)),
        ),
    )
    report = dict(
        scene="line",
        width=int(picture.spec["camera"]["width"] * scale),
        height=int(picture.spec["camera"]["height"] * scale),
        seconds_per_sample=seconds_each,
        samples_timed=sampled,
        first_sample_seconds=first,
        build_seconds=build,
        peak_graphics_memory_mb=memory.stop(),
        device=picture.cards,
        hardware_ray_tracing=hiprt,
        sums_crop=box,
        parts=rows,
    )
    write(os.path.join("time", "time.json"), report)
    peak = report["peak_graphics_memory_mb"]
    note(f"Seconds per sample, whole picture: {seconds_each:.3f} ({sampled} samples)")
    note(f"First sample after: {first:.0f} s")
    note(f"Peak graphics memory: {f'{peak} MB' if peak else 'Windows gave no figure'}")
    say("")
    say(
        f"Done: {seconds_each:.2f} seconds a sample. Please send back the folder named results."
    )


def batch(kind, hiprt, path, tmp):
    """Every scene of the list up to its sample count."""
    with open(path) as f:
        todo = json.load(f)
    keep = todo.get("keep", KEEP)
    free = shutil.disk_usage(ROOT).free / 2**30
    if free < 5:
        say(f"NOTE: only {free:.1f} GB free on this disk; a scene needs up to 2 GB.")
    for k, job in enumerate(todo["scenes"]):
        name, target = job["scene"], job["samples"]
        part, scale = job.get("batch", PART), job.get("scale", views.SCALE)
        out = os.path.join(RESULTS, job.get("folder", name.replace(":", "-")))
        say(f"Scene {k + 1} of {len(todo['scenes'])}: {name}, up to {target} samples.")
        state = os.path.join(out, "state.npz")
        final = os.path.join(out, "facts.json")
        if os.path.exists(final):
            with open(final) as f:
                if json.load(f)["samples"] >= target:
                    say("   already done")
                    continue
        os.makedirs(out, exist_ok=True)
        for old in os.listdir(out):  # what a death in the middle of a write left
            if old.endswith(".part"):
                os.remove(os.path.join(out, old))
        say(
            "   building the scene, about a minute; the first part may then show nothing for several minutes"
        )
        picture = Picture(name, kind, hiprt, scale, tmp)
        base = picture.draw["seed"] + job.get("seed_offset", 0)
        facts = dict(draw=picture.draw, scale=scale, batch=part)
        begun = [time.time(), len(sums.load(state, facts)[1])]
        if begun[1]:
            say(f"   going on after {begun[1] * part} samples")

        def on_part(total, done, picture=picture, out=out, base=base):
            seeds = [sums.seed_of(base, i) for i in range(done // part)]
            means = {g: v / done for g, v in total.items()}
            if done in keep and not os.path.exists(
                os.path.join(out, str(done), "facts.json")
            ):
                save_groups(
                    os.path.join(out, str(done)), means, picture.facts(done, seeds, {})
                )
            if done >= target:
                save_groups(out, means, picture.facts(done, seeds, {}))
            new = done // part - begun[1]
            if new:
                left = (
                    (time.time() - begun[0]) / new * max(target - done, 0) / part / 60
                )
                say(
                    f"   {done} of {target} samples, about {left:.0f} minutes left for this scene"
                )

        sums.run(state, facts, picture.render, target, base, on_part)
    note("Batch done.")
    say("Done. Please send back the folder named results.")


def option(args, name, default=None):
    return args[args.index(name) + 1] if name in args else default


def checked(kind, tmp):
    """The check of the card: a passed one of this same card is taken over, else it runs now."""
    path = os.path.join(RESULTS, "check.json")
    if os.path.exists(path):
        with open(path) as f:
            old = json.load(f)
        if old["passed"] and old["device"] == kind and old.get("adapters") == ADAPTERS:
            return old
    how_long = "about an hour" if kind == "CPU" else "a few minutes"
    say(f"First the check of the card against known values ({how_long}).")
    result = dict(check_until_passed(kind, tmp), adapters=ADAPTERS)
    write("check.json", result)
    return result


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    kind = option(args, "--device", "HIP")
    if "--skip-check" in args and kind != "CPU":
        raise RuntimeError("The check of the card cannot be skipped.")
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
    batching = "--batch" in args
    announce_sleep(24 * 60 if batching else 30)

    def no_download(url):
        raise RuntimeError(
            "The folder is not complete: a background picture is missing. Unpack it again."
        )

    assets._get = no_download
    with tempfile.TemporaryDirectory() as tmp:
        if "--skip-check" in args:
            hiprt = False
        else:
            result = checked(kind, tmp)
            if not result["passed"]:
                raise RuntimeError(
                    "The graphics card did not give the expected values. Nothing was rendered."
                )
            hiprt = result["hardware_ray_tracing"]
            if kind != "CPU":
                note(
                    f"Check passed with hardware ray tracing {'on' if hiprt else 'off'}."
                )
            say("The check passed. Closing the window is safe.")
        if "--check-only" in args:
            return
        if batching:
            batch(
                kind,
                hiprt,
                option(args, "--list", os.path.join(ROOT, "batch.json")),
                tmp,
            )
        else:
            time_test(
                kind,
                hiprt,
                float(option(args, "--minutes", MINUTES)),
                tmp,
            )


if __name__ == "__main__":  # also how Blender runs it; a test imports the module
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

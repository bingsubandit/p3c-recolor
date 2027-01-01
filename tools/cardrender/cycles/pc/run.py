"""The folder for the owner's PC, run by the portable Blender's own Python (CYCLES.md, "Owner's decision"). One start
(run.bat) does, in this order, and each step takes over what an earlier, stopped start already finished:

1. checks a device against known values: the graphics cards first (CONFIGS), the processor last; the first that gives
   them is used, and a device's check ends at its first scene that is not right,
2. times the straight-on detection scene (also when no device passed: seconds a sample for the whole picture),
3. renders the scenes of batch.json as sums on disk, on the device that passed.

Everything is written to results/, and packed beside run.bat (pack.py); nothing is sent anywhere. Ctrl+C stops after
the render in hand, with nothing lost.

The scenes are those of the Linux route (detect/views.py), built and shot by its functions, at its size.

blender -b --factory-startup -P tools/cardrender/cycles/pc/run.py
For testing the folder only: --try CPU[=expected.json],... (the devices, each with its own expected values), --list
FILE, --minutes M, --time-scale S, --skip-check (processor only), --save-every SECONDS, --keep-state."""

import hashlib
import inspect
import json
import os
import platform
import shutil
import signal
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
import pack  # noqa: E402
import scene as sc  # noqa: E402
import sums  # noqa: E402

import assets  # noqa: E402
import stage  # noqa: E402
import views  # noqa: E402

RESULTS, ASSETS = os.path.join(ROOT, "results"), os.path.join(ROOT, "assets")
SEEDS, FIRST, T15 = 16, 101, 2.131
LIMIT, SE_LIMIT = 0.003, 0.001
# The check's scenes render without roulette (min bounces at the cap): 5.3 rounds its survival chance to 16 bits on
# graphics cards, which darkens long paths. This one scene keeps roulette, to see that the fault is the one simulated
# (roulette.py). The batch keeps roulette too: its pictures are for detection only.
FAULT_SCENE = "slab-white-roulette"
NOTE = (
    "white up to 0.43 % too dark on graphics cards; for detection only, not for colour"
)
# a part of the card crop with two plastics in one block and ridges, decoded pixels within the crop
CARD_PATCH = (20, 30, 40, 40)
CARD_SCENE = os.path.join(CARDRENDER, "render", "scenes", "card_0056.json")
CARD_ALPHA, CARD_SPP = 0.2, 4096
# the timing test: minutes of sampling, the longest part (samples), seconds a part aims at, decoded pixels kept
# around the card in its sums
MINUTES, TIME_PART, PART_SECONDS, MARGIN = 5.0, 4, 20.0, 100
# a batch: samples a part, and the sample counts whose pictures are kept (the plan's step P3)
PART, KEEP = 4, (128, 256, 512, 1024)
# the running sum of a scene is written at most this often (seconds), and at every stop and end
SAVE_EVERY = 60.0
# the devices in the order they are tried: (Blender's name, hardware ray tracing)
CONFIGS = (
    ("HIP", True),
    ("HIP", False),
    ("OPTIX", False),
    ("CUDA", False),
    ("CPU", False),
)
# a check of a device that ended without a result this often (Blender died, or the window was closed) is given up
UNFINISHED = 3
# bytes a picture of all light groups takes on disk and a running sum, for the free space needed
PICTURE_BYTES, STATE_BYTES = 140e6, 600e6

STOP = []


class ScenesFailed(Exception):
    """Some scenes of the batch failed; run.bat starts again, and only they are rendered."""


class Stopped(BaseException):
    """Ctrl+C. Not an Exception: nothing that goes on after a failure catches it."""


def check_stop():
    if STOP:
        raise Stopped()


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
    path = os.path.join(RESULTS, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "w") as f:
        json.dump(data, f, indent=1)
    os.replace(path + ".part", path)


def read(name):
    """A file that write() made, None if there is none."""
    path = os.path.join(RESULTS, name)
    if not os.path.exists(path):
        return None
    with open(path) as f:
        return json.load(f)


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
    if name in ("slab-white", FAULT_SCENE, "slab-black"):
        case = next(
            c
            for c in check.cases("slabs")
            if c["name"] == ("slab3" if name == "slab-black" else "white6mm-ch1")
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
    if name != FAULT_SCENE:
        for setting in ("min_light_bounces", "min_transparent_bounces"):
            setattr(scene.cycles, setting, check.CAP)
            assert getattr(scene.cycles, setting) == check.CAP, setting
    use(scene, kind, hiprt)
    values, start = [], time.time()
    for k in range(SEEDS):
        check_stop()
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
    if kind == "HIP":
        preferences().use_hiprt = hiprt
    return cards


def preferences():
    import bpy

    return bpy.context.preferences.addons["cycles"].preferences


def label(kind, hiprt):
    names = dict(
        HIP="the AMD card",
        OPTIX="the NVIDIA card (OptiX)",
        CUDA="the NVIDIA card (CUDA)",
        CPU="the processor",
    )
    if kind != "HIP":
        return names[kind]
    return f"{names[kind]}, hardware ray tracing {'on' if hiprt else 'off'}"


def verdicts(kind, name, regions, values, expected):
    out = []
    v = np.array(values)
    mean, se = v.mean(0), v.std(0, ddof=1) / np.sqrt(len(v)) / v.mean(0)
    for i, region in enumerate(regions):
        want = expected[name][region]
        # only a graphics card has the fault: the processor must give the exact value
        fault = 0.0 if kind == "CPU" else want.get("graphics_card_fault", 0.0)
        value = want["value"] * (1 + fault)
        diff = mean[i] / value - 1
        half = T15 * np.hypot(se[i], want["se"]) * (1 + diff)
        ok = bool(abs(diff) + half <= LIMIT and se[i] <= SE_LIMIT)
        out.append(
            dict(
                scene=name,
                region=region,
                value=float(mean[i]),
                expected=value,
                diff_percent=float(100 * diff),
                half_percent=float(100 * half),
                ok=ok,
            )
        )
    return out


def card_check(kind, hiprt, path, tmp):
    """The scenes of the expected values, in their order, up to the first that is not right."""
    with open(path) as f:
        expected = json.load(f)
    rows = []
    for k, name in enumerate(expected):
        say(f"   check {k + 1} of {len(expected)}: {name} ...")
        start = time.time()
        regions, values = measure(kind, name, tmp, hiprt)
        new = verdicts(kind, name, regions, values, expected)
        spent = time.time() - start
        for r in new:
            r["seconds"] = round(spent)
            say(
                f"      {r['region']}: {r['diff_percent']:+.2f} % {'ok' if r['ok'] else 'NOT OK'} ({spent:.0f} s)"
            )
        rows += new
        if not all(r["ok"] for r in new):
            break
    return rows


def open_device(kind):
    """The names of the devices of this kind, None where Blender finds none."""
    import bpy

    try:
        return sc.device(bpy.context.scene, kind)
    except (RuntimeError, TypeError) as error:  # TypeError: a kind this Blender does not have
        why = cd.why_unusable(ADAPTERS) if kind == "HIP" else None
        note(f"{label(kind, True).split(',')[0]}: not usable. {why or error}")
        return None


def checked(configs, tmp):
    """The first device that gives the expected values. Returns check.json: what a stopped start already found for
    this computer, Blender and these values is taken over, not measured again."""
    import bpy

    with open(os.path.join(HERE, "expected.json"), "rb") as f:
        values = f.read()
    made_for = dict(
        adapters=ADAPTERS,
        blender=bpy.app.version_string,
        expected=hashlib.sha256(values).hexdigest(),
    )
    result = read("check.json")
    if not result or any(result.get(k) != v for k, v in made_for.items()):
        result = dict(made_for, tries=[], unfinished={})
    result.update(passed=False, device=None, hardware_ray_tracing=False)
    gone = set()
    for kind, hiprt, path in configs:
        if kind in gone:
            continue
        values = os.path.basename(path)
        key = dict(device=kind, hardware_ray_tracing=hiprt, values=values)
        # only a check that measured something is taken over: an error may not come again
        found = (
            t
            for t in result["tries"]
            if t["rows"] and all(t[k] == v for k, v in key.items())
        )
        old = next(found, None)
        if old is None:
            if open_device(kind) is None:
                gone.add(kind)
                continue
            mark = f"{kind} {hiprt} {values}"
            count = result["unfinished"].get(mark, 0)
            if count >= UNFINISHED:
                old = dict(key, rows=[], error="its check ended without a result")
            else:
                say(f"Checking {label(kind, hiprt)} against known values ...")
                result["unfinished"][mark] = count + 1
                write("check.json", result)
                try:
                    old = dict(key, rows=card_check(kind, hiprt, path, tmp))
                except Stopped:
                    del result["unfinished"][mark]
                    write("check.json", result)
                    raise
                except Exception as error:
                    old = dict(key, rows=[], error=private_free(str(error)))
                del result["unfinished"][mark]
            result["tries"] = [
                t for t in result["tries"] if any(t[k] != v for k, v in key.items())
            ] + [old]
            write("check.json", result)
        ok = bool(old["rows"]) and all(r["ok"] for r in old["rows"])
        why = f" ({old['error']})" if old.get("error") else ""
        note(f"Check of {label(kind, hiprt)}: {'passed' if ok else 'NOT passed'}.{why}")
        if ok:
            result.update(passed=True, device=kind, hardware_ray_tracing=hiprt)
            break
    write("check.json", result)
    return result


def keep_awake():
    """Windows does not go to sleep while this program runs; no setting is changed."""
    if platform.system() == "Windows":
        import ctypes

        continuous, system = 0x80000000, 0x00000001
        ctypes.windll.kernel32.SetThreadExecutionState(continuous | system)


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
        return dict(facts, seeds=seeds, note=NOTE)


def whole(groups):
    """The groups of a render, refused where it can not be one: a card that gave up can return an empty picture without
    an error, and that must not enter a sum."""
    if not all(np.isfinite(v).all() for v in groups.values()) or not any(
        v.any() for v in groups.values()
    ):
        raise RuntimeError("The render came back empty or broken.")
    return groups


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


def time_test(kind, hiprt, minutes, scale, tmp):
    """Sample the line scene for `minutes`; sums after 4, 8, 16, ... samples are kept, so that noise against the
    sample count can be measured from them."""
    out = os.path.join(RESULTS, "time")
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    memory = Memory(tmp)
    say("")
    say("Timing test. 1. Building the scene, about a minute ...")
    start = time.time()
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
        check_stop()
        seed = sums.seed_of(picture.draw["seed"], len(seeds))
        begun = time.time()
        part = whole(picture.render(seed, samples))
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
        scale=scale,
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
        config=[kind, hiprt],
        adapters=ADAPTERS,
    )
    write(os.path.join("time", "time.json"), report)
    return report


def timed(kind, hiprt, minutes, scale, tmp):
    """The timing of this device: one that a stopped start finished is taken over."""
    report = read(os.path.join("time", "time.json"))
    same = dict(config=[kind, hiprt], adapters=ADAPTERS, scale=scale)
    if not report or any(report.get(k) != v for k, v in same.items()):
        report = time_test(kind, hiprt, minutes, scale, tmp)
    peak = report["peak_graphics_memory_mb"]
    each = report["seconds_per_sample"]
    note(f"Timing on {label(kind, hiprt)}.")
    note(
        f"Seconds per sample, whole picture: {each:.3f} ({report['samples_timed']} samples)"
    )
    note(f"First sample after: {report['first_sample_seconds']:.0f} s")
    note(f"Peak graphics memory: {f'{peak} MB' if peak else 'Windows gave no figure'}")
    say(f"Timing: {each:.2f} seconds a sample.")
    return report


def folder_of(job):
    return job.get("folder", job["scene"].replace(":", "-"))


def finished(job):
    """The samples a scene has, if they are all that are asked for."""
    facts = read(os.path.join(folder_of(job), "facts.json"))
    return bool(facts) and facts["samples"] >= job["samples"]


def hours(seconds):
    if seconds < 5400:
        minutes = max(1, round(seconds / 60))
        return "1 minute" if minutes == 1 else f"{minutes} minutes"
    return f"{seconds / 3600:.1f} hours"


def announce(todo, timing):
    """What is left of the list, from the timed scene: other scenes differ."""
    left = [j for j in todo["scenes"] if not finished(j)]
    seconds, disk = 0.0, STATE_BYTES
    keep = todo.get("keep", KEEP)
    for job in left:
        scale = job.get("scale", views.SCALE)
        name = os.path.join(folder_of(job), "state.npz")
        done = 0
        if os.path.exists(os.path.join(RESULTS, name)):
            with np.load(os.path.join(RESULTS, name)) as f:
                done = len(f["seeds"]) * job.get("batch", PART)
        pixels = (scale / timing["scale"]) ** 2
        seconds += timing["build_seconds"]
        seconds += timing["seconds_per_sample"] * pixels * max(job["samples"] - done, 0)
        pictures = 2 + sum(k < job["samples"] for k in keep)
        disk += PICTURE_BYTES * pictures * (scale / views.SCALE) ** 2
    if not left:
        return
    note(f"Batch: {len(left)} scenes left, estimated {hours(seconds)}.")
    say("")
    say(
        f"THE NIGHT BATCH starts now: {len(left)} scenes, about {hours(seconds)} (estimated from the timed scene)."
    )
    say(
        "To stop, press Ctrl+C or close the window; double-click run.bat again to go on."
    )
    free = shutil.disk_usage(ROOT).free
    if free < disk:
        note(f"Disk: about {disk / 1e9:.0f} GB needed, {free / 1e9:.0f} GB free.")
        say(
            f"NOTE: about {disk / 1e9:.0f} GB of disk space are needed and {free / 1e9:.0f} GB are free."
        )
    say("")


def render_scene(job, keep, kind, hiprt, tmp, save_every, keep_state):
    name, target = job["scene"], job["samples"]
    part, scale = job.get("batch", PART), job.get("scale", views.SCALE)
    out = os.path.join(RESULTS, folder_of(job))
    state = os.path.join(out, "state.npz")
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

    def on_part(total, done):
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
            left = (time.time() - begun[0]) / new * max(target - done, 0) / part
            say(
                f"   {done} of {target} samples, about {hours(left)} left for this scene"
            )

    sums.run(
        state,
        facts,
        lambda seed, samples: whole(picture.render(seed, samples)),
        target,
        base,
        on_part,
        every=save_every,
        stop=lambda: bool(STOP),
    )
    if finished(job) and not keep_state:  # only an unfinished scene needs its sum
        os.remove(state)
    check_stop()


def pack_scene(job):
    for line in pack.scene(ROOT, RESULTS, folder_of(job)):
        say(f"   written: {line}")


def batch(todo, kind, hiprt, tmp, save_every, keep_state):
    """Every scene of the list up to its sample count; one that fails does not end the others."""
    keep = todo.get("keep", KEEP)
    failed = []
    for k, job in enumerate(todo["scenes"]):
        check_stop()
        say(
            f"Scene {k + 1} of {len(todo['scenes'])}: {job['scene']}, up to {job['samples']} samples."
        )
        try:
            if finished(job):
                say("   already done")
            else:
                render_scene(job, keep, kind, hiprt, tmp, save_every, keep_state)
            pack_scene(job)
            pack.report(ROOT, RESULTS)
        except Exception as error:
            why = private_free(str(error))
            failed.append(job["scene"])
            note(f"Scene {job['scene']} FAILED: {why}")
            say(f"   FAILED: {why}")
    if failed:
        raise ScenesFailed(f"{len(failed)} of {len(todo['scenes'])} scenes failed.")
    note("Batch done.")


def option(args, name, default=None):
    return args[args.index(name) + 1] if name in args else default


def configs_of(text):
    """--try KIND[=expected.json],... as (kind, hardware ray tracing, expected values), each kind with both settings."""
    own = os.path.join(HERE, "expected.json")
    if not text:
        return [(kind, hiprt, own) for kind, hiprt in CONFIGS]
    out = []
    for word in text.split(","):
        name, _, path = word.partition("=")
        out += [(kind, hiprt, path or own) for kind, hiprt in CONFIGS if kind == name]
    return out


def main():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    only = option(args, "--try")
    configs = configs_of(only)
    skip = "--skip-check" in args
    if skip and only != "CPU":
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
    keep_awake()
    for number in (signal.SIGINT, getattr(signal, "SIGBREAK", signal.SIGINT)):
        # in place of Blender's own, which ends a render early and would leave a part with fewer samples
        signal.signal(number, lambda *a: STOP.append(True))

    def no_download(url):
        raise RuntimeError(
            "The folder is not complete: a background picture is missing. Unpack it again."
        )

    assets._get = no_download
    with open(option(args, "--list", os.path.join(ROOT, "batch.json"))) as f:
        todo = json.load(f)
    with tempfile.TemporaryDirectory() as tmp:
        if skip:
            result = dict(passed=True, device="CPU", hardware_ray_tracing=False)
        else:
            result = checked(configs, tmp)
        passed, kind, hiprt = (
            result["passed"],
            result["device"],
            result["hardware_ray_tracing"],
        )
        if not passed:  # still timed, on the first device Blender finds
            kind, hiprt = next(
                (k, h) for k, h, _ in configs if open_device(k) is not None
            )
        # (each check reads the factory settings anew, so no scene from before it is left)
        cards = use(bpy.context.scene, kind, hiprt)
        say(f"Rendering on: {', '.join(cards)} ({label(kind, hiprt)})")
        note(f"Rendering on: {label(kind, hiprt)}.")
        write(
            "machine.json",
            dict(machine(cards, ADAPTERS), blender=bpy.app.version_string),
        )
        pack.report(ROOT, RESULTS)
        minutes = float(option(args, "--minutes", MINUTES))
        scale = float(option(args, "--time-scale", views.SCALE))
        timing = timed(kind, hiprt, minutes, scale, tmp)
        pack.report(ROOT, RESULTS)
        if not passed:
            raise RuntimeError(
                "No device gave the expected values. The night batch was not started."
            )
        announce(todo, timing)
        batch(
            todo,
            kind,
            hiprt,
            tmp,
            float(option(args, "--save-every", SAVE_EVERY)),
            "--keep-state" in args,
        )
    say("")
    say(
        "DONE. Please send back results.zip and the results-...-part files beside run.bat."
    )


def private_free(text):
    """Without the paths of this computer."""
    for private in (ROOT, os.path.expanduser("~"), tempfile.gettempdir()):
        text = text.replace(private, "...")
    return text


def start():
    for stale in ("result.txt", "error.txt"):
        if os.path.exists(os.path.join(RESULTS, stale)):
            os.remove(os.path.join(RESULTS, stale))
    for first in head(ADAPTERS):
        note(first)
    try:
        main()
    except Stopped:
        note("Stopped by Ctrl+C.")
        say("")
        say("Stopped. Nothing is lost: double-click run.bat to go on.")
    except ScenesFailed as error:
        note(str(error))
        say(str(error))
        pack.report(ROOT, RESULTS)
        raise SystemExit(1)
    except Exception:
        text = private_free(traceback.format_exc())
        os.makedirs(RESULTS, exist_ok=True)
        with open(os.path.join(RESULTS, "error.txt"), "w") as f:
            f.write("\n".join(head(ADAPTERS)) + "\n\n" + text)
        note("STOPPED. " + text.strip().splitlines()[-1])
        say("")
        say("STOPPED. " + text.strip().splitlines()[-1])
        say("Please send back results.zip (beside run.bat).")
        pack.report(ROOT, RESULTS)
        raise SystemExit(1)
    pack.report(ROOT, RESULTS)


if __name__ == "__main__":  # also how Blender runs it; a test imports the module
    ADAPTERS = cd.adapters()
    start()

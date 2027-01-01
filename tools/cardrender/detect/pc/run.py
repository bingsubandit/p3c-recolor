"""The card finder's rendered scenes on the owner's PC, run by the portable Blender's Python (run.bat). For card
DETECTION only, never colour.

Each scene is render.py's own, unchanged: the same list (data/list.json, made by make_package.py as GitHub makes it),
seeds and samples, and before anything is rendered its description is compared with the Linux route's
(data/expected.json.gz). The exposure probe renders on the processor, as on GitHub; the picture and the halves on the
graphics card. The list is taken from its end, as GitHub takes it from the front; a scene that has a result here or an
artifact on GitHub is skipped. Every render is kept until its scene is done, so a stop loses at most the render in hand.

For testing only: --root DIR, --devices HIP,CPU, --only NAME,..., --samples N, --background N, --no-online."""

import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = "bingsubandit/p3c-recolor"
# the graphics card with and without hardware ray tracing, then the processor
LADDER = [("HIP", True), ("HIP", False), ("CPU", False)]
# a way of rendering that failed this often in one start is left
OUT_AFTER = 2
# The loose check of the card against the processor. The finder takes a step for an edge from 3 times the photo's own
# noise, which is at least 0.56 of 255 levels in the real photos (noise.REAL): a change under 1.7 levels can neither
# make nor lose an edge. At the brightest card white (0.75 of full, snap.WHITE_LEVEL) the sRGB curve turns 1.5 % of
# light into 1.5 levels. MEAN is that limit for each light group as a whole. BLOCK is for a broken part of the picture
# (a missing object or texture gives about 100 %); it is wide because two devices do not draw the same noise.
MEAN, BLOCK = 0.015, 0.25
CHECK_SCALE, CHECK_SAMPLES = 0.25, 64
# bytes of free disk a scene needs while it is made
NEEDED = 3e9


class Different(Exception):
    """This computer does not build the scene as GitHub does."""


class Stopped(BaseException):
    pass


def say(text=""):
    print(text, file=sys.stderr, flush=True)


def save_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "w") as f:
        json.dump(data, f, indent=1)
    os.replace(path + ".part", path)


def load_json(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


def duration(seconds):
    if seconds < 90:
        return f"{round(seconds)} seconds"
    if seconds < 5400:
        return f"{round(seconds / 60)} minutes"
    return f"{seconds / 3600:.1f} hours"


def quieten_computer():
    """Windows stays awake while this runs, and other programs come first. Neither needs an administrator."""
    if platform.system() != "Windows":
        return
    import ctypes

    windows = ctypes.windll.kernel32
    windows.SetThreadExecutionState(0x80000000 | 0x00000001)
    windows.GetCurrentProcess.restype = ctypes.c_void_p
    windows.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    windows.SetPriorityClass(windows.GetCurrentProcess(), 0x4000)  # below normal


def set_up(root, manifest):
    """scipy (which Blender lacks) and the Poly Haven pictures, each with the hash the package was made with."""
    import fetch

    site = os.path.join(root, "site")
    wheel = manifest.get("scipy")
    if wheel and not os.path.exists(os.path.join(site, "ready.txt")):
        say("Downloading a calculation library (about 40 MB) ...")
        path = fetch.get(wheel["url"], wheel["sha256"], os.path.join(root, "scipy.whl"))
        shutil.rmtree(site, ignore_errors=True)
        with zipfile.ZipFile(path) as z:
            z.extractall(site)
        open(os.path.join(site, "ready.txt"), "w").close()
        os.remove(path)
    sys.path.append(site)
    say("Checking the background pictures (Poly Haven, about 50 MB the first time) ...")
    for a in manifest["assets"].values():
        fetch.get(a["url"], a["sha256"], os.path.join(root, "assets", a["file"]))


def on_github(name, commit):
    """Whether GitHub has this scene's render of the same code. No answer counts as no."""
    url = f"https://api.github.com/repos/{REPO}/actions/artifacts?name=scene-{name}"
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "cardrender"})
        with urllib.request.urlopen(request, timeout=20) as r:
            found = json.load(r)["artifacts"]
        return any(
            not a["expired"] and a["workflow_run"]["head_sha"] == commit for a in found
        )
    except (OSError, ValueError, KeyError):
        return False


class Run:
    def __init__(self, args):
        self.args, self.root = args, os.path.abspath(args.root)
        self.results = os.path.join(self.root, "results")
        self.send = os.path.join(self.results, "send")
        data = os.path.join(self.root, "data")
        self.manifest = load_json(os.path.join(data, "manifest.json"))
        made = load_json(os.path.join(data, "list.json"))
        self.quiet = made["part"] == "locked"
        self.salt, self.scenes = made["salt"], made["scenes"]
        self.stopped, self.packing, self.scene = False, None, None
        self.items = self.scenes[::-1]
        if args.only:
            self.items = [s for s in self.items if s["scene"] in args.only.split(",")]
        self.ladder = [d for d in LADDER if d[0] in args.devices.split(",")]
        self.failed, self.cards, self.device = {}, [], None
        self.crashes = load_json(self.path("crashes.json"), {})

    def path(self, *parts):
        return os.path.join(self.results, *parts)

    def note(self, text):
        """A line of results/report.txt, without the folder's or the user's name."""
        for private in (self.root, os.path.expanduser("~")):
            text = text.replace(private, "...")
        os.makedirs(self.results, exist_ok=True)
        with open(self.path("report.txt"), "a") as f:
            f.write(text + "\n")

    # the devices

    def key(self, device):
        kind, tracing = device
        return (
            f"{kind} {'with' if tracing else 'without'} ray tracing"
            if kind != "CPU"
            else kind
        )

    def fail(self, device, why, times=1):
        key = self.key(device)
        self.failed[key] = self.failed.get(key, 0) + times
        save_json(self.path("devices.json"), self.failed)
        self.note(f"{key}: {why}")

    def after_crash(self):
        """What Blender was doing when it died: a render on a card counts against that way of rendering, anything else
        against the scene."""
        self.failed = load_json(self.path("devices.json"), {})
        busy = load_json(self.path("busy.json"))
        if not busy:
            return
        if busy["device"]:
            self.fail(tuple(busy["device"]), "Blender stopped while rendering")
        else:
            self.crashes[busy["scene"]] = self.crashes.get(busy["scene"], 0) + 1
            save_json(self.path("crashes.json"), self.crashes)
        os.remove(self.path("busy.json"))

    def use(self, blender, spec, tmp):
        """Puts the scene on the first way of rendering that is there and passes the check."""
        import scene as sc

        test = os.environ.get("CARDRENDER_TEST_CARD")
        for device in self.ladder:
            kind, tracing = device
            if self.failed.get(self.key(device), 0) >= OUT_AFTER:
                continue
            if kind == "CPU":
                # no thread limit: changing it under persistent data changes the noise, so the pictures would no longer
                # be GitHub's; the lower priority keeps the PC usable
                sc.device(blender, "CPU")
                if self.device != device and len(self.ladder) > 1:
                    say(
                        "The graphics card is not used: rendering on the processor, which is much slower."
                    )
                    say("A newer graphics driver may help (see results\\report.txt).")
                self.device = device
                return
            try:
                if test:  # a card that is not there, for the tests
                    sc.device(blender, "CPU")
                    self.cards = ["test card"]
                else:
                    import bpy

                    self.cards = sc.device(blender, kind)
                    preferences = bpy.context.preferences.addons["cycles"].preferences
                    preferences.use_hiprt = tracing
                if self.key(device) not in load_json(self.path("check.json"), {}):
                    self.check(device, blender, spec, tmp)
            except Exception as error:
                self.fail(device, f"not usable: {error}", OUT_AFTER)
                continue
            if not load_json(self.path("check.json"))[self.key(device)]["passed"]:
                self.fail(
                    device, "the check against the processor did not pass", OUT_AFTER
                )
                continue
            self.device = device
            return
        raise RuntimeError("Nothing on this computer could render the pictures.")

    def check(self, device, blender, spec, tmp):
        """The loose check: one small picture on the processor and on the card."""
        import numpy as np
        import scene as sc

        import stage
        import views

        say(
            "Checking the graphics card against the processor (a few minutes, once) ..."
        )
        test = os.environ.get("CARDRENDER_TEST_CARD")

        def blocks(get, g):
            a = np.nan_to_num(get(f"Combined_{g}").astype("f8")).mean(-1)
            h, w = (n // 32 * 32 for n in a.shape)
            return a[:h, :w].reshape(h // 32, 32, w // 32, 32).mean((1, 3))

        def shoot():
            return self.shoot_plain(
                blender, spec, tmp, CHECK_SAMPLES, 1, CHECK_SCALE, None
            )

        sc.device(blender, "CPU")
        want = shoot()
        if not test:
            sc.device(blender, device[0])
        self.mark_busy(device)
        got = shoot()
        self.unmark_busy()
        rows = {}
        for g in stage.GROUPS:
            a, b = blocks(want, g), blocks(got, g)
            if test == "wrong":
                b = b * 1.1
            floor = max(0.05 * float(np.percentile(a, 99)), 1e-12)
            rows[g] = dict(
                mean=float((b.mean() - a.mean()) / max(a.mean(), 1e-12)),
                worst_block=float(np.max(np.abs(b - a) / np.maximum(a, floor))),
            )
        passed = all(
            abs(r["mean"]) <= MEAN and r["worst_block"] <= BLOCK for r in rows.values()
        )
        done = load_json(self.path("check.json"), {})
        done[self.key(device)] = dict(
            passed=passed, limits=dict(mean=MEAN, block=BLOCK), groups=rows
        )
        save_json(self.path("check.json"), done)
        self.note(
            f"Check of {self.key(device)}: {'passed' if passed else 'NOT passed'} {json.dumps(rows)}"
        )

    # the renders

    def mark_busy(self, device):
        save_json(self.path("busy.json"), dict(scene=self.scene, device=device))

    def unmark_busy(self):
        save_json(self.path("busy.json"), dict(scene=self.scene, device=None))

    def shoot_plain(self, *args):
        get = self.original_shoot(*args)
        if self.stopped:
            raise Stopped()
        return get

    def shoot(
        self, blender, spec, tmp, samples, seed, scale=None, region=None, save=True
    ):
        """views.shoot, kept on disk until the scene is done, and refused where it can not be a picture."""
        import numpy as np

        import render
        import stage
        import views

        scale = views.SCALE if scale is None else scale
        what = json.dumps(
            [spec["draw"]["redraws"], seed, samples, scale, region], default=int
        )
        path = self.path(
            "work",
            self.scene,
            "cache",
            hashlib.sha256(what.encode()).hexdigest()[:16] + ".npz",
        )
        if os.path.exists(path):
            with np.load(path) as f:
                return {k: f[k] for k in f.files}.__getitem__
        card = blender.cycles.device == "GPU" or (
            os.environ.get("CARDRENDER_TEST_CARD") and self.device[0] != "CPU"
        )
        test = os.environ.get("CARDRENDER_TEST_CARD") if card else None
        if card:
            self.mark_busy(self.device)
        if test == "die":
            os._exit(3)
        get = self.shoot_plain(blender, spec, tmp, samples, seed, scale, region)
        if test == "broken":
            raise RuntimeError("test: the card gave up")
        groups = {}
        for g in stage.GROUPS:
            raw = get(f"Combined_{g}")
            if np.mean(~np.isfinite(raw)) > 0.001:
                raise RuntimeError("The picture came back broken.")
            groups[f"Combined_{g}"] = render.finite(raw)
        if not any(v.any() for v in groups.values()):
            raise RuntimeError("The picture came back empty.")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + ".part", "wb") as f:
            np.savez(f, **groups)
        os.replace(path + ".part", path)
        if card:
            self.unmark_busy()
        # the test's stop: as a closed window, after so many renders
        self.stored += 1
        if self.stored == int(os.environ.get("CARDRENDER_STOP_AFTER", 0)):
            os._exit(9)
        return groups.__getitem__

    def hook(self):
        """render.run as it is, with this class's look at what it builds and renders."""
        import bpy

        import describe
        import render
        import views

        expected = describe.load(
            os.path.join(self.root, "data", "expected.json.gz"),
        )
        prepare, chosen = views.prepare, render.chosen
        self.original_shoot, self.stored = views.shoot, 0

        def checked(draw, spec, tmp, parts=None):
            want = expected[self.scene].get(str(draw["redraws"]))
            got = describe.of(draw, spec, parts or [])
            why = describe.difference(want, got)
            if why:
                raise Different(why)
            return prepare(
                draw, spec, tmp, folder=os.path.join(self.root, "assets"), parts=parts
            )

        def placed(item, tmp):
            draw, spec, blender = chosen(item, tmp)
            self.use(blender, spec, tmp)
            return draw, spec, blender

        views.prepare, views.shoot, render.chosen = checked, self.shoot, placed
        bpy.app.handlers.render_cancel.append(
            lambda *a: setattr(self, "stopped", True)
        )
        # the probe comes before the card is chosen
        self.device = ("CPU", False)

    # a scene

    def name_outside(self, name):
        """The name in the zips: a locked scene's must not tell what kind it is."""
        if not self.quiet:
            return name
        return hashlib.sha256(f"{self.salt}/{name}".encode()).hexdigest()[:12]

    def finished_packing(self):
        if self.packing is None:
            return
        process, name = self.packing
        self.packing = None
        if process.wait():
            raise RuntimeError(
                "The result could not be packed. Is there room on the disk?"
            )
        save_json(self.path("done", f"{name}.json"), dict(scene=name))
        shutil.rmtree(self.path("scenes", name))

    def start_packing(self, name):
        self.finished_packing()
        python = sys.executable
        command = [
            python,
            os.path.join(HERE, "pack.py"),
            self.path("scenes", name),
            self.send,
        ]
        self.packing = (
            subprocess.Popen([*command, self.name_outside(name)], stdout=sys.stderr),
            name,
        )

    def render(self, item):
        import render

        name = item["scene"]
        self.scene, self.device = name, ("CPU", False)
        self.unmark_busy()
        out = self.path("work", name, "out")
        start = time.time()
        with tempfile.TemporaryDirectory() as tmp:
            render.run(
                item,
                out,
                self.args.samples or item["samples"],
                self.args.background or item["background"],
            )
        facts = load_json(os.path.join(out, "facts.json"))
        facts["pc"] = dict(
            device=self.key(self.device),
            cards=self.cards if self.device[0] != "CPU" else [],
            seconds=round(time.time() - start),
            commit=self.manifest["commit"],
        )
        save_json(os.path.join(out, "facts.json"), facts)
        os.makedirs(self.path("scenes"), exist_ok=True)
        shutil.rmtree(self.path("scenes", name), ignore_errors=True)
        os.replace(out, self.path("scenes", name))
        shutil.rmtree(self.path("work", name), ignore_errors=True)
        os.remove(self.path("busy.json"))
        return time.time() - start

    def done(self, name):
        return os.path.exists(self.path("done", f"{name}.json")) or os.path.exists(
            self.path("scenes", name)
        )

    def main(self):
        import bpy

        os.makedirs(self.send, exist_ok=True)
        if os.path.exists(self.path("error.txt")):
            os.remove(self.path("error.txt"))
        if self.args.after_crash:
            self.after_crash()
        else:
            for name in ("devices.json", "busy.json", "check.json"):
                if os.path.exists(self.path(name)):
                    os.remove(self.path(name))
        self.note(
            f"Start: Blender {bpy.app.version_string}, {os.cpu_count()} processor threads, code {self.manifest['commit'][:8]}"
        )
        # a scene rendered but not packed when the last start ended
        if os.path.isdir(self.path("scenes")):
            for name in os.listdir(self.path("scenes")):
                if not name.endswith(".part"):
                    self.start_packing(name)
        self.hook()
        spent, failed = [], []
        for k, item in enumerate(self.items):
            name = item["scene"]
            if self.done(name):
                continue
            if self.crashes.get(name, 0) >= 3:
                failed.append(name)
                continue
            if self.args.online and on_github(name, self.manifest["commit"]):
                save_json(self.path("done", f"{name}.json"), dict(github=True))
                continue
            if shutil.disk_usage(self.root).free < NEEDED:
                raise RuntimeError(
                    "The disk is nearly full. Free some room (sent files in results\\send can go) "
                    "and double-click run.bat again."
                )
            say()
            left = len(self.items) - k
            if self.quiet:
                say(f"{100 * k // len(self.items)} % done. Making the next picture ...")
            else:
                say(f"Picture {name}, {left} left on the list ...")
            if not spent:
                say(
                    "The first one takes longest: the graphics card is prepared, and for minutes nothing"
                )
                say("new may appear here. Leave the window open.")
            while True:
                try:
                    spent.append(self.render(item))
                    break
                except (Different, Stopped, KeyboardInterrupt):
                    raise
                except Exception as error:
                    self.note(f"{self.name_outside(name)}: {error}")
                    if self.device[0] == "CPU":
                        self.note(traceback.format_exc())
                        say(
                            "This picture did not work; going on with the next (see results\\report.txt)."
                        )
                        failed.append(name)
                        break
                    say("The graphics card had a problem; trying again.")
                    self.fail(self.device, "failed while rendering")
            if name in failed:
                continue
            self.start_packing(name)
            self.note(
                f"{self.name_outside(name)}: {spent[-1]:.0f} s on {self.key(self.device)} {self.cards}"
            )
            each = sum(spent) / len(spent)
            say(f"That picture took {duration(spent[-1])}.")
            if left > 1:
                say(
                    f"All that are left would take this PC alone about {duration(each * (left - 1))}; "
                    "GitHub works from the other end, so it should be less."
                )
        self.finished_packing()
        if failed:
            raise RuntimeError(
                f"{len(failed)} pictures did not work. Send results\\report.txt."
            )
        say()
        say("All done. Send what is left in results\\send.")


def arguments(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.join(HERE, "../../../.."))
    ap.add_argument("--devices", default="HIP,CPU")
    ap.add_argument("--only")
    ap.add_argument("--samples", type=int)
    ap.add_argument("--background", type=int)
    ap.add_argument("--no-online", dest="online", action="store_false")
    ap.add_argument("--after-crash", action="store_true")
    return ap.parse_args(argv)


def main(argv):
    sys.path.insert(0, HERE)
    args = arguments(argv)
    root = os.path.abspath(args.root)
    quieten_computer()
    run = None
    try:
        with open(os.path.join(root, "data", "manifest.json")) as f:
            set_up(root, json.load(f))
        sys.path.append(os.path.dirname(HERE))  # detect/
        run = Run(args)
        run.main()
    except (Stopped, KeyboardInterrupt):
        say("Stopped. Double-click run.bat to go on.")
    except Exception as error:
        why = (
            "This computer builds a scene differently from GitHub. Nothing of it was rendered. "
            f"Send results\\report.txt. ({error})"
            if isinstance(error, Different)
            else str(error)
        )
        say()
        say("STOPPED. " + why)
        results = os.path.join(root, "results")
        os.makedirs(results, exist_ok=True)
        for private in (root, os.path.expanduser("~")):
            why = why.replace(private, "...")
        with open(os.path.join(results, "error.txt"), "w") as f:
            f.write(why + "\n")
        if run:
            run.note(why)
            run.note(traceback.format_exc())
        raise SystemExit(1)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:])

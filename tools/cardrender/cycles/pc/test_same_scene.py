#!/usr/bin/env python3
"""The PC folder (run.py) and the Linux route (detect/views.py) make the same scene specification and shoot it the same
way. No renderer: building and shooting are recorded in their place."""

import json
import os
import sys
import tempfile
import unittest
from unittest import mock

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
for folder in ("..", "../../render", "../../detect"):
    sys.path.insert(0, os.path.join(HERE, folder))

import run  # noqa: E402

import assets  # noqa: E402
import views  # noqa: E402


def recorded(render):
    """What `render` hands to views.prepare and views.shoot: the draw and specification built, samples and size shot."""
    seen = {}

    def prepare(draw, spec, tmp, folder=None, kind="CPU"):
        seen.update(draw=draw, spec=spec)
        return mock.MagicMock()

    def shoot(blender, spec, tmp, samples, seed, scale=views.SCALE):
        assert spec is seen["spec"]
        seen.update(samples=samples, seed=seed, scale=scale)
        return lambda part: np.zeros((2, 2, 3), "f4")

    with mock.patch.object(views, "prepare", prepare):
        with mock.patch.object(views, "shoot", shoot):
            render()
    return seen


class Same(unittest.TestCase):
    def test_the_pc_folder_makes_the_scene_of_the_linux_route(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ("line", "confirm", "hard:3"):
                linux = recorded(lambda: views.run(name, tmp, samples=4))
                draw = linux["draw"]
                for asset in (draw["hdri"], draw["ground"]):
                    suffix = ".hdr" if asset in assets.HDRIS else ".jpg"
                    open(os.path.join(tmp, asset + suffix), "w").close()
                with mock.patch.object(run, "ASSETS", tmp):
                    with mock.patch.object(run, "use", lambda *a: ["CPU"]):
                        pc = recorded(
                            lambda: run.Picture(
                                name, "CPU", False, views.SCALE, tmp
                            ).render(draw["seed"], 4)
                        )
                self.assertEqual(
                    pc,
                    linux,
                )

    def test_the_pc_folder_keeps_the_linux_default_size(self):
        self.assertEqual((views.SCALE, views.SAMPLES), (2, 6))
        with open(os.path.join(HERE, "batch.json")) as f:
            jobs = json.load(f)["scenes"]
        self.assertFalse([j for j in jobs if "scale" in j])
        self.assertTrue(all(j["samples"] in run.KEEP for j in jobs))

    def test_the_card_patch_reference_was_measured_on_this_scene(self):
        with open(os.path.join(HERE, "expected.json")) as f:
            stored = json.load(f)["card-patch"]["scene"]
        self.assertEqual(
            run.card_patch_scene(),
            stored,
            "the card patch's scene changed: measure it anew on Linux's processor (run.measure, seeds not the"
            " check's) and write value, se and this hash into expected.json",
        )


if __name__ == "__main__":
    unittest.main()

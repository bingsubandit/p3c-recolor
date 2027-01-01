#!/usr/bin/env python3
"""The parts of the PC package that need no Blender: packing and importing, damaged files, the scene comparison.
Rendering, stop and restart and a failing card: .github/workflows/cardrender-pc.yml.

python test_pc.py"""

import glob
import hashlib
import json
import os
import pathlib
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import describe  # noqa: E402
import fetch  # noqa: E402
import pack  # noqa: E402


def scene(folder):
    rng = np.random.default_rng(1)
    noise = lambda h, w: rng.gamma(2, 0.3, (h, w, 3)).astype("f2")
    box = [4, 6, 20, 10]
    halves = {f"{g}{k}": noise(10, 20) for k in (0, 1) for g in pack.GROUPS}
    halves["world0"][0, 0] = [0, 6e-8, 65504]
    groups = {g: noise(30, 40) for g in pack.GROUPS}
    for g in pack.GROUPS:
        groups[g][6:16, 4:24] = pack.mean_of(halves, g)
    # a difference from the mean (render.py's top up) comes back too
    groups["lamp0"][7, 5] = [1.5, 0, 3]
    os.makedirs(folder)
    np.savez_compressed(os.path.join(folder, "groups.npz"), **groups)
    np.savez_compressed(os.path.join(folder, "halves.npz"), **halves)
    with open(os.path.join(folder, "facts.json"), "w") as f:
        json.dump(dict(box=box, scene=dict(scene="dev-x")), f)
    return groups, halves


def test_round_trip_and_damage(tmp):
    groups, halves = scene(f"{tmp}/made")
    names = pack.pack(f"{tmp}/made", f"{tmp}/send", "abc", size=2000)
    assert len(names) > 2
    for line in open(f"{tmp}/send/SHA256SUMS.txt"):
        digest, name = line.split()
        assert fetch.digest(f"{tmp}/send/{name}") == digest

    assert pack.import_all([f"{tmp}/send"], f"{tmp}/out") == (["abc"], [])
    for file, arrays in (("groups", groups), ("halves", halves)):
        got = np.load(f"{tmp}/out/scene-dev-x/{file}.npz")
        assert sorted(got.files) == sorted(arrays)
        assert all(got[k].tobytes() == v.tobytes() for k, v in arrays.items())
    # what GitHub already gave stays
    assert pack.import_all([f"{tmp}/send"], f"{tmp}/out") == ([], [])

    first = pathlib.Path(f"{tmp}/send/{names[0]}")
    data = bytearray(first.read_bytes())
    data[len(data) // 2] ^= 1
    first.write_bytes(data)
    assert pack.import_all([f"{tmp}/send"], f"{tmp}/again") == ([], ["abc"])
    assert not glob.glob(f"{tmp}/again/*")


def test_corrupt_download(tmp):
    source = pathlib.Path(f"{tmp}/file")
    source.write_bytes(b"right")
    sha = hashlib.sha256(b"right").hexdigest()
    url = source.as_uri()
    target = f"{tmp}/got/file"
    assert fetch.digest(fetch.get(url, sha, target)) == sha
    # a damaged copy is fetched again
    pathlib.Path(target).write_bytes(b"damaged")
    assert fetch.digest(fetch.get(url, sha, target)) == sha
    # a damaged source is refused and leaves nothing
    source.write_bytes(b"wrong")
    try:
        fetch.get(url, sha, f"{tmp}/got/other")
    except fetch.Broken:
        pass
    else:
        raise AssertionError("taken")
    assert not os.path.exists(f"{tmp}/got/other")


def test_difference(tmp):
    a = dict(x=[1.0, 2], name="a")
    assert describe.difference(a, dict(x=[1.0 + 1e-9, 2], name="a")) is None
    assert describe.difference(a, dict(x=[1.001, 2], name="a")).startswith("scene.x[0]")
    assert describe.difference(a, dict(x=[1.0, 2], name="b"))
    assert describe.difference(a, dict(x=[1.0], name="a"))


if __name__ == "__main__":
    for name, test in list(globals().items()):
        if name.startswith("test_"):
            with tempfile.TemporaryDirectory() as tmp:
                test(tmp)
            print("ok", name)

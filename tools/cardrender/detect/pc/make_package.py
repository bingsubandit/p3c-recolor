#!/usr/bin/env python3
"""The zip for the owner's PC, made on Linux with what GitHub's scene runs use (numpy, scipy==1.18.1).

python make_package.py OUT.zip [--freeze COMMIT] [--cache DIR]

--freeze: the finder's freeze commit; the package then renders the 96 locked scenes and shows nothing of them.
The scenes are this checkout's: its commit is written into the package, and the scene code must be committed."""

import argparse
import gzip
import json
import os
import subprocess
import sys
import tempfile
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
DETECT = os.path.dirname(HERE)
ROOT = os.path.abspath(os.path.join(DETECT, "../../.."))
sys.path.insert(0, HERE)
sys.path.insert(0, DETECT)

import assets  # noqa: E402
import describe  # noqa: E402
import fetch  # noqa: E402
import scene_list  # noqa: E402

# https://download.blender.org/release/Blender5.3/blender-5.3.1.sha256
BLENDER = dict(
    url="https://download.blender.org/release/Blender5.3/blender-5.3.1-windows-x64.zip",
    sha256="7545c1e6e505297e8ba63d2cd6939daeba6c90c91946a8f6b7ef741e334b8005",
)
SCIPY = "scipy-1.18.1-cp313-cp313-win_amd64.whl"
# outside tools/cardrender, what the scenes read
ALSO = ["app/tests/fixtures/historical/model_cone.json"]


def manifest_of(cache, commit):
    release = json.loads(assets._get("https://pypi.org/pypi/scipy/1.18.1/json"))
    wheel = next(u for u in release["urls"] if u["filename"] == SCIPY)
    pictures = {}
    for name in assets.HDRIS + assets.WOODS + assets.FABRICS:
        files = json.loads(assets._get(f"https://api.polyhaven.com/files/{name}"))
        hdri = name in assets.HDRIS
        entry = files["hdri"]["1k"]["hdr"] if hdri else files["Diffuse"]["1k"]["jpg"]
        path = assets.fetch(name, cache)
        pictures[name] = dict(
            url=entry["url"], sha256=fetch.digest(path), file=os.path.basename(path)
        )
    return dict(
        commit=commit,
        blender=BLENDER,
        scipy=dict(url=wheel["url"], sha256=wheel["digests"]["sha256"]),
        assets=pictures,
    )


def scene_commit():
    """The last commit that changed the code the scenes are made of (GitHub's runs of it have the same scenes)."""
    paths = ["tools/cardrender", ":!tools/cardrender/detect/pc"]
    git = ["git", "-C", ROOT]
    if subprocess.check_output([*git, "status", "--porcelain", "--", *paths]):
        raise SystemExit("the scene code has changes that are not committed")
    return subprocess.check_output(
        [*git, "log", "-1", "--format=%H", "--", *paths], text=True
    ).strip()


def code_files():
    listed = subprocess.check_output(
        ["git", "-C", ROOT, "ls-files", "tools/cardrender"], text=True
    ).split()
    # this folder's files as they are, committed or not: the tests build from the working copy
    here = [
        os.path.relpath(os.path.join(HERE, n), ROOT)
        for n in os.listdir(HERE)
        if n.endswith(".py")
    ]
    code = [
        p for p in listed if p.endswith((".py", ".json")) and "/cycles/pc/" not in p
    ]
    return sorted(set(code + here + ALSO))


def build(out, manifest, made, expected):
    windows = lambda text: text.replace("\r\n", "\n").replace("\n", "\r\n")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        put = lambda name, data: z.writestr(f"card-pictures/{name}", data)
        for name in ("run.bat", "setup.ps1", "README.txt"):
            with open(os.path.join(HERE, name)) as f:
                put(name, windows(f.read()))
        for path in code_files():
            with open(os.path.join(ROOT, path), "rb") as f:
                put(path, f.read())
        put("data/manifest.json", json.dumps(manifest, indent=1))
        put("data/list.json", json.dumps(made))
        put(
            "data/expected.json.gz",
            gzip.compress(json.dumps(expected).encode(), mtime=0),
        )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--freeze")
    ap.add_argument("--cache", default=None)
    a = ap.parse_args()
    made = scene_list.build("locked" if a.freeze else "dev", a.freeze)
    # as the workflow's list job writes it and its render jobs read it
    made = json.loads(json.dumps(made))
    expected = describe.expected(made["scenes"])
    with tempfile.TemporaryDirectory() as tmp:
        manifest = manifest_of(a.cache or tmp, scene_commit())
        build(a.out, manifest, made, expected)
    print("written", a.out, os.path.getsize(a.out), "bytes")


if __name__ == "__main__":
    main()

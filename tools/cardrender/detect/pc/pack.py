#!/usr/bin/env python3
"""A rendered scene (render.py's groups.npz, halves.npz, facts.json) as zips small enough for a chat upload, and back,
bit for bit.

python pack.py SCENE_DIR SEND_DIR NAME      pack
python pack.py --import FOLDER... OUT       every complete scene of the zips in the folders, as OUT/scene-NAME, the
                                            layout of `gh run download`; a scene OUT already has is left as it is

Coding, all lossless: the float16 words of green and of red and blue less green (the three follow the same paths, so
their noise is alike), high and low bytes apart, LZMA. The picture holds inside the card's region the mean of the two
halves; only its difference from that mean is stored there."""

import glob
import hashlib
import json
import lzma
import os
import sys
import zipfile

import numpy as np

GROUPS = ["world", "window", "lamp0", "lamp1"]
# under 30 MB however it is counted, with room for the zip's own records
PART_BYTES = 29_000_000
FILTERS = [dict(id=lzma.FILTER_LZMA2, preset=1, lc=0, pb=0)]


def words(a):
    return np.ascontiguousarray(a, "<f2").view("<u2")


def encode(a):
    u = words(a)
    g = u[..., 1]
    planes = np.stack([g, u[..., 0] - g, u[..., 2] - g])
    b = planes.reshape(-1).view("u1").reshape(-1, 2)
    return lzma.compress(b[:, 1].tobytes() + b[:, 0].tobytes(), filters=FILTERS)


def decode(data, shape):
    raw = np.frombuffer(lzma.decompress(data), "u1")
    half = len(raw) // 2
    pairs = np.empty((half, 2), "u1")
    pairs[:, 1], pairs[:, 0] = raw[:half], raw[half:]
    g, r, b = pairs.reshape(-1).view("<u2").reshape(3, *shape[:2])
    return np.stack([r + g, g, b + g], -1).view("<f2")


def mean_of(halves, g):
    return ((halves[f"{g}0"].astype("f4") + halves[f"{g}1"]) / 2).astype("<f2")


def blob_of(folder):
    with np.load(os.path.join(folder, "halves.npz")) as f:
        halves = {k: f[k] for k in f.files}
    with open(os.path.join(folder, "facts.json")) as f:
        facts = f.read()
    x0, y0, w, h = json.loads(facts)["box"]
    streams, entries = [], []

    def add(file, key, shape, value, stored):
        data = encode(stored)
        streams.append(data)
        sha = hashlib.sha256(words(value).tobytes()).hexdigest()
        entries.append(
            dict(file=file, key=key, shape=shape, bytes=len(data), sha256=sha)
        )

    for key, a in halves.items():
        add("halves", key, a.shape, a, a)
    with np.load(os.path.join(folder, "groups.npz")) as f:
        for g in GROUPS:
            a = f[g]
            stored = words(a).copy()
            stored[y0 : y0 + h, x0 : x0 + w] -= words(mean_of(halves, g))
            add("groups", g, a.shape, a, stored.view("<f2"))
    head = json.dumps(dict(facts=facts, entries=entries)).encode()
    return len(head).to_bytes(4, "little") + head + b"".join(streams)


def pack(folder, send, name, size=PART_BYTES):
    """Writes the zips of one scene; returns their names."""
    blob = blob_of(folder)
    os.makedirs(send, exist_ok=True)
    count = -(-len(blob) // size)
    names = []
    for k in range(count):
        piece = blob[k * size : (k + 1) * size]
        about = dict(
            scene=name,
            part=k,
            of=count,
            sha256=hashlib.sha256(piece).hexdigest(),
            scene_sha256=hashlib.sha256(blob).hexdigest(),
        )
        names.append(f"results-{name}-part{k + 1}of{count}.zip")
        path = os.path.join(send, names[-1])
        with zipfile.ZipFile(path + ".part", "w", zipfile.ZIP_STORED) as z:
            z.writestr("about.json", json.dumps(about))
            z.writestr("piece", piece)
        os.replace(path + ".part", path)
        with open(path, "rb") as f:
            listed = hashlib.sha256(f.read()).hexdigest()
        listing = os.path.join(send, "SHA256SUMS.txt")
        lines = {}
        if os.path.exists(listing):
            with open(listing) as f:
                lines = {x.split()[1]: x.split()[0] for x in f if x.strip()}
        lines[names[-1]] = listed
        with open(listing + ".part", "w") as f:
            f.writelines(f"{v}  {k}\n" for k, v in lines.items())
        os.replace(listing + ".part", listing)
    return names


def unpack(blob, out):
    n = int.from_bytes(blob[:4], "little")
    head, at = json.loads(blob[4 : 4 + n]), 4 + n
    made = dict(groups={}, halves={})
    x0, y0, w, h = json.loads(head["facts"])["box"]
    for e in head["entries"]:
        a = decode(blob[at : at + e["bytes"]], e["shape"])
        at += e["bytes"]
        if e["file"] == "groups":
            a = words(a).copy()
            a[y0 : y0 + h, x0 : x0 + w] += words(mean_of(made["halves"], e["key"]))
            a = a.view("<f2")
        if hashlib.sha256(words(a).tobytes()).hexdigest() != e["sha256"]:
            raise ValueError(f"{e['file']} {e['key']} did not come back as it was")
        made[e["file"]][e["key"]] = a
    os.makedirs(out + ".part", exist_ok=True)
    for file, arrays in made.items():
        np.savez_compressed(os.path.join(out + ".part", f"{file}.npz"), **arrays)
    with open(os.path.join(out + ".part", "facts.json"), "w") as f:
        f.write(head["facts"])
    os.replace(out + ".part", out)


def import_all(folders, out):
    """Returns (scenes written, scenes with a part missing). Damaged zips are named and left out."""
    found = {}
    for path in sorted(
        p for f in folders for p in glob.glob(os.path.join(f, "results-*.zip"))
    ):
        try:
            with zipfile.ZipFile(path) as z:
                about = json.loads(z.read("about.json"))
                piece = z.read("piece")
            if hashlib.sha256(piece).hexdigest() != about["sha256"]:
                raise ValueError("checksum")
        except (OSError, KeyError, ValueError, zipfile.BadZipFile) as error:
            print(f"damaged, send again: {os.path.basename(path)} ({error})")
            continue
        parts = found.setdefault((about["scene"], about["scene_sha256"]), {})
        parts[about["part"]] = piece, about["of"]
    written, missing = [], []
    for (name, sha), parts in found.items():
        count = next(iter(parts.values()))[1]
        if len(parts) < count:
            missing.append(name)
            continue
        blob = b"".join(parts[k][0] for k in range(count))
        if hashlib.sha256(blob).hexdigest() != sha:
            raise ValueError(f"{name}: the joined parts are not the packed scene")
        n = int.from_bytes(blob[:4], "little")
        # a locked scene's zips carry a code for a name; its folder gets the list's, as on GitHub
        real = json.loads(json.loads(blob[4 : 4 + n])["facts"])["scene"]["scene"]
        target = os.path.join(out, f"scene-{real}")
        if not os.path.exists(target):
            os.makedirs(out, exist_ok=True)
            unpack(blob, target)
            written.append(name)
    return written, missing


def main():
    args = sys.argv[1:]
    if args and args[0] == "--import":
        written, missing = import_all(args[1:-1], args[-1])
        print(len(written), "scenes imported")
        if missing:
            print("parts missing of:", ", ".join(missing))
            raise SystemExit(1)
    elif len(args) == 3:
        pack(*args)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()

"""The results as files small enough to upload in a chat (PART_BYTES each). results.zip holds every text file of
results/ and is written anew at each step; each finished scene's picture is packed once into its own numbered parts,
the file cut into pieces where it is larger than a part, so nothing of its precision is lost. join() puts them together.

python pack.py FOLDER_WITH_THE_ZIPS OUT"""

import glob
import os
import sys
import zipfile

# under 30 MB however it is counted, with room for the zip's own records
PART_BYTES = 29_000_000
# the pictures that go into the parts; the others stay in results/ (noise sums of the timing, the lower sample counts)
PICTURE = "groups.npz"


def _write(path, entries):
    """A zip of (name, bytes), whole or not at all."""
    with zipfile.ZipFile(path + ".part", "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in entries:
            z.writestr(name, data)
    os.replace(path + ".part", path)


def report(root, results):
    """results.zip: every .json and .txt of results/ and the end of log.txt, without this computer's user folder."""
    entries = []
    for folder, _, files in os.walk(results):
        for name in sorted(files):
            if name.endswith((".json", ".txt")):
                path = os.path.join(folder, name)
                with open(path, "rb") as f:
                    where = os.path.relpath(path, results).replace(os.sep, "/")
                    entries.append((where, f.read()))
    for name in ("log.txt",):
        try:
            with open(os.path.join(root, name), "rb") as f:
                text = f.read()[-1_000_000:]
            for private in (os.path.abspath(root), os.path.expanduser("~")):
                text = text.replace(private.encode(), b"...")
            entries.append((name, text))
        except OSError:
            pass
    _write(os.path.join(root, "results.zip"), entries)


def scene(root, results, folder, size=PART_BYTES):
    """The parts of results/<folder>'s picture, unless they are there; returns the names written."""
    source = os.path.join(results, folder, PICTURE)
    count = max(1, -(-os.path.getsize(source) // size))
    names = [f"results-{folder}-part{k + 1}of{count}.zip" for k in range(count)]
    paths = [os.path.join(root, n) for n in names]
    newest = os.path.getmtime(source)
    if all(os.path.exists(p) and os.path.getmtime(p) >= newest for p in paths):
        return []
    with open(source, "rb") as f:
        for k, path in enumerate(paths):
            piece = PICTURE if count == 1 else f"{PICTURE}.{k + 1:03d}"
            _write(path, [(f"{folder}/{piece}", f.read(size))])
    return names


def join(folder, out):
    """Unpacks every zip of `folder` into `out` and puts cut files together."""
    for path in sorted(glob.glob(os.path.join(folder, "results*.zip"))):
        with zipfile.ZipFile(path) as z:
            z.extractall(out)
    pieces = sorted(glob.glob(os.path.join(out, "*", PICTURE + ".[0-9][0-9][0-9]")))
    for first in [p for p in pieces if p.endswith(".001")]:
        with open(first[:-4], "wb") as whole:
            for piece in [p for p in pieces if p[:-4] == first[:-4]]:
                with open(piece, "rb") as f:
                    whole.write(f.read())
                os.remove(piece)


if __name__ == "__main__":
    join(sys.argv[1], sys.argv[2])

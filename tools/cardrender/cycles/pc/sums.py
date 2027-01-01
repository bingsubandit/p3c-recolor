"""Running sums of renders on disk. One file holds the sum, the sample count and the seeds used, and it is replaced as a
whole: a process that dies at any moment leaves either the file before a part or the one after it, so no sample is
lost twice or counted twice, and a restart goes on with the next seed."""

import json
import os
import time

import numpy as np

# for the test of a death in the middle of a write: at the N-th write of this process, half a file and then gone
DIE = "CARDRENDER_DIE_AT_WRITE"
_writes = 0


def save(path, **arrays):
    """np.savez into a file beside `path`, flushed to disk, then renamed over it."""
    global _writes
    _writes += 1
    temporary = f"{path}.{os.getpid()}.part"
    with open(temporary, "wb") as f:
        np.savez(f, **arrays)
        f.flush()
        if os.environ.get(DIE) == str(_writes):
            f.truncate(f.tell() // 2)
            os._exit(9)
        os.fsync(f.fileno())
    os.replace(temporary, path)


def seed_of(base, part):
    """The seed of part number `part` of a scene (Cycles takes 0 to 2^31 - 1)."""
    return (base + part) % 2**31


def load(path, facts):
    """(sums or None, seeds). `facts` is what the sum was made with; another scene or part size is refused."""
    if not os.path.exists(path):
        return None, []
    with np.load(path) as f:
        stored = json.loads(str(f["facts"]))
        if stored != facts:
            raise RuntimeError(
                f"{os.path.basename(path)} was made with other settings. Delete or rename its folder to start again."
            )
        sums = {k[4:]: f[k] for k in f.files if k.startswith("sum_")}
        return sums, f["seeds"].tolist()


def run(
    path,
    facts,
    render,
    target,
    base,
    on_part=lambda sums, done: None,
    every=0.0,
    stop=lambda: False,
):
    """Parts of facts["batch"] samples until `target` or until `stop()`: render(seed, samples) gives {name: mean
    picture}. The sums are stored after a part when `every` seconds have passed since they last were, and at the end;
    `on_part` is called with them at the start and after every part (it must be safe to call again after a restart)."""
    batch = facts["batch"]
    sums, seeds = load(path, facts)
    if seeds:
        on_part(sums, len(seeds) * batch)
    stored, unsaved = time.monotonic(), False

    def store():
        save(
            path,
            facts=np.array(json.dumps(facts)),
            seeds=np.array(seeds, "i8"),
            **{f"sum_{k}": v for k, v in sums.items()},
        )

    while len(seeds) * batch < target and not stop():
        seed = seed_of(base, len(seeds))
        part = render(seed, batch)
        sums = {
            k: v.astype("f4") * batch + (sums[k] if sums else 0)
            for k, v in part.items()
        }
        seeds.append(seed)
        unsaved = True
        if len(seeds) * batch >= target or time.monotonic() - stored >= every:
            store()
            stored, unsaved = time.monotonic(), False
        on_part(sums, len(seeds) * batch)
    if unsaved:
        store()
    return sums, seeds

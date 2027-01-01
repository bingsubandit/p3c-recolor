"""A download that is only kept if it is the file the package was made with."""

import hashlib
import os
import urllib.request


class Broken(RuntimeError):
    pass


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while block := f.read(1 << 20):
            h.update(block)
    return h.hexdigest()


def get(url, sha256, path, tries=3):
    """The file `path` with this hash, downloaded unless it is there."""
    if os.path.exists(path) and digest(path) == sha256:
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    why = None
    for _ in range(tries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "cardrender"})
            with urllib.request.urlopen(request, timeout=120) as r:
                data = r.read()
        except OSError as error:
            why = f"no answer ({error})"
            continue
        if hashlib.sha256(data).hexdigest() != sha256:
            why = "the file that arrived is damaged or was changed"
            continue
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
        return path
    raise Broken(f"Could not download {url.rsplit('/', 1)[-1]}: {why}.")

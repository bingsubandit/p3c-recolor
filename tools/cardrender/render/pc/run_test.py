"""The test render: how fast is this computer? Writes results/machine.json and results/timing.json.
Run it through run.bat. A stopped run goes on where it was."""

import json
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.dirname(HERE)
RESULTS = os.path.join(ROOT, "results")


def save(name, data):
    with open(os.path.join(RESULTS, name), "w") as f:
        json.dump(data, f, indent=1)


def clean(text):
    """No paths or user names in what is sent back."""
    for path, word in ((ROOT, "<folder>"), (os.path.expanduser("~"), "<home>")):
        text = text.replace(path, word).replace(path.replace("\\", "\\\\"), word)
    return text


def main():
    os.makedirs(RESULTS, exist_ok=True)
    try:
        import machine

        save("machine.json", machine.describe())
        print("Computer noted. Rendering the test picture; this takes a few minutes.")
        import render

        with open(os.path.join(HERE, "test_scene.json")) as f:
            spec = json.load(f)
        start = time.time()
        _, facts = render.run(
            spec, os.path.join(RESULTS, "test"), log=lambda s: print(s, flush=True)
        )
        facts["total_seconds"] = round(time.time() - start, 1)
        facts["complete"] = True
        save("timing.json", facts)
        print("\nDone. Send back the folder named results.")
    except Exception:
        with open(os.path.join(RESULTS, "error.txt"), "w") as f:
            f.write(clean(traceback.format_exc()))
        print("\nSomething went wrong. Send back the folder named results anyway.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

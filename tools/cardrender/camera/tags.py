#!/usr/bin/env python3
"""The tags of one photo that the chain needs (numbers only, no picture content), read with exiftool.

python tags.py PHOTO.dng OUT.json"""

import json
import struct
import subprocess
import sys

LISTS = (
    "ColorMatrix1",
    "ColorMatrix2",
    "CameraCalibration1",
    "CameraCalibration2",
    "AsShotNeutral",
    "AnalogBalance",
)
NUMBERS = (
    "CalibrationIlluminant1",
    "CalibrationIlluminant2",
    "ISO",
    "ExposureTime",
    "BaselineExposure",
    "FocalLength",
    "FNumber",
    "Orientation",
)


def vignette(opcodes):
    """FixVignetteRadial of an opcode list (big-endian): k0..k4 and the centre as fractions of width and height."""
    n, o = struct.unpack_from(">I", opcodes, 0)[0], 4
    for _ in range(n):
        op, _version, _flags, length = struct.unpack_from(">IIII", opcodes, o)
        o += 16
        if op == 3:
            v = struct.unpack_from(">7d", opcodes, o)
            return {"k": list(v[:5]), "cx": v[5], "cy": v[6]}
        o += length
    raise ValueError("no FixVignetteRadial in the opcode list")


def read(path):
    run = lambda *a: subprocess.run(
        ["exiftool", "-m", *a, path], capture_output=True, check=True
    ).stdout
    j = json.loads(run("-j", "-n", *[f"-{k}" for k in LISTS + NUMBERS]))[0]
    out = {k: [float(v) for v in str(j[k]).split()] for k in LISTS if k in j}
    out.update({k: j[k] for k in NUMBERS if k in j})
    out["Vignette"] = vignette(run("-b", "-OpcodeList3"))
    return out


if __name__ == "__main__":
    with open(sys.argv[2], "w") as f:
        json.dump(read(sys.argv[1]), f, indent=1)

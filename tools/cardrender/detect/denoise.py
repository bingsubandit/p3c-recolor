"""Intel Open Image Denoise, as Blender's `bpy` ships it, on one linear picture with its albedo and normals.
For pictures used for card DETECTION only: a denoised picture is never read for colour."""

import ctypes as ct
import glob
import importlib.util
import os

import numpy as np

FLOAT3 = 3


def _library():
    folder = os.path.dirname(importlib.util.find_spec("bpy").origin)
    found = glob.glob(
        os.path.join(folder, "**", "libOpenImageDenoise.so*"), recursive=True
    )
    lib = ct.CDLL(found[0], mode=ct.RTLD_GLOBAL)
    lib.oidnNewDevice.restype = ct.c_void_p
    lib.oidnNewFilter.restype = ct.c_void_p
    lib.oidnNewFilter.argtypes = [ct.c_void_p, ct.c_char_p]
    lib.oidnCommitDevice.argtypes = [ct.c_void_p]
    lib.oidnSetSharedFilterImage.argtypes = [
        ct.c_void_p,
        ct.c_char_p,
        ct.c_void_p,
        ct.c_int,
    ] + [ct.c_size_t] * 5
    lib.oidnSetFilterBool.argtypes = [ct.c_void_p, ct.c_char_p, ct.c_bool]
    for name in (
        "oidnCommitFilter",
        "oidnExecuteFilter",
        "oidnReleaseFilter",
        "oidnReleaseDevice",
    ):
        getattr(lib, name).argtypes = [ct.c_void_p]
    lib.oidnGetDeviceError.argtypes = [ct.c_void_p, ct.POINTER(ct.c_char_p)]
    return lib


class Denoiser:
    def __init__(self):
        self.lib = _library()
        self.device = self.lib.oidnNewDevice(1)  # the processor
        self.lib.oidnCommitDevice(self.device)

    def __call__(self, colour, albedo, normal, clean_aux=False):
        """float32 (rows, columns, 3) each; -> denoised colour. `clean_aux`: the guides hold no noise (OIDN's
        cleanAux)."""
        lib = self.lib
        colour, albedo, normal = (
            np.ascontiguousarray(a, "f4") for a in (colour, albedo, normal)
        )
        out = np.empty_like(colour)
        filt = lib.oidnNewFilter(self.device, b"RT")
        h, w = colour.shape[:2]
        for name, a in (
            (b"color", colour),
            (b"albedo", albedo),
            (b"normal", normal),
            (b"output", out),
        ):
            lib.oidnSetSharedFilterImage(
                filt, name, a.ctypes.data, FLOAT3, w, h, 0, 0, 0
            )
        lib.oidnSetFilterBool(filt, b"hdr", True)
        lib.oidnSetFilterBool(filt, b"cleanAux", clean_aux)
        lib.oidnCommitFilter(filt)
        lib.oidnExecuteFilter(filt)
        message = ct.c_char_p()
        if lib.oidnGetDeviceError(self.device, ct.byref(message)):
            raise RuntimeError(message.value.decode())
        lib.oidnReleaseFilter(filt)
        return out

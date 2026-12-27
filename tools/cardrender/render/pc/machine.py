"""What the computer can render with: processor, memory, graphics card and whether AMD's HIP runtime is there.
Nothing else is read: no user name, no paths, no serial numbers."""

import ctypes
import os
import platform
import sys


def windows():
    import winreg

    def value(key, name):
        try:
            return winreg.QueryValueEx(key, name)[0]
        except OSError:
            return None

    with winreg.OpenKey(
        winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0"
    ) as k:
        cpu = value(k, "ProcessorNameString")

    class Memory(ctypes.Structure):
        _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
            (n, ctypes.c_uint64)
            for n in (
                "total",
                "free",
                "page",
                "page_free",
                "virtual",
                "virtual_free",
                "ext",
            )
        ]

    memory = Memory(length=ctypes.sizeof(Memory))
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(memory))
    cards = []
    base = (
        r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
    )
    for n in range(16):
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, f"{base}\\{n:04d}") as k:
                size = value(k, "HardwareInformation.qwMemorySize")
                cards.append(
                    dict(
                        name=value(k, "DriverDesc"),
                        memory_gb=round(size / 2**30, 1)
                        if isinstance(size, int)
                        else None,
                        driver=value(k, "DriverVersion"),
                    )
                )
        except OSError:
            continue
    system = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32")
    hip = [
        n
        for n in ("amdhip64_7.dll", "amdhip64_6.dll", "amdhip64.dll")
        if os.path.exists(os.path.join(system, n))
    ]
    return dict(
        cpu=cpu, ram_gb=round(memory.total / 2**30, 1), graphics=cards, hip_runtime=hip
    )


def describe():
    out = dict(
        system=f"{platform.system()} {platform.release()}", threads=os.cpu_count()
    )
    if sys.platform == "win32":
        out.update(windows())
    return out

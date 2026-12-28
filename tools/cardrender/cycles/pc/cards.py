"""Name and driver of the computer's graphics cards, from the Windows registry. Nothing else is read.

AMD's driver writes its own version number (26.7.1) beside Windows' one; Blender's own list has names only."""

import platform

# the Windows device class of display adapters
CLASS = r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}"
VALUES = dict(name="DriverDesc", driver="DriverVersion", amd="RadeonSoftwareVersion")
# Blender's manual asks for AMD's 24.9.1; AMD lists crashes under Blender until 26.7.1 fixed them (both read 2026-12)
ADVICE = (
    "install AMD's newest driver from https://www.amd.com/en/support (26.7.1 or newer), restart the computer and "
    "double-click run.bat again."
)


def adapters():
    """[dict(name, driver, amd)], empty where it cannot be read."""
    if platform.system() != "Windows":
        return []
    import winreg

    found = []
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, CLASS) as root:
            for k in range(winreg.QueryInfoKey(root)[0]):
                card = {}
                try:
                    with winreg.OpenKey(root, winreg.EnumKey(root, k)) as key:
                        for field, value in VALUES.items():
                            try:
                                card[field] = str(winreg.QueryValueEx(key, value)[0])
                            except OSError:
                                pass
                except OSError:
                    continue
                if "name" in card and card not in found:
                    found.append(card)
    except OSError:
        return []
    return found


def name(card):
    """One line about a card."""
    driver = [f"AMD driver {card['amd']}"] if "amd" in card else []
    if "driver" in card:
        driver.append(f"Windows driver {card['driver']}")
    return ", ".join([card["name"], *driver])


def why_unusable(found):
    """What to say when Blender finds no card through HIP; None where the registry showed nothing."""
    amd = [c for c in found if "amd" in c or "Radeon" in c["name"]]
    if amd:
        return (
            f"This computer has an AMD card ({name(amd[0])}), but Blender cannot use it. The graphics driver may be "
            f"the cause: {ADVICE}"
        )
    if found:
        return "Blender finds no AMD graphics card on this computer, and this folder renders on AMD cards only."
    return None

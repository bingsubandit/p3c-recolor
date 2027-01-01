"""For the test of the folder (test_package.ps1): what pressing Ctrl+C in the window of the process PID does."""

import ctypes
import sys

windows = ctypes.windll.kernel32
windows.FreeConsole()
if not windows.AttachConsole(int(sys.argv[1])):
    sys.exit(1)
windows.SetConsoleCtrlHandler(None, True)  # not this helper itself
if not windows.GenerateConsoleCtrlEvent(0, 0):
    sys.exit(2)

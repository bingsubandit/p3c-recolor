@echo off
cd /d "%~dp0"
set "DRJIT_LIBLLVM_PATH=%~dp0llvm\LLVM-C.dll"
python\python.exe app\run_test.py
if not defined NOPAUSE pause

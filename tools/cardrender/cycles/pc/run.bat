@echo off
cd /d "%~dp0"
if not exist results mkdir results
set "BLENDER_USER_RESOURCES=%~dp0blender\portable"
blender\blender.exe -b --factory-startup -noaudio --python-exit-code 1 -P tools\cardrender\cycles\pc\run.py -- %* > log.txt
if errorlevel 1 if not exist results\error.txt (
  echo Blender stopped unexpectedly. The graphics driver may be the cause: install AMD's newest one from amd.com/support,
  echo then double-click run.bat again. If it stops again, send back the folder named results and the file log.txt.
)
if not defined NOPAUSE pause

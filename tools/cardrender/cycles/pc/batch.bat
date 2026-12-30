@echo off
cd /d "%~dp0"
if not exist results mkdir results
set "BLENDER_USER_RESOURCES=%~dp0blender\portable"
blender\blender.exe -b --factory-startup -noaudio --python-exit-code 1 -P tools\cardrender\cycles\pc\run.py -- --batch %* > log-batch.txt
if errorlevel 1 if not exist results\error.txt (
  echo Blender stopped unexpectedly. Double-click batch.bat again: it goes on where it was.
  echo If it stops again, send back results\result.txt and the file log-batch.txt.
)
if not defined NOPAUSE pause

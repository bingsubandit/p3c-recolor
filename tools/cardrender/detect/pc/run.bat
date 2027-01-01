@echo off
cd /d "%~dp0"
title Card pictures
rem a window started from PowerShell 7 hands down module paths that leave Windows PowerShell without its commands
set "PSModulePath="
if not exist results mkdir results
powershell -NoProfile -ExecutionPolicy Bypass -File setup.ps1
if errorlevel 1 (
  set CODE=1
  goto end
)
set "BLENDER_USER_RESOURCES=%~dp0blender\portable"
set TRIES=0
set AGAIN=
:again
blender\blender.exe -b --factory-startup -noaudio --python-exit-code 1 -P tools\cardrender\detect\pc\run.py -- %AGAIN% %* >> log.txt
rem a crash ends with a number below zero, which "if errorlevel 1" does not see
set CODE=%ERRORLEVEL%
if %CODE%==0 goto end
rem the program writes error.txt when it stops by itself; without it Blender died, and everything goes on where it was
if exist results\error.txt goto end
set /a TRIES+=1
set AGAIN=--after-crash
if %TRIES% LSS 20 (
  echo Blender stopped unexpectedly. Starting it again, it goes on where it was.
  goto again
)
echo It keeps stopping. Install the newest graphics driver, then double-click run.bat again.
echo If it still stops, send results\report.txt.
:end
if not defined NOPAUSE pause
exit /b %CODE%

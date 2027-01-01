@echo off
cd /d "%~dp0"
if not exist results mkdir results
set "BLENDER_USER_RESOURCES=%~dp0blender\portable"
set TRIES=0
:again
blender\blender.exe -b --factory-startup -noaudio --python-exit-code 1 -P tools\cardrender\cycles\pc\run.py -- %* >> log.txt
rem the number Blender ended with: a crash gives one below zero, which "if errorlevel 1" does not see
set CODE=%ERRORLEVEL%
if %CODE%==0 goto end
rem the program writes error.txt when it stops by itself; without it Blender died, and everything goes on where it was
if exist results\error.txt goto end
set /a TRIES+=1
if %TRIES% LSS 10 (
  echo Blender stopped unexpectedly. Starting it again, it goes on where it was.
  goto again
)
echo It keeps stopping. Install the newest graphics driver, then double-click run.bat again.
echo If it still stops, send back results.zip.
:end
if not defined NOPAUSE pause
exit /b %CODE%

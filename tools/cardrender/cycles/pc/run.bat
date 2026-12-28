@echo off
cd /d "%~dp0"
if not exist results mkdir results
set "BLENDER_USER_RESOURCES=%~dp0blender\portable"
blender\blender.exe -b --factory-startup -noaudio --python-exit-code 1 -P app\run.py -- %* > log.txt
if not defined NOPAUSE pause

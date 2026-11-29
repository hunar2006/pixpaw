@echo off
rem Double click this to set up AI pets on your NVIDIA GPU (one time, downloads about 20GB).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-gpu.ps1"
echo.
pause

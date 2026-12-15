@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\rtb\rtb.ps1" %*
exit /b %ERRORLEVEL%

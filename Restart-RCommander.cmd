@echo off
setlocal

set "SCRIPT=%~dp0Restart-RCommander.ps1"
if not exist "%SCRIPT%" (
  echo ERROR: Restart-RCommander.ps1 was not found:
  echo "%SCRIPT%"
  exit /b 1
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
set "RC=%ERRORLEVEL%"

if not "%RC%"=="0" (
  echo.
  echo ERROR: RCommander restart command failed. Exit code: %RC%
  exit /b %RC%
)

echo RCommander restart command completed successfully.
exit /b 0

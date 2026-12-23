@echo off
setlocal

set "SCRIPT=%~dp0Stop-RCommander.ps1"
if not exist "%SCRIPT%" (
  echo ERROR: Stop-RCommander.ps1 was not found:
  echo "%SCRIPT%"
  exit /b 1
)

powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT%" %*
set "RC=%ERRORLEVEL%"

if not "%RC%"=="0" (
  echo.
  echo ERROR: RCommander stop command failed. Exit code: %RC%
  exit /b %RC%
)

echo RCommander stop command completed successfully.
exit /b 0

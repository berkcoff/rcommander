@echo off
setlocal

rem Start the managed RCommander Tunnel Client without changing the
rem machine or user PowerShell execution policy.
set "TUNNEL_SCRIPT=%APPDATA%\npm\node_modules\rcommander\scripts\rcommander-tunnel.ps1"

if not exist "%TUNNEL_SCRIPT%" (
  echo ERROR: RCommander Tunnel launcher was not found:
  echo "%TUNNEL_SCRIPT%"
  echo Repair the global RCommander npm installation, then try again.
  exit /b 1
)

echo Starting RCommander Tunnel Client...
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%TUNNEL_SCRIPT%" start
set "RC=%ERRORLEVEL%"

if not "%RC%"=="0" (
  echo.
  echo ERROR: RCommander Tunnel Client failed to start. Exit code: %RC%
  echo Check the log at: %USERPROFILE%\.RCommander\logs\tunnel-client.log
  exit /b %RC%
)

echo.
echo RCommander Tunnel Client start command completed successfully.
echo Log: %USERPROFILE%\.RCommander\logs\tunnel-client.log
exit /b 0

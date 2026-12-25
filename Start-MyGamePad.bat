@echo off
title My Game Pad - Windows PC Receiver
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [My Game Pad] Node.js 20+ is required. Opening download page...
    start https://nodejs.org/
    pause
    exit /b 1
)

echo.
echo   Starting My Game Pad PC Receiver...
echo   Phone auto-discovery active on UDP port 37891
echo.

start "My Game Pad Server" /min node server/index.js
timeout /t 2 /nobreak >nul

set "DASH=http://127.0.0.1:37890/dashboard"

where msedge >nul 2>nul
if not errorlevel 1 (
    start "" msedge --app=%DASH% --window-size=1280,820
    exit /b 0
)

where chrome >nul 2>nul
if not errorlevel 1 (
    start "" chrome --app=%DASH% --window-size=1280,820
    exit /b 0
)

start "" %DASH%
exit /b 0

@echo off
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo Node.js is not installed or is not available on PATH.
    echo Install Node.js, then double-click start.bat again.
    pause
    exit /b 1
)

powershell -NoProfile -Command "$tcp = New-Object System.Net.Sockets.TcpClient; try { $tcp.Connect('127.0.0.1', 8000); exit 0 } catch { exit 1 } finally { $tcp.Dispose() }" >nul 2>&1
if not errorlevel 1 (
    start "" "http://127.0.0.1:8000"
    exit /b 0
)

set "OPEN_IN_BROWSER=1"
node server.js
pause

@echo off
setlocal
cd /d "%~dp0"
if exist "C:\nvm4w\nodejs" set "PATH=C:\nvm4w\nodejs;%PATH%"

if not exist "%~dp0dist-electron\main.js" (
    echo [XENIDE] dist-electron\main.js not found. Running build first...
    call npm run build
    if %ERRORLEVEL% NEQ 0 (
        echo [XENIDE] Build failed. Cannot launch application.
        pause
        exit /b %ERRORLEVEL%
    )
)

set ELECTRON_RUN_AS_NODE=
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."

@echo off
setlocal enabledelayedexpansion
title XENIDE Production Builder
cd /d "%~dp0"

if exist "C:\nvm4w\nodejs" set "PATH=C:\nvm4w\nodejs;%PATH%"

echo ========================================================================
echo                         XENIDE BUILD SYSTEM
echo ========================================================================
echo.
echo  Target Executables:
echo    [1] Portable Standalone: XENIDE.exe
echo    [2] Windows Installer:   XENIDE SETUP.exe
echo.
echo ========================================================================
echo.

echo [Step 1/3] Compiling and Bundling Application (Vite + TypeScript)...
call npm run build
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Application build failed with code %ERRORLEVEL%.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [Step 2/3] Packaging Executables with electron-builder...
call npx electron-builder --win
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] electron-builder packaging failed with code %ERRORLEVEL%.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [Step 3/3] Organizing Release Executables...
if not exist "%~dp0output\release" mkdir "%~dp0output\release"

if exist "%~dp0output\build\XENIDE.exe" (
    copy /y "%~dp0output\build\XENIDE.exe" "%~dp0output\release\XENIDE.exe" >nul
)
if exist "%~dp0output\build\XENIDE SETUP.exe" (
    copy /y "%~dp0output\build\XENIDE SETUP.exe" "%~dp0output\release\XENIDE SETUP.exe" >nul
)

call node "%~dp0scripts\fix-win-integrity.cjs"

echo.
echo ========================================================================
echo                      BUILD COMPLETED SUCCESSFULLY!
echo ========================================================================
echo.
echo  Output Executables are ready in:
echo    - %~dp0output\release\
echo    - %~dp0output\build\
echo.
if exist "%~dp0output\release\XENIDE.exe" (
    echo   [+] Portable:  output\release\XENIDE.exe
)
if exist "%~dp0output\release\XENIDE SETUP.exe" (
    echo   [+] Installer: output\release\XENIDE SETUP.exe
)
echo.
echo ========================================================================
echo.
pause

@echo off
setlocal
set "PS1=%~dp0scripts\start-project.ps1"
if not exist "%PS1%" (
  echo [ERROR] Missing script:
  echo   %PS1%
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS1%" %*
echo.
pause

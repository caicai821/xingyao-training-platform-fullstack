@echo off
setlocal
set "PS1=%~dp0scripts\start-project.ps1"
if not exist "%PS1%" (
  echo [ERROR] Missing script:
  echo   %PS1%
  pause
  exit /b 1
)
set "PWSH="
where pwsh.exe >nul 2>nul && set "PWSH=pwsh.exe"
if not defined PWSH if exist "%ProgramFiles%\PowerShell\7\pwsh.exe" set "PWSH=%ProgramFiles%\PowerShell\7\pwsh.exe"
if not defined PWSH if exist "%ProgramFiles(x86)%\PowerShell\7\pwsh.exe" set "PWSH=%ProgramFiles(x86)%\PowerShell\7\pwsh.exe"
if not defined PWSH if exist "%LOCALAPPDATA%\Microsoft\WindowsApps\pwsh.exe" set "PWSH=%LOCALAPPDATA%\Microsoft\WindowsApps\pwsh.exe"
if not defined PWSH (
  echo [ERROR] PowerShell 7 ^(pwsh.exe^) is required but was not found.
  echo Install PowerShell 7 and try again: https://aka.ms/powershell
  pause
  exit /b 1
)
"%PWSH%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%PS1%" %*
echo.
pause

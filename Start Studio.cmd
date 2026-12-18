@echo off
setlocal
cd /d "%~dp0"
title YouTube Transcript Studio
call :check
if not errorlevel 1 goto open
if not exist "node_modules" (
  call npm ci
  if errorlevel 1 goto failed
)
if not exist "dist\index.html" (
  call npm run build
  if errorlevel 1 goto failed
)
start "YouTube Transcript Studio - keep open while using Studio" cmd.exe /k npm start
for /L %%i in (1,1,10) do (
  call :check
  if not errorlevel 1 goto open
  powershell.exe -NoProfile -Command "Start-Sleep -Seconds 1"
)
goto failed
:check
curl.exe --silent --fail --max-time 2 "http://127.0.0.1:3000/api/config" | findstr.exe /L "supabase.co" >nul
exit /b %errorlevel%
:open
start "" "http://localhost:3000"
exit /b
:failed
echo Studio could not start. Check the message above.
pause

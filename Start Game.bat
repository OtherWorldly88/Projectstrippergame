@echo off
title Stage (18+) game server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this again.
  start "" https://nodejs.org
  pause
  exit /b 1
)

echo Checking packages (the first run takes a minute)...
call npm install --no-audit --no-fund
if errorlevel 1 (
  echo npm install failed. See the messages above.
  pause
  exit /b 1
)

if not exist data\game.db (
  echo Creating demo data with placeholder images...
  call npm run seed
)

netstat -ano | findstr /r /c:":3417 .*LISTENING" >nul
if not errorlevel 1 (
  echo WARNING: port 3417 is already in use. If the game was already running, close that window first.
)
netstat -ano | findstr /r /c:":5280 .*LISTENING" >nul
if not errorlevel 1 (
  echo WARNING: port 5280 is already in use. If the game was already running, close that window first.
)

echo.
echo Starting the game. Your browser will open at http://localhost:5280
echo Demo logins: admin / viewer / Ruby / Jade / Sky, password: password123
echo Friends on the same Wi-Fi can join with the network address the server prints below.
echo Close this window to stop the server.
echo.
start "" cmd /c "timeout /t 6 /nobreak >nul & start http://localhost:5280"
call npm run dev
pause

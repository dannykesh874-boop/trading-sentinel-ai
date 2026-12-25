@echo off
title TRADING SENTINEL AI
cd /d "%~dp0"
if not exist node_modules (
  echo Installing required packages for the first run...
  call npm install
  if errorlevel 1 (
    echo.
    echo Installation failed. Check your internet connection and Node.js installation.
    pause
    exit /b 1
  )
)
echo.
echo Starting TRADING SENTINEL locally...
echo Keep this window open while using the app.
echo Open http://localhost:3000 in your browser.
echo.
call npm start
pause

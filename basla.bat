@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22+ lazimdir: https://nodejs.org & pause & exit /b 1)
set DEMO_PURCHASES=1
if not exist data mkdir data
node --disable-warning=ExperimentalWarning dist\server.mjs
pause

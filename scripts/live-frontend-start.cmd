@echo off
setlocal
set "FRONTEND_DIR=%~dp0..\frontend"
set "VITE_API_MODE=live"
set "VITE_API_BASE_URL=http://localhost:8080/api"

echo [AgentShield] Starting React frontend in LIVE mode on http://localhost:5173 targeting %VITE_API_BASE_URL%
cd /d "%FRONTEND_DIR%"
node node_modules\vite\bin\vite.js --host 127.0.0.1 --port 5173 --strictPort

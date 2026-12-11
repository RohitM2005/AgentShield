@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT_DIR=%%~fI"
set "ENV_FILE=%LOCALAPPDATA%\AgentShield\pg16-demo\controlled-file-agent.env"

if exist "%ENV_FILE%" (
  for /f "usebackq tokens=1* delims==" %%A in ("%ENV_FILE%") do (
    if "%%A"=="AGENTSHIELD_API_KEY" if "%AGENTSHIELD_API_KEY%"=="" set "AGENTSHIELD_API_KEY=%%B"
  )
)

if "%AGENTSHIELD_API_KEY%"=="" (
  echo [AgentShield] Missing AGENTSHIELD_API_KEY. Set it privately or populate "%ENV_FILE%". 1>&2
  exit /b 1
)

set "AGENTSHIELD_API_MODE=live"
set "AGENTSHIELD_API_BASE_URL=http://127.0.0.1:8080/api"
set "AGENTSHIELD_MCP_CONTROLLED_FILES=true"

cd /d "%ROOT_DIR%\agent"
"%ROOT_DIR%\agent\.venv\Scripts\python.exe" -B "%ROOT_DIR%\agent\mcp_server.py"

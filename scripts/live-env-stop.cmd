@echo off
setlocal
set "PG_BIN=C:\Program Files\PostgreSQL\16\bin"
set "PG_DATA=%LOCALAPPDATA%\AgentShield\pg16-demo\data"

echo [AgentShield] Stopping loopback listeners on ports 5173 and 8080 (if active)...
powershell -NoProfile -Command "foreach ($p in 5173, 8080) { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | ForEach-Object { if ($_.OwningProcess -gt 0) { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue; Write-Output ('Stopped listener on port ' + $p) } } }"

if exist "%PG_DATA%\PG_VERSION" (
  "%PG_BIN%\pg_ctl.exe" -D "%PG_DATA%" -m fast stop >nul 2>&1
  echo [AgentShield] Persistent PostgreSQL cluster on 127.0.0.1:5433 stopped (system port 5432 untouched).
) else (
  echo [AgentShield] No persistent cluster found at "%PG_DATA%".
)

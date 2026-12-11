@echo off
setlocal
set "PG_BIN=C:\Program Files\PostgreSQL\16\bin"
set "PG_DIR=%LOCALAPPDATA%\AgentShield\pg16-demo"
set "PG_DATA=%PG_DIR%\data"
set "PG_LOG=%PG_DIR%\postgres.log"
set "CRED_FILE=%PG_DIR%\live-credentials.env"

if not exist "%PG_BIN%\pg_ctl.exe" (
  echo [AgentShield] PostgreSQL 16 binaries not found at "%PG_BIN%".
  exit /b 1
)

if not exist "%PG_DIR%" mkdir "%PG_DIR%"

if exist "%PG_DATA%\PG_VERSION" goto :start_existing

echo [AgentShield] Initializing dedicated persistent PostgreSQL 16 cluster on 127.0.0.1:5433...
if "%DB_PASSWORD%"=="" (
  for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$s = Read-Host 'Enter new local password for PostgreSQL role agentshield_app (min 12 chars)' -AsSecureString; $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [Runtime.InteropServices.Marshal]::PtrToStringAuto($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }"`) do set "DB_PASSWORD=%%P"
)
if "%DB_PASSWORD%"=="" (
  echo [AgentShield] Aborted: empty database password.
  exit /b 1
)

for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $b = New-Object byte[] 24; $rng.GetBytes($b); [Convert]::ToBase64String($b) -replace '\+','-' -replace '/','_' -replace '=',''"`) do set "PG_SUPER_PW=%%P"

set "PW_TMP=%PG_DIR%\super_pw.tmp"
> "%PW_TMP%" echo %PG_SUPER_PW%
"%PG_BIN%\initdb.exe" -D "%PG_DATA%" -U pgadmin_demo --auth=scram-sha-256 --encoding=UTF8 --locale=C --pwfile="%PW_TMP%" >nul
set "INIT_RC=%ERRORLEVEL%"
del /f /q "%PW_TMP%" >nul 2>&1
if not "%INIT_RC%"=="0" (
  echo [AgentShield] initdb failed with exit code %INIT_RC%.
  exit /b %INIT_RC%
)

>> "%PG_DATA%\postgresql.conf" echo.
>> "%PG_DATA%\postgresql.conf" echo listen_addresses = '127.0.0.1'
>> "%PG_DATA%\postgresql.conf" echo port = 5433

"%PG_BIN%\pg_ctl.exe" -D "%PG_DATA%" -l "%PG_LOG%" -w -t 20 start >nul
if errorlevel 1 (
  echo [AgentShield] Failed to start PostgreSQL 16 on 127.0.0.1:5433. Check "%PG_LOG%".
  exit /b 1
)

set "PGPASS_TMP=%PG_DIR%\pgpass.tmp"
> "%PGPASS_TMP%" echo 127.0.0.1:5433:*:pgadmin_demo:%PG_SUPER_PW%
icacls "%PGPASS_TMP%" /inheritance:r /grant:r "%USERNAME%:F" >nul 2>&1
set "PGPASSFILE=%PGPASS_TMP%"
powershell -NoProfile -Command "$pw = $env:DB_PASSWORD -replace \"'\",\"''\"; & '%PG_BIN%\psql.exe' -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5433 -U pgadmin_demo -d postgres -c \"CREATE ROLE agentshield_app LOGIN PASSWORD '$pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;\"" >nul
if errorlevel 1 (
  del /f /q "%PGPASS_TMP%" >nul 2>&1
  echo [AgentShield] Failed creating role agentshield_app.
  exit /b 1
)
"%PG_BIN%\psql.exe" -w -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5433 -U pgadmin_demo -d postgres -c "CREATE DATABASE agentshield OWNER agentshield_app;" >nul
set "DB_RC=%ERRORLEVEL%"
del /f /q "%PGPASS_TMP%" >nul 2>&1
set "PGPASSFILE="
set "PG_SUPER_PW="
if not "%DB_RC%"=="0" (
  echo [AgentShield] Failed creating database agentshield.
  exit /b %DB_RC%
)
echo [AgentShield] Persistent database ready on 127.0.0.1:5433 (role: agentshield_app, db: agentshield).
exit /b 0

:start_existing
"%PG_BIN%\pg_isready.exe" -h 127.0.0.1 -p 5433 >nul 2>&1
if "%ERRORLEVEL%"=="0" (
  echo [AgentShield] PostgreSQL 16 on 127.0.0.1:5433 is already running.
  exit /b 0
)
"%PG_BIN%\pg_ctl.exe" -D "%PG_DATA%" -l "%PG_LOG%" -w -t 20 start >nul
if errorlevel 1 (
  echo [AgentShield] Failed starting PostgreSQL 16 on 127.0.0.1:5433. Check "%PG_LOG%".
  exit /b 1
)
echo [AgentShield] Started persistent PostgreSQL 16 cluster on 127.0.0.1:5433.
exit /b 0

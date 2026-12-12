@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT_DIR=%%~fI"
if not defined AGENTSHIELD_BACKEND_DIR if exist "%ROOT_DIR%\backend\mvnw.cmd" set "AGENTSHIELD_BACKEND_DIR=%ROOT_DIR%\backend"
if "%AGENTSHIELD_BACKEND_DIR%"=="" set "AGENTSHIELD_BACKEND_DIR=%ROOT_DIR%\..\AgentShield-Backend-Review\backend"
set "JAVA_HOME=C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
set "PATH=%JAVA_HOME%\bin;%PATH%"
set "PG_BIN=C:\Program Files\PostgreSQL\16\bin"
set "CRED_FILE=%LOCALAPPDATA%\AgentShield\pg16-demo\live-credentials.env"

if not exist "%AGENTSHIELD_BACKEND_DIR%\mvnw.cmd" (
  echo [AgentShield] Backend worktree not found at "%AGENTSHIELD_BACKEND_DIR%".
  exit /b 1
)

if exist "%CRED_FILE%" (
  for /f "usebackq tokens=1* delims==" %%A in ("%CRED_FILE%") do (
    if "%%A"=="DB_PASSWORD" if "%DB_PASSWORD%"=="" set "DB_PASSWORD=%%B"
    if "%%A"=="JWT_SECRET_BASE64" if "%JWT_SECRET_BASE64%"=="" set "JWT_SECRET_BASE64=%%B"
    if "%%A"=="BOOTSTRAP_ADMIN_PASSWORD" if "%BOOTSTRAP_ADMIN_PASSWORD%"=="" set "BOOTSTRAP_ADMIN_PASSWORD=%%B"
    if "%%A"=="BOOTSTRAP_APPROVER_PASSWORD" if "%BOOTSTRAP_APPROVER_PASSWORD%"=="" set "BOOTSTRAP_APPROVER_PASSWORD=%%B"
  )
)

"%PG_BIN%\pg_isready.exe" -h 127.0.0.1 -p 5433 >nul 2>&1
if errorlevel 1 (
  call "%~dp0live-pg5433-start.cmd"
  if errorlevel 1 exit /b 1
)

if "%DB_PASSWORD%"=="" (
  for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$s = Read-Host 'Enter DB_PASSWORD for agentshield_app on 5433' -AsSecureString; $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [Runtime.InteropServices.Marshal]::PtrToStringAuto($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }"`) do set "DB_PASSWORD=%%P"
)
if "%JWT_SECRET_BASE64%"=="" (
  for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $b = New-Object byte[] 32; $rng.GetBytes($b); [Convert]::ToBase64String($b)"`) do set "JWT_SECRET_BASE64=%%P"
)
if "%BOOTSTRAP_ADMIN_PASSWORD%"=="" (
  for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$s = Read-Host 'Enter BOOTSTRAP_ADMIN_PASSWORD (16-128 chars, blank if already seeded)' -AsSecureString; $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [Runtime.InteropServices.Marshal]::PtrToStringAuto($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }"`) do set "BOOTSTRAP_ADMIN_PASSWORD=%%P"
)
if "%BOOTSTRAP_APPROVER_PASSWORD%"=="" (
  for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$s = Read-Host 'Enter BOOTSTRAP_APPROVER_PASSWORD (16-128 chars, blank if already seeded)' -AsSecureString; $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [Runtime.InteropServices.Marshal]::PtrToStringAuto($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }"`) do set "BOOTSTRAP_APPROVER_PASSWORD=%%P"
)

set "SERVER_ADDRESS=127.0.0.1"
set "SERVER_PORT=8080"
set "DB_URL=jdbc:postgresql://127.0.0.1:5433/agentshield"
set "DB_USER=agentshield_app"
set "JWT_ISSUER=agentshield-backend"
set "JWT_AUDIENCE=agentshield-api"
set "JWT_TTL_SECONDS=3600"
if "%BOOTSTRAP_ADMIN_EMAIL%"=="" set "BOOTSTRAP_ADMIN_EMAIL=admin@agentshield.local"
if "%BOOTSTRAP_APPROVER_EMAIL%"=="" set "BOOTSTRAP_APPROVER_EMAIL=approver@agentshield.local"
if "%BOOTSTRAP_ADMIN_PASSWORD%"=="" set "BOOTSTRAP_ADMIN_EMAIL="
if "%BOOTSTRAP_APPROVER_PASSWORD%"=="" set "BOOTSTRAP_APPROVER_EMAIL="
set "CORS_ALLOWED_ORIGIN=http://localhost:5173"
if "%AGENTSHIELD_CONTROLLED_FILES_WORKER_ENABLED%"=="" set "AGENTSHIELD_CONTROLLED_FILES_WORKER_ENABLED=true"
if "%AGENTSHIELD_CONTROLLED_FILES_PYTHON_EXECUTABLE%"=="" set "AGENTSHIELD_CONTROLLED_FILES_PYTHON_EXECUTABLE=%ROOT_DIR%\agent\.venv\Scripts\python.exe"
if "%AGENTSHIELD_CONTROLLED_FILES_WORKER_SCRIPT_PATH%"=="" set "AGENTSHIELD_CONTROLLED_FILES_WORKER_SCRIPT_PATH=%ROOT_DIR%\agent\controlled_file_worker.py"

echo [AgentShield] Starting Spring Boot live backend on http://127.0.0.1:8080/api (PostgreSQL 127.0.0.1:5433)...
cd /d "%AGENTSHIELD_BACKEND_DIR%"
call mvnw.cmd -B spring-boot:run

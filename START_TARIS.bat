@echo off
setlocal
title TARIS Launcher - Target Alignment, Registration ^& Impact Scoring
cd /d "%~dp0"

echo =====================================================================
echo  TARIS PLATFORM - STARTUP LAUNCHER
echo  Target Alignment, Registration ^& Impact Scoring
echo =====================================================================
echo.

:: 1. Check if Python is available
where python >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Python was not found in PATH!
    echo Please install Python 3.12 or add it to your system PATH.
    echo.
    pause
    exit /b 1
)

:: 2. Check if Docker command is available
where docker >nul 2>nul
if %errorlevel% neq 0 (
    echo [WARNING] 'docker' command was not found in PATH.
    echo Searching standard installation path...
    if exist "%ProgramFiles%\Docker\Docker\resources\bin\docker.exe" (
        set "PATH=%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"
    ) else if exist "%ProgramW6432%\Docker\Docker\resources\bin\docker.exe" (
        set "PATH=%ProgramW6432%\Docker\Docker\resources\bin;%PATH%"
    ) else if exist "%LOCALAPPDATA%\Programs\Docker\resources\bin\docker.exe" (
        set "PATH=%LOCALAPPDATA%\Programs\Docker\resources\bin;%PATH%"
    ) else (
        echo [ERROR] Docker is not installed or not in PATH.
        mshta "javascript:alert('Docker was not found on this system.\n\nPlease install or start Docker Desktop to run TARIS.');close();"
        pause
        exit /b 1
    )
)

:: 3. Check Docker daemon status and launch Docker Desktop if needed
echo [LAUNCHER] Checking Docker daemon status...
docker info >nul 2>nul
if %errorlevel% equ 0 goto docker_ready

echo [LAUNCHER] Docker engine is not running. Attempting to start Docker Desktop...
if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" (
    start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
) else if exist "%ProgramW6432%\Docker\Docker\Docker Desktop.exe" (
    start "" "%ProgramW6432%\Docker\Docker\Docker Desktop.exe"
) else if exist "%LOCALAPPDATA%\Programs\Docker\Docker\Docker Desktop.exe" (
    start "" "%LOCALAPPDATA%\Programs\Docker\Docker\Docker Desktop.exe"
) else (
    echo [WARNING] Could not locate Docker Desktop executable automatically.
)

echo [LAUNCHER] Waiting for Docker daemon to initialize...
for /l %%I in (1,1,30) do (
    docker info >nul 2>nul
    if not errorlevel 1 goto docker_ready
    timeout /t 2 /nobreak >nul
)
echo [WARNING] Docker daemon did not respond within timeout.

:docker_ready
:: 4. Ensure PostgreSQL Docker container (taris-postgres) is running
echo [LAUNCHER] Ensuring PostgreSQL Docker container (taris-postgres) is open...
docker ps --filter "name=taris-postgres" --format "{{.Names}}" 2>nul | findstr /i "taris-postgres" >nul 2>nul
if %errorlevel% equ 0 (
    echo [LAUNCHER] Container 'taris-postgres' is active.
    goto container_ready
)

docker ps -a --filter "name=taris-postgres" --format "{{.Names}}" 2>nul | findstr /i "taris-postgres" >nul 2>nul
if %errorlevel% equ 0 (
    echo [LAUNCHER] Container 'taris-postgres' exists. Starting...
    docker start taris-postgres
    goto container_ready
)

:: Check for legacy pilss-postgres if present
docker ps -a --filter "name=pilss-postgres" --format "{{.Names}}" 2>nul | findstr /i "pilss-postgres" >nul 2>nul
if %errorlevel% equ 0 (
    echo [LAUNCHER] Legacy container 'pilss-postgres' exists. Starting...
    docker start pilss-postgres
    goto container_ready
)

echo [LAUNCHER] Container 'taris-postgres' not found. Starting via docker compose...
docker compose up -d postgres

:container_ready
:: 5. Run python launcher (handles DB verification, dependencies, backend and frontend)
echo [LAUNCHER] Initiating system services...
python "%~dp0start_platform.py"

if %errorlevel% neq 0 (
    echo.
    echo [LAUNCHER] Startup halted or exited with error code %errorlevel%.
    pause
)

endlocal

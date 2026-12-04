import os
import shutil
import signal
import subprocess
import sys
import threading
import time
from typing import Optional

# Resolve project root dynamically based on script location.
# Never rely on os.getcwd() or hardcoded machine paths so this script
# can be safely run from any working directory, drive, or user account.
PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))

# Colored log prefixes using ANSI escape codes
COLOR_BACKEND = "\033[94m" # Blue
COLOR_FRONTEND = "\033[96m" # Cyan
COLOR_SYSTEM = "\033[93m"   # Yellow
COLOR_RESET = "\033[0m"

processes = []
backend_proc = None
shutdown_initiated = False


def run_log_reader(process, prefix, color):
    """Reads stdout of a subprocess and prints it with a colored prefix."""
    try:
        for line in iter(process.stdout.readline, ''):
            if not line:
                break
            if shutdown_initiated:
                continue
            print(f"{color}{prefix}{COLOR_RESET} {line.strip()}", flush=True)
    except Exception as e:
        if not shutdown_initiated:
            print(f"{COLOR_SYSTEM}[LAUNCHER-ERROR] Error reading output from {prefix}: {e}{COLOR_RESET}", flush=True)


def show_alert_dialog(title: str, message: str):
    """Displays a native Windows alert message box or falls back to console."""
    if os.name == "nt":
        try:
            import ctypes
            # MB_ICONEXCLAMATION (0x30) | MB_OK (0x0) | MB_SYSTEMMODAL (0x1000)
            ctypes.windll.user32.MessageBoxW(0, message, title, 0x30 | 0x1000)
            return
        except Exception:
            pass
    print(f"\n{'='*70}\n[ACTION REQUIRED] {title}\n{message}\n{'='*70}\n", flush=True)


def ensure_docker_in_path():
    """Ensures docker CLI executable is present in PATH on Windows."""
    if shutil.which("docker"):
        return
    candidates = [
        r"%ProgramFiles%\Docker\Docker\resources\bin",
        r"%ProgramW6432%\Docker\Docker\resources\bin",
        r"%LOCALAPPDATA%\Programs\Docker\resources\bin",
        r"%ProgramFiles%\Docker\Docker",
    ]
    for c in candidates:
        expanded = os.path.expandvars(c)
        if os.path.exists(os.path.join(expanded, "docker.exe")):
            os.environ["PATH"] = expanded + os.pathsep + os.environ.get("PATH", "")
            print(f"{COLOR_SYSTEM}[LAUNCHER] Added Docker to PATH from: {expanded}{COLOR_RESET}")
            break


def is_docker_running() -> bool:
    """Checks whether the Docker daemon is responding."""
    try:
        res = subprocess.run(
            ["docker", "info"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=5
        )
        return res.returncode == 0
    except Exception:
        return False


def try_launch_docker_desktop() -> bool:
    """Attempts to start Docker Desktop on Windows using system environment variables."""
    if os.name != "nt":
        return False

    standard_paths = [
        os.path.expandvars(r"%ProgramFiles%\Docker\Docker\Docker Desktop.exe"),
        os.path.expandvars(r"%ProgramW6432%\Docker\Docker\Docker Desktop.exe"),
        os.path.expandvars(r"%LOCALAPPDATA%\Programs\Docker\Docker\Docker Desktop.exe"),
        os.path.expandvars(r"%ProgramFiles(x86)%\Docker\Docker\Docker Desktop.exe"),
    ]
    for exe_path in standard_paths:
        if exe_path and os.path.exists(exe_path):
            try:
                print(f"{COLOR_SYSTEM}[LAUNCHER] Launching Docker Desktop from {exe_path}...{COLOR_RESET}")
                subprocess.Popen([exe_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return True
            except Exception as e:
                print(f"{COLOR_SYSTEM}[LAUNCHER] Could not start Docker Desktop executable: {e}{COLOR_RESET}")
    return False


def ensure_docker_and_db() -> str:
    """
    Verifies that:
    1. Docker daemon is available and running (or tries to launch Docker Desktop and waits).
    2. If Docker cannot be started, displays a modal dialog and stops until user launches it.
    3. The PostgreSQL database container ('taris-postgres') is started and ready.
    Returns the database connection URL for the backend.
    """
    ensure_docker_in_path()

    print(f"{COLOR_SYSTEM}[LAUNCHER] Checking Docker Engine status...{COLOR_RESET}")
    if not is_docker_running():
        print(f"{COLOR_SYSTEM}[LAUNCHER] Docker engine is not currently running. Attempting to start Docker Desktop...{COLOR_RESET}")
        launched = try_launch_docker_desktop()
        
        # Poll for up to 60 seconds for Docker engine to become responsive
        max_wait_seconds = 60
        start_wait = time.time()
        docker_ready = False
        
        print(f"{COLOR_SYSTEM}[LAUNCHER] Waiting for Docker engine to initialize...{COLOR_RESET}")
        while time.time() - start_wait < max_wait_seconds:
            time.sleep(3)
            if is_docker_running():
                docker_ready = True
                print(f"{COLOR_SYSTEM}[LAUNCHER] Docker engine is online!{COLOR_RESET}")
                break
                
        if not docker_ready:
            msg = (
                "Docker Engine is not running or not installed.\n\n"
                "Please start Docker Desktop manually to enable the PostgreSQL database container, "
                "then restart the TARIS Launcher.\n\n"
                "Process stopped."
            )
            print(f"{COLOR_SYSTEM}[LAUNCHER-ERROR] {msg}{COLOR_RESET}")
            show_alert_dialog("TARIS - Docker Required", msg)
            sys.exit(1)

    # Docker is running, now ensure the database container is active
    container_name = "taris-postgres"
    db_name = "taris_db"
    print(f"{COLOR_SYSTEM}[LAUNCHER] Verifying database container '{container_name}'...{COLOR_RESET}")
    try:
        # Check if taris-postgres container exists
        inspect_proc = subprocess.run(
            ["docker", "ps", "-a", "--filter", "name=taris-postgres", "--format", "{{.Names}} - {{.Status}}"],
            capture_output=True,
            text=True,
            timeout=10,
            cwd=PROJECT_ROOT
        )
        container_output = inspect_proc.stdout.strip()
        
        if "taris-postgres" in container_output:
            container_name = "taris-postgres"
            db_name = "taris_db"
            if "Up " not in container_output:
                print(f"{COLOR_SYSTEM}[LAUNCHER] Container '{container_name}' exists but is stopped. Starting...{COLOR_RESET}")
                subprocess.run(["docker", "start", container_name], check=True, cwd=PROJECT_ROOT)
            else:
                print(f"{COLOR_SYSTEM}[LAUNCHER] Container '{container_name}' is already running.{COLOR_RESET}")
        else:
            # Check for legacy container
            legacy_proc = subprocess.run(
                ["docker", "ps", "-a", "--filter", "name=pilss-postgres", "--format", "{{.Names}} - {{.Status}}"],
                capture_output=True,
                text=True,
                timeout=10,
                cwd=PROJECT_ROOT
            )
            legacy_output = legacy_proc.stdout.strip()
            if "pilss-postgres" in legacy_output:
                container_name = "pilss-postgres"
                db_name = "pilss_db"
                if "Up " not in legacy_output:
                    print(f"{COLOR_SYSTEM}[LAUNCHER] Legacy container '{container_name}' exists but is stopped. Starting...{COLOR_RESET}")
                    subprocess.run(["docker", "start", container_name], check=True, cwd=PROJECT_ROOT)
                else:
                    print(f"{COLOR_SYSTEM}[LAUNCHER] Legacy container '{container_name}' is already running.{COLOR_RESET}")
            else:
                # Neither exists, launch via docker compose up -d postgres
                print(f"{COLOR_SYSTEM}[LAUNCHER] Container '{container_name}' not found. Creating and starting via docker compose...{COLOR_RESET}")
                subprocess.run(["docker", "compose", "up", "-d", "postgres"], check=True, cwd=PROJECT_ROOT)

        # Wait up to 20 seconds for pg_isready inside the container
        print(f"{COLOR_SYSTEM}[LAUNCHER] Waiting for PostgreSQL database to be healthy...{COLOR_RESET}")
        ready = False
        for _ in range(20):
            probe = subprocess.run(
                ["docker", "exec", container_name, "pg_isready", "-U", "postgres", "-d", db_name],
                capture_output=True,
                text=True,
                cwd=PROJECT_ROOT
            )
            if probe.returncode == 0:
                ready = True
                break
            time.sleep(1)
            
        if ready:
            print(f"{COLOR_SYSTEM}[LAUNCHER] PostgreSQL database container '{container_name}' is ready on port 5434.{COLOR_RESET}")
        else:
            print(f"{COLOR_SYSTEM}[LAUNCHER] Database container started; startup will proceed.{COLOR_RESET}")

    except Exception as db_err:
        print(f"{COLOR_SYSTEM}[LAUNCHER-WARNING] Notice when checking database container: {db_err}{COLOR_RESET}")

    # Set DATABASE_URL targeting the docker container on port 5434
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        pg_user = os.environ.get("TARIS_PG_USER", os.environ.get("PILSS_PG_USER", "postgres"))
        pg_pass = os.environ.get("TARIS_PG_PASSWORD", os.environ.get("PILSS_PG_PASSWORD", "postgres"))
        pg_host = os.environ.get("TARIS_PG_HOST", os.environ.get("PILSS_PG_HOST", "127.0.0.1"))
        pg_port = os.environ.get("TARIS_PG_PORT", os.environ.get("PILSS_PG_PORT", "5434"))
        pg_db = os.environ.get("TARIS_PG_DB", os.environ.get("PILSS_PG_DB", db_name))
        db_url = f"postgresql+asyncpg://{pg_user}:{pg_pass}@{pg_host}:{pg_port}/{pg_db}"

    print(f"{COLOR_SYSTEM}[LAUNCHER] Backend database: PostgreSQL Docker container on port 5434 ({db_url}){COLOR_RESET}")
    return db_url


def is_venv_valid(python_exe: str) -> bool:
    """Tests if the python executable in the venv can execute code on this machine."""
    if not os.path.exists(python_exe):
        return False
    try:
        res = subprocess.run(
            [python_exe, "-c", "import sys; sys.exit(0)"],
            capture_output=True,
            timeout=5
        )
        return res.returncode == 0
    except Exception:
        return False


def install_backend_deps() -> str:
    """
    Sets up or verifies the Python virtual environment and dependencies.
    Self-heals if the project directory was moved or copied from another machine.
    """
    print(f"{COLOR_SYSTEM}[LAUNCHER] Checking backend virtual environment...{COLOR_RESET}")
    venv_dir = os.path.join(PROJECT_ROOT, "tarisVenv")
    if not os.path.exists(venv_dir) and os.path.exists(os.path.join(PROJECT_ROOT, "pilssVenv")):
        venv_dir = os.path.join(PROJECT_ROOT, "pilssVenv")
    
    # Path to python inside venv depending on OS
    if os.name == "nt":  # Windows
        python_exe = os.path.join(venv_dir, "Scripts", "python.exe")
    else:  # Linux/macOS
        python_exe = os.path.join(venv_dir, "bin", "python")

    # If venv is missing or invalid for this machine (e.g. copied from teammate's machine), recreate it
    if not os.path.exists(venv_dir) or not is_venv_valid(python_exe):
        if os.path.exists(venv_dir):
            print(f"{COLOR_SYSTEM}[LAUNCHER] Existing virtual environment is invalid for this system (moved/copied across folders or systems). Recreating...{COLOR_RESET}")
            try:
                shutil.rmtree(venv_dir, ignore_errors=True)
            except Exception as e:
                print(f"{COLOR_SYSTEM}[LAUNCHER-WARNING] Could not fully remove old venv: {e}{COLOR_RESET}")

        print(f"{COLOR_SYSTEM}[LAUNCHER] Creating clean virtual environment for this machine...{COLOR_RESET}")
        subprocess.run([sys.executable, "-m", "venv", venv_dir], check=True, cwd=PROJECT_ROOT)
        print(f"{COLOR_SYSTEM}[LAUNCHER] Upgrading pip...{COLOR_RESET}")
        subprocess.run([python_exe, "-m", "pip", "install", "--upgrade", "pip"], cwd=PROJECT_ROOT)

    root_req = os.path.join(PROJECT_ROOT, "requirements.txt")
    if os.path.exists(root_req):
        print(f"{COLOR_SYSTEM}[LAUNCHER] Verifying packages from requirements.txt...{COLOR_RESET}")
        # ALWAYS invoke via python_exe -m pip to bypass static wrapper path mismatches
        subprocess.run([python_exe, "-m", "pip", "install", "-r", root_req], cwd=PROJECT_ROOT)
    return python_exe


def install_frontend_deps():
    print(f"{COLOR_SYSTEM}[LAUNCHER] Verifying frontend dependencies (npm install)...{COLOR_RESET}")
    frontend_dir = os.path.join(PROJECT_ROOT, "frontend")
    shell_arg = True if os.name == "nt" else False
    subprocess.run("npm install", shell=shell_arg, cwd=frontend_dir)


def start_backend(python_exe: str, db_url: Optional[str] = None):
    global backend_proc
    print(f"{COLOR_SYSTEM}[LAUNCHER] Starting FastAPI Backend on port 8000...{COLOR_RESET}")
    backend_dir = os.path.join(PROJECT_ROOT, "backend")

    # Point the backend at the database container. A child
    # process env var takes priority over backend/.env in pydantic-settings,
    # so the launcher's target database always wins for this run.
    child_env = os.environ.copy()
    if db_url:
        child_env["DATABASE_URL"] = db_url

    # Launch runner script inside venv
    run_file = os.path.join(backend_dir, "run.py")
    proc = subprocess.Popen(
        [python_exe, run_file],
        cwd=backend_dir,
        env=child_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1
    )
    processes.append(proc)
    backend_proc = proc
    
    # Start thread to read logs
    t = threading.Thread(target=run_log_reader, args=(proc, "[BACKEND]", COLOR_BACKEND), daemon=True)
    t.start()


def get_local_ip() -> str:
    """Detects the host's primary local IP address on the network."""
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
    except Exception:
        ip = '127.0.0.1'
    finally:
        s.close()
    return ip


def is_local_ip_url(url: str) -> bool:
    """Checks if the URL contains localhost, 127.x.x.x, or a local IP address."""
    import re
    match = re.search(r'//(localhost|127\.\d+\.\d+\.\d+|\d+\.\d+\.\d+\.\d+)', url)
    if match:
        ip = match.group(1)
        if ip == 'localhost':
            return True
        parts = ip.split('.')
        if len(parts) == 4:
            p1 = int(parts[0])
            p2 = int(parts[1])
            if p1 == 10 or p1 == 127:
                return True
            if p1 == 192 and p2 == 168:
                return True
            if p1 == 172 and 16 <= p2 <= 31:
                return True
    return False


def setup_environment():
    """Generates or updates frontend/.env with the detected local IP address."""
    import socket
    try:
        addr_info = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
        all_ips = list(set([item[4][0] for item in addr_info]))
    except Exception:
        all_ips = []
        
    primary_ip = get_local_ip()
    if primary_ip not in all_ips and primary_ip != '127.0.0.1':
        all_ips.append(primary_ip)
        
    # Filter out loopback
    all_ips = [ip for ip in all_ips if ip != '127.0.0.1']
    if not all_ips:
        all_ips = ['127.0.0.1']
        
    # Select the best IP to write to .env
    # We prefer physical adapters (like 192.168.x.x or 172.x.x.x that isn't WSL 172.19.x.x or WARP 172.16.x.x)
    local_ip = primary_ip
    for ip in all_ips:
        if ip.startswith("192.168."):
            local_ip = ip
            break
        elif ip.startswith("172.") and not ip.startswith("172.19.") and not ip.startswith("172.16."):
            local_ip = ip
            break
            
    print(f"{COLOR_SYSTEM}[LAUNCHER] Detected local IP addresses: {', '.join(all_ips)}{COLOR_RESET}")
    print(f"{COLOR_SYSTEM}[LAUNCHER] Selected IP for .env configuration: {local_ip}{COLOR_RESET}")
    
    # Configure production frontend and optional sibling workbench if present
    target_frontend_dirs = [os.path.join(PROJECT_ROOT, "frontend")]
    parent_dir = os.path.dirname(PROJECT_ROOT)
    workbench_dir = os.path.join(parent_dir, "TARIS Frontend workbench")
    if os.path.exists(workbench_dir):
        target_frontend_dirs.append(workbench_dir)

    for f_dir in target_frontend_dirs:
        env_path = os.path.join(f_dir, ".env")
        lines = []
        has_backend_url = False
        has_ws_url = False
        
        if os.path.exists(env_path):
            with open(env_path, 'r', encoding='utf-8') as f:
                existing_lines = f.readlines()
            for line in existing_lines:
                if line.strip().startswith("NEXT_PUBLIC_BACKEND_URL"):
                    has_backend_url = True
                    val = line.split("=", 1)[1].strip()
                    if not val or is_local_ip_url(val):
                        lines.append(f"NEXT_PUBLIC_BACKEND_URL=http://{local_ip}:8000\n")
                    else:
                        lines.append(line)
                elif line.strip().startswith("NEXT_PUBLIC_WS_URL"):
                    has_ws_url = True
                    val = line.split("=", 1)[1].strip()
                    if not val or is_local_ip_url(val):
                        lines.append(f"NEXT_PUBLIC_WS_URL=ws://{local_ip}:8000\n")
                    else:
                        lines.append(line)
                else:
                    lines.append(line)
        
        if not has_backend_url:
            lines.append(f"NEXT_PUBLIC_BACKEND_URL=http://{local_ip}:8000\n")
        if not has_ws_url:
            lines.append(f"NEXT_PUBLIC_WS_URL=ws://{local_ip}:8000\n")
            
        with open(env_path, 'w', encoding='utf-8') as f:
            f.writelines(lines)
            
    print(f"{COLOR_SYSTEM}[LAUNCHER] Configured frontend environment to point to: {local_ip}{COLOR_RESET}")
    return local_ip, all_ips


def start_frontend():
    print(f"{COLOR_SYSTEM}[LAUNCHER] Starting Next.js Frontend on port 3000 (binding to all interfaces)...{COLOR_RESET}")
    frontend_dir = os.path.join(PROJECT_ROOT, "frontend")
    
    shell_arg = True if os.name == "nt" else False
    proc = subprocess.Popen(
        "npm run dev -- --webpack -H 0.0.0.0",
        shell=shell_arg,
        cwd=frontend_dir,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1
    )
    processes.append(proc)
    
    # Start thread to read logs
    t = threading.Thread(target=run_log_reader, args=(proc, "[FRONTEND]", COLOR_FRONTEND), daemon=True)
    t.start()


def shutdown_handler(signum, frame):
    clean_exit()


def clean_exit():
    global shutdown_initiated
    shutdown_initiated = True
    print(f"\n{COLOR_SYSTEM}[LAUNCHER] Intercepted exit signal. Shutting down platform...{COLOR_RESET}")
    for p in processes:
        try:
            print(f"{COLOR_SYSTEM}[LAUNCHER] Stopping subprocess PID: {p.pid}...{COLOR_RESET}")
            if os.name == "nt":
                subprocess.run(f"taskkill /F /T /PID {p.pid}", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            else:
                p.terminate()
                p.wait(timeout=3)
        except Exception as e:
            print(f"Error terminating process: {e}")
    print(f"{COLOR_SYSTEM}[LAUNCHER] Exited cleanly.{COLOR_RESET}")
    sys.exit(0)


def main():
    signal.signal(signal.SIGINT, shutdown_handler)
    signal.signal(signal.SIGTERM, shutdown_handler)
    
    print(f"{COLOR_SYSTEM}=== TARIS PLATFORM LAUNCHER ==={COLOR_RESET}")
    try:
        # Step 0: Ensure Docker engine is active and database container is ready
        db_url = ensure_docker_and_db()

        # Step 1: Pre-flight installations
        python_exe = install_backend_deps()
        install_frontend_deps()
        
        # Step 2: Setup environment variables with local IP
        local_ip, all_ips = setup_environment()
        
        # Step 3: Start services
        start_backend(python_exe, db_url)
        # Wait a moment for database / schema sync before starting frontend
        time.sleep(2.0)
        start_frontend()

        print(f"{COLOR_SYSTEM}=================================================================={COLOR_RESET}")
        print(f"{COLOR_SYSTEM}[LAUNCHER] System running!{COLOR_RESET}")
        print(f"{COLOR_SYSTEM}[LAUNCHER] Local host access:         http://localhost:3000{COLOR_RESET}")
        for ip in all_ips:
            print(f"{COLOR_SYSTEM}[LAUNCHER] Other devices on network:  http://{ip}:3000{COLOR_RESET}")
        print(f"{COLOR_SYSTEM}=================================================================={COLOR_RESET}")
        print(f"{COLOR_SYSTEM}[LAUNCHER] Press Ctrl+C to terminate services.{COLOR_RESET}")
        
        # Keep launcher thread alive
        while True:
            time.sleep(1)
            for p in processes:
                if p.poll() is not None:
                    if p is backend_proc:
                        print(f"{COLOR_SYSTEM}[LAUNCHER] Backend subprocess exited with code {p.returncode}. Stopping all...{COLOR_RESET}")
                        clean_exit()
                    else:
                        print(f"{COLOR_SYSTEM}[LAUNCHER] Frontend subprocess exited with code {p.returncode}. Backend keeps running.{COLOR_RESET}")
                        
    except KeyboardInterrupt:
        clean_exit()
    except Exception as e:
        print(f"{COLOR_SYSTEM}[LAUNCHER-FATAL] Startup failed: {e}{COLOR_RESET}")
        clean_exit()


if __name__ == "__main__":
    main()

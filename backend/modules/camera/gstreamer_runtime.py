"""
Dynamic GStreamer Runtime Resolver & DLL Binder for Windows.
Locates GStreamer installation without hardcoding machine-specific paths,
registers native DLL directory with Windows, configures plugin paths,
and safely initializes PyGObject Gst bindings.
"""

from __future__ import annotations

import os
import sys
import shutil
import platform
from pathlib import Path
from typing import Optional, Tuple, Any


class GStreamerRuntimeError(RuntimeError):
    pass


_dll_directory_handle = None
_gst_initialized = False
_gst_module = None
_gst_root: Optional[Path] = None


def project_root() -> Path:
    """Returns the root directory of the current project."""
    return Path(__file__).resolve().parents[2]


def _is_valid_gstreamer_root(root: Path) -> bool:
    """Validates whether a directory contains a functional GStreamer installation."""
    if not root or not root.exists():
        return False
    bin_dir = root / "bin"
    plugin_dir = root / "lib" / "gstreamer-1.0"
    return (
        (bin_dir / "gstreamer-1.0-0.dll").is_file()
        and (bin_dir / "gst-launch-1.0.exe").is_file()
        and plugin_dir.is_dir()
    )


def _find_gstreamer_under(base: Path) -> Optional[Path]:
    """Searches a directory recursively for a GStreamer installation."""
    if not base or not base.exists():
        return None
    if _is_valid_gstreamer_root(base):
        return base.resolve()

    # Search for gst-launch-1.0.exe up to depth 3
    for gst_exe in base.rglob("gst-launch-1.0.exe"):
        candidate = gst_exe.parent.parent
        if _is_valid_gstreamer_root(candidate):
            return candidate.resolve()
    return None


def _find_gst_from_path() -> Optional[Path]:
    """Finds GStreamer from system PATH."""
    exe = shutil.which("gst-launch-1.0")
    if not exe:
        return None
    candidate = Path(exe).resolve().parent.parent
    if _is_valid_gstreamer_root(candidate):
        return candidate.resolve()
    return None


def resolve_gstreamer_root() -> Path:
    """
    Dynamically discovers the GStreamer installation root directory.
    Evaluates:
      1. GST_RUNTIME_ROOT environment variable
      2. Standard installer variables: GSTREAMER_1_0_ROOT_MSVC_X86_64, GSTREAMER_1_0_ROOT_X86_64
      3. Project-local .runtime/gstreamer
      4. Sibling repositories (e.g. Flight-Tracking-Project/.runtime/gstreamer or ../.runtime/gstreamer)
      5. Standard Windows installation paths (C:\\gstreamer\\1.0\\msvc_x86_64, %LOCALAPPDATA%\\Programs\\gstreamer)
      6. System PATH (shutil.which)
    """
    if platform.system() != "Windows":
        raise GStreamerRuntimeError("GStreamer runtime resolver currently supports Windows.")

    root_proj = project_root()
    candidates: list[Tuple[str, Optional[Path]]] = []

    # 1. Explicit GST_RUNTIME_ROOT
    env_gst = os.environ.get("GST_RUNTIME_ROOT")
    if env_gst:
        candidates.append(("GST_RUNTIME_ROOT", Path(env_gst).resolve()))

    # 2. Standard GStreamer installer environment variables
    for env_var in ["GSTREAMER_1_0_ROOT_MSVC_X86_64", "GSTREAMER_1_0_ROOT_X86_64"]:
        val = os.environ.get(env_var)
        if val:
            candidates.append((env_var, Path(val).resolve()))

    # 3. Project-local .runtime/gstreamer
    candidates.append(("project-local .runtime", _find_gstreamer_under(root_proj / ".runtime" / "gstreamer")))

    # 4. Sibling relative folders (e.g. relative to project parent)
    parent_dir = root_proj.parent
    candidates.append(("parent .runtime", _find_gstreamer_under(parent_dir / ".runtime" / "gstreamer")))
    for sibling in parent_dir.iterdir():
        if sibling.is_dir() and sibling != root_proj:
            cand = _find_gstreamer_under(sibling / ".runtime" / "gstreamer")
            if cand:
                candidates.append((f"sibling {sibling.name} runtime", cand))

    # 5. Standard Windows locations
    sys_drive = os.environ.get("SystemDrive", "C:")
    std_paths = [
        Path(f"{sys_drive}/gstreamer/1.0/msvc_x86_64"),
        Path(f"{sys_drive}/gstreamer/1.0/x86_64"),
        Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "gstreamer" / "1.0" / "msvc_x86_64" if os.environ.get("LOCALAPPDATA") else None,
        Path(os.environ.get("ProgramFiles", f"{sys_drive}/Program Files")) / "gstreamer" / "1.0" / "msvc_x86_64"
    ]
    for p in std_paths:
        if p and p.exists():
            candidates.append((f"standard path ({p})", _find_gstreamer_under(p)))

    # 6. System PATH
    candidates.append(("PATH", _find_gst_from_path()))

    searched_log = []
    for source, cand_path in candidates:
        if cand_path is None:
            searched_log.append(f"  - {source}: not found")
            continue
        searched_log.append(f"  - {source}: {cand_path}")
        if _is_valid_gstreamer_root(cand_path):
            return cand_path

    raise GStreamerRuntimeError(
        "GStreamer runtime not found on this machine.\n\n"
        "Searched:\n" + "\n".join(searched_log) + "\n\n"
        "Run 'powershell scripts/setup_gstreamer.ps1' to install GStreamer automatically."
    )


def is_gstreamer_available() -> bool:
    """Returns True if a valid GStreamer runtime can be located."""
    try:
        resolve_gstreamer_root()
        return True
    except Exception:
        return False


def initialize_gstreamer() -> Tuple[Any, Path]:
    """
    Initializes GStreamer runtime:
    - Binds DLL directory with os.add_dll_directory()
    - Adds bin directory to current process PATH
    - Configures GST_PLUGIN_SYSTEM_PATH_1_0 and GST_PLUGIN_PATH_1_0
    - Initializes gi.repository.Gst
    """
    global _dll_directory_handle, _gst_initialized, _gst_module, _gst_root

    if _gst_initialized and _gst_module is not None:
        return _gst_module, _gst_root

    root = resolve_gstreamer_root()
    bin_dir = root / "bin"
    plugin_dir = root / "lib" / "gstreamer-1.0"

    if not bin_dir.is_dir():
        raise GStreamerRuntimeError(f"GStreamer bin directory not found: {bin_dir}")
    if not plugin_dir.is_dir():
        raise GStreamerRuntimeError(f"GStreamer plugin directory not found: {plugin_dir}")

    # Register DLL directory for Python 3.8+ on Windows
    _dll_directory_handle = os.add_dll_directory(str(bin_dir))

    # Add bin directory to current process PATH for typelib dependency loading
    current_path = os.environ.get("PATH", "")
    if str(bin_dir) not in current_path.split(os.pathsep):
        os.environ["PATH"] = str(bin_dir) + os.pathsep + current_path

    os.environ["GST_PLUGIN_SYSTEM_PATH_1_0"] = str(plugin_dir)
    os.environ["GST_PLUGIN_PATH_1_0"] = str(plugin_dir)

    import gi
    gi.require_version("Gst", "1.0")
    from gi.repository import Gst

    Gst.init([])

    _gst_module = Gst
    _gst_root = root
    _gst_initialized = True

    return Gst, root

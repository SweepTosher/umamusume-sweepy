from __future__ import annotations

import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import random
import re
import shutil
import ssl
import subprocess
import sys
import sysconfig
import tempfile
import threading
import time
from typing import Any, Callable, Sequence
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, HTTPSHandler, ProxyHandler, Request, build_opener

try:
    import tomllib
except ImportError:
    tomllib = None

from sweepy.config import atomic_write_json, ensure_private_dir
from sweepy.version import (
    APP_VERSION,
    REPO_ROOT,
    format_version_label,
    is_newer_release,
    normalize_release_version,
    parse_release_version,
    read_app_version,
)


GITHUB_OWNER = "SweepTosher"
GITHUB_REPO = "umamusume-sweepy"
RELEASES_LATEST_WEB_URL = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}/releases/latest"
RELEASES_TAG_WEB_PREFIX = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}/releases/tag/"
COMPARE_WEB_PREFIX = f"https://github.com/{GITHUB_OWNER}/{GITHUB_REPO}/compare/"
RELEASES_TAG_API_PREFIX = f"https://api.github.com/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/tags/"
_ALLOWED_WEB_HOSTS = frozenset({"github.com"})
_ALLOWED_API_HOSTS = frozenset({"api.github.com"})
_ALLOWED_REDIRECT_HOSTS = frozenset({
    "github.com",
    "api.github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
})

STATE_IDLE = "idle"
STATE_CHECKING = "checking"
STATE_UP_TO_DATE = "up_to_date"
STATE_AVAILABLE = "available"
STATE_DOWNLOADING = "downloading"
STATE_VERIFYING = "verifying"
STATE_INSTALLING = "installing"
STATE_RESTARTING = "restarting"
STATE_ERROR = "error"

APPLY_ACTIVE_STATES = frozenset({
    STATE_DOWNLOADING,
    STATE_VERIFYING,
    STATE_INSTALLING,
    STATE_RESTARTING,
})
SETTINGS_LOCK_STATES = frozenset({
    STATE_INSTALLING,
    STATE_RESTARTING,
})

_CACHE_TTL_SECONDS = 6 * 3600
_CACHE_JITTER_SECONDS = 900
_MANUAL_COOLDOWN_SECONDS = 30.0
_MIN_FREE_DISK_BYTES = 100 * 1024 * 1024
_API_MAX_BYTES = 256 * 1024
_PREFLIGHT_TIMEOUT_SECONDS = 15.0
_MAX_RELEASE_NOTES_CHARS = 1000
_MAX_DIRTY_FILES = 5
_RESTART_POLL_GRACE_SECONDS = 0.45

_TAG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
_REMOTE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
_SHA_RE = re.compile(r"^[0-9a-f]{40}$")
_SAFE_RELEASE_URL_RE = re.compile(
    r"^https://github\.com/SweepTosher/umamusume-sweepy/"
    r"(?:releases(?:/latest|/tag/[A-Za-z0-9][A-Za-z0-9._-]{0,63})?|compare/[0-9a-fA-F]{7,40}\.\.\.[0-9a-fA-F]{7,40})$"
)
_URL_CRED_RE = re.compile(r"(?:https?|ssh|socks5h?)://[^@\s]+@")
_REQ_PY_CLAUSE_RE = re.compile(r"^(>=|<=|==|!=|>|<)\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$")

_CANONICAL_ORIGIN_URLS = frozenset({
    "https://github.com/sweeptosher/umamusume-sweepy",
    "https://github.com/sweeptosher/umamusume-sweepy.git",
    "git@github.com:sweeptosher/umamusume-sweepy",
    "git@github.com:sweeptosher/umamusume-sweepy.git",
    "ssh://git@github.com/sweeptosher/umamusume-sweepy",
    "ssh://git@github.com/sweeptosher/umamusume-sweepy.git",
})

_SUBPROCESS_ENV_ALLOWLIST = (
    "PATH",
    "SYSTEMROOT",
    "COMSPEC",
    "WINDIR",
    "TEMP",
    "TMP",
    "TMPDIR",
    "HOME",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "LANG",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "no_proxy",
)

_GIT_IN_PROGRESS_MARKERS = (
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "BISECT_LOG",
    "rebase-merge",
    "rebase-apply",
)

_BLOCK_MESSAGES: dict[str, str] = {
    "career_running": "Stop the active career run before updating.",
    "career_stopping": "Wait for the career run to finish stopping before updating.",
    "dailies_running": "Stop Dailies before updating.",
    "veterans_transfer_active": "Wait for the veteran transfer batch to finish before updating.",
    "auth_in_progress": "Finish or cancel Steam sign-in before updating.",
    "update_in_progress": "An update is already in progress.",
    "settings_sync_pending": "Syncing saved settings before updating.",
    "dirty_tree": "Local changes detected in tracked files. Commit or stash them before updating.",
    "detached_head": "Repository is in detached HEAD state. Switch to main before updating.",
    "no_upstream": "Current branch has no upstream configured. Switch to main or set an upstream.",
    "diverged_branch": "Local branch has diverged from upstream. Run git pull manually to resolve.",
    "non_main_branch": "Automatic updates only run on the main branch.",
    "git_in_progress": "A Git merge or rebase is in progress. Finish or abort it before updating.",
    "git_missing": "Git is not installed or not on PATH. Download the latest release from GitHub.",
    "non_git_install": "Installed without Git. Download the latest release or clone with Git for one-click updates.",
    "remote_mismatch": "Git remote does not point to the official Sweepy repository.",
    "git_dubious_ownership": "Git blocked this folder due to repository ownership settings.",
    "metadata_rate_limited": "GitHub API rate limit reached. Open Releases to view changelog.",
}

_ERROR_MESSAGES: dict[str, str] = {
    **_BLOCK_MESSAGES,
    "no_update_available": "No update is ready to install. Check for updates first.",
    "insufficient_storage": "At least 100 MB of free disk space is required to update.",
    "git_auth_or_network": "Could not reach GitHub to fetch updates. Check your connection and try again.",
    "network_error": "Could not reach GitHub. Check your connection and try again.",
    "rate_limited": "GitHub rate limit reached. Try again later or open Releases.",
    "git_error": "Git command failed while preparing the update.",
    "python_version_unsupported": "This update requires a newer Python version than the one currently running.",
    "untracked_collision": "Update would overwrite untracked files in the repository folder. Move them and retry.",
    "merge_failed": "Could not fast-forward repository cleanly. Run git pull manually.",
    "no_package_installer": "Dependencies changed, but neither uv nor pip is available. Update rolled back.",
    "externally_managed_python": "System Python is externally managed (PEP 668). Use a virtual environment. Update rolled back.",
    "dep_sync_failed": "Dependency installation failed; rolled back to the previous version.",
    "preflight_failed": "Updated build failed startup verification and was rolled back.",
    "startup_failed": "Updated build failed to start and was rolled back automatically.",
    "restart_unavailable": "Self-restart is unavailable in this launch mode.",
    "internal_error": "An unexpected error occurred during update.",
}


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(
        self,
        req: Request,
        fp: Any,
        code: int,
        msg: str,
        headers: Any,
        newurl: str,
    ) -> Request | None:
        return None


def _is_env_opt_out() -> bool:
    raw = (os.environ.get("SWEEPY_NO_UPDATE_CHECK") or "").strip().lower()
    return raw in ("1", "true", "yes", "on")


def _sanitize_text(raw: Any, max_len: int) -> str:
    if raw is None:
        return ""
    text = str(raw).replace("\r\n", "\n").replace("\r", "\n")
    cleaned = "".join(ch for ch in text if ch == "\n" or (ord(ch) >= 0x20 and ord(ch) != 0x7F))
    cleaned = cleaned.strip()
    if len(cleaned) > max_len:
        cleaned = cleaned[:max_len].rstrip()
    return cleaned


def _safe_int(val: Any, default: int = 0) -> int:
    if isinstance(val, bool) or val is None:
        return default
    if isinstance(val, int):
        return val
    if isinstance(val, str):
        cleaned = val.strip()
        if not cleaned:
            return default
        try:
            return int(cleaned, 10)
        except ValueError:
            return default
    return default


def _validate_release_url(url: str) -> str:
    candidate = str(url or "").strip()
    if candidate and _SAFE_RELEASE_URL_RE.match(candidate):
        return candidate
    return RELEASES_LATEST_WEB_URL


def _validate_https_url(url: str, allowed_hosts: frozenset[str], path_prefix: str = "") -> str:
    candidate = str(url or "").strip()
    if not candidate or any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch.isspace() for ch in candidate):
        raise ValueError("Invalid URL")
    parsed = urlsplit(candidate)
    if parsed.scheme != "https":
        raise ValueError("HTTPS required")
    if parsed.username or parsed.password or "@" in (parsed.netloc or ""):
        raise ValueError("Userinfo forbidden")
    if parsed.port not in (None, 443):
        raise ValueError("Non-443 port forbidden")
    host = (parsed.hostname or "").casefold()
    if not host or host.endswith(".") or host not in allowed_hosts:
        raise ValueError("Host not allowlisted")
    raw_path = parsed.path or ""
    lower_path = raw_path.casefold()
    if "\\" in raw_path or "%2e" in lower_path or "%2f" in lower_path or "%5c" in lower_path:
        raise ValueError("Invalid path")
    if any(seg in ("..", ".") for seg in raw_path.split("/") if seg):
        raise ValueError("Path traversal forbidden")
    if path_prefix and not raw_path.startswith(path_prefix):
        raise ValueError("Path prefix mismatch")
    return candidate


def _is_canonical_origin_url(raw_url: str) -> bool:
    cleaned = str(raw_url or "").strip().rstrip("/")
    if not cleaned:
        return False
    lowered = cleaned.casefold()
    return lowered in _CANONICAL_ORIGIN_URLS


def _safe_subprocess_env(*, for_git: bool = False, for_pip: bool = False) -> dict[str, str]:
    env: dict[str, str] = {}
    for key in _SUBPROCESS_ENV_ALLOWLIST:
        val = os.environ.get(key)
        if val is not None:
            env[key] = val
    env["LC_ALL"] = "C"
    if for_git:
        env["GIT_TERMINAL_PROMPT"] = "0"
        env["GIT_LFS_SKIP_SMUDGE"] = "1"
        env["GCM_INTERACTIVE"] = "never"
        env["GIT_ASKPASS"] = ""
        env["GIT_SSH_COMMAND"] = "ssh -o BatchMode=yes -o ConnectTimeout=15"
    if for_pip:
        env["PIP_DISABLE_PIP_VERSION_CHECK"] = "1"
        env["PIP_NO_INPUT"] = "1"
    return env


def _redact_for_log(text: str, repo_root: Path) -> str:
    out = _URL_CRED_RE.sub("https://***@", str(text or ""))
    home_path = Path.home()
    replacements = [
        str(repo_root),
        repo_root.as_posix(),
        str(home_path),
        home_path.as_posix(),
    ]
    for env_key in ("SWEEPY_API_KEY", "SWEEPY_STEAM_TOKEN", "SWEEPY_ACCOUNT_SALT"):
        secret = (os.environ.get(env_key) or "").strip()
        if secret:
            replacements.append(secret)
    for item in replacements:
        if item:
            out = out.replace(item, "[redacted]")
    return out[-500:]


def _atomic_write_text(path: Path, text: str) -> None:
    ensure_private_dir(path.parent)
    encoded = text.encode("utf-8")
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".txt", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        if os.name == "posix":
            os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as handle:
            fd = -1
            handle.write(encoded)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
        if os.name == "posix":
            os.chmod(path, 0o600)
    except BaseException:
        if fd >= 0:
            os.close(fd)
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def _find_git_binary() -> str | None:
    git_bin = shutil.which("git")
    if not git_bin and os.name == "nt":
        candidates = [
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Git" / "cmd" / "git.exe",
            Path(os.environ.get("LocalAppData", "")) / "Programs" / "Git" / "cmd" / "git.exe",
        ]
        for cand in candidates:
            if cand.is_file():
                git_bin = str(cand)
                break
    if not git_bin:
        return None
    if sys.platform == "darwin" and os.path.abspath(git_bin) == "/usr/bin/git":
        try:
            done = subprocess.run(
                ["xcode-select", "-p"],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                timeout=3.0,
            )
            if done.returncode != 0:
                return None
        except (OSError, subprocess.SubprocessError):
            return None
    return git_bin


def _find_uv_binary() -> str | None:
    uv_bin = shutil.which("uv")
    if uv_bin:
        return uv_bin
    exe_name = "uv.exe" if os.name == "nt" else "uv"
    home = Path.home()
    for cand in (home / ".local" / "bin" / exe_name, home / ".cargo" / "bin" / exe_name):
        if cand.is_file():
            return str(cand)
    return None


def _requirements_fingerprint(repo_root: Path) -> str:
    req_path = repo_root / "requirements.txt"
    if not req_path.is_file():
        return ""
    try:
        raw = req_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    comment_prefix = chr(35)
    lines = []
    for raw_line in raw.splitlines():
        line = raw_line.strip()
        if not line or line.startswith(comment_prefix):
            continue
        lines.append(line)
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def _pyproject_deps_fingerprint(repo_root: Path) -> str:
    pyproject_path = repo_root / "pyproject.toml"
    if not pyproject_path.is_file():
        return ""
    try:
        raw_bytes = pyproject_path.read_bytes()
    except OSError:
        return ""
    if tomllib is None:
        return hashlib.sha256(raw_bytes).hexdigest()
    try:
        parsed = tomllib.loads(raw_bytes.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return hashlib.sha256(raw_bytes).hexdigest()
    project = parsed.get("project") if isinstance(parsed, dict) and isinstance(parsed.get("project"), dict) else {}
    deps = sorted(str(item).strip() for item in (project.get("dependencies") or []) if str(item).strip())
    req_py = str(project.get("requires-python") or "").strip()
    canonical = json.dumps({"dependencies": deps, "requires-python": req_py}, sort_keys=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _check_requires_python(spec: str, version_tuple: tuple[int, int, int] | None = None) -> bool:
    cleaned = str(spec or "").strip()
    if not cleaned:
        return True
    cur = version_tuple if version_tuple is not None else (
        int(sys.version_info[0]),
        int(sys.version_info[1]),
        int(sys.version_info[2]),
    )
    for raw_clause in cleaned.split(","):
        clause = raw_clause.strip()
        if not clause:
            continue
        match = _REQ_PY_CLAUSE_RE.match(clause)
        if not match:
            continue
        op = match.group(1)
        req_ver = (int(match.group(2)), int(match.group(3) or 0), int(match.group(4) or 0))
        if op == ">=" and not (cur >= req_ver):
            return False
        if op == ">" and not (cur > req_ver):
            return False
        if op == "<=" and not (cur <= req_ver):
            return False
        if op == "<" and not (cur < req_ver):
            return False
        if op == "==" and not (cur == req_ver):
            return False
        if op == "!=" and not (cur != req_ver):
            return False
    return True


def _resolve_dep_installer(req_path: Path) -> tuple[list[str] | None, bool]:
    python_exe = os.path.abspath(sys.executable)
    in_venv = sys.prefix != sys.base_prefix
    pyvenv_cfg = Path(sys.prefix) / "pyvenv.cfg"
    is_uv_venv = False
    if in_venv and pyvenv_cfg.is_file():
        try:
            cfg_text = "\n" + pyvenv_cfg.read_text(encoding="utf-8", errors="ignore")
            is_uv_venv = "\nuv =" in cfg_text or "\nuv=" in cfg_text
        except OSError:
            is_uv_venv = False
    has_pip = importlib.util.find_spec("pip") is not None
    uv_bin = _find_uv_binary()
    uv_cmd = [uv_bin, "pip", "install", "--python", python_exe, "--only-binary=:all:", "-r", str(req_path)] if uv_bin else None
    pip_cmd = [
        python_exe,
        "-I",
        "-m",
        "pip",
        "install",
        "--disable-pip-version-check",
        "--no-input",
        "--only-binary=:all:",
        "-r",
        str(req_path),
    ]
    if is_uv_venv and uv_cmd is not None:
        return uv_cmd, False
    if has_pip:
        return pip_cmd, False
    if uv_cmd is not None and in_venv:
        return uv_cmd, False
    if in_venv and importlib.util.find_spec("ensurepip") is not None:
        return pip_cmd, True
    return None, False


def _is_pep668_managed() -> bool:
    if sys.prefix != sys.base_prefix:
        return False
    stdlib = sysconfig.get_path("stdlib")
    if not stdlib:
        return False
    return (Path(stdlib) / "EXTERNALLY-MANAGED").exists()


def run_restart_preflight(
    python_exe: str,
    repo_root: Path,
    public_dir: Path,
    cli_args: Sequence[str],
) -> tuple[bool, str]:
    probe = (
        "import compileall, pathlib, py_compile, sys; "
        "root = pathlib.Path(sys.argv[1]); "
        "pub = pathlib.Path(sys.argv[2]); "
        "str(root) not in sys.path and sys.path.insert(0, str(root)); "
        "main_py = root / 'main.py'; "
        "main_py.is_file() and py_compile.compile(str(main_py), doraise=True); "
        "ok_sw = compileall.compile_dir(str(root / 'sweepy'), quiet=2, force=False); "
        "ok_uh = compileall.compile_dir(str(root / 'uma_headless'), quiet=2, force=False); "
        "ok_sw and ok_uh or sys.exit(1); "
        "import sweepy, sweepy.catalog, sweepy.cli, sweepy.webui; "
        "sweepy.cli.build_arg_parser().parse_args(sys.argv[3:]); "
        "sweepy.catalog.Catalog(pub)"
    )
    kwargs: dict[str, Any] = {
        "cwd": str(repo_root),
        "stdin": subprocess.DEVNULL,
        "capture_output": True,
        "text": True,
        "timeout": _PREFLIGHT_TIMEOUT_SECONDS,
    }
    if os.name == "nt":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        done = subprocess.run(
            [os.path.abspath(python_exe), "-c", probe, str(repo_root), str(public_dir), *cli_args],
            **kwargs,
        )
    except subprocess.TimeoutExpired:
        return False, "Preflight verification timed out"
    except OSError as exc:
        return False, str(exc)
    if done.returncode == 0:
        return True, ""
    detail = (done.stderr or done.stdout or f"exit code {done.returncode}").strip()
    return False, detail[-600:]


def _build_windows_helper_source() -> str:
    return "\n".join([
        "import ctypes",
        "import json",
        "import os",
        "from pathlib import Path",
        "import socket",
        "import subprocess",
        "import sys",
        "import tempfile",
        "import time",
        "from urllib.request import ProxyHandler, build_opener",
        "",
        "def _write_json(path, payload):",
        "    path.parent.mkdir(parents=True, exist_ok=True)",
        "    raw = (json.dumps(payload, indent=2, sort_keys=True) + '\\n').encode('utf-8')",
        "    fd, tmp = tempfile.mkstemp(prefix='.tmp_', suffix='.json', dir=str(path.parent))",
        "    try:",
        "        with os.fdopen(fd, 'wb') as fh:",
        "            fd = -1",
        "            fh.write(raw)",
        "            fh.flush()",
        "            os.fsync(fh.fileno())",
        "        os.replace(tmp, path)",
        "    except BaseException:",
        "        if fd >= 0:",
        "            os.close(fd)",
        "        if os.path.exists(tmp):",
        "            os.unlink(tmp)",
        "        raise",
        "",
        "def _wait_pid(pid, timeout_sec):",
        "    if not pid or pid <= 0:",
        "        return",
        "    if os.name == 'nt':",
        "        try:",
        "            from ctypes import wintypes",
        "            k32 = ctypes.WinDLL('kernel32', use_last_error=True)",
        "            k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]",
        "            k32.OpenProcess.restype = wintypes.HANDLE",
        "            k32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]",
        "            k32.WaitForSingleObject.restype = wintypes.DWORD",
        "            k32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]",
        "            k32.GetExitCodeProcess.restype = wintypes.BOOL",
        "            k32.CloseHandle.argtypes = [wintypes.HANDLE]",
        "            k32.CloseHandle.restype = wintypes.BOOL",
        "            handle = k32.OpenProcess(0x00100000, False, int(pid))",
        "            if handle:",
        "                try:",
        "                    k32.WaitForSingleObject(handle, int(timeout_sec * 1000))",
        "                finally:",
        "                    k32.CloseHandle(handle)",
        "                return",
        "            err = ctypes.get_last_error()",
        "            if err == 87:",
        "                return",
        "            q_handle = k32.OpenProcess(0x1000, False, int(pid))",
        "            if q_handle:",
        "                try:",
        "                    deadline = time.monotonic() + timeout_sec",
        "                    code = wintypes.DWORD(259)",
        "                    while time.monotonic() < deadline:",
        "                        if not k32.GetExitCodeProcess(q_handle, ctypes.byref(code)):",
        "                            break",
        "                        if code.value != 259:",
        "                            break",
        "                        time.sleep(0.1)",
        "                finally:",
        "                    k32.CloseHandle(q_handle)",
        "                return",
        "            time.sleep(0.5)",
        "        except Exception:",
        "            time.sleep(0.5)",
        "        return",
        "    deadline = time.monotonic() + timeout_sec",
        "    while time.monotonic() < deadline:",
        "        try:",
        "            os.kill(int(pid), 0)",
        "        except ProcessLookupError:",
        "            return",
        "        except OSError:",
        "            return",
        "        time.sleep(0.1)",
        "",
        "def _wait_port_closed(port, timeout_sec):",
        "    deadline = time.monotonic() + timeout_sec",
        "    while time.monotonic() < deadline:",
        "        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)",
        "        sock.settimeout(0.25)",
        "        try:",
        "            if sock.connect_ex(('127.0.0.1', int(port))) != 0:",
        "                return",
        "        finally:",
        "            sock.close()",
        "        time.sleep(0.1)",
        "",
        "def _run(cmd, cwd, env, timeout):",
        "    kw = {'cwd': cwd, 'env': env, 'stdin': subprocess.DEVNULL, 'capture_output': True, 'text': True, 'timeout': timeout}",
        "    if os.name == 'nt':",
        "        kw['creationflags'] = getattr(subprocess, 'CREATE_NO_WINDOW', 0)",
        "    return subprocess.run(cmd, **kw)",
        "",
        "def _rollback(info, env, rollback_deps=False):",
        "    git_ok = False",
        "    git_cmd = list(info['git_base']) + ['reset', '--hard', info['old_head']]",
        "    try:",
        "        done = _run(git_cmd, info['repo_root'], env, 30.0)",
        "        git_ok = done.returncode == 0",
        "    except Exception:",
        "        git_ok = False",
        "    deps_ok = True",
        "    if rollback_deps and info.get('deps_changed') and info.get('old_installer_cmd'):",
        "        try:",
        "            dep_done = _run(info['old_installer_cmd'], info['repo_root'], env, 120.0)",
        "            deps_ok = dep_done.returncode == 0",
        "        except Exception:",
        "            deps_ok = False",
        "    return bool(git_ok and deps_ok)",
        "",
        "def _launch(info, runtime_dir):",
        "    env = dict(os.environ)",
        "    env['SWEEPY_RESTARTED'] = '1'",
        "    env['SWEEPY_RESTART_PARENT_PID'] = str(info.get('old_pid') or '')",
        "    log_path = runtime_dir / 'sweepy_restart.log'",
        "    log_fh = None",
        "    try:",
        "        if log_path.is_file() and log_path.stat().st_size > 1024 * 1024:",
        "            log_path.unlink(missing_ok=True)",
        "    except OSError:",
        "        log_fh = None",
        "    try:",
        "        log_fh = open(log_path, 'ab')",
        "    except OSError:",
        "        log_fh = None",
        "    flags = getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0) | getattr(subprocess, 'CREATE_NO_WINDOW', 0)",
        "    kw = {'cwd': info['repo_root'], 'env': env, 'stdin': subprocess.DEVNULL, 'stdout': log_fh if log_fh is not None else subprocess.DEVNULL, 'stderr': subprocess.STDOUT, 'close_fds': True}",
        "    if os.name == 'nt':",
        "        kw['creationflags'] = flags",
        "    else:",
        "        kw['start_new_session'] = True",
        "    try:",
        "        return subprocess.Popen(info['restart_cmd'], **kw)",
        "    finally:",
        "        if log_fh is not None:",
        "            log_fh.close()",
        "",
        "def main():",
        "    if len(sys.argv) < 2:",
        "        return 1",
        "    handoff = Path(sys.argv[1])",
        "    try:",
        "        info = json.loads(handoff.read_text(encoding='utf-8'))",
        "        runtime_dir = Path(info['runtime_dir'])",
        "        result_path = runtime_dir / 'update_result.json'",
        "        _wait_pid(info.get('old_pid'), 15.0)",
        "        _wait_port_closed(info['port'], 3.0)",
        "        sub_env = dict(info.get('sub_env') or {})",
        "        rolled_back = False",
        "        dep_ok = True",
        "        installer_attempted = False",
        "        if info.get('deps_changed'):",
        "            try:",
        "                if info.get('ensurepip_first'):",
        "                    ep = _run([info['python_exe'], '-m', 'ensurepip', '--default-pip'], info['repo_root'], sub_env, 60.0)",
        "                    if ep.returncode != 0:",
        "                        dep_ok = False",
        "                if dep_ok:",
        "                    installer_attempted = True",
        "                    done = _run(info['installer_cmd'], info['repo_root'], sub_env, 180.0)",
        "                    if done.returncode != 0:",
        "                        dep_ok = False",
        "            except Exception:",
        "                dep_ok = False",
        "            if not dep_ok:",
        "                rb = _rollback(info, sub_env, rollback_deps=installer_attempted)",
        "                rolled_back = True",
        "                _write_json(result_path, {",
        "                    'ok': False,",
        "                    'error_code': 'dep_sync_failed',",
        "                    'rolled_back': rb,",
        "                    'from_sha': info['old_head'],",
        "                    'to_sha': info['target_head'],",
        "                    'detail': 'Dependency installation failed; rolled back to previous version.',",
        "                })",
        "        if not rolled_back and info.get('preflight_cmd'):",
        "            pre_ok = False",
        "            try:",
        "                pre_done = _run(info['preflight_cmd'], info['repo_root'], dict(os.environ), 15.0)",
        "                pre_ok = pre_done.returncode == 0",
        "            except Exception:",
        "                pre_ok = False",
        "            if not pre_ok:",
        "                rb = _rollback(info, sub_env, rollback_deps=bool(info.get('deps_changed')))",
        "                rolled_back = True",
        "                _write_json(result_path, {",
        "                    'ok': False,",
        "                    'error_code': 'preflight_failed',",
        "                    'rolled_back': rb,",
        "                    'from_sha': info['old_head'],",
        "                    'to_sha': info['target_head'],",
        "                    'detail': 'Updated build failed verification and was rolled back.',",
        "                })",
        "        proc = _launch(info, runtime_dir)",
        "        health_opener = build_opener(ProxyHandler({}))",
        "        deadline = time.monotonic() + 8.0",
        "        health_url = f\"http://127.0.0.1:{int(info['port'])}/api/health\"",
        "        old_boot = str(info.get('old_boot_id') or '')",
        "        while time.monotonic() < deadline:",
        "            rc = proc.poll()",
        "            if rc is not None:",
        "                if not rolled_back:",
        "                    rb = _rollback(info, sub_env, rollback_deps=bool(info.get('deps_changed')))",
        "                    _write_json(result_path, {",
        "                        'ok': False,",
        "                        'error_code': 'startup_failed',",
        "                        'rolled_back': rb,",
        "                        'from_sha': info['old_head'],",
        "                        'to_sha': info['target_head'],",
        "                        'detail': 'Updated build failed to start and was rolled back automatically.',",
        "                    })",
        "                    _launch(info, runtime_dir)",
        "                break",
        "            try:",
        "                with health_opener.open(health_url, timeout=0.5) as resp:",
        "                    data = json.loads(resp.read(4096).decode('utf-8'))",
        "                    if isinstance(data, dict) and data.get('boot_id') and data.get('boot_id') != old_boot:",
        "                        break",
        "            except Exception:",
        "                data = None",
        "            time.sleep(0.15)",
        "        return 0",
        "    finally:",
        "        try:",
        "            handoff.unlink(missing_ok=True)",
        "        except OSError as exc:",
        "            print(f'sweepy: update handoff cleanup failed: {exc}', file=sys.stderr)",
        "",
        "if __name__ == '__main__':",
        "    sys.exit(main())",
        "",
    ])


def _pinned_https_request(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    allowed_hosts: frozenset[str] = _ALLOWED_REDIRECT_HOSTS,
    path_prefix: str = "",
    follow_redirects: bool = True,
    max_hops: int = 5,
    max_bytes: int = _API_MAX_BYTES,
    timeout: float = 10.0,
) -> tuple[int, dict[str, str], bytes, str]:
    ctx = ssl.create_default_context()
    opener = build_opener(ProxyHandler({}), _NoRedirectHandler(), HTTPSHandler(context=ctx))
    current_url = _validate_https_url(url, allowed_hosts, path_prefix=path_prefix)
    req_headers = {"User-Agent": f"Sweepy-Updater/{APP_VERSION}", **(headers or {})}
    hops = 0
    while True:
        req = Request(current_url, headers=req_headers, method=method)
        status = 0
        resp_headers: dict[str, str] = {}
        body = b""
        try:
            with opener.open(req, timeout=timeout) as resp:
                status = int(getattr(resp, "status", 200))
                resp_headers = {str(k).casefold(): str(v) for k, v in resp.headers.items()}
                if method != "HEAD" and max_bytes > 0:
                    body = resp.read(max_bytes + 1)
                    if len(body) > max_bytes:
                        raise ValueError("Response exceeds maximum size")
        except HTTPError as exc:
            try:
                status = int(exc.code)
                resp_headers = {str(k).casefold(): str(v) for k, v in (exc.headers.items() if exc.headers else [])}
                try:
                    if method != "HEAD" and max_bytes > 0:
                        body = exc.read(min(max_bytes, 16384))
                except Exception:
                    body = b""
            finally:
                exc.close()
        if status in (301, 302, 303, 307, 308):
            location = resp_headers.get("location", "").strip()
            if not follow_redirects:
                return status, resp_headers, body, current_url
            if not location or hops >= max_hops:
                raise ValueError("Redirect limit exceeded")
            next_url = urljoin(current_url, location)
            current_url = _validate_https_url(next_url, allowed_hosts, path_prefix=path_prefix)
            hops += 1
            continue
        return status, resp_headers, body, current_url


class PcUpdater:
    def __init__(
        self,
        *,
        runtime_dir: Path,
        boot_id: str,
        repo_root: Path | None = None,
        public_dir: Path | None = None,
        auth_lock: threading.RLock | None = None,
        runtime_block_fn: Callable[[], tuple[str, str] | None] | None = None,
        restart_callback: Callable[[dict[str, Any]], None] | None = None,
        auto_check: bool = False,
        allow_custom_remote: bool = False,
    ) -> None:
        self._runtime_dir = ensure_private_dir(Path(runtime_dir).expanduser().resolve())
        self._repo_root = Path(repo_root).resolve() if repo_root is not None else REPO_ROOT
        self._public_dir = (
            Path(public_dir).resolve()
            if public_dir is not None
            else (self._repo_root / "public").resolve()
        )
        self._boot_id = str(boot_id)
        self._auth_lock = auth_lock
        self._runtime_block_fn = runtime_block_fn
        self._restart_callback = restart_callback
        self._auto_check = bool(auto_check)
        self._allow_custom_remote = bool(allow_custom_remote)

        self._cache_path = self._runtime_dir / "update_cache.json"
        self._result_path = self._runtime_dir / "update_result.json"
        self._state_lock = threading.Lock()
        self._closed = False
        self._boot_timer: threading.Timer | None = None
        self._worker_thread: threading.Thread | None = None
        self._check_thread: threading.Thread | None = None

        self._restart_cmd: list[str] | None = None
        self._restart_cli_args: list[str] = ["--port", "1616", "--no-browser"]
        self._server_port: int = 1616

        self._git_bin: str | None = None
        self._mode: str = "pc_releases"
        self._install_block: str | None = None
        self._git_block: str | None = None
        self._metadata_rate_limited: bool = False
        self._dirty_files: list[str] = []

        self._current_version: str = read_app_version(self._repo_root)
        self._current_sha: str | None = None
        self._current_short_sha: str | None = None
        self._current_branch: str | None = None
        self._upstream: str | None = None
        self._remote: str | None = None
        self._merge_ref: str | None = None

        self._state: str = STATE_IDLE
        self._stage: str = ""
        self._stage_label: str = ""
        self._seq: int = 1
        self._user_initiated: bool = False
        self._latest: dict[str, Any] | None = None
        self._dismissed_target: str = ""
        self._deps_changed: bool = False
        self._deps_pending_on_restart: bool = False
        self._error_code: str | None = None
        self._error_detail: str = ""
        self._retryable: bool = False
        self._retry_after_until: float = 0.0
        self._notice: str = ""
        self._checked_at: int | None = None
        self._next_check_at: int | None = None
        self._backoff_level: int = 0
        self._rate_limited_until: int = 0
        self._tag_meta_cache: dict[str, dict[str, Any]] = {}
        self._last_manual_check_mono: float = 0.0
        self._cancel_requested: bool = False
        self._last_result: dict[str, Any] | None = self._load_and_clear_last_result()

        self._detect_environment()
        self._load_cache()
        if self._auto_check and not _is_env_opt_out():
            self.schedule_boot_check(delay_seconds=2.0)

    def configure_restart(
        self,
        *,
        port: int,
        restart_cmd: Sequence[str],
        cli_args: Sequence[str],
        restart_callback: Callable[[dict[str, Any]], None] | None = None,
    ) -> None:
        with self._state_lock:
            self._server_port = int(port)
            self._restart_cmd = [str(part) for part in restart_cmd]
            self._restart_cli_args = [str(part) for part in cli_args]
            if restart_callback is not None:
                self._restart_callback = restart_callback

    def is_applying(self) -> bool:
        with self._state_lock:
            return self._state in APPLY_ACTIVE_STATES

    def is_installing_or_restarting(self) -> bool:
        with self._state_lock:
            return self._state in SETTINGS_LOCK_STATES

    def is_restarting(self) -> bool:
        with self._state_lock:
            return self._state == STATE_RESTARTING

    def schedule_boot_check(self, delay_seconds: float = 2.0) -> None:
        if _is_env_opt_out():
            return
        with self._state_lock:
            if self._closed or self._boot_timer is not None:
                return
            timer = threading.Timer(max(0.0, float(delay_seconds)), self._boot_check_fire)
            timer.daemon = True
            self._boot_timer = timer
            timer.start()

    def _boot_check_fire(self) -> None:
        with self._state_lock:
            self._boot_timer = None
            if self._closed or _is_env_opt_out():
                return
        self.request_check(force=False, user_initiated=False)

    def close(self) -> None:
        with self._state_lock:
            self._closed = True
            self._cancel_requested = True
            timer = self._boot_timer
            self._boot_timer = None
        if timer is not None:
            timer.cancel()

    def _load_and_clear_last_result(self) -> dict[str, Any] | None:
        if not self._result_path.is_file():
            return None
        parsed: Any = None
        try:
            parsed = json.loads(self._result_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError):
            parsed = None
        try:
            self._result_path.unlink(missing_ok=True)
        except OSError as exc:
            print(
                f"sweepy: update result cleanup failed: {_redact_for_log(str(exc), self._repo_root)}",
                file=sys.stderr,
            )
        if not isinstance(parsed, dict):
            return None
        ok_val = bool(parsed.get("ok", False))
        if ok_val:
            return None
        err_code = str(parsed.get("error_code") or "startup_failed")
        if err_code not in ("dep_sync_failed", "startup_failed", "preflight_failed"):
            err_code = "startup_failed"
        return {
            "ok": False,
            "error_code": err_code,
            "rolled_back": bool(parsed.get("rolled_back", False)),
            "from_sha": str(parsed.get("from_sha") or "")[:40],
            "to_sha": str(parsed.get("to_sha") or "")[:40],
            "detail": _ERROR_MESSAGES.get(err_code, _ERROR_MESSAGES["startup_failed"]),
        }

    def _ensure_empty_hooks_dir(self) -> Path:
        hooks_dir = self._runtime_dir / "empty_hooks"
        if hooks_dir.is_symlink():
            hooks_dir.unlink()
        ensure_private_dir(hooks_dir)
        for child in list(hooks_dir.iterdir()):
            try:
                if child.is_dir() and not child.is_symlink():
                    shutil.rmtree(child)
                else:
                    child.unlink()
            except OSError:
                continue
        return hooks_dir

    def _git_base_cmd(self, git_bin: str) -> list[str]:
        hooks_dir = self._ensure_empty_hooks_dir()
        file_policy = "always" if self._allow_custom_remote else "never"
        return [
            git_bin,
            "-C",
            str(self._repo_root),
            "-c",
            f"core.hooksPath={hooks_dir}",
            "-c",
            "core.fsmonitor=false",
            "-c",
            f"protocol.file.allow={file_policy}",
            "-c",
            "protocol.ext.allow=never",
            "-c",
            "submodule.recurse=false",
            "-c",
            "fetch.fsckObjects=true",
            "-c",
            "transfer.fsckObjects=true",
        ]

    def _exec_git(
        self,
        git_bin: str,
        args: Sequence[str],
        *,
        timeout: float = 15.0,
    ) -> subprocess.CompletedProcess[str]:
        cmd = [*self._git_base_cmd(git_bin), *args]
        kwargs: dict[str, Any] = {
            "env": _safe_subprocess_env(for_git=True),
            "stdin": subprocess.DEVNULL,
            "capture_output": True,
            "text": True,
            "encoding": "utf-8",
            "errors": "replace",
            "timeout": timeout,
        }
        if os.name == "nt":
            kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        return subprocess.run(cmd, **kwargs)

    def _run_git(self, args: Sequence[str], *, timeout: float = 15.0) -> subprocess.CompletedProcess[str]:
        with self._state_lock:
            resolved_bin = self._git_bin
        if not resolved_bin:
            raise FileNotFoundError("git binary unavailable")
        return self._exec_git(resolved_bin, args, timeout=timeout)

    def _detect_environment(self) -> dict[str, Any]:
        cur_ver = read_app_version(self._repo_root)
        mode = "pc_releases"
        install_block: str | None = "non_git_install"
        final_git_bin: str | None = None

        if (self._repo_root / ".git").exists():
            found_bin = _find_git_binary()
            if not found_bin:
                mode = "pc_releases"
                install_block = "git_missing"
            else:
                try:
                    top = self._exec_git(found_bin, ["rev-parse", "--show-toplevel"], timeout=5.0)
                except (OSError, subprocess.SubprocessError):
                    mode = "pc_releases"
                    install_block = "git_missing"
                else:
                    if top.returncode != 0:
                        err_lower = (top.stderr or "").casefold()
                        if "dubious ownership" in err_lower:
                            mode = "pc_git"
                            install_block = "git_dubious_ownership"
                            final_git_bin = found_bin
                        else:
                            mode = "pc_releases"
                            install_block = "non_git_install"
                    else:
                        top_text = (top.stdout or "").strip()
                        try:
                            top_resolved = Path(top_text).resolve()
                        except OSError:
                            top_resolved = Path()
                        if top_resolved == self._repo_root.resolve():
                            mode = "pc_git"
                            install_block = None
                            final_git_bin = found_bin
                        else:
                            mode = "pc_releases"
                            install_block = "non_git_install"

        with self._state_lock:
            self._current_version = cur_ver
            self._mode = mode
            self._install_block = install_block
            self._git_bin = final_git_bin

        if mode == "pc_git" and install_block is None:
            return self._refresh_local_git_metadata()
        return {
            "sha": None,
            "short_sha": None,
            "branch": None,
            "upstream": None,
            "remote": None,
            "merge_ref": None,
            "dirty_files": [],
            "git_block": None,
        }

    def _refresh_local_git_metadata(self) -> dict[str, Any]:
        info: dict[str, Any] = {
            "sha": None,
            "short_sha": None,
            "branch": None,
            "upstream": None,
            "remote": None,
            "merge_ref": None,
            "dirty_files": [],
            "git_block": None,
        }
        with self._state_lock:
            mode = self._mode
            install_block = self._install_block
            git_bin = self._git_bin
        if mode != "pc_git" or install_block is not None or not git_bin:
            return info
        try:
            head_res = self._run_git(["rev-parse", "HEAD"], timeout=5.0)
            if head_res.returncode == 0:
                sha = (head_res.stdout or "").strip().lower()
                if _SHA_RE.match(sha):
                    info["sha"] = sha
                    info["short_sha"] = sha[:7]

            git_dir_res = self._run_git(["rev-parse", "--git-dir"], timeout=5.0)
            if git_dir_res.returncode == 0:
                raw_gd = (git_dir_res.stdout or "").strip()
                git_dir = Path(raw_gd)
                if not git_dir.is_absolute():
                    git_dir = (self._repo_root / git_dir).resolve()
                for marker in _GIT_IN_PROGRESS_MARKERS:
                    if (git_dir / marker).exists():
                        info["git_block"] = "git_in_progress"
                        break

            br_res = self._run_git(["symbolic-ref", "--quiet", "--short", "HEAD"], timeout=5.0)
            if br_res.returncode == 0:
                branch = (br_res.stdout or "").strip()
                info["branch"] = branch or None
            else:
                if info["git_block"] is None:
                    info["git_block"] = "detached_head"

            if info["branch"]:
                up_res = self._run_git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], timeout=5.0)
                rem_res = self._run_git(["config", "--get", f"branch.{info['branch']}.remote"], timeout=5.0)
                merge_res = self._run_git(["config", "--get", f"branch.{info['branch']}.merge"], timeout=5.0)
                upstream = (up_res.stdout or "").strip() if up_res.returncode == 0 else ""
                remote = (rem_res.stdout or "").strip() if rem_res.returncode == 0 else ""
                merge_ref = (merge_res.stdout or "").strip() if merge_res.returncode == 0 else ""
                info["upstream"] = upstream or None
                info["remote"] = remote or None
                info["merge_ref"] = merge_ref or None
                if (
                    not upstream
                    or not remote
                    or not merge_ref
                    or remote == "."
                    or not _REMOTE_NAME_RE.match(remote)
                    or not merge_ref.startswith("refs/heads/")
                ):
                    if info["git_block"] is None:
                        info["git_block"] = "no_upstream"
                else:
                    url_res = self._run_git(["remote", "get-url", "--", remote], timeout=5.0)
                    remote_url = (url_res.stdout or "").strip() if url_res.returncode == 0 else ""
                    if not self._allow_custom_remote and not _is_canonical_origin_url(remote_url):
                        info["git_block"] = "remote_mismatch"
                    elif not self._allow_custom_remote and (info["branch"] != "main" or merge_ref != "refs/heads/main"):
                        if info["git_block"] is None:
                            info["git_block"] = "non_main_branch"

            st_res = self._run_git(["status", "--porcelain=v1", "--untracked-files=no"], timeout=10.0)
            if st_res.returncode == 0:
                dirty: list[str] = []
                for raw_line in (st_res.stdout or "").splitlines():
                    if not raw_line.strip():
                        continue
                    rel = raw_line[3:].strip() if len(raw_line) > 3 else raw_line.strip()
                    if " -> " in rel:
                        rel = rel.split(" -> ", 1)[1].strip()
                    rel = rel.strip('"')
                    if rel and len(dirty) < _MAX_DIRTY_FILES:
                        dirty.append(rel)
                info["dirty_files"] = dirty
                if dirty and info["git_block"] is None:
                    info["git_block"] = "dirty_tree"
        except (OSError, subprocess.SubprocessError):
            if info["git_block"] is None:
                info["git_block"] = "git_error"

        cur_ver = read_app_version(self._repo_root)
        with self._state_lock:
            self._current_version = cur_ver
            self._current_sha = info["sha"]
            self._current_short_sha = info["short_sha"]
            self._current_branch = info["branch"]
            self._upstream = info["upstream"]
            self._remote = info["remote"]
            self._merge_ref = info["merge_ref"]
            self._dirty_files = list(info["dirty_files"])
            self._git_block = info["git_block"]
        return info

    def _reset_corrupt_cache(self) -> None:
        try:
            self._cache_path.unlink(missing_ok=True)
        except OSError as exc:
            print(
                f"sweepy: corrupt update cache cleanup failed: {_redact_for_log(str(exc), self._repo_root)}",
                file=sys.stderr,
            )

    def _load_cache(self) -> None:
        if not self._cache_path.is_file():
            return
        try:
            raw = json.loads(self._cache_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError):
            self._reset_corrupt_cache()
            return
        if not isinstance(raw, dict):
            self._reset_corrupt_cache()
            return
        now = int(time.time())
        dismissed = str(raw.get("dismissed_target") or "").strip()[:64]
        tag_meta = raw.get("tag_meta")
        cleaned_meta: dict[str, dict[str, Any]] = {}
        if isinstance(tag_meta, dict):
            for k, v in list(tag_meta.items())[:16]:
                if isinstance(k, str) and _TAG_RE.match(k) and isinstance(v, dict):
                    cleaned_meta[k] = dict(v)
        rl_until = _safe_int(raw.get("rate_limited_until"), 0)

        cached_mode = str(raw.get("mode") or "")
        cached_ver = str(raw.get("local_version") or "")
        cached_sha = raw.get("local_sha")
        checked_at = raw.get("checked_at")
        next_check_at = raw.get("next_check_at")
        backoff_val = max(0, min(6, _safe_int(raw.get("backoff_level"), 0)))
        cached_state = str(raw.get("state") or "")
        cached_latest = raw.get("latest")

        with self._state_lock:
            if cleaned_meta:
                self._tag_meta_cache = cleaned_meta
            self._dismissed_target = dismissed
            if rl_until > now and rl_until <= now + 7200:
                self._rate_limited_until = rl_until
            if (
                not isinstance(checked_at, int)
                or isinstance(checked_at, bool)
                or checked_at <= 0
                or checked_at > now + 60
            ):
                return
            if cached_mode != self._mode or cached_ver != self._current_version or cached_sha != self._current_sha:
                return
            self._checked_at = checked_at
            if (
                isinstance(next_check_at, int)
                and not isinstance(next_check_at, bool)
                and next_check_at > 0
                and next_check_at <= now + _CACHE_TTL_SECONDS + _CACHE_JITTER_SECONDS + 300
            ):
                self._next_check_at = next_check_at
            else:
                self._next_check_at = checked_at + _CACHE_TTL_SECONDS
            self._backoff_level = backoff_val
            if cached_state == STATE_UP_TO_DATE:
                self._state = STATE_UP_TO_DATE
                self._latest = None
            elif cached_state == STATE_AVAILABLE and isinstance(cached_latest, dict):
                target_id = str(cached_latest.get("target_id") or "").strip()[:64]
                if target_id:
                    restored = dict(cached_latest)
                    restored["target_id"] = target_id
                    restored["release_url"] = _validate_release_url(str(restored.get("release_url") or ""))
                    restored["release_notes"] = _sanitize_text(
                        restored.get("release_notes") or "",
                        _MAX_RELEASE_NOTES_CHARS,
                    )
                    restored["commits_behind"] = max(0, _safe_int(restored.get("commits_behind"), 0))
                    self._state = STATE_AVAILABLE
                    self._latest = restored

    def _save_cache_locked(
        self,
        *,
        override_version: str | None = None,
        override_sha: str | None = None,
    ) -> None:
        if self._closed:
            return
        if self._state == STATE_RESTARTING:
            disk_state = STATE_UP_TO_DATE
            disk_latest = None
        elif self._state in (STATE_UP_TO_DATE, STATE_AVAILABLE):
            disk_state = self._state
            disk_latest = dict(self._latest) if isinstance(self._latest, dict) else None
        else:
            disk_state = STATE_IDLE
            disk_latest = None
        payload = {
            "schema": 1,
            "mode": self._mode,
            "local_version": override_version if override_version is not None else self._current_version,
            "local_sha": override_sha if override_sha is not None else self._current_sha,
            "checked_at": self._checked_at,
            "next_check_at": self._next_check_at,
            "backoff_level": self._backoff_level,
            "rate_limited_until": self._rate_limited_until,
            "dismissed_target": self._dismissed_target,
            "state": disk_state,
            "latest": disk_latest,
            "tag_meta": {k: dict(v) for k, v in list(self._tag_meta_cache.items())[:16]},
        }
        try:
            atomic_write_json(self._cache_path, payload)
        except OSError as exc:
            print(f"sweepy: update cache write failed: {_redact_for_log(str(exc), self._repo_root)}", file=sys.stderr)

    def _current_runtime_block(self) -> tuple[str, str] | None:
        if callable(self._runtime_block_fn):
            try:
                return self._runtime_block_fn()
            except Exception:
                return None
        return None

    def _manual_cooldown_remaining_locked(self) -> int:
        if self._last_manual_check_mono <= 0.0:
            return 0
        elapsed = time.monotonic() - self._last_manual_check_mono
        if elapsed >= _MANUAL_COOLDOWN_SECONDS:
            return 0
        return max(1, int(math.ceil(_MANUAL_COOLDOWN_SECONDS - elapsed)))

    def snapshot(self, *, trigger_background: bool = False) -> dict[str, Any]:
        runtime_block = self._current_runtime_block()

        should_bg_check = False
        now = int(time.time())
        with self._state_lock:
            if (
                trigger_background
                and self._auto_check
                and not self._closed
                and not _is_env_opt_out()
                and self._state not in APPLY_ACTIVE_STATES
                and self._state != STATE_CHECKING
                and (self._next_check_at is None or now >= self._next_check_at)
            ):
                should_bg_check = True
            snap = self._build_snapshot_locked(runtime_block)

        if should_bg_check:
            self.request_check(force=False, user_initiated=False)
        return snap

    def _build_snapshot_locked(self, runtime_block: tuple[str, str] | None) -> dict[str, Any]:
        state = self._state
        latest = dict(self._latest) if isinstance(self._latest, dict) else None
        latest_target_id = str(latest.get("target_id") or "") if latest else ""
        dismissed = bool(latest_target_id and self._dismissed_target and self._dismissed_target == latest_target_id)
        update_available = bool(
            latest is not None
            and state in (
                STATE_AVAILABLE,
                STATE_DOWNLOADING,
                STATE_VERIFYING,
                STATE_INSTALLING,
                STATE_RESTARTING,
                STATE_ERROR,
            )
        )
        static_block = self._install_block or self._git_block
        can_auto_update = bool(self._mode == "pc_git" and static_block is None)

        blocked_reason: str | None = None
        blocked_detail = ""
        if state not in APPLY_ACTIVE_STATES:
            if runtime_block is not None:
                blocked_reason, blocked_detail = runtime_block
            elif static_block is not None:
                blocked_reason = static_block
                blocked_detail = _BLOCK_MESSAGES.get(static_block, "")
            elif (
                self._metadata_rate_limited
                and state != STATE_UP_TO_DATE
                and int(time.time()) < self._rate_limited_until
            ):
                blocked_reason = "metadata_rate_limited"
                blocked_detail = _BLOCK_MESSAGES["metadata_rate_limited"]

        if state == STATE_ERROR:
            if update_available and self._retryable and can_auto_update:
                action = "retry"
                action_label = "Retry"
            else:
                action = "open_releases"
                action_label = "Open Releases"
        elif update_available:
            if can_auto_update:
                action = "auto_update"
                action_label = "Update & Restart"
            elif static_block in ("non_git_install", "git_missing") or self._mode == "pc_releases":
                action = "open_releases"
                action_label = "Open Releases"
            else:
                action = "manual_git"
                action_label = "Open Releases"
        else:
            action = "none"
            action_label = ""

        cur_label = format_version_label(self._current_version) or self._current_version
        now_mono = time.monotonic()
        retry_after_sec = max(0, int(math.ceil(self._retry_after_until - now_mono))) if self._retry_after_until > now_mono else 0
        cooldown = self._manual_cooldown_remaining_locked()

        return {
            "boot_id": self._boot_id,
            "platform": "pc",
            "mode": self._mode,
            "state": state,
            "stage": self._stage,
            "stage_label": self._stage_label,
            "seq": self._seq,
            "user_initiated": bool(self._user_initiated),
            "update_available": update_available,
            "dismissed": dismissed,
            "can_auto_update": can_auto_update,
            "can_cancel": bool(state in (STATE_DOWNLOADING, STATE_VERIFYING)),
            "action": action,
            "action_label": action_label,
            "blocked_reason": blocked_reason,
            "blocked_detail": blocked_detail,
            "dirty_files": list(self._dirty_files[:_MAX_DIRTY_FILES]),
            "current": {
                "version": self._current_version,
                "version_code": None,
                "sha": self._current_sha,
                "short_sha": self._current_short_sha,
                "branch": self._current_branch,
                "label": cur_label,
            },
            "latest": latest,
            "progress": {
                "percent": None,
                "bytes_downloaded": 0,
                "bytes_total": 0,
                "deps_changed": bool(self._deps_changed),
                "deps_pending_on_restart": bool(self._deps_pending_on_restart),
            },
            "error_code": self._error_code,
            "error_detail": self._error_detail,
            "retryable": bool(self._retryable),
            "retry_after_sec": retry_after_sec,
            "notice": self._notice,
            "checked_at": self._checked_at,
            "next_check_at": self._next_check_at,
            "manual_cooldown_seconds": cooldown,
            "last_result": dict(self._last_result) if isinstance(self._last_result, dict) else None,
        }

    def request_check(self, *, force: bool = False, user_initiated: bool = True) -> tuple[int, dict[str, Any]]:
        if not user_initiated and _is_env_opt_out():
            return 200, self.snapshot(trigger_background=False)
        runtime_block = self._current_runtime_block()
        now = int(time.time())
        with self._state_lock:
            if self._closed:
                return 200, self._build_snapshot_locked(runtime_block)
            if self._state in APPLY_ACTIVE_STATES or self._state == STATE_CHECKING:
                return 200, self._build_snapshot_locked(runtime_block)
            if force and user_initiated:
                cooldown = self._manual_cooldown_remaining_locked()
                if cooldown > 0 and self._state != STATE_ERROR:
                    return 200, self._build_snapshot_locked(runtime_block)
                self._last_manual_check_mono = time.monotonic()
            elif not force and self._next_check_at is not None and now < self._next_check_at:
                return 200, self._build_snapshot_locked(runtime_block)

            self._state = STATE_CHECKING
            self._stage = ""
            self._stage_label = "Checking for updates"
            self._user_initiated = bool(user_initiated)
            self._error_code = None
            self._error_detail = ""
            self._retryable = False
            self._notice = ""
            self._seq += 1
            snap = self._build_snapshot_locked(runtime_block)
            th = threading.Thread(
                target=self._run_check_worker,
                args=(bool(user_initiated),),
                name="sweepy-update-check",
                daemon=True,
            )
            self._check_thread = th
            th.start()
        return 202, snap

    def _run_check_worker(self, user_initiated: bool) -> None:
        try:
            info = self._detect_environment()
            with self._state_lock:
                mode = self._mode
                install_block = self._install_block
            if mode == "pc_git" and install_block is None:
                self._check_pc_git(user_initiated, info=info)
            else:
                self._check_pc_releases(user_initiated)
        except Exception as exc:
            print(f"sweepy: update check failed: {_redact_for_log(str(exc), self._repo_root)}", file=sys.stderr)
            self._record_check_error("internal_error", user_initiated=user_initiated, retryable=True)

    def _record_check_error(
        self,
        error_code: str,
        *,
        user_initiated: bool,
        retryable: bool = True,
        retry_after_sec: int = 0,
    ) -> None:
        now = int(time.time())
        with self._state_lock:
            self._backoff_level = min(6, self._backoff_level + 1)
            backoff_sec = min(_CACHE_TTL_SECONDS, 900 * (2 ** max(0, self._backoff_level - 1)))
            if retry_after_sec > 0:
                backoff_sec = max(backoff_sec, retry_after_sec)
            self._checked_at = now
            self._next_check_at = now + backoff_sec
            self._stage = ""
            self._stage_label = ""
            self._retry_after_until = time.monotonic() + retry_after_sec if retry_after_sec > 0 else 0.0
            if not user_initiated and self._latest is not None:
                self._state = STATE_AVAILABLE
                self._user_initiated = False
                self._error_code = None
                self._error_detail = ""
                self._retryable = False
            else:
                self._state = STATE_ERROR
                self._user_initiated = bool(user_initiated)
                self._error_code = error_code
                self._error_detail = _ERROR_MESSAGES.get(error_code, _ERROR_MESSAGES["internal_error"])
                self._retryable = bool(retryable)
            self._seq += 1
            self._save_cache_locked()

    def _record_check_success(self, latest: dict[str, Any] | None, *, user_initiated: bool) -> None:
        now = int(time.time())
        jitter = random.randint(0, _CACHE_JITTER_SECONDS)
        with self._state_lock:
            self._backoff_level = 0
            self._checked_at = now
            self._next_check_at = now + _CACHE_TTL_SECONDS + jitter
            self._stage = ""
            self._stage_label = ""
            self._user_initiated = bool(user_initiated)
            self._error_code = None
            self._error_detail = ""
            self._retryable = False
            self._retry_after_until = 0.0
            self._notice = ""
            if latest is None:
                self._state = STATE_UP_TO_DATE
                self._latest = None
                self._metadata_rate_limited = False
            else:
                self._state = STATE_AVAILABLE
                self._latest = dict(latest)
            self._seq += 1
            self._save_cache_locked()

    def _check_pc_git(self, user_initiated: bool, *, info: dict[str, Any] | None = None) -> None:
        resolved_info = info if isinstance(info, dict) and info.get("sha") else self._refresh_local_git_metadata()
        local_sha = resolved_info.get("sha")
        remote = resolved_info.get("remote")
        merge_ref = resolved_info.get("merge_ref")
        git_block = resolved_info.get("git_block")

        if git_block == "remote_mismatch":
            self._record_check_error("remote_mismatch", user_initiated=user_initiated, retryable=False)
            return
        if (
            not local_sha
            or not remote
            or not merge_ref
            or not _REMOTE_NAME_RE.match(str(remote))
            or not str(merge_ref).startswith("refs/heads/")
        ):
            self._check_pc_releases(user_initiated)
            return

        try:
            ls_res = self._run_git(["ls-remote", "--", str(remote), str(merge_ref), "refs/tags/*"], timeout=10.0)
        except subprocess.TimeoutExpired:
            self._record_check_error("git_auth_or_network", user_initiated=user_initiated, retryable=True)
            return
        except (OSError, subprocess.SubprocessError):
            self._record_check_error("git_auth_or_network", user_initiated=user_initiated, retryable=True)
            return

        if ls_res.returncode != 0:
            self._record_check_error("git_auth_or_network", user_initiated=user_initiated, retryable=True)
            return

        remote_sha = ""
        tag_shas: dict[str, str] = {}
        peeled_tags: set[str] = set()
        for line in (ls_res.stdout or "").splitlines():
            parts = line.strip().split("\t", 1)
            if len(parts) != 2:
                continue
            sha, ref = parts[0].strip().lower(), parts[1].strip()
            if not _SHA_RE.match(sha):
                continue
            if ref == merge_ref:
                remote_sha = sha
            elif ref.startswith("refs/tags/"):
                raw_tag = ref[len("refs/tags/"):]
                is_peeled = raw_tag.endswith("^{}")
                tag_name = raw_tag[:-3] if is_peeled else raw_tag
                if not _TAG_RE.match(tag_name):
                    continue
                if is_peeled:
                    tag_shas[tag_name] = sha
                    peeled_tags.add(tag_name)
                elif tag_name not in peeled_tags:
                    tag_shas[tag_name] = sha

        if not remote_sha:
            self._record_check_error("git_error", user_initiated=user_initiated, retryable=True)
            return

        if remote_sha == local_sha:
            self._record_check_success(None, user_initiated=user_initiated)
            return

        is_ancestor = False
        try:
            anc = self._run_git(["merge-base", "--is-ancestor", remote_sha, "HEAD"], timeout=5.0)
            is_ancestor = anc.returncode == 0
        except (OSError, subprocess.SubprocessError):
            is_ancestor = False
        if is_ancestor:
            self._record_check_success(None, user_initiated=user_initiated)
            return

        matched_tag = ""
        matched_ver: tuple[int, int, int] | None = None
        for tag_name, t_sha in tag_shas.items():
            if t_sha != remote_sha:
                continue
            parsed_ver = parse_release_version(tag_name)
            if parsed_ver is not None and (matched_ver is None or parsed_ver > matched_ver):
                matched_ver = parsed_ver
                matched_tag = tag_name

        commits_behind = 0
        try:
            exists = self._run_git(["cat-file", "-e", f"{remote_sha}^{{commit}}"], timeout=5.0)
            if exists.returncode == 0:
                cnt = self._run_git(["rev-list", "--count", f"HEAD..{remote_sha}"], timeout=5.0)
                if cnt.returncode == 0 and (cnt.stdout or "").strip().isdigit():
                    commits_behind = int((cnt.stdout or "").strip())
        except (OSError, subprocess.SubprocessError):
            commits_behind = 0

        release_notes = ""
        published_at: str | None = None
        if matched_tag:
            norm_ver = normalize_release_version(matched_tag) or None
            label = format_version_label(matched_tag) or matched_tag
            release_url = _validate_release_url(f"{RELEASES_TAG_WEB_PREFIX}{matched_tag}")
            if not self._allow_custom_remote:
                meta = self._fetch_release_tag_metadata(matched_tag)
                if meta is not None:
                    release_notes = str(meta.get("release_notes") or "")
                    published_at = meta.get("published_at")
        else:
            norm_ver = None
            label = remote_sha[:7]
            release_url = _validate_release_url(f"{COMPARE_WEB_PREFIX}{local_sha[:7]}...{remote_sha[:7]}")

        latest = {
            "target_id": remote_sha,
            "version": norm_ver,
            "sha": remote_sha,
            "short_sha": remote_sha[:7],
            "commits_behind": commits_behind,
            "label": label,
            "release_url": release_url,
            "release_notes": release_notes,
            "published_at": published_at,
        }
        self._record_check_success(latest, user_initiated=user_initiated)

    def _fetch_latest_release_tag(self) -> tuple[str | None, str | None]:
        try:
            status, headers, _body, req_url = _pinned_https_request(
                RELEASES_LATEST_WEB_URL,
                method="HEAD",
                headers={"Accept": "text/html"},
                allowed_hosts=_ALLOWED_WEB_HOSTS,
                follow_redirects=False,
                max_bytes=0,
                timeout=10.0,
            )
            if status == 405:
                status, headers, _body, req_url = _pinned_https_request(
                    RELEASES_LATEST_WEB_URL,
                    method="GET",
                    headers={"Accept": "text/html"},
                    allowed_hosts=_ALLOWED_WEB_HOSTS,
                    follow_redirects=False,
                    max_bytes=0,
                    timeout=10.0,
                )
        except (URLError, TimeoutError, OSError, ValueError):
            return None, "network_error"

        if status not in (301, 302, 303, 307, 308):
            return None, "network_error"
        location = headers.get("location", "").strip()
        if not location:
            return None, "network_error"
        resolved = urljoin(req_url, location)
        try:
            _validate_https_url(resolved, _ALLOWED_WEB_HOSTS, path_prefix=f"/{GITHUB_OWNER}/{GITHUB_REPO}/releases/tag/")
        except ValueError:
            return None, "network_error"
        tag_prefix = f"/{GITHUB_OWNER}/{GITHUB_REPO}/releases/tag/"
        parsed_resolved = urlsplit(resolved)
        tag = parsed_resolved.path[len(tag_prefix):].strip("/")
        if not _TAG_RE.match(tag):
            return None, "network_error"
        return tag, None

    def _fetch_release_tag_metadata(self, tag: str) -> dict[str, Any] | None:
        if not _TAG_RE.match(tag):
            return None
        now = int(time.time())
        with self._state_lock:
            cached = self._tag_meta_cache.get(tag)
            if isinstance(cached, dict):
                self._metadata_rate_limited = False
                return dict(cached)
            if self._rate_limited_until > now:
                self._metadata_rate_limited = True
                return None

        url = f"{RELEASES_TAG_API_PREFIX}{tag}"
        try:
            status, headers, body, _final = _pinned_https_request(
                url,
                method="GET",
                headers={
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": "2022-11-28",
                },
                allowed_hosts=_ALLOWED_API_HOSTS,
                path_prefix=f"/repos/{GITHUB_OWNER}/{GITHUB_REPO}/releases/",
                follow_redirects=True,
                max_hops=3,
                max_bytes=_API_MAX_BYTES,
                timeout=10.0,
            )
        except (URLError, TimeoutError, OSError, ValueError):
            return None

        if status in (403, 429):
            retry_sec = 300
            ra_hdr = headers.get("retry-after", "").strip()
            reset_hdr = headers.get("x-ratelimit-reset", "").strip()
            if ra_hdr.isdigit():
                retry_sec = int(ra_hdr)
            elif reset_hdr.isdigit():
                retry_sec = max(60, int(reset_hdr) - now)
            retry_sec = max(60, min(3600, retry_sec))
            with self._state_lock:
                self._rate_limited_until = now + retry_sec
                self._metadata_rate_limited = True
                self._save_cache_locked()
            return None

        if status != 200 or not body:
            return None

        try:
            parsed = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None
        if not isinstance(parsed, dict):
            return None
        if bool(parsed.get("draft")) or bool(parsed.get("prerelease")):
            return {"ignored": True}

        meta = {
            "ignored": False,
            "release_notes": _sanitize_text(parsed.get("body") or "", _MAX_RELEASE_NOTES_CHARS),
            "published_at": _sanitize_text(parsed.get("published_at") or "", 64) or None,
        }
        with self._state_lock:
            self._metadata_rate_limited = False
            self._tag_meta_cache[tag] = dict(meta)
            self._save_cache_locked()
        return meta

    def _check_pc_releases(self, user_initiated: bool) -> None:
        tag, err_code = self._fetch_latest_release_tag()
        if err_code or not tag:
            self._record_check_error(err_code or "network_error", user_initiated=user_initiated, retryable=True)
            return

        current_ver = read_app_version(self._repo_root)
        with self._state_lock:
            self._current_version = current_ver
        if not is_newer_release(tag, current_ver):
            self._record_check_success(None, user_initiated=user_initiated)
            return

        meta = self._fetch_release_tag_metadata(tag)
        if isinstance(meta, dict) and meta.get("ignored"):
            self._record_check_success(None, user_initiated=user_initiated)
            return

        norm_ver = normalize_release_version(tag) or tag
        label = format_version_label(tag) or tag
        release_url = _validate_release_url(f"{RELEASES_TAG_WEB_PREFIX}{tag}")
        latest = {
            "target_id": tag,
            "version": norm_ver,
            "sha": None,
            "short_sha": None,
            "commits_behind": 0,
            "label": label,
            "release_url": release_url,
            "release_notes": str((meta or {}).get("release_notes") or ""),
            "published_at": (meta or {}).get("published_at"),
        }
        self._record_check_success(latest, user_initiated=user_initiated)

    def dismiss(self, target_id: str) -> dict[str, Any]:
        cleaned = str(target_id or "").strip()
        if not cleaned or len(cleaned) > 64 or any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in cleaned):
            raise ValueError("Invalid target_id")
        with self._state_lock:
            self._dismissed_target = cleaned
            self._last_result = None
            self._seq += 1
            self._save_cache_locked()
        return self.snapshot(trigger_background=False)

    def cancel(self) -> tuple[int, dict[str, Any]]:
        with self._state_lock:
            if self._state in SETTINGS_LOCK_STATES:
                snap = self._build_snapshot_locked(None)
                return 409, {
                    "ok": False,
                    "error": "cannot_cancel",
                    "detail": "Update can no longer be canceled.",
                    "update": snap,
                }
            if self._state in (STATE_DOWNLOADING, STATE_VERIFYING):
                self._cancel_requested = True
                snap = self._build_snapshot_locked(None)
                return 200, {"ok": True, "canceled": True, "update": snap}
        return 200, {"ok": True, "canceled": False, "update": self.snapshot(trigger_background=False)}

    def _recheck_runtime_gate(self) -> tuple[bool, str, str]:
        if self._auth_lock is not None:
            if not self._auth_lock.acquire(timeout=2.0):
                return False, "auth_in_progress", _BLOCK_MESSAGES["auth_in_progress"]
            try:
                if callable(self._runtime_block_fn):
                    blocked = self._runtime_block_fn()
                    if blocked is not None:
                        return False, blocked[0], blocked[1]
                return True, "", ""
            finally:
                self._auth_lock.release()
        if callable(self._runtime_block_fn):
            blocked = self._runtime_block_fn()
            if blocked is not None:
                return False, blocked[0], blocked[1]
        return True, "", ""

    def request_apply(self, *, expected_target: str | None = None) -> tuple[int, dict[str, Any]]:
        with self._state_lock:
            if self._state in APPLY_ACTIVE_STATES:
                snap = self._build_snapshot_locked(None)
                return 409, {
                    "ok": False,
                    "error": "update_in_progress",
                    "detail": _ERROR_MESSAGES["update_in_progress"],
                    "update": snap,
                }
            if self._state == STATE_CHECKING:
                is_checking = True
            else:
                is_checking = False
        if is_checking:
            return 409, {
                "ok": False,
                "error": "update_in_progress",
                "detail": _ERROR_MESSAGES["update_in_progress"],
                "update": self.snapshot(trigger_background=False),
            }

        initial_info = self._detect_environment()

        try:
            free_bytes = shutil.disk_usage(self._repo_root).free
        except OSError:
            free_bytes = _MIN_FREE_DISK_BYTES
        if free_bytes < _MIN_FREE_DISK_BYTES:
            snap = self.snapshot(trigger_background=False)
            return 507, {
                "ok": False,
                "error": "insufficient_storage",
                "detail": _ERROR_MESSAGES["insufficient_storage"],
                "update": snap,
            }

        acquired_auth = False
        if self._auth_lock is not None:
            acquired_auth = self._auth_lock.acquire(blocking=False)
            if not acquired_auth:
                snap = self.snapshot(trigger_background=False)
                return 409, {
                    "ok": False,
                    "error": "auth_in_progress",
                    "detail": _BLOCK_MESSAGES["auth_in_progress"],
                    "update": snap,
                }

        try:
            runtime_block: tuple[str, str] | None = None
            if callable(self._runtime_block_fn):
                runtime_block = self._runtime_block_fn()
            if runtime_block is not None:
                with self._state_lock:
                    snap = self._build_snapshot_locked(runtime_block)
                return 409, {
                    "ok": False,
                    "error": runtime_block[0],
                    "detail": runtime_block[1] or _ERROR_MESSAGES.get(runtime_block[0], ""),
                    "update": snap,
                }

            with self._state_lock:
                if self._state in APPLY_ACTIVE_STATES or self._state == STATE_CHECKING:
                    snap = self._build_snapshot_locked(None)
                    return 409, {
                        "ok": False,
                        "error": "update_in_progress",
                        "detail": _ERROR_MESSAGES["update_in_progress"],
                        "update": snap,
                    }
                if self._mode != "pc_git" or self._install_block in ("non_git_install", "git_missing"):
                    code = self._install_block or "non_git_install"
                    snap = self._build_snapshot_locked(None)
                    return 400, {
                        "ok": False,
                        "error": code,
                        "detail": _ERROR_MESSAGES.get(code, ""),
                        "update": snap,
                    }
                static_block = self._install_block or self._git_block
                if static_block is not None:
                    snap = self._build_snapshot_locked(None)
                    return 409, {
                        "ok": False,
                        "error": static_block,
                        "detail": _ERROR_MESSAGES.get(static_block, ""),
                        "update": snap,
                    }
                if self._state not in (STATE_AVAILABLE, STATE_ERROR) or self._latest is None:
                    snap = self._build_snapshot_locked(None)
                    return 409, {
                        "ok": False,
                        "error": "no_update_available",
                        "detail": _ERROR_MESSAGES["no_update_available"],
                        "update": snap,
                    }
                if expected_target:
                    cur_target = str(self._latest.get("target_id") or "")
                    if cur_target and expected_target != cur_target:
                        snap = self._build_snapshot_locked(None)
                        return 409, {
                            "ok": False,
                            "error": "target_changed",
                            "detail": "Available update changed. Check again before updating.",
                            "update": snap,
                        }
                if not callable(self._restart_callback):
                    snap = self._build_snapshot_locked(None)
                    return 409, {
                        "ok": False,
                        "error": "restart_unavailable",
                        "detail": _ERROR_MESSAGES["restart_unavailable"],
                        "update": snap,
                    }

                self._state = STATE_DOWNLOADING
                self._stage = "fetching"
                self._stage_label = "Downloading update"
                self._user_initiated = True
                self._error_code = None
                self._error_detail = ""
                self._retryable = False
                self._deps_changed = False
                self._deps_pending_on_restart = False
                self._notice = ""
                self._cancel_requested = False
                self._last_result = None
                self._seq += 1
                snap = self._build_snapshot_locked(None)
                worker = threading.Thread(
                    target=self._run_apply_worker,
                    args=(initial_info,),
                    name="sweepy-update-apply",
                    daemon=True,
                )
                self._worker_thread = worker
                worker.start()
        finally:
            if acquired_auth and self._auth_lock is not None:
                self._auth_lock.release()

        return 202, {"ok": True, "update": snap}

    def _set_apply_stage(self, state: str, stage: str, stage_label: str) -> None:
        with self._state_lock:
            self._state = state
            self._stage = stage
            self._stage_label = stage_label
            self._seq += 1

    def _transition_to_installing_or_cancel(self, stage: str, stage_label: str) -> bool:
        with self._state_lock:
            if self._cancel_requested or self._closed:
                self._cancel_requested = False
                self._state = STATE_AVAILABLE if self._latest is not None else STATE_IDLE
                self._stage = ""
                self._stage_label = ""
                self._notice = "Update canceled."
                self._seq += 1
                return False
            self._state = STATE_INSTALLING
            self._stage = stage
            self._stage_label = stage_label
            self._seq += 1
            return True

    def _fail_apply(self, error_code: str, *, retryable: bool = False) -> None:
        with self._state_lock:
            self._state = STATE_ERROR
            self._stage = ""
            self._stage_label = ""
            self._user_initiated = True
            self._error_code = error_code
            self._error_detail = _ERROR_MESSAGES.get(error_code, _ERROR_MESSAGES["internal_error"])
            self._retryable = bool(retryable)
            self._deps_pending_on_restart = False
            self._cancel_requested = False
            self._seq += 1

    def _handle_cancel_if_requested(self) -> bool:
        with self._state_lock:
            if not self._cancel_requested and not self._closed:
                return False
            self._cancel_requested = False
            self._state = STATE_AVAILABLE if self._latest is not None else STATE_IDLE
            self._stage = ""
            self._stage_label = ""
            self._notice = "Update canceled."
            self._seq += 1
            return True

    def _rollback_git(self, old_head: str) -> bool:
        if not _SHA_RE.match(old_head):
            return False
        try:
            done = self._run_git(["reset", "--hard", old_head], timeout=30.0)
            return done.returncode == 0
        except (OSError, subprocess.SubprocessError):
            return False

    def _cleanup_helper_files(self, helper_pair: tuple[Path, Path] | None) -> None:
        if helper_pair is None:
            return
        for path in helper_pair:
            try:
                path.unlink(missing_ok=True)
            except OSError as exc:
                print(
                    f"sweepy: helper cleanup failed: {_redact_for_log(str(exc), self._repo_root)}",
                    file=sys.stderr,
                )

    def _rollback_update(
        self,
        old_head: str,
        *,
        old_installer_cmd: list[str] | None = None,
        helper_pair: tuple[Path, Path] | None = None,
    ) -> bool:
        self._cleanup_helper_files(helper_pair)
        git_ok = self._rollback_git(old_head)
        deps_ok = True
        if old_installer_cmd is not None:
            try:
                done = subprocess.run(
                    old_installer_cmd,
                    cwd=str(self._repo_root),
                    env=_safe_subprocess_env(for_pip=True),
                    stdin=subprocess.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=120.0,
                )
                deps_ok = done.returncode == 0
            except (OSError, subprocess.SubprocessError) as exc:
                print(
                    f"sweepy: dependency rollback failed: {_redact_for_log(str(exc), self._repo_root)}",
                    file=sys.stderr,
                )
                deps_ok = False
        return bool(git_ok and deps_ok)

    def _prepare_dep_req_file(self, req_changed: bool, py_changed: bool) -> Path | None:
        req_path = self._repo_root / "requirements.txt"
        if (req_changed or not py_changed) and req_path.is_file():
            return req_path
        pyproject_path = self._repo_root / "pyproject.toml"
        if tomllib is None or not pyproject_path.is_file():
            return req_path if req_path.is_file() else None
        try:
            parsed = tomllib.loads(pyproject_path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, ValueError):
            return None
        project = parsed.get("project") if isinstance(parsed, dict) and isinstance(parsed.get("project"), dict) else {}
        deps = [str(item).strip() for item in (project.get("dependencies") or []) if str(item).strip()]
        if not deps:
            return req_path if req_path.is_file() else None
        for dep in deps:
            if dep.startswith("-"):
                return None
        tmp_req = self._runtime_dir / "update_deps.txt"
        _atomic_write_text(tmp_req, "\n".join(deps) + "\n")
        return tmp_req

    def _stage_windows_helper(
        self,
        *,
        old_head: str,
        target_head: str,
        installer_cmd: list[str],
        ensurepip_first: bool,
        old_installer_cmd: list[str] | None,
        restart_cmd: list[str],
        cli_args: list[str],
        port: int,
    ) -> tuple[Path, Path]:
        helper_path = self._runtime_dir / ".update_helper.py"
        handoff_path = self._runtime_dir / "update_handoff.json"
        _atomic_write_text(helper_path, _build_windows_helper_source())
        python_exe = os.path.abspath(sys.executable)
        probe = (
            "import compileall, pathlib, py_compile, sys; "
            "root = pathlib.Path(sys.argv[1]); "
            "pub = pathlib.Path(sys.argv[2]); "
            "str(root) not in sys.path and sys.path.insert(0, str(root)); "
            "main_py = root / 'main.py'; "
            "main_py.is_file() and py_compile.compile(str(main_py), doraise=True); "
            "ok_sw = compileall.compile_dir(str(root / 'sweepy'), quiet=2, force=False); "
            "ok_uh = compileall.compile_dir(str(root / 'uma_headless'), quiet=2, force=False); "
            "ok_sw and ok_uh or sys.exit(1); "
            "import sweepy, sweepy.catalog, sweepy.cli, sweepy.webui; "
            "sweepy.cli.build_arg_parser().parse_args(sys.argv[3:]); "
            "sweepy.catalog.Catalog(pub)"
        )
        handoff = {
            "old_head": old_head,
            "target_head": target_head,
            "old_pid": os.getpid(),
            "old_boot_id": self._boot_id,
            "repo_root": str(self._repo_root),
            "runtime_dir": str(self._runtime_dir),
            "port": int(port),
            "python_exe": python_exe,
            "git_base": self._git_base_cmd(self._git_bin or "git"),
            "sub_env": _safe_subprocess_env(for_git=True, for_pip=True),
            "deps_changed": True,
            "ensurepip_first": bool(ensurepip_first),
            "installer_cmd": list(installer_cmd),
            "old_installer_cmd": list(old_installer_cmd) if old_installer_cmd else None,
            "preflight_cmd": [python_exe, "-c", probe, str(self._repo_root), str(self._public_dir), *cli_args],
            "restart_cmd": list(restart_cmd),
        }
        atomic_write_json(handoff_path, handoff)
        return helper_path, handoff_path

    def _run_apply_worker(self, initial_info: dict[str, Any] | None = None) -> None:
        entered_restarting = False
        merged = False
        old_head = ""
        dep_attempted = False
        old_installer_cmd: list[str] | None = None
        helper_pair: tuple[Path, Path] | None = None
        try:
            info = (
                initial_info
                if isinstance(initial_info, dict) and initial_info.get("sha")
                else self._refresh_local_git_metadata()
            )
            if info.get("git_block"):
                self._fail_apply(str(info["git_block"]), retryable=False)
                return
            old_head = str(info.get("sha") or "")
            remote = str(info.get("remote") or "")
            merge_ref = str(info.get("merge_ref") or "")
            if (
                not _SHA_RE.match(old_head)
                or not _REMOTE_NAME_RE.match(remote)
                or not merge_ref.startswith("refs/heads/")
            ):
                self._fail_apply("git_error", retryable=True)
                return

            req_hash_before = _requirements_fingerprint(self._repo_root)
            py_hash_before = _pyproject_deps_fingerprint(self._repo_root)

            try:
                fetch_res = self._run_git(["fetch", "--prune", "--tags", "--", remote], timeout=30.0)
            except (OSError, subprocess.SubprocessError):
                self._fail_apply("git_auth_or_network", retryable=True)
                return
            if fetch_res.returncode != 0:
                print(
                    f"sweepy: git fetch failed: {_redact_for_log(fetch_res.stderr or '', self._repo_root)}",
                    file=sys.stderr,
                )
                self._fail_apply("git_auth_or_network", retryable=True)
                return

            if self._handle_cancel_if_requested():
                return

            self._set_apply_stage(STATE_VERIFYING, "preflight", "Verifying update")
            target_res = self._run_git(["rev-parse", "@{u}"], timeout=5.0)
            target_head = (target_res.stdout or "").strip().lower() if target_res.returncode == 0 else ""
            if not _SHA_RE.match(target_head):
                self._fail_apply("git_error", retryable=True)
                return
            if target_head == old_head:
                self._record_check_success(None, user_initiated=True)
                return

            anc = self._run_git(["merge-base", "--is-ancestor", old_head, target_head], timeout=10.0)
            if anc.returncode == 1:
                sh_res = self._run_git(["rev-parse", "--is-shallow-repository"], timeout=5.0)
                if sh_res.returncode == 0 and (sh_res.stdout or "").strip().lower() == "true":
                    try:
                        self._run_git(["fetch", "--prune", "--deepen=50", "--", remote], timeout=30.0)
                        anc = self._run_git(["merge-base", "--is-ancestor", old_head, target_head], timeout=10.0)
                        if anc.returncode == 1:
                            self._run_git(["fetch", "--prune", "--unshallow", "--", remote], timeout=30.0)
                            anc = self._run_git(["merge-base", "--is-ancestor", old_head, target_head], timeout=10.0)
                    except (OSError, subprocess.SubprocessError) as exc:
                        print(
                            f"sweepy: shallow deepen failed: {_redact_for_log(str(exc), self._repo_root)}",
                            file=sys.stderr,
                        )
            if anc.returncode == 1:
                self._fail_apply("diverged_branch", retryable=False)
                return
            if anc.returncode != 0:
                self._fail_apply("git_error", retryable=True)
                return

            if tomllib is not None:
                show_py = self._run_git(["show", f"{target_head}:pyproject.toml"], timeout=5.0)
                if show_py.returncode == 0 and show_py.stdout:
                    try:
                        parsed_py = tomllib.loads(show_py.stdout)
                        proj = parsed_py.get("project") if isinstance(parsed_py, dict) else None
                        req_py = str(proj.get("requires-python") or "") if isinstance(proj, dict) else ""
                        if req_py and not _check_requires_python(req_py):
                            self._fail_apply("python_version_unsupported", retryable=False)
                            return
                    except ValueError as exc:
                        print(
                            f"sweepy: incoming pyproject parse failed: {_redact_for_log(str(exc), self._repo_root)}",
                            file=sys.stderr,
                        )

            re_info = self._refresh_local_git_metadata()
            if re_info.get("git_block"):
                self._fail_apply(str(re_info["git_block"]), retryable=False)
                return

            if self._handle_cancel_if_requested():
                return

            ok_gate, block_code, _detail = self._recheck_runtime_gate()
            if not ok_gate:
                if self._handle_cancel_if_requested():
                    return
                self._fail_apply(block_code, retryable=True)
                return

            if not self._transition_to_installing_or_cancel("merging", "Applying update"):
                return

            merge_res = self._run_git(["merge", "--ff-only", "--no-edit", target_head], timeout=30.0)
            if merge_res.returncode != 0:
                cur_res = self._run_git(["rev-parse", "HEAD"], timeout=5.0)
                if cur_res.returncode == 0 and (cur_res.stdout or "").strip().lower() != old_head:
                    self._rollback_git(old_head)
                err_txt = (merge_res.stderr or "").casefold()
                if "untracked working tree files would be overwritten" in err_txt:
                    self._fail_apply("untracked_collision", retryable=False)
                else:
                    self._fail_apply("merge_failed", retryable=False)
                return
            merged = True

            req_hash_after = _requirements_fingerprint(self._repo_root)
            py_hash_after = _pyproject_deps_fingerprint(self._repo_root)
            req_changed = req_hash_after != req_hash_before
            py_changed = py_hash_after != py_hash_before
            deps_changed = req_changed or py_changed
            with self._state_lock:
                self._deps_changed = deps_changed
                port = self._server_port
                cli_args = list(self._restart_cli_args)
                restart_cmd = (
                    list(self._restart_cmd)
                    if self._restart_cmd is not None
                    else [os.path.abspath(sys.executable), "-m", "sweepy.cli", *cli_args]
                )
                restart_cb = self._restart_callback

            installer_cmd: list[str] | None = None

            if deps_changed:
                req_file = self._prepare_dep_req_file(req_changed, py_changed)
                if req_file is None:
                    self._rollback_update(old_head)
                    self._fail_apply("dep_sync_failed", retryable=False)
                    return
                installer_cmd, ensurepip_first = _resolve_dep_installer(req_file)
                if installer_cmd is None:
                    self._rollback_update(old_head)
                    self._fail_apply("no_package_installer", retryable=False)
                    return
                old_installer_cmd, _ = _resolve_dep_installer(self._repo_root / "requirements.txt")
                if os.name == "nt":
                    with self._state_lock:
                        self._deps_pending_on_restart = True
                    helper_pair = self._stage_windows_helper(
                        old_head=old_head,
                        target_head=target_head,
                        installer_cmd=installer_cmd,
                        ensurepip_first=ensurepip_first,
                        old_installer_cmd=old_installer_cmd,
                        restart_cmd=restart_cmd,
                        cli_args=cli_args,
                        port=port,
                    )
                else:
                    self._set_apply_stage(STATE_INSTALLING, "syncing_deps", "Installing updated packages")
                    pip_env = _safe_subprocess_env(for_pip=True)
                    if ensurepip_first:
                        try:
                            ep = subprocess.run(
                                [os.path.abspath(sys.executable), "-m", "ensurepip", "--default-pip"],
                                cwd=str(self._repo_root),
                                env=pip_env,
                                stdin=subprocess.DEVNULL,
                                capture_output=True,
                                text=True,
                                timeout=60.0,
                            )
                            if ep.returncode != 0:
                                self._rollback_update(old_head)
                                self._fail_apply("dep_sync_failed", retryable=True)
                                return
                        except (OSError, subprocess.SubprocessError):
                            self._rollback_update(old_head)
                            self._fail_apply("dep_sync_failed", retryable=True)
                            return
                    dep_attempted = True
                    try:
                        dep_done = subprocess.run(
                            installer_cmd,
                            cwd=str(self._repo_root),
                            env=pip_env,
                            stdin=subprocess.DEVNULL,
                            capture_output=True,
                            text=True,
                            timeout=180.0,
                        )
                    except (OSError, subprocess.SubprocessError):
                        self._rollback_update(old_head, old_installer_cmd=old_installer_cmd)
                        self._fail_apply("dep_sync_failed", retryable=True)
                        return
                    if dep_done.returncode != 0:
                        err_lower = (dep_done.stderr or "").casefold()
                        print(
                            f"sweepy: dep sync failed: {_redact_for_log(dep_done.stderr or '', self._repo_root)}",
                            file=sys.stderr,
                        )
                        self._rollback_update(old_head, old_installer_cmd=old_installer_cmd)
                        if _is_pep668_managed() and "externally-managed-environment" in err_lower:
                            self._fail_apply("externally_managed_python", retryable=False)
                        else:
                            self._fail_apply("dep_sync_failed", retryable=True)
                        return

            if not (os.name == "nt" and deps_changed):
                self._set_apply_stage(STATE_INSTALLING, "preflight", "Verifying new build")
                pre_ok, pre_detail = run_restart_preflight(
                    os.path.abspath(sys.executable),
                    self._repo_root,
                    self._public_dir,
                    cli_args,
                )
                if not pre_ok:
                    print(
                        f"sweepy: preflight failed: {_redact_for_log(pre_detail, self._repo_root)}",
                        file=sys.stderr,
                    )
                    self._rollback_update(
                        old_head,
                        old_installer_cmd=old_installer_cmd if dep_attempted else None,
                        helper_pair=helper_pair,
                    )
                    self._fail_apply("preflight_failed", retryable=False)
                    return

            ok_gate, block_code, _detail = self._recheck_runtime_gate()
            if not ok_gate:
                self._rollback_update(
                    old_head,
                    old_installer_cmd=old_installer_cmd if dep_attempted else None,
                    helper_pair=helper_pair,
                )
                self._fail_apply(block_code, retryable=True)
                return

            new_ver = read_app_version(self._repo_root)
            aborted = False
            with self._state_lock:
                if self._cancel_requested or self._closed:
                    aborted = True
                else:
                    self._state = STATE_RESTARTING
                    self._stage = ""
                    self._stage_label = (
                        "Installing updated packages and restarting"
                        if self._deps_pending_on_restart
                        else "Restarting Sweepy"
                    )
                    self._seq += 1
                    self._save_cache_locked(override_version=new_ver, override_sha=target_head)
                    entered_restarting = True
            if aborted:
                self._rollback_update(
                    old_head,
                    old_installer_cmd=old_installer_cmd if dep_attempted else None,
                    helper_pair=helper_pair,
                )
                self._handle_cancel_if_requested()
                return

            time.sleep(_RESTART_POLL_GRACE_SECONDS)
            with self._state_lock:
                should_restart = not self._closed
            if should_restart and callable(restart_cb):
                if helper_pair is not None:
                    plan: dict[str, Any] = {
                        "mode": "helper",
                        "helper_path": str(helper_pair[0]),
                        "handoff_path": str(helper_pair[1]),
                        "cmd": restart_cmd,
                        "repo_root": str(self._repo_root),
                        "runtime_dir": str(self._runtime_dir),
                        "port": port,
                        "old_boot_id": self._boot_id,
                    }
                else:
                    plan = {
                        "mode": "exec" if os.name != "nt" else "popen",
                        "cmd": restart_cmd,
                        "repo_root": str(self._repo_root),
                        "runtime_dir": str(self._runtime_dir),
                        "port": port,
                        "old_boot_id": self._boot_id,
                    }
                restart_cb(plan)
        except Exception as exc:
            print(f"sweepy: update apply crashed: {_redact_for_log(str(exc), self._repo_root)}", file=sys.stderr)
            if not entered_restarting:
                if merged:
                    self._rollback_update(
                        old_head,
                        old_installer_cmd=old_installer_cmd if dep_attempted else None,
                        helper_pair=helper_pair,
                    )
                self._fail_apply("internal_error", retryable=True)

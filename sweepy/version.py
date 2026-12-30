from __future__ import annotations

from importlib import metadata
from pathlib import Path
import re


_VERSION_RE = re.compile(r"^[vV]?(\d{1,4})(?:\.(\d{1,4}))?(?:\.(\d{1,4}))?$")
REPO_ROOT = Path(__file__).resolve().parent.parent


def read_app_version(repo_root: Path = REPO_ROOT) -> str:
    version_file = repo_root / "VERSION"
    if version_file.is_file():
        try:
            text = version_file.read_text(encoding="utf-8").strip()
        except OSError:
            text = ""
        if text:
            return text
    try:
        return metadata.version("sweepy")
    except metadata.PackageNotFoundError:
        return "0.0.0"


def parse_release_version(raw: str | None) -> tuple[int, int, int] | None:
    if not raw:
        return None
    match = _VERSION_RE.match(str(raw).strip())
    if not match:
        return None
    major = int(match.group(1))
    minor = int(match.group(2) or 0)
    patch = int(match.group(3) or 0)
    return (major, minor, patch)


def normalize_release_version(raw: str | None) -> str:
    if not raw:
        return ""
    text = str(raw).strip()
    if parse_release_version(text) is None:
        return ""
    if text[:1] in ("v", "V"):
        return text[1:]
    return text


def format_version_label(raw: str | None) -> str:
    norm = normalize_release_version(raw)
    return f"v{norm}" if norm else ""


def is_newer_release(remote: str | None, local: str | None) -> bool:
    rem = parse_release_version(remote)
    loc = parse_release_version(local)
    return rem is not None and loc is not None and rem > loc


def compute_version_code(raw: str | None) -> int | None:
    parsed = parse_release_version(raw)
    if parsed is None:
        return None
    major, minor, patch = parsed
    if minor > 99 or patch > 99:
        return None
    return major * 10000 + minor * 100 + patch


APP_VERSION: str = read_app_version()

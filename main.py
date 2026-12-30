from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys


def _venv_python() -> str:
    root = Path(__file__).resolve().parent
    relatives = ("Scripts/python.exe", "bin/python") if os.name == "nt" else ("bin/python", "Scripts/python.exe")
    for relative in relatives:
        candidate = root / ".venv" / relative
        if candidate.is_file():
            return str(candidate)
    return ""


def _same_prefix(current_prefix: str, target_prefix: Path) -> bool:
    try:
        return os.path.samefile(current_prefix, target_prefix)
    except OSError:
        return (
            os.path.normcase(str(Path(current_prefix).resolve()))
            == os.path.normcase(str(target_prefix.resolve()))
        )


def main() -> int:
    target = _venv_python()
    if target:
        wanted = Path(target).parent.parent
        if not _same_prefix(sys.prefix, wanted):
            cmd = [target, str(Path(__file__).resolve()), *sys.argv[1:]]
            if os.name == "nt":
                try:
                    return int(subprocess.call(cmd))
                except KeyboardInterrupt:
                    return 130
            os.execv(target, cmd)
    from sweepy.cli import main as run
    return run(sys.argv[1:])


if __name__ == "__main__":
    sys.exit(main())

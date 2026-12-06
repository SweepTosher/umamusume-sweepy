#!/usr/bin/env python3
"""Import full uncropped trainee PNG portraits into public/chara/.

Copies source PNGs verbatim (without destructive cropping) so the browser UI can
dynamically frame, resize, and adapt deadspace in real time per image and layout
state, while never referencing external desktop folders at runtime.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path
from typing import Any

from PIL import Image


def slugify_name(name: str) -> str:
    cleaned = re.sub(r"^\[[^\]]+\]\s*", "", str(name or "")).strip()
    cleaned = re.sub(r"\s*\([^)]+\)\s*$", "", cleaned).strip()
    return re.sub(r"[^a-z0-9]+", "_", cleaned.lower()).strip("_")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--src", required=True)
    parser.add_argument(
        "--out",
        default=str(Path(__file__).resolve().parent.parent / "public" / "chara"),
    )
    parser.add_argument(
        "--manifest",
        default=str(
            Path(__file__).resolve().parent.parent
            / "public"
            / "data"
            / "portrait_manifest.json"
        ),
    )
    args = parser.parse_args()

    src_dir = Path(args.src)
    out_dir = Path(args.out)
    manifest_path = Path(args.manifest)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)

    for stale in out_dir.glob("*.png"):
        stale.unlink()

    manifest: dict[str, dict[str, Any]] = {}
    pngs = sorted(src_dir.glob("*.png"))
    if not pngs:
        raise SystemExit(f"No PNGs found in {src_dir}")

    for src_path in pngs:
        stem = src_path.stem
        slug = slugify_name(stem)
        if not slug:
            raise ValueError(f"Empty slug for {src_path.name}")
        if slug in manifest:
            raise ValueError(f"Duplicate slug {slug} for {src_path.name}")

        out_path = out_dir / f"{slug}.png"
        shutil.copy2(src_path, out_path)
        with Image.open(out_path) as raw:
            w, h = raw.size
        manifest[slug] = {
            "name": stem,
            "file": f"/chara/{slug}.png",
            "w": int(w),
            "h": int(h),
        }

    manifest_path.write_text(
        json.dumps({"portraits": manifest}, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    total_bytes = sum(p.stat().st_size for p in out_dir.glob("*.png"))
    print(
        f"Copied {len(manifest)} uncropped portraits -> {out_dir} "
        f"({total_bytes / (1024 * 1024):.2f} MiB total)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

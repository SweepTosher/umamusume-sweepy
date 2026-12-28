#!/usr/bin/env python3

from __future__ import annotations

import argparse
import json
import re
import shutil
import struct
import subprocess
import sys
from pathlib import Path
from typing import Any
from urllib.request import urlopen

ROSTER = "https://umamusume.jp/character/"


def slugify_name(name: str) -> str:
    cleaned = re.sub(r"^\[[^\]]+\]\s*", "", str(name or "")).strip()
    cleaned = re.sub(r"\s*\([^)]+\)\s*$", "", cleaned).strip()
    return re.sub(r"[^a-z0-9]+", "_", cleaned.lower()).strip("_")


def original_illustrations(html: str):
    script = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not script:
        raise ValueError("Official character index is missing")
    data = json.loads(script[1])
    state = next(item for item in data if isinstance(item, dict) and "$scharaAllList-state" in item)
    for ref in data[state["$scharaAllList-state"]]:
        character = data[ref]
        if "ウマ娘" not in (data[i] for i in data[character["category"]]):
            continue
        name = data[character["en"]]
        if not name:
            continue
        for index in data[character["visual"]] or []:
            visual = data[index]
            if "name" not in visual or "image" not in visual:
                continue
            label = data[visual["name"]]
            image = data[visual["image"]]
            if not label or not image or data[label["title"]] != "原案":
                continue
            yield name, data[image["url"]], data[image["width"]], data[image["height"]]
            break


def prepare_original(png: bytes) -> bytes:
    return subprocess.run(
        ["magick", "png:-", "-bordercolor", "none", "-border", "1", "-trim", "+repage",
         "-resize", "317x>", "-strip", "png32:-"],
        input=png, stdout=subprocess.PIPE, check=True,
    ).stdout


def sync_official(out_dir: Path, manifest_path: Path) -> int:
    with urlopen(ROSTER, timeout=12) as response:
        portraits = list(original_illustrations(response.read().decode("utf-8")))
    if not portraits:
        raise ValueError("No original illustrations found in the official index")
    catalog = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {"portraits": {}}
    entries = catalog["portraits"]
    slugs = [slugify_name(row[0]) for row in portraits]
    if not all(slugs) or len(set(slugs)) != len(slugs):
        raise ValueError("Invalid or repeated character name in the official index")
    added = failed = 0
    for slug, (name, url, width, height) in zip(slugs, portraits):
        path = out_dir / f"{slug}.png"
        if slug in entries and (out_dir / Path(entries[slug]["file"]).name).is_file():
            continue
        if path.exists():
            print(f"Unlisted local portrait preserved: {path.name}", file=sys.stderr)
            failed += 1
            continue
        if not shutil.which("magick"):
            raise OSError("ImageMagick is required to prepare new portraits")
        try:
            if not re.fullmatch(r"https://images[.]microcms-assets[.]io/assets/[^?#]+[.]png", url):
                raise ValueError("Unexpected illustration URL")
            with urlopen(url, timeout=20) as response:
                png = response.read(16 * 1024 * 1024)
            if (not png.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")
                    or not png.endswith(b"IEND\xae\x42\x60\x82")
                    or struct.unpack(">II", png[16:24]) != (width, height)):
                raise ValueError("Incomplete PNG or incorrect dimensions")
            png = prepare_original(png)
            width, height = struct.unpack(">II", png[16:24])
            tmp = path.with_suffix(".png.tmp")
            tmp.write_bytes(png)
            tmp.replace(path)
        except (OSError, ValueError, subprocess.CalledProcessError) as error:
            print(f"{name}: {error}", file=sys.stderr)
            failed += 1
            continue
        entries[slug] = {"name": name, "file": f"/chara/{slug}.png", "w": width, "h": height}
        added += 1
        print(f"Added {name}")
    if added:
        tmp = manifest_path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(catalog, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        tmp.replace(manifest_path)
    print(f"{len(portraits)} official originals, {added} added, {failed} failed")
    return 1 if failed else 0


def main() -> int:
    parser = argparse.ArgumentParser()
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--src")
    source.add_argument("--official", action="store_true", help="Add missing 原案 illustrations from umamusume.jp")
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

    out_dir = Path(args.out)
    manifest_path = Path(args.manifest)
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_path.parent.mkdir(parents=True, exist_ok=True)

    if args.official:
        try:
            return sync_official(out_dir, manifest_path)
        except (OSError, ValueError, IndexError, KeyError, TypeError, StopIteration) as error:
            print(f"Official portrait sync failed: {error}", file=sys.stderr)
            return 1

    from PIL import Image

    src_dir = Path(args.src)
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

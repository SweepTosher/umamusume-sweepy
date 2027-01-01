import json
import shutil
import sys
from pathlib import Path

from PIL import Image

public = Path(__file__).resolve().parents[1] / "public"
out = Path(sys.argv[1])


def pack_portrait(src, dest):
    with Image.open(src) as original:
        pixels = original.convert("RGBA")
        pixels.save(dest, lossless=True, exact=True, icc_profile=original.info.get("icc_profile", b""))
    with Image.open(dest) as encoded:
        if encoded.size != pixels.size or encoded.convert("RGBA").tobytes() != pixels.tobytes():
            raise ValueError(f"Lossless conversion failed for {src.name}")


out.mkdir(parents=True, exist_ok=True)
shutil.copytree(public, out, dirs_exist_ok=True, ignore=shutil.ignore_patterns("chara", "styles.css"))
(out / "chara").mkdir(exist_ok=True)
for src in (public / "chara").glob("*.png"):
    pack_portrait(src, out / "chara" / (src.stem + ".webp"))

manifest = out / "data" / "portrait_manifest.json"
data = json.loads(manifest.read_text(encoding="utf-8"))
for portrait in data["portraits"].values():
    image = Path(portrait["file"]).with_suffix(".webp")
    if not (out / image.as_posix().lstrip("/")).is_file():
        raise FileNotFoundError(image)
    portrait["file"] = image.as_posix()
manifest.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

page = (public / "index.html").read_text(encoding="utf-8")
page = page.replace("</head>", '    <script src="/android.js"></script>\n</head>')
(out / "index.html").write_text(page, encoding="utf-8")

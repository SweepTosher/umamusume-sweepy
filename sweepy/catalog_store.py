from __future__ import annotations

import contextlib
import hashlib
import hmac
import json
import os
import random
import re
import secrets
import shutil
import ssl
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Mapping

from sweepy import config as sweepy_config

CATALOG_SCHEMA_VERSION = 1

CATALOG_ALLOWLIST: frozenset[str] = frozenset(
    {
        "skill_catalog.json",
        "skill_evo.json",
        "daily_legends.json",
        "data/chara_names.json",
        "data/cm_courses.json",
        "data/lineage.json",
        "data/parent_races.json",
        "data/parent_skills.json",
        "data/parent_events.json",
    }
)

WEB_OVERLAY_ALLOWLIST: frozenset[str] = frozenset(
    {
        "data/lineage.json",
        "data/parent_races.json",
        "data/parent_skills.json",
        "data/parent_events.json",
    }
)

_SHA256_RE = re.compile(r"\A[0-9a-f]{64}\Z")
_REL_DIR_RE = re.compile(r"\A[0-9A-Za-z](?:[0-9A-Za-z._-]{0,94}[0-9A-Za-z_-])?\Z")
_CHECK_TTL_SECONDS = 6 * 3600
_CHECK_JITTER_SECONDS = 900
_ERROR_BACKOFF_BASE = 900
_ERROR_BACKOFF_MAX = 6 * 3600
_MAX_MANIFEST_BYTES = 256 * 1024
_MAX_BLOB_BYTES = 4 * 1024 * 1024
_HTTP_TIMEOUT_SECONDS = 15.0
_STALE_RELEASE_MIN_AGE = 3600.0

_SWEEPY_DATA_DIR = Path(__file__).resolve().parent / "data"
_DEFAULT_PUBLIC_DIR = Path(__file__).resolve().parent.parent / "public"


@dataclass(frozen=True)
class CatalogBaseline:
    schema_version: int
    res_ver: int
    catalog_rev: int
    catalog_version: str
    manifest_sha256: str


@dataclass(frozen=True)
class ActiveCatalogOverlay:
    res_ver: int
    catalog_rev: int
    catalog_version: str
    manifest_sha256: str
    release_dir: Path | None
    files: Mapping[str, Path]
    source: str


def _strict_int(raw: Any, default: int = 0) -> int:
    if raw is None or isinstance(raw, bool):
        return default
    if isinstance(raw, int):
        return raw
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return default
        try:
            return int(text, 10)
        except ValueError:
            return default
    return default


def _safe_float(raw: Any, default: float = 0.0) -> float:
    if raw is None or isinstance(raw, bool):
        return default
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return default
    if val != val or val in (float("inf"), float("-inf")):
        return default
    return val


def _load_bundled_baseline() -> CatalogBaseline:
    path = _SWEEPY_DATA_DIR / "catalog_baseline.json"
    try:
        obj = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(obj, dict) and _strict_int(obj.get("schema_version"), 0) == CATALOG_SCHEMA_VERSION:
            return CatalogBaseline(
                schema_version=CATALOG_SCHEMA_VERSION,
                res_ver=_strict_int(obj.get("res_ver"), 0),
                catalog_rev=_strict_int(obj.get("catalog_rev"), 0),
                catalog_version=str(obj.get("catalog_version") or "bundled"),
                manifest_sha256=str(obj.get("manifest_sha256") or ""),
            )
    except (OSError, ValueError, TypeError):
        return CatalogBaseline(
            schema_version=CATALOG_SCHEMA_VERSION,
            res_ver=0,
            catalog_rev=0,
            catalog_version="bundled",
            manifest_sha256="",
        )
    return CatalogBaseline(
        schema_version=CATALOG_SCHEMA_VERSION,
        res_ver=0,
        catalog_rev=0,
        catalog_version="bundled",
        manifest_sha256="",
    )


BUNDLED_BASELINE = _load_bundled_baseline()


def _normalize_rel_path(rel_path: str) -> str:
    clean = str(rel_path or "").strip().lstrip("/")
    if not clean or "\\" in clean or "\x00" in clean:
        return ""
    parts = clean.split("/")
    if any(p in ("", ".", "..") for p in parts):
        return ""
    return "/".join(parts)


def _has_symlink_component(base: Path, clean_rel: str) -> bool:
    cur = base
    for part in clean_rel.split("/"):
        cur = cur / part
        if cur.is_symlink():
            return True
    return False


def _version_tuple(res_ver: int, catalog_rev: int) -> tuple[int, int]:
    return (int(res_ver), int(catalog_rev))


def _atomic_write_raw(dest: Path, data: bytes) -> None:
    sweepy_config.ensure_private_dir(dest.parent)
    fd = -1
    tmp_path: Path | None = None
    try:
        fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".bin", dir=str(dest.parent))
        tmp_path = Path(tmp_name)
        if os.name == "posix":
            with contextlib.suppress(AttributeError, OSError):
                os.fchmod(fd, 0o600)
        fh = os.fdopen(fd, "wb")
        fd = -1
        with fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, dest)
        if os.name == "posix":
            with contextlib.suppress(OSError):
                os.chmod(dest, 0o600)
    except BaseException:
        if fd >= 0:
            with contextlib.suppress(OSError):
                os.close(fd)
        if tmp_path is not None:
            with contextlib.suppress(OSError):
                tmp_path.unlink(missing_ok=True)
        raise


def _gunzip_limited(raw: bytes, max_bytes: int, max_members: int = 32) -> bytes:
    if not raw:
        raise ValueError("Empty gzip catalog payload")
    out = bytearray()
    buf = raw
    members = 0
    while buf:
        members += 1
        if members > max_members:
            raise ValueError("Too many gzip members in catalog response")
        remaining = max_bytes - len(out)
        inflater = zlib.decompressobj(16 + zlib.MAX_WBITS)
        try:
            chunk = inflater.decompress(buf, remaining + 1)
        except zlib.error as exc:
            raise ValueError("Invalid gzip catalog payload") from exc
        if len(chunk) > remaining or inflater.unconsumed_tail:
            raise ValueError("Decompressed catalog response exceeded size cap")
        if not inflater.eof:
            raise ValueError("Truncated gzip catalog payload")
        out.extend(chunk)
        buf = inflater.unused_data
    return bytes(out)


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _http_get_catalog(
    url: str,
    *,
    max_bytes: int,
    etag: str = "",
    timeout: float = _HTTP_TIMEOUT_SECONDS,
) -> tuple[int, bytes, dict[str, str]]:
    parsed = urllib.parse.urlsplit(url)
    host = (parsed.hostname or "").strip().lower()
    if parsed.scheme == "https":
        if not host or parsed.username is not None or parsed.password is not None:
            raise ValueError("Invalid catalog URL")
    elif parsed.scheme == "http":
        if host not in ("127.0.0.1", "localhost", "::1"):
            raise ValueError("Cleartext HTTP disallowed for remote catalog")
    else:
        raise ValueError("Unsupported catalog URL scheme")

    handlers: list[Any] = [urllib.request.ProxyHandler({}), _NoRedirectHandler()]
    if parsed.scheme == "https":
        handlers.append(urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    opener = urllib.request.build_opener(*handlers)

    req_headers = {
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
        "User-Agent": "sweepy-catalog/1.0",
    }
    if etag:
        req_headers["If-None-Match"] = etag

    req = urllib.request.Request(url, method="GET", headers=req_headers)
    try:
        with opener.open(req, timeout=timeout) as resp:
            status = int(resp.status)
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            raw = resp.read(max_bytes + 1)
            if len(raw) > max_bytes:
                raise ValueError("Catalog response exceeded size cap")
            encoding = resp_headers.get("content-encoding", "").strip().lower()
            if encoding in ("gzip", "x-gzip"):
                raw = _gunzip_limited(raw, max_bytes)
            return status, raw, resp_headers
    except urllib.error.HTTPError as exc:
        try:
            if exc.code == 304:
                resp_headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
                return 304, b"", resp_headers
            raise
        finally:
            with contextlib.suppress(Exception):
                exc.close()


def _bundled_path(rel_path: str, public_dir: Path | None = None) -> Path:
    clean = _normalize_rel_path(rel_path)
    pub = (public_dir or _DEFAULT_PUBLIC_DIR).resolve()
    if clean.startswith("data/"):
        return pub / clean
    return _SWEEPY_DATA_DIR / clean


class CatalogStore:
    def __init__(
        self,
        runtime_dir: Path,
        *,
        public_dir: Path | None = None,
        api_url_provider: Callable[[], str] | None = None,
        is_busy_fn: Callable[[], bool] | None = None,
        on_activated: Callable[[ActiveCatalogOverlay], None] | None = None,
        auto_check: bool = False,
    ) -> None:
        self.runtime_dir = Path(runtime_dir).resolve()
        self.public_dir = (public_dir or _DEFAULT_PUBLIC_DIR).resolve()
        self.catalog_dir = self.runtime_dir / "catalog"
        self.releases_dir = self.catalog_dir / "releases"
        self.active_path = self.catalog_dir / "active.json"
        self.check_state_path = self.catalog_dir / "check_state.json"
        self._api_url_provider = api_url_provider
        self._is_busy_fn = is_busy_fn
        self._on_activated = on_activated
        self._auto_check = bool(auto_check)
        self._lock = threading.RLock()
        self._check_in_progress = False
        self._closed = False
        self._boot_timer: threading.Timer | None = None
        self._pending: tuple[ActiveCatalogOverlay, dict[str, Any], str, str] | None = None
        self._pending_staged_at: float = 0.0
        self._active: ActiveCatalogOverlay = self._bundled_overlay()
        self._active = self._load_boot_overlay()
        self._cleanup_stale_releases()
        if self._auto_check:
            self._schedule_boot_check()

    def _bundled_overlay(self) -> ActiveCatalogOverlay:
        return ActiveCatalogOverlay(
            res_ver=BUNDLED_BASELINE.res_ver,
            catalog_rev=BUNDLED_BASELINE.catalog_rev,
            catalog_version=BUNDLED_BASELINE.catalog_version,
            manifest_sha256=BUNDLED_BASELINE.manifest_sha256,
            release_dir=None,
            files={},
            source="bundled",
        )

    def _load_boot_overlay(self) -> ActiveCatalogOverlay:
        fallback = self._bundled_overlay()
        if self.active_path.is_symlink() or not self.active_path.is_file():
            return fallback
        try:
            obj = json.loads(self.active_path.read_text(encoding="utf-8"))
            if not isinstance(obj, dict) or _strict_int(obj.get("schema_version"), 0) != CATALOG_SCHEMA_VERSION:
                return fallback
            res_ver = _strict_int(obj.get("res_ver"), 0)
            catalog_rev = _strict_int(obj.get("catalog_rev"), 0)
            catalog_version = str(obj.get("catalog_version") or "").strip()
            manifest_sha = str(obj.get("manifest_sha256") or "").strip()
            rel_name = str(obj.get("release_dir") or "").strip()
            files_obj = obj.get("files")
            if (
                not catalog_version
                or not _REL_DIR_RE.fullmatch(rel_name)
                or rel_name in (".", "..")
                or not isinstance(files_obj, dict)
            ):
                return fallback
            if _version_tuple(res_ver, catalog_rev) <= _version_tuple(
                BUNDLED_BASELINE.res_ver, BUNDLED_BASELINE.catalog_rev
            ):
                return fallback
            raw_rel_dir = self.releases_dir / rel_name
            if raw_rel_dir.is_symlink():
                return fallback
            rel_dir = raw_rel_dir.resolve()
            if rel_dir.parent != self.releases_dir.resolve() or not rel_dir.is_dir():
                return fallback
            resolved_files: dict[str, Path] = {}
            for raw_rel, meta in files_obj.items():
                clean = _normalize_rel_path(raw_rel)
                if clean not in CATALOG_ALLOWLIST or not isinstance(meta, dict):
                    return fallback
                expected_size = _strict_int(meta.get("size"), -1)
                expected_sha = str(meta.get("sha256") or "")
                if expected_size <= 0 or expected_size > _MAX_BLOB_BYTES or not _SHA256_RE.fullmatch(expected_sha):
                    return fallback
                if _has_symlink_component(rel_dir, clean):
                    return fallback
                target = (rel_dir / clean).resolve()
                try:
                    target.relative_to(rel_dir)
                except ValueError:
                    return fallback
                if not target.is_file():
                    return fallback
                raw_bytes = target.read_bytes()
                if len(raw_bytes) != expected_size:
                    return fallback
                if not hmac.compare_digest(hashlib.sha256(raw_bytes).hexdigest(), expected_sha):
                    return fallback
                resolved_files[clean] = target
            if not resolved_files:
                return fallback
            self._validate_candidate_files(resolved_files)
            return ActiveCatalogOverlay(
                res_ver=res_ver,
                catalog_rev=catalog_rev,
                catalog_version=catalog_version,
                manifest_sha256=manifest_sha,
                release_dir=rel_dir,
                files=resolved_files,
                source="ota",
            )
        except (OSError, ValueError, TypeError, KeyError, IndexError, AttributeError):
            return fallback

    def _cleanup_stale_releases(self) -> None:
        if not self.releases_dir.is_dir():
            return
        keep_name = self._active.release_dir.name if self._active.release_dir is not None else ""
        now = time.time()
        try:
            for child in self.releases_dir.iterdir():
                if child.name == keep_name:
                    continue
                try:
                    if not child.is_symlink() and now - child.stat().st_mtime < _STALE_RELEASE_MIN_AGE:
                        continue
                except OSError:
                    continue
                if child.is_symlink() or child.is_file():
                    with contextlib.suppress(OSError):
                        child.unlink(missing_ok=True)
                    if child.is_symlink():
                        with contextlib.suppress(OSError):
                            child.rmdir()
                elif child.is_dir():
                    shutil.rmtree(child, ignore_errors=True)
        except OSError:
            return

    def _schedule_boot_check(self) -> None:
        if os.environ.get("SWEEPY_NO_UPDATE_CHECK", "").strip().lower() in ("1", "true", "yes"):
            return
        with self._lock:
            if self._closed:
                return
            timer = threading.Timer(2.0, self.trigger_background_check)
            timer.daemon = True
            self._boot_timer = timer
            timer.start()

    @property
    def active(self) -> ActiveCatalogOverlay:
        with self._lock:
            return self._active

    @property
    def catalog_version(self) -> str:
        return self.active.catalog_version

    def resolve_path(self, rel_path: str, *, public_dir: Path | None = None, web_only: bool = False) -> Path:
        clean = _normalize_rel_path(rel_path)
        allow = WEB_OVERLAY_ALLOWLIST if web_only else CATALOG_ALLOWLIST
        if clean in allow:
            overlay = self.active
            candidate = overlay.files.get(clean)
            if candidate is not None and not candidate.is_symlink() and candidate.is_file():
                return candidate
        return _bundled_path(clean, public_dir=public_dir or self.public_dir)

    def _load_check_state(self) -> dict[str, Any]:
        if self.check_state_path.is_symlink() or not self.check_state_path.is_file():
            return {}
        try:
            obj = json.loads(self.check_state_path.read_text(encoding="utf-8"))
            return obj if isinstance(obj, dict) else {}
        except (OSError, ValueError, TypeError):
            return {}

    def _save_check_state(self, state: dict[str, Any]) -> None:
        with self._lock:
            if self._closed:
                return
        try:
            sweepy_config.atomic_write_json(self.check_state_path, state)
        except OSError:
            return

    def _resolve_api_url(self) -> str:
        api_url = ""
        if self._api_url_provider is not None:
            api_url = str(self._api_url_provider() or "").strip()
        if not api_url:
            api_url = sweepy_config.default_api_url()
        return sweepy_config.validate_brain_url(api_url)

    def promote_pending_if_idle(self) -> bool:
        callback: Callable[[ActiveCatalogOverlay], None] | None = None
        activated: ActiveCatalogOverlay | None = None
        stale_dir: Path | None = None
        state_to_save: dict[str, Any] | None = None
        with self._lock:
            if self._closed or self._pending is None:
                return False
            if self._is_busy_fn is not None:
                try:
                    if self._is_busy_fn():
                        return False
                except Exception:
                    return False
            next_overlay, active_record, pending_etag, pending_api_url = self._pending
            if _version_tuple(next_overlay.res_ver, next_overlay.catalog_rev) <= _version_tuple(
                self._active.res_ver, self._active.catalog_rev
            ):
                if next_overlay.release_dir is not None and next_overlay.release_dir != self._active.release_dir:
                    stale_dir = next_overlay.release_dir
                self._pending = None
                self._pending_staged_at = 0.0
            else:
                try:
                    sweepy_config.atomic_write_json(self.active_path, active_record)
                except OSError:
                    return False
                self._active = next_overlay
                self._pending = None
                self._pending_staged_at = 0.0
                activated = next_overlay
                callback = self._on_activated
                now = time.time()
                state_to_save = {
                    "last_check_at": now,
                    "next_check_at": now + _CHECK_TTL_SECONDS + random.randint(0, _CHECK_JITTER_SECONDS),
                    "etag": pending_etag,
                    "applied_catalog_version": next_overlay.catalog_version,
                    "api_url": pending_api_url,
                    "error_count": 0,
                }
        if stale_dir is not None:
            shutil.rmtree(stale_dir, ignore_errors=True)
            return False
        if state_to_save is not None:
            self._save_check_state(state_to_save)
        if callback is not None and activated is not None:
            try:
                callback(activated)
            except Exception:
                return True
        return activated is not None

    def trigger_background_check(self, *, force: bool = False) -> None:
        if os.environ.get("SWEEPY_NO_UPDATE_CHECK", "").strip().lower() in ("1", "true", "yes"):
            return
        self.promote_pending_if_idle()
        with self._lock:
            if self._closed or self._check_in_progress:
                return
            if not force and not self._auto_check:
                return
            if not force:
                cur_api_url = ""
                try:
                    cur_api_url = self._resolve_api_url()
                except Exception:
                    cur_api_url = ""
                if (
                    self._pending is not None
                    and self._pending[3] == cur_api_url
                    and (time.monotonic() - self._pending_staged_at) < _CHECK_TTL_SECONDS
                ):
                    return
                st = self._load_check_state()
                next_at = _safe_float(st.get("next_check_at"), 0.0)
                err_count = max(0, _strict_int(st.get("error_count"), 0))
                saved_applied = str(st.get("applied_catalog_version") or "").strip()
                saved_api_url = str(st.get("api_url") or "").strip()
                now = time.time()
                api_matches = not saved_api_url or not cur_api_url or saved_api_url == cur_api_url
                applied_matches = not saved_applied or saved_applied == self._active.catalog_version
                if next_at > now and next_at - now <= _CHECK_TTL_SECONDS + _CHECK_JITTER_SECONDS + 60:
                    if err_count > 0:
                        if api_matches:
                            return
                    elif api_matches and applied_matches:
                        return
            self._check_in_progress = True
        t = threading.Thread(
            target=self._run_check_worker,
            kwargs={"force": force},
            name="sweepy-catalog-sync",
            daemon=True,
        )
        t.start()

    def _run_check_worker(self, *, force: bool = False) -> None:
        try:
            self.check_and_stage(force=force)
        except Exception:
            return
        finally:
            with self._lock:
                self._check_in_progress = False

    def _validate_candidate_files(self, staged_files: Mapping[str, Path]) -> None:
        parsed_cache: dict[str, Any] = {}
        for rel, fpath in staged_files.items():
            parsed = json.loads(fpath.read_text(encoding="utf-8"))
            if rel in ("daily_legends.json", "data/parent_skills.json"):
                if not isinstance(parsed, list) or not parsed:
                    raise ValueError(f"Invalid list payload for {rel}")
                if rel == "daily_legends.json" and not any(
                    isinstance(row, dict) and row.get("id") is not None for row in parsed
                ):
                    raise ValueError("Candidate daily_legends has no valid rows")
            else:
                if not isinstance(parsed, dict) or not parsed:
                    raise ValueError(f"Invalid dict payload for {rel}")
            parsed_cache[rel] = parsed
        if "skill_catalog.json" in staged_files or "skill_evo.json" in staged_files:
            from sweepy.skill_shop import SkillShop

            cat_obj = parsed_cache.get("skill_catalog.json")
            if cat_obj is None:
                cat_obj = json.loads(_bundled_path("skill_catalog.json", public_dir=self.public_dir).read_text(encoding="utf-8"))
            evo_obj = parsed_cache.get("skill_evo.json")
            if evo_obj is None:
                evo_path = _bundled_path("skill_evo.json", public_dir=self.public_dir)
                if evo_path.is_file():
                    evo_obj = json.loads(evo_path.read_text(encoding="utf-8"))
            shop = SkillShop(cat_obj, evo_obj)
            if not shop.skills:
                raise ValueError("Candidate SkillShop has zero skills")
            if "skill_evo.json" in staged_files:
                evo_dict = parsed_cache["skill_evo.json"]
                if not isinstance(evo_dict.get("desc"), dict) or not evo_dict.get("desc"):
                    raise ValueError("Candidate skill_evo missing desc table")
                if not isinstance(evo_dict.get("cond_to_desc"), dict) or not evo_dict.get("cond_to_desc"):
                    raise ValueError("Candidate skill_evo missing cond_to_desc table")
        if "data/parent_races.json" in parsed_cache:
            pr = parsed_cache["data/parent_races.json"]
            if not isinstance(pr.get("turns"), list) or not pr.get("turns"):
                raise ValueError("Candidate parent_races missing turns")
            if not isinstance(pr.get("chara_routes"), dict) or not pr.get("chara_routes"):
                raise ValueError("Candidate parent_races missing chara_routes")
            if not isinstance(pr.get("filter_rows"), list) or not pr.get("filter_rows"):
                raise ValueError("Candidate parent_races missing filter_rows")
        if "data/lineage.json" in parsed_cache:
            lin = parsed_cache["data/lineage.json"]
            if not isinstance(lin.get("points"), dict) or not lin.get("points"):
                raise ValueError("Candidate lineage missing points")
            if not isinstance(lin.get("groups"), dict) or not lin.get("groups"):
                raise ValueError("Candidate lineage missing groups")
        if "data/parent_events.json" in parsed_cache:
            ev = parsed_cache["data/parent_events.json"]
            if not isinstance(ev.get("events"), dict) or not ev.get("events"):
                raise ValueError("Candidate parent_events missing events")
        if "data/cm_courses.json" in parsed_cache:
            cm = parsed_cache["data/cm_courses.json"]
            if not isinstance(cm.get("courses"), list) or not cm.get("courses"):
                raise ValueError("Candidate cm_courses missing courses")

    def check_and_stage(self, *, force: bool = False) -> bool:
        now = time.time()
        current = self.active
        check_state = self._load_check_state()
        saved_etag = str(check_state.get("etag") or "").strip()
        saved_applied = str(check_state.get("applied_catalog_version") or "").strip()
        saved_api_url = str(check_state.get("api_url") or "").strip()
        err_count = max(0, _strict_int(check_state.get("error_count"), 0))
        resolved_api_url = saved_api_url

        try:
            with self._lock:
                if self._closed:
                    return False
            api_url = self._resolve_api_url()
            resolved_api_url = api_url
            manifest_url = f"{api_url}/v1/catalog/manifest"
            prev_etag = (
                ""
                if (
                    force
                    or not saved_etag
                    or saved_applied != current.catalog_version
                    or saved_api_url != api_url
                )
                else saved_etag
            )
            status, raw, headers = _http_get_catalog(manifest_url, max_bytes=_MAX_MANIFEST_BYTES, etag=prev_etag)
            if status == 304:
                if not prev_etag:
                    raise RuntimeError("Unexpected HTTP 304 without ETag")
                self._save_check_state(
                    {
                        "last_check_at": now,
                        "next_check_at": now + _CHECK_TTL_SECONDS + random.randint(0, _CHECK_JITTER_SECONDS),
                        "etag": headers.get("etag") or prev_etag,
                        "applied_catalog_version": current.catalog_version,
                        "api_url": api_url,
                        "error_count": 0,
                    }
                )
                return False
            if status != 200:
                raise RuntimeError(f"Manifest HTTP {status}")

            manifest = json.loads(raw.decode("utf-8"))
            if not isinstance(manifest, dict) or _strict_int(manifest.get("schema_version"), 0) != CATALOG_SCHEMA_VERSION:
                raise ValueError("Unsupported catalog manifest schema")

            remote_rv = _strict_int(manifest.get("res_ver"), 0)
            remote_rev = _strict_int(manifest.get("catalog_rev"), 0)
            remote_ver = str(manifest.get("catalog_version") or "").strip()
            remote_fp = str(manifest.get("manifest_sha256") or "").strip()
            remote_files = manifest.get("files")
            if remote_rv <= 0 or remote_rev <= 0 or not remote_ver or not isinstance(remote_files, dict) or not remote_files:
                raise ValueError("Incomplete catalog manifest")

            current = self.active
            resp_etag = headers.get("etag") or f'"{remote_ver}"'
            if _version_tuple(remote_rv, remote_rev) <= _version_tuple(current.res_ver, current.catalog_rev):
                self._save_check_state(
                    {
                        "last_check_at": now,
                        "next_check_at": now + _CHECK_TTL_SECONDS + random.randint(0, _CHECK_JITTER_SECONDS),
                        "etag": resp_etag,
                        "applied_catalog_version": current.catalog_version,
                        "api_url": api_url,
                        "error_count": 0,
                    }
                )
                return False

            with self._lock:
                existing_pending = self._pending
                if (
                    existing_pending is not None
                    and existing_pending[3] == api_url
                    and _version_tuple(remote_rv, remote_rev)
                    <= _version_tuple(existing_pending[0].res_ver, existing_pending[0].catalog_rev)
                ):
                    self._pending = (existing_pending[0], existing_pending[1], resp_etag, api_url)
                    self._pending_staged_at = time.monotonic()
                    skip_download = True
                else:
                    skip_download = False
            if skip_download:
                self.promote_pending_if_idle()
                return False

            if ".." in remote_ver or "/" in remote_ver or "\\" in remote_ver:
                raise ValueError("Invalid remote catalog_version")
            safe_base = re.sub(r"[^0-9A-Za-z._-]", "_", remote_ver).strip("._-")
            if not safe_base:
                raise ValueError("Invalid remote catalog_version")
            rel_name = f"{safe_base[:80]}_{secrets.token_hex(4)}"
            if not _REL_DIR_RE.fullmatch(rel_name):
                raise ValueError("Invalid release directory name")

            sweepy_config.ensure_private_dir(self.releases_dir)
            releases_root = self.releases_dir.resolve()
            stage_dir = Path(tempfile.mkdtemp(prefix=".stage_", dir=str(releases_root))).resolve()
            staged_files: dict[str, Path] = {}
            verified_meta: dict[str, dict[str, Any]] = {}
            try:
                for raw_rel, meta in remote_files.items():
                    clean = _normalize_rel_path(raw_rel)
                    if clean not in CATALOG_ALLOWLIST:
                        continue
                    if not isinstance(meta, dict):
                        raise ValueError(f"Bad file entry for {clean}")
                    sha = str(meta.get("sha256") or "").strip().lower()
                    size = _strict_int(meta.get("size"), 0)
                    if not _SHA256_RE.fullmatch(sha) or size <= 0 or size > _MAX_BLOB_BYTES:
                        raise ValueError(f"Invalid hash or size for {clean}")

                    blob_bytes: bytes | None = None
                    existing_local = current.files.get(clean)
                    if existing_local is not None and not existing_local.is_symlink() and existing_local.is_file():
                        try:
                            cand_raw = existing_local.read_bytes()
                            if len(cand_raw) == size and hmac.compare_digest(hashlib.sha256(cand_raw).hexdigest(), sha):
                                blob_bytes = cand_raw
                        except OSError:
                            blob_bytes = None

                    if blob_bytes is None:
                        b_status, b_raw, _ = _http_get_catalog(f"{api_url}/v1/catalog/blobs/{sha}", max_bytes=_MAX_BLOB_BYTES)
                        if b_status != 200 or len(b_raw) != size:
                            raise RuntimeError(f"Blob fetch mismatch for {clean}")
                        actual_sha = hashlib.sha256(b_raw).hexdigest()
                        if not hmac.compare_digest(actual_sha, sha):
                            raise ValueError(f"SHA-256 mismatch for {clean}")
                        blob_bytes = b_raw

                    dest_file = (stage_dir / clean).resolve()
                    dest_file.relative_to(stage_dir)
                    _atomic_write_raw(dest_file, blob_bytes)
                    staged_files[clean] = dest_file
                    verified_meta[clean] = {"sha256": sha, "size": size}

                if not staged_files:
                    raise ValueError("No allowlisted files in manifest")

                self._validate_candidate_files(staged_files)

                final_dir = (releases_root / rel_name).resolve()
                if final_dir.parent != releases_root or final_dir.exists() or final_dir.is_symlink():
                    raise ValueError("Release destination collision")
                os.rename(stage_dir, final_dir)
                final_files = {clean: (final_dir / clean).resolve() for clean in staged_files}
            except BaseException:
                shutil.rmtree(stage_dir, ignore_errors=True)
                raise

            next_overlay = ActiveCatalogOverlay(
                res_ver=remote_rv,
                catalog_rev=remote_rev,
                catalog_version=remote_ver,
                manifest_sha256=remote_fp,
                release_dir=final_dir,
                files=final_files,
                source="ota",
            )
            active_record = {
                "schema_version": CATALOG_SCHEMA_VERSION,
                "res_ver": remote_rv,
                "catalog_rev": remote_rev,
                "catalog_version": remote_ver,
                "manifest_sha256": remote_fp,
                "release_dir": final_dir.name,
                "files": verified_meta,
            }
            old_pending_dir: Path | None = None
            discard_new = False
            with self._lock:
                if self._closed:
                    discard_new = True
                else:
                    if (
                        self._pending is not None
                        and self._pending[0].release_dir is not None
                        and self._pending[0].release_dir != final_dir
                        and self._pending[0].release_dir != self._active.release_dir
                    ):
                        old_pending_dir = self._pending[0].release_dir
                    self._pending = (next_overlay, active_record, resp_etag, api_url)
                    self._pending_staged_at = time.monotonic()
            if discard_new:
                shutil.rmtree(final_dir, ignore_errors=True)
                return False
            if old_pending_dir is not None:
                shutil.rmtree(old_pending_dir, ignore_errors=True)
            self.promote_pending_if_idle()
            return True
        except Exception:
            same_url = resolved_api_url == saved_api_url
            base_err = err_count if same_url else 0
            next_err = min(base_err + 1, 6)
            backoff = min(_ERROR_BACKOFF_MAX, _ERROR_BACKOFF_BASE * (2 ** (next_err - 1)))
            self._save_check_state(
                {
                    "last_check_at": now,
                    "next_check_at": now + backoff,
                    "etag": saved_etag if same_url else "",
                    "applied_catalog_version": saved_applied if same_url else "",
                    "api_url": resolved_api_url,
                    "error_count": next_err,
                }
            )
            return False

    def close(self) -> None:
        timer: threading.Timer | None = None
        pending_dir: Path | None = None
        with self._lock:
            self._closed = True
            timer = self._boot_timer
            self._boot_timer = None
            if (
                self._pending is not None
                and self._pending[0].release_dir is not None
                and self._pending[0].release_dir != self._active.release_dir
            ):
                pending_dir = self._pending[0].release_dir
            self._pending = None
            self._pending_staged_at = 0.0
        if timer is not None:
            timer.cancel()
        if pending_dir is not None:
            shutil.rmtree(pending_dir, ignore_errors=True)
        with _ACTIVE_STORE_LOCK:
            global _ACTIVE_STORE
            if _ACTIVE_STORE is self:
                _ACTIVE_STORE = None


_ACTIVE_STORE_LOCK = threading.RLock()
_ACTIVE_STORE: CatalogStore | None = None


def set_active_catalog_store(store: CatalogStore | None) -> None:
    global _ACTIVE_STORE
    with _ACTIVE_STORE_LOCK:
        _ACTIVE_STORE = store


def get_active_catalog_store() -> CatalogStore | None:
    with _ACTIVE_STORE_LOCK:
        return _ACTIVE_STORE


def resolve_catalog_file(rel_path: str, *, public_dir: Path | None = None, web_only: bool = False) -> Path:
    store = get_active_catalog_store()
    if store is not None:
        return store.resolve_path(rel_path, public_dir=public_dir, web_only=web_only)
    return _bundled_path(rel_path, public_dir=public_dir)


def active_catalog_version() -> str:
    store = get_active_catalog_store()
    if store is not None:
        return store.catalog_version
    return BUNDLED_BASELINE.catalog_version

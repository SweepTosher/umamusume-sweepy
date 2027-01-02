from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import errno
import hashlib
import hmac
import json
import math
import mimetypes
import secrets
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request as UrlRequest, urlopen as url_open

import sweepy.config as sweepy_config
from sweepy.brain_client import BrainAPIError, BrainClient
from sweepy.catalog import Catalog
from sweepy.catalog_store import CatalogStore, set_active_catalog_store
from sweepy.config import (
    DEFAULT_MODEL_MODE,
    DEFAULT_SCENARIO_ID,
    ModeSealedError,
    RuntimeConfig,
    any_ace_factory_unlocked,
    any_parent_farmer_unlocked,
    apply_turn_delay,
    build_parent_brain_options,
    build_terminal_skill_options,
    is_model_unlocked,
    is_scenario_supported,
    model_label,
    normalize_dailies_config,
    normalize_loop_config,
    normalize_model_mode,
    normalize_parent_config,
    normalize_scenario_id,
    normalize_score_config,
    scenario_capabilities,
    scenario_label,
    supported_scenario_ids,
)
from sweepy.dailies import DailyChoreRunner, get_daily_legends, normalize_tasks, read_current_account
from sweepy.macro_runner import MacroCareerRunner
from sweepy.qr_svg import render_qr_svg
from sweepy.stripper import (
    resolve_cm_options_for_account,
    strip_cm_mate,
    trained_chara_index,
    unwrap_data,
)
from sweepy.umadump_export import (
    build_collection_export,
    build_veterans_export,
    export_filename,
)
from sweepy.updater import PcUpdater, STATE_RESTARTING, _redact_for_log
from sweepy.version import APP_VERSION
from uma_headless import SteamTicketError
from uma_headless.device import compute_steam_id_hash, read_device_state


_ALLOWED_LOCAL_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})

_HEALTH_TIMEOUT_SECONDS = 3.0
_UQL_TIMEOUT_SECONDS = 30.0
_UQL_CACHE_TTL_SECONDS = 3600.0
_UQL_CACHE_MAX_ENTRIES = 64
_UQL_KEY_COOLDOWN_SECONDS = 10.0
_UQL_MAX_PROMPT_CHARS = 512
_UQL_MAX_PREVIOUS_CHARS = 4096
_UQL_MAX_FEEDBACK_CHARS = 400
_UQL_MAX_RESPONSE_BYTES = 256 * 1024
_UQL_USER_AGENT = "Sweepy/2.0"
_TRANSFER_BATCH_SIZE = 20
_ROSTER_PROTECTION_KEYS = (
    "user_info",
    "team_data_array",
    "trained_chara_favorite_array",
    "room_match_entry_chara_id_array",
    "stadium_race_chara_id_array",
    "single_mode_chara_light",
    "single_mode_chara",
    "idle_single_mode_load_info",
    "champions_info",
    "heroes_load_info",
    "daily_race_playing_info",
    "legend_race_playing_info",
    "daily_legend_race_playing_info",
    "challenge_match_load_info",
    "team_building_load_info",
)


def _positive_int(value: Any) -> int:
    if isinstance(value, bool) or value is None:
        return 0
    try:
        num = int(value)
    except (TypeError, ValueError):
        return 0
    return num if num > 0 else 0


def _protected_veteran_reasons(raw: dict[str, Any]) -> dict[int, str]:
    protected: dict[int, str] = {}

    def mark(value: Any, reason: str) -> None:
        tid = _positive_int(value)
        if tid > 0 and tid not in protected:
            protected[tid] = reason

    user_info = raw.get("user_info")
    if isinstance(user_info, dict):
        mark(user_info.get("partner_chara_id"), "Star Uma")

    for entry in raw.get("team_data_array") or []:
        if isinstance(entry, dict):
            mark(entry.get("trained_chara_id"), "Team")

    for tid in raw.get("stadium_race_chara_id_array") or []:
        mark(tid, "Team Trials")

    for entry in raw.get("trained_chara_favorite_array") or []:
        if isinstance(entry, dict):
            mark(entry.get("trained_chara_id"), "Favorite")

    for tid in raw.get("room_match_entry_chara_id_array") or []:
        mark(tid, "Room match")

    for career_key in ("single_mode_chara_light", "single_mode_chara"):
        career = raw.get(career_key)
        if isinstance(career, dict):
            mark(career.get("succession_trained_chara_id_1"), "Active career")
            mark(career.get("succession_trained_chara_id_2"), "Active career")

    idle_info = raw.get("idle_single_mode_load_info")
    if isinstance(idle_info, dict):
        idle_light = idle_info.get("single_mode_chara_light")
        if isinstance(idle_light, dict):
            mark(idle_light.get("succession_trained_chara_id_1"), "Active career")
            mark(idle_light.get("succession_trained_chara_id_2"), "Active career")

    champions = raw.get("champions_info")
    if isinstance(champions, dict):
        for tid in champions.get("entry_trained_chara_id_array") or []:
            mark(tid, "Champions")

    heroes = raw.get("heroes_load_info")
    if isinstance(heroes, dict):
        for field in ("team_trained_chara_id_array", "entry_trained_chara_id_array"):
            for tid in heroes.get(field) or []:
                mark(tid, "Heroes")

    for playing_key, reason in (
        ("daily_race_playing_info", "Daily Race"),
        ("legend_race_playing_info", "Legend Race"),
        ("daily_legend_race_playing_info", "Legend Race"),
    ):
        info = raw.get(playing_key)
        if isinstance(info, dict):
            state_val = info.get("state")
            if state_val is None or _positive_int(state_val) > 0:
                mark(info.get("trained_chara_id"), reason)

    challenge = raw.get("challenge_match_load_info")
    if isinstance(challenge, dict):
        resume_state = challenge.get("resume_state")
        if resume_state is None or _positive_int(resume_state) > 0:
            mark(challenge.get("resume_trained_chara_id"), "Carnival")

    team_building = raw.get("team_building_load_info")
    if isinstance(team_building, dict):
        tb_state = team_building.get("state")
        if tb_state is None or _positive_int(tb_state) > 0:
            mark(team_building.get("captain_id"), "Scout Race")

    return protected


def _valid_trained_chara_list(updated: Any) -> list[dict[str, Any]] | None:
    if not isinstance(updated, list):
        return None
    seen: set[int] = set()
    for row in updated:
        if not isinstance(row, dict):
            return None
        tid = row.get("trained_chara_id")
        if type(tid) is not int or tid <= 0 or tid in seen:
            return None
        seen.add(tid)
    return updated


class CareerBusyError(ValueError):
    pass


class UpdateBusyError(ValueError):
    pass


_RESTART_BIND_ATTEMPTS = 20
_RESTART_BIND_DELAY_SECONDS = 0.15
_RESTART_FLUSH_GRACE_SECONDS = 0.15


def _uql_cache_key(payload: dict[str, str]) -> tuple[str, str, str]:
    return (
        " ".join(payload.get("prompt", "").casefold().split()),
        payload.get("previous_uql", "").strip(),
        " ".join(payload.get("feedback", "").casefold().split()),
    )


def _uql_trim_response(parsed: dict[str, Any], *, cached: bool | None = None) -> dict[str, Any]:
    return {
        "ok": bool(parsed.get("ok", True)),
        "mode": "uql",
        "valid": parsed.get("valid"),
        "refusal": bool(parsed.get("refusal", False)),
        "uql": parsed.get("uql"),
        "answer": str(parsed.get("answer") or ""),
        "target": parsed.get("target"),
        "sort_by": parsed.get("sort_by"),
        "cached": bool(parsed.get("cached", False)) if cached is None else cached,
    }


def _build_uql_payload(body: dict[str, Any]) -> dict[str, str]:
    prompt = str(body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("Enter a prompt to translate")
    if len(prompt) > _UQL_MAX_PROMPT_CHARS:
        raise ValueError(f"Prompt exceeds {_UQL_MAX_PROMPT_CHARS} characters")
    payload: dict[str, str] = {"prompt": prompt, "mode": "uql"}
    previous_uql = str(body.get("previous_uql") or "").strip()
    if previous_uql:
        if len(previous_uql) > _UQL_MAX_PREVIOUS_CHARS:
            raise ValueError(f"Previous UQL exceeds {_UQL_MAX_PREVIOUS_CHARS} characters")
        payload["previous_uql"] = previous_uql
    feedback = str(body.get("feedback") or "").strip()
    if feedback:
        if len(feedback) > _UQL_MAX_FEEDBACK_CHARS:
            raise ValueError(f"Tweak exceeds {_UQL_MAX_FEEDBACK_CHARS} characters")
        payload["feedback"] = feedback
    return payload


def _uql_upstream_error(status: int, raw_body: bytes, retry_header: str = "") -> tuple[int, dict[str, Any], int]:
    detail = ""
    err_code = ""
    retry_after = 0
    try:
        parsed = json.loads(raw_body.decode("utf-8", errors="replace"))
        if isinstance(parsed, dict):
            detail = str(parsed.get("detail") or parsed.get("error") or "").strip()
            err_code = str(parsed.get("error") or "").strip()
            ra = parsed.get("retry_after")
            if isinstance(ra, (int, float)) and ra > 0:
                retry_after = int(math.ceil(float(ra)))
    except Exception:
        detail = ""
    if not retry_after and retry_header.strip().isdigit():
        retry_after = int(retry_header.strip())
    if status == 401:
        return 401, {
            "ok": False,
            "error": err_code or "invalid_api_key",
            "detail": detail or "Invalid or revoked API key.",
        }, 0
    if status == 429:
        out_429: dict[str, Any] = {
            "ok": False,
            "error": err_code or "rate_limited",
            "detail": detail or (f"Wait {retry_after}s before your next prompt." if retry_after else "Slow down and wait a moment."),
        }
        if retry_after > 0:
            out_429["retry_after"] = retry_after
        return 429, out_429, retry_after
    if status == 400:
        return 400, {
            "ok": False,
            "error": "bad_request",
            "detail": detail or "Could not understand that query.",
        }, 0
    if status == 503:
        return 503, {
            "ok": False,
            "error": "uql_busy",
            "detail": detail or "UQL translator is busy right now. Try again shortly or type raw UQL locally.",
        }, 0
    if status == 504:
        return 504, {
            "ok": False,
            "error": "uql_timeout",
            "detail": detail or "UQL translation timed out. Try a shorter prompt or raw UQL.",
        }, 0
    return 502, {
        "ok": False,
        "error": "uql_upstream",
        "detail": detail or f"UQL translator error (HTTP {status}). Raw UQL still works locally.",
    }, 0


_ALLOWED_FETCH_SITES = frozenset({"same-origin", "none"})

_SECURITY_HEADERS: dict[str, str] = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
    "Content-Security-Policy": (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; "
        "connect-src 'self'; "
        "font-src 'self'; "
        "object-src 'none'; "
        "base-uri 'none'; "
        "form-action 'self'; "
        "frame-ancestors 'none'"
    ),
}

_MIME_OVERRIDES: dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".ico": "image/png",
    ".woff2": "font/woff2",
}


def _host_without_port(raw_host: str) -> str:
    cleaned = str(raw_host or "").strip()
    if not cleaned or any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch.isspace() for ch in cleaned):
        return ""
    if cleaned.startswith("["):
        end = cleaned.find("]")
        if end < 0:
            return ""
        rest = cleaned[end + 1 :]
        if rest and (not rest.startswith(":") or not rest[1:].isdigit()):
            return ""
        return cleaned[1:end].casefold()
    if ":" in cleaned:
        host, port_part = cleaned.rsplit(":", 1)
        if not port_part.isdigit():
            return ""
        return host.casefold()
    return cleaned.casefold()


def _host_matches_bound_port(raw_host: str, bound_port: int) -> bool:
    cleaned = str(raw_host or "").strip()
    if not cleaned or any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch.isspace() for ch in cleaned):
        return False
    lowered = cleaned.casefold()
    allowed = {
        f"127.0.0.1:{bound_port}",
        f"localhost:{bound_port}",
        f"[::1]:{bound_port}",
    }
    if bound_port == 80:
        allowed.update({"127.0.0.1", "localhost", "[::1]"})
    return lowered in allowed


def _origin_is_local(origin: str, bound_port: int | None = None) -> bool:
    if not origin:
        return True
    if bound_port is not None and bound_port > 0:
        return _origin_matches_bound_port(origin, bound_port)
    cleaned = str(origin).strip()
    if cleaned == "null" or any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch.isspace() for ch in cleaned):
        return False
    parsed = urlsplit(cleaned)
    if parsed.scheme not in ("http", "https"):
        return False
    if parsed.username or parsed.password or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        return False
    hostname = (parsed.hostname or "").casefold()
    return hostname in _ALLOWED_LOCAL_HOSTS


def _origin_matches_bound_port(origin: str, bound_port: int) -> bool:
    if not origin:
        return True
    cleaned = str(origin).strip()
    if cleaned == "null" or any(ord(ch) < 0x20 or ord(ch) == 0x7F or ch.isspace() for ch in cleaned):
        return False
    parsed = urlsplit(cleaned)
    if parsed.scheme != "http":
        return False
    if parsed.username or parsed.password or parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        return False
    return _host_matches_bound_port(parsed.netloc, bound_port)


def _etag_matches(if_none_match: str, etag: str) -> bool:
    raw = str(if_none_match or "").strip()
    if not raw:
        return False
    if raw == "*":
        return True
    for part in raw.split(","):
        if part.strip() == etag:
            return True
    return False


def _mask_api_key(api_key: str) -> str:
    if not api_key:
        return ""
    if len(api_key) <= 8:
        return "•" * len(api_key)
    return f"{api_key[:6]}…{api_key[-4:]}"


def _steam_error_payload(exc: Exception) -> dict[str, Any]:
    retryable = bool(getattr(exc, "transport", False))
    stage = str(getattr(exc, "stage", "") or "")
    if stage.startswith("credential") and not retryable:
        return {
            "ok": False,
            "error": str(exc) or "Steam sign-in failed",
            "state": "steam_auth_failed",
            "result_code": getattr(exc, "result_code", None),
            "retryable": False,
        }
    return {
        "ok": False,
        "error": "steam_unavailable",
        "detail": str(exc) or "Steam unavailable",
        "state": "steam_unavailable",
        "result_code": getattr(exc, "result_code", None),
        "retryable": retryable,
    }


class SweepyAppState:
    def __init__(
        self,
        *,
        config: RuntimeConfig | None = None,
        public_dir: Path | str | None = None,
        provider_factory: Any = None,
        bootstrap_fn: Any = None,
        brain_factory: Any = None,
        uql_url: str | None = None,
        auto_update_check: bool = False,
    ) -> None:
        self.config = config if config is not None else RuntimeConfig()
        self.uql_url = sweepy_config.resolve_uql_url(uql_url)
        resolved_public = (
            Path(public_dir).resolve()
            if public_dir is not None
            else (Path(__file__).resolve().parent.parent / "public").resolve()
        )
        self.public_dir = resolved_public
        self._lock = threading.RLock()
        self._auth_lock = threading.RLock()
        self._raw_account_data: dict[str, Any] | None = None
        self._dashboard: dict[str, Any] | None = None
        self.catalog_store = CatalogStore(
            self.config.runtime_dir,
            public_dir=self.public_dir,
            api_url_provider=lambda: str(self.config.load_settings().get("api_url") or ""),
            is_busy_fn=self._is_catalog_swap_busy,
            on_activated=self._on_catalog_activated,
            auto_check=auto_update_check,
        )
        set_active_catalog_store(self.catalog_store)
        self.catalog = Catalog(self.public_dir, catalog_store=self.catalog_store)
        active_overlay = self.catalog_store.active
        self._catalog_version: str = active_overlay.catalog_version
        self._catalog_version_tuple: tuple[int, int] = (int(active_overlay.res_ver), int(active_overlay.catalog_rev))
        self._reset_runners()

        self._provider_factory = provider_factory
        self._bootstrap_fn = bootstrap_fn
        self._brain_factory = brain_factory if brain_factory is not None else BrainClient

        self.boot_id = secrets.token_hex(16)
        self.update_token = secrets.token_hex(16)
        self._restarting_flag = False
        self._veterans_transfer_active = 0

        self._provider: Any = None
        self._client: Any = None
        self._roster_session = secrets.token_hex(16)
        self._raw_account_loaded_at: float = 0.0
        self._raw_account_utc_day: str = ""
        self._last_refresh_error: str = ""
        self._active_brain: Any = None
        self._last_qr_url: str = ""
        self._brain_online: bool = False
        self._brain_health: dict[str, Any] | None = None
        self._brain_probe_at: float = 0.0
        self._synced_finished_data_id: int | None = None
        self._device_state: dict[str, Any] | None = self._take_legacy_device_state()
        self._uql_cache: dict[tuple[str, str, str], tuple[float, dict[str, Any]]] = {}
        self._uql_key_last_at: dict[str, float] = {}
        self.updater = PcUpdater(
            runtime_dir=self.config.runtime_dir,
            boot_id=self.boot_id,
            repo_root=Path(__file__).resolve().parent.parent,
            public_dir=self.public_dir,
            auth_lock=self._auth_lock,
            runtime_block_fn=self._evaluate_update_runtime_block,
            auto_check=auto_update_check,
        )

    def _is_catalog_swap_busy(self) -> bool:
        if bool(getattr(self, "_restarting_flag", False)):
            return True
        updater = getattr(self, "updater", None)
        if updater is not None:
            is_applying = getattr(updater, "is_applying", None)
            if callable(is_applying) and is_applying():
                return True
            if updater.is_restarting():
                return True
        with self._lock:
            if int(getattr(self, "_veterans_transfer_active", 0)) > 0:
                return True
        runner = getattr(self, "runner", None)
        if runner is not None:
            runner_thread = getattr(runner, "_thread", None)
            runner_busy = bool(runner.running or (runner_thread is not None and runner_thread.is_alive()))
            if runner_busy and not bool(getattr(runner, "between_loop_runs", False)):
                return True
        dailies = getattr(self, "dailies", None)
        if dailies is not None:
            dailies_thread = getattr(dailies, "_thread", None)
            if bool(dailies.running or (dailies_thread is not None and dailies_thread.is_alive())):
                return True
        auth_lock = getattr(self, "_auth_lock", None)
        if auth_lock is not None:
            is_owned = getattr(auth_lock, "_is_owned", None)
            if callable(is_owned) and is_owned():
                return True
            if not auth_lock.acquire(blocking=False):
                return True
            auth_lock.release()
        return False

    def _on_between_loop_runs(self) -> None:
        self.catalog_store.promote_pending_if_idle()
        self.catalog_store.trigger_background_check()

    def _on_catalog_activated(self, overlay: Any) -> None:
        from sweepy.catalog import clear_lineage_cache
        from sweepy.dailies import clear_daily_legends_cache
        from sweepy.skill_shop import clear_skill_shop_caches

        clear_skill_shop_caches()
        clear_lineage_cache()
        clear_daily_legends_cache()
        next_catalog = Catalog(self.public_dir, catalog_store=self.catalog_store)
        ov_tuple = (int(getattr(overlay, "res_ver", 0)), int(getattr(overlay, "catalog_rev", 0)))
        ov_ver = str(getattr(overlay, "catalog_version", "") or self.catalog_store.catalog_version)
        with self._lock:
            if ov_tuple < self._catalog_version_tuple:
                return
            self.catalog = next_catalog
            self._catalog_version = ov_ver
            self._catalog_version_tuple = ov_tuple
            if isinstance(self._raw_account_data, dict):
                self._apply_account_snapshot(self._raw_account_data)

    def current_catalog_version(self) -> str:
        with self._lock:
            return self._catalog_version

    def health_payload(self) -> dict[str, Any]:
        return {
            "ok": True,
            "boot_id": self.boot_id,
            "version": APP_VERSION,
            "catalog_version": self.current_catalog_version(),
            "platform": "pc",
            "restarting": bool(self._restarting_flag or self.updater.is_restarting()),
        }

    def _evaluate_update_runtime_block(self) -> tuple[str, str] | None:
        runner = self.runner
        runner_running = bool(runner.running)
        runner_thread = getattr(runner, "_thread", None)
        runner_alive = bool(runner_thread is not None and runner_thread.is_alive())
        runner_stop_ev = getattr(runner, "_stop_event", None)
        runner_stopping = bool(
            (runner_running or runner_alive)
            and runner_stop_ev is not None
            and runner_stop_ev.is_set()
        )
        if runner_stopping:
            return ("career_stopping", "Wait for the career run to finish stopping before updating.")
        if runner_running or runner_alive:
            return ("career_running", "Stop the active career run before updating.")

        dailies = self.dailies
        dailies_thread = getattr(dailies, "_thread", None)
        dailies_alive = bool(dailies_thread is not None and dailies_thread.is_alive())
        if dailies.running or dailies_alive:
            return ("dailies_running", "Stop Dailies before updating.")

        with self._lock:
            transfer_active = self._veterans_transfer_active > 0
            provider = self._provider
            client = self._client
        if transfer_active:
            return ("veterans_transfer_active", "Wait for the veteran transfer batch to finish before updating.")
        if provider is not None:
            has_pending = getattr(provider, "has_pending_auth", None)
            if callable(has_pending) and has_pending():
                return ("auth_in_progress", "Finish or cancel Steam sign-in before updating.")
            has_mem = getattr(provider, "has_memory_refresh_token", None)
            if client is None and callable(has_mem) and has_mem():
                return ("auth_in_progress", "Finish connecting your Steam session before updating.")
        if self.config.has_pending_api_key_seed():
            return ("settings_sync_pending", "Syncing saved settings before updating.")
        return None

    def _assert_not_updating(self, *, settings_only: bool = False) -> None:
        if settings_only:
            if self.updater.is_installing_or_restarting():
                raise UpdateBusyError("Wait for the update to finish before changing settings.")
            return
        if self.updater.is_applying():
            raise UpdateBusyError("Wait for the update to finish before starting this action.")

    def uql_cache_get(self, payload: dict[str, str]) -> dict[str, Any] | None:
        key = _uql_cache_key(payload)
        now = time.monotonic()
        with self._lock:
            entry = self._uql_cache.get(key)
            if entry is None:
                return None
            expires_at, data = entry
            if now >= expires_at:
                self._uql_cache.pop(key, None)
                return None
            return {**data, "cached": True}

    def uql_cache_put(self, payload: dict[str, str], parsed: dict[str, Any]) -> None:
        if not parsed.get("valid") or not str(parsed.get("uql") or "").strip():
            return
        key = _uql_cache_key(payload)
        now = time.monotonic()
        trimmed = _uql_trim_response(parsed, cached=False)
        with self._lock:
            expired = [k for k, (exp, _) in self._uql_cache.items() if now >= exp]
            for k in expired:
                self._uql_cache.pop(k, None)
            if len(self._uql_cache) >= _UQL_CACHE_MAX_ENTRIES and key not in self._uql_cache:
                oldest = min(self._uql_cache.items(), key=lambda kv: kv[1][0])[0]
                self._uql_cache.pop(oldest, None)
            self._uql_cache[key] = (now + _UQL_CACHE_TTL_SECONDS, trimmed)

    def uql_acquire_key_slot(self) -> tuple[str, int]:
        api_key = str(self.config.load_settings().get("api_key") or "").strip()
        if not api_key:
            return "", -1
        key_hash = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
        now = time.monotonic()
        with self._lock:
            prev = self._uql_key_last_at.get(key_hash)
            if prev is not None:
                elapsed = now - prev
                if elapsed < _UQL_KEY_COOLDOWN_SECONDS:
                    rem = max(1, int(math.ceil(_UQL_KEY_COOLDOWN_SECONDS - elapsed)))
                    return api_key, rem
            self._uql_key_last_at[key_hash] = now
            if len(self._uql_key_last_at) > 64:
                self._uql_key_last_at = {
                    k: ts for k, ts in self._uql_key_last_at.items()
                    if (now - ts) < (_UQL_KEY_COOLDOWN_SECONDS * 6.0)
                }
        return api_key, 0

    def uql_sync_key_cooldown(self, api_key: str, retry_after: int) -> None:
        if not api_key or retry_after <= 0:
            return
        key_hash = hashlib.sha256(api_key.encode("utf-8")).hexdigest()
        now = time.monotonic()
        clamped = min(float(retry_after), _UQL_KEY_COOLDOWN_SECONDS)
        with self._lock:
            self._uql_key_last_at[key_hash] = now - max(0.0, _UQL_KEY_COOLDOWN_SECONDS - clamped)

    def _reset_runners(self) -> None:
        self.runner = MacroCareerRunner(
            account_salt=self.config.account_salt(),
            runtime_dir=self.config.runtime_dir,
            on_between_runs=self._on_between_loop_runs,
        )
        self.runner.set_burn_clocks(self.config.load_settings()["burn_clocks"])
        self.dailies = DailyChoreRunner()

    def _take_legacy_device_state(self) -> dict[str, Any] | None:
        path = self.config.device_file
        if not path.exists():
            return None
        try:
            state = read_device_state(path)
        except Exception:
            corrupt = path.with_name(path.name + ".corrupt")
            try:
                os.replace(path, corrupt)
            except OSError:
                try:
                    path.unlink()
                except OSError:
                    return None
            return None
        try:
            path.unlink()
        except OSError:
            return state
        return state

    def _update_device_state(self, state: dict[str, Any]) -> None:
        if isinstance(state, dict):
            with self._lock:
                self._device_state = dict(state)

    def _get_provider(self, token: str | None = None) -> Any:
        old_provider = None
        with self._lock:
            if token and self._provider is not None:
                old_provider = self._provider
                self._provider = None
            if self._provider is not None:
                return self._provider
            factory = self._provider_factory
            if factory is None:
                from uma_headless import SteamTicketProvider
                factory = SteamTicketProvider
            try:
                self._provider = factory(self.config.refresh_file, token=token or None)
            except TypeError:
                self._provider = factory(self.config.refresh_file)
            provider = self._provider
        if old_provider is not None:
            old_provider.close()
        return provider

    def _complete_uma_login(self, provider: Any) -> dict[str, Any]:
        with self._auth_lock:
            with self._lock:
                already_logged_in = self._client is not None and self._dashboard is not None
                saved_device = dict(self._device_state) if isinstance(self._device_state, dict) else None
            if already_logged_in:
                out = self.session_payload()
                out["status"] = "approved"
                out["logged_in"] = True
                return out

            bootstrap = self._bootstrap_fn
            if bootstrap is None:
                from uma_headless import bootstrap_headless_auth
                bootstrap = bootstrap_headless_auth

            client, boot_res = bootstrap(
                self.config.runtime_dir,
                provider,
                device_state=saved_device,
                persist_device=False,
            )
            try:
                settings = self.config.load_settings()
                apply_turn_delay(client, settings["turn_delay"])

                boot_inner = unwrap_data(boot_res)
                if any(k in boot_inner for k in ("user_info", "card_list", "tp_info")):
                    raw_data = boot_inner
                else:
                    raw_data = unwrap_data(client.login(read_info=False))
                if not raw_data:
                    raise RuntimeError("Login returned no account data")

                career_res: dict[str, Any] | None = None
                active_light = raw_data.get("single_mode_chara_light") or raw_data.get("single_mode_chara")
                active_scen = int(active_light.get("scenario_id") or 0) if isinstance(active_light, dict) else 0
                if active_scen in supported_scenario_ids():
                    try:
                        career_res = client.load_career(scenario_id=active_scen)
                    except Exception:
                        career_res = None

                dashboard = self.catalog.format_account_status(raw_data, career_data=career_res)
            except BaseException:
                if hasattr(client, "_steam_ticket_provider"):
                    client._steam_ticket_provider = None
                client.close()
                raise
            if hasattr(client, "on_device_state_updated"):
                client.on_device_state_updated = self._update_device_state
            device_state = getattr(client, "device_state", None)
            with self._lock:
                old_client = self._client
                self._client = client
                self._roster_session = secrets.token_hex(16)
                self._raw_account_data = raw_data
                self._raw_account_loaded_at = time.monotonic()
                self._raw_account_utc_day = time.strftime("%Y-%m-%d", time.gmtime())
                self._last_refresh_error = ""
                self._dashboard = dashboard
                if isinstance(device_state, dict):
                    self._device_state = dict(device_state)
                final_device = dict(self._device_state) if isinstance(self._device_state, dict) else None
            if old_client is not None and old_client is not client:
                old_client.close()

            out = self.session_payload()
            out["status"] = "approved"
            if final_device is not None:
                out["device_state"] = final_device
            return out

    def _sync_runner_settlement(self) -> None:
        runner = self.runner
        latest, marker = runner.latest_account_snapshot()
        if latest is None:
            return
        with self._lock:
            if runner is not self.runner or self._synced_finished_data_id == marker:
                return
            self._synced_finished_data_id = marker
            self._apply_account_snapshot(latest)

    def _apply_account_snapshot(self, data: dict[str, Any], career_data: dict[str, Any] | None = None) -> None:
        cached = self._raw_account_data or {}
        if "trained_chara_array" not in data and "trained_chara" not in data:
            roster = cached.get("trained_chara_array", cached.get("trained_chara"))
            if isinstance(roster, list):
                data = {**data, "trained_chara_array": roster}
        if "user_info" not in data:
            missing_prot = {k: cached[k] for k in _ROSTER_PROTECTION_KEYS if k not in data and k in cached}
            if missing_prot:
                data = {**data, **missing_prot}
        elif "room_match_entry_chara_id_array" not in data and isinstance(cached.get("room_match_entry_chara_id_array"), list):
            data = {**data, "room_match_entry_chara_id_array": cached["room_match_entry_chara_id_array"]}
        prev = (self._dashboard or {}).get("career")
        dashboard = self.catalog.format_account_status(data, career_data=career_data)
        career = dashboard.get("career")
        if (prev and career and prev.get("single_mode_chara_id")
                and prev["single_mode_chara_id"] == career.get("single_mode_chara_id")):
            keys = ["aptitudes", "mandatory_turns", "race_history", "support_card_ids", "won_g1s"]
            for i, wins in enumerate(prev.get("parent_g1_wins", [])):
                if career["parent_g1_wins"][i] is None:
                    career["parent_g1_wins"][i] = wins
            if prev.get("turn") == career.get("turn"):
                keys.append("gm")
                if "stats" in prev:
                    career["stats"] = {**prev["stats"], **career.get("stats", {})}
            for key in keys:
                if key in prev:
                    career.setdefault(key, prev[key])
        self._raw_account_data = data
        self._dashboard = dashboard

    def _dashboard_runner(self) -> dict[str, Any]:
        snapshot = self.runner.snapshot()
        with self._lock:
            career = (self._dashboard or {}).get("career")
        if snapshot.get("running"):
            return snapshot
        outdated = career and (
            not career.get("single_mode_chara_id")
            or career["single_mode_chara_id"] != snapshot.get("single_mode_chara_id")
            or 0 < int(snapshot.get("turn") or 0) < int(career.get("turn") or 0)
        )
        if outdated or (not career and snapshot.get("stopped")):
            return {"running": False, "finished": False, "status": "idle", "turn": 0, "history": []}
        return snapshot

    def _account_view(self, runner_snapshot: dict[str, Any]) -> dict[str, Any] | None:
        with self._lock:
            dash = dict(self._dashboard) if isinstance(self._dashboard, dict) else None
            logged_in = self._client is not None and dash is not None
        account = dict(dash) if logged_in and dash else None
        if account is not None:
            career = account.get("career")
            if isinstance(career, dict):
                updated_career = dict(career)
                live_turn = int(runner_snapshot.get("turn") or 0)
                newer = runner_snapshot.get("running") or live_turn > int(career.get("turn") or 0)
                if live_turn > int(updated_career.get("turn") or 0):
                    updated_career["turn"] = live_turn
                    updated_career.pop("stats", None)
                    updated_career.pop("gm", None)
                live_apts = runner_snapshot.get("aptitudes")
                if isinstance(live_apts, dict) and (newer or "aptitudes" not in career):
                    updated_career["aptitudes"] = dict(live_apts)
                live_rh = runner_snapshot.get("race_history")
                if live_turn > 0 and isinstance(live_rh, list) and (newer or "race_history" not in career):
                    updated_career["race_history"] = [dict(r) for r in live_rh]
                live_sups = runner_snapshot.get("support_card_ids")
                if isinstance(live_sups, list) and live_sups:
                    updated_career["support_card_ids"] = list(live_sups)
                live_cid = str(runner_snapshot.get("card_id") or "")
                if live_cid and not str(updated_career.get("card_id") or ""):
                    updated_career["card_id"] = live_cid
                account["career"] = updated_career
        return account

    def _refresh_brain_status(self, settings: dict[str, Any], *, force: bool = False) -> None:
        if not settings["api_key"] or not settings["api_url"]:
            with self._lock:
                self._brain_online = False
                self._brain_health = None
            return
        now = time.monotonic()
        with self._lock:
            if not force and now - self._brain_probe_at < 5.0:
                return
            self._brain_probe_at = now
        try:
            brain = self._brain_factory(settings["api_url"], settings["api_key"])
        except Exception:
            with self._lock:
                self._brain_online = False
                self._brain_health = None
            return
        if hasattr(brain, "timeout"):
            brain.timeout = min(float(brain.timeout), _HEALTH_TIMEOUT_SECONDS)
        try:
            health = brain.health()
        except Exception:
            with self._lock:
                self._brain_online = False
                self._brain_health = None
            return
        finally:
            close_fn = getattr(brain, "close", None)
            if callable(close_fn):
                close_fn()
        with self._lock:
            self._brain_online = True
            self._brain_health = health

    def _refresh_account(self, *, force: bool = False) -> bool:
        if not force:
            return False
        if self.updater.is_applying():
            return False
        with self._lock:
            self._last_refresh_error = ""
            if self._client is None or self._dashboard is None or self.runner.running or self.dailies.running:
                return False
        if not self._auth_lock.acquire(blocking=False):
            return False
        try:
            if self.updater.is_applying():
                return False
            with self._lock:
                client = self._client
                if client is None or self.runner.running or self.dailies.running:
                    return False
            try:
                raw = read_current_account(client)
            except Exception as exc:
                with self._lock:
                    self._last_refresh_error = str(exc)
                return False
            data = unwrap_data(raw)
            if not data:
                return False
            career_res: dict[str, Any] | None = None
            light = data.get("single_mode_chara_light") or data.get("single_mode_chara")
            active_scen = int(light.get("scenario_id") or 0) if isinstance(light, dict) else 0
            if active_scen in supported_scenario_ids():
                try:
                    career_res = client.load_career(scenario_id=active_scen)
                except Exception:
                    career_res = None
            with self._lock:
                self._last_refresh_error = ""
                self._raw_account_loaded_at = time.monotonic()
                self._raw_account_utc_day = time.strftime("%Y-%m-%d", time.gmtime())
                self._apply_account_snapshot(data, career_res)
            return True
        finally:
            self._auth_lock.release()

    def session_payload(self, *, refresh: bool = False) -> dict[str, Any]:
        self._sync_runner_settlement()
        self.catalog_store.promote_pending_if_idle()
        self.catalog_store.trigger_background_check()
        refreshed = self._refresh_account(force=refresh)
        settings = self.config.load_settings()
        self._refresh_brain_status(settings, force=refresh)
        runner_snapshot = self._dashboard_runner()
        with self._lock:
            client = self._client
            logged_in = client is not None and self._dashboard is not None
            brain_online = self._brain_online
            brain_health = dict(self._brain_health) if isinstance(self._brain_health, dict) else None
            raw_acc = dict(self._raw_account_data) if isinstance(self._raw_account_data, dict) else None
            device_state = dict(self._device_state) if isinstance(self._device_state, dict) else None
            refresh_error = self._last_refresh_error if (refresh and not refreshed) else ""
            catalog = self.catalog
            catalog_version = self._catalog_version
        retry_fn = getattr(client, "retry_after_seconds", None) if client is not None else None
        retry_after_sec = round(float(retry_fn()), 1) if callable(retry_fn) else 0.0

        account = self._account_view(runner_snapshot)

        cm_enabled = any_ace_factory_unlocked()
        cm_cfg = dict(settings["cm_config"])
        if not cm_enabled:
            cm_cfg["cm_mode"] = False
        parent_enabled = any_parent_farmer_unlocked()
        parent_cfg = normalize_parent_config(
            settings.get("parent_config"),
            valid_turn_programs=catalog.valid_parent_turn_programs() or None,
        )
        score_cfg = normalize_score_config(settings.get("score_config"))
        loop_cfg = normalize_loop_config(settings.get("loop_config"))
        sel_scen = normalize_scenario_id(settings.get("selected_scenario"), DEFAULT_SCENARIO_ID)
        sel_mode = normalize_model_mode(settings.get("selected_mode"), DEFAULT_MODEL_MODE)
        if not is_model_unlocked(sel_scen, sel_mode):
            sel_mode = DEFAULT_MODEL_MODE
        key_seed, key_rotated = self.config.consume_api_key_seed_info()
        base: dict[str, Any] = {
            "ok": True,
            "boot_id": self.boot_id,
            "version": APP_VERSION,
            "catalog_version": catalog_version,
            "platform": "pc",
            "update": self.updater.snapshot(trigger_background=True),
            "update_token": self.update_token,
            "account_refreshed": refreshed,
            "refresh_error": refresh_error,
            "retry_after_seconds": retry_after_sec,
            "logged_in": logged_in,
            "password_auth": True,
            "brain": {
                "api_url": settings["api_url"],
                "has_api_key": bool(settings["api_key"]),
                "api_key_masked": _mask_api_key(settings["api_key"]),
                "online": brain_online,
                "health": brain_health,
                "api_key_seed": key_seed,
                "api_key_rotated": key_rotated,
            },
            "api_url": settings["api_url"],
            "has_api_key": bool(settings["api_key"]),
            "turn_delay": settings["turn_delay"],
            "burn_clocks": settings["burn_clocks"],
            "scenarios": scenario_capabilities(),
            "default_scenario": DEFAULT_SCENARIO_ID,
            "selection": {
                "scenario_id": sel_scen,
                "mode": sel_mode,
            },
            "cm_enabled": cm_enabled,
            "cm_config": cm_cfg,
            "cm_catalog": catalog.cm_metadata() if cm_enabled else None,
            "parent_enabled": parent_enabled,
            "parent_config": parent_cfg,
            "score_config": score_cfg,
            "loop_config": loop_cfg,
            "parent_catalog": catalog.parent_metadata() if parent_enabled else None,
            "uql_enabled": bool(sweepy_config.UQL_ENABLED),
            "veterans": catalog.format_veterans(raw_acc) if cm_enabled and logged_in and raw_acc is not None else [],
            "dailies_config": normalize_dailies_config(settings.get("dailies_config")),
            "daily_legends": get_daily_legends(),
            "dailies": self.dailies.snapshot(),
            "account_summary": catalog.format_account_summary(raw_acc) if logged_in and raw_acc is not None else None,
            "device_state": device_state,
            "runner": runner_snapshot,
            "account": account,
        }
        return base

    def configure_brain(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        api_url = self.config.load_settings()["api_url"]
        api_key = str(body.get("api_key") or "").strip()
        if not api_key:
            raise ValueError("Enter an API key")
        brain = self._brain_factory(api_url, api_key)
        if hasattr(brain, "timeout"):
            brain.timeout = min(float(brain.timeout), _HEALTH_TIMEOUT_SECONDS)
        try:
            health = brain.health()
        except BrainAPIError:
            with self._lock:
                self._brain_online = False
                self._brain_health = None
            raise
        finally:
            close_fn = getattr(brain, "close", None)
            if callable(close_fn):
                close_fn()
        saved = self.config.set_brain_config(api_url, api_key)
        with self._lock:
            self._brain_online = True
            self._brain_health = health
        return {
            "ok": True,
            "online": True,
            "api_url": saved["api_url"],
            "has_api_key": bool(saved["api_key"]),
            "health": health,
        }

    def qr_start(self) -> dict[str, Any]:
        with self._auth_lock:
            self._assert_not_updating()
            if self.runner.running:
                raise RuntimeError("Stop the run before QR login")
            with self._lock:
                if self._client is not None:
                    raise RuntimeError("Log out before switching accounts")
            provider = self._get_provider()
            try:
                info = provider.start_qr_session()
            except SteamTicketError as exc:
                return _steam_error_payload(exc)
            challenge_url = str(info.get("challenge_url") or "")
            if not challenge_url:
                raise RuntimeError("Steam returned no QR URL")
            svg = render_qr_svg(challenge_url)
            with self._lock:
                self._last_qr_url = challenge_url
            return {
                "ok": True,
                "challenge_url": challenge_url,
                "qr_svg": svg,
                "interval": info.get("interval", 2),
            }

    def _finish_steam_approval(self, provider: Any) -> dict[str, Any]:
        provider.ensure_lease()
        with self._lock:
            already_logged_in = self._client is not None
            saved_dev = dict(self._device_state) if isinstance(self._device_state, dict) else None
        if not already_logged_in:
            keep_same = False
            try:
                sid = str(getattr(provider, "steam_id", "") or "").strip()
                if sid and isinstance(saved_dev, dict):
                    keep_same = str(saved_dev.get("steam_id_hash") or "") == compute_steam_id_hash(sid)
            except Exception:
                keep_same = False
            if keep_same:
                self.config.device_file.unlink(missing_ok=True)
            else:
                self._forget_device_state()
        payload = self._complete_uma_login(provider)
        try:
            token = provider.current_token()
        except Exception:
            token = ""
        if token:
            payload["refresh_token"] = token
        payload["status"] = "approved"
        payload["logged_in"] = True
        return payload

    def _resolve_steam_approval(
        self,
        provider: Any,
        res: dict[str, Any],
        body: dict[str, Any] | None,
    ) -> dict[str, Any]:
        if bool((body or {}).get("defer_login")):
            try:
                token = provider.current_token()
            except Exception:
                token = ""
            out: dict[str, Any] = {
                "ok": True,
                "status": "steam_approved",
                "logged_in": False,
                "steam_id": res.get("steam_id"),
            }
            if token:
                out["refresh_token"] = token
            return out
        return self._finish_steam_approval(provider)

    def finalize_steam_login(self) -> dict[str, Any]:
        with self._auth_lock:
            self._assert_not_updating()
            with self._lock:
                already_logged_in = self._client is not None and self._dashboard is not None
            if already_logged_in:
                out = self.session_payload()
                out["status"] = "approved"
                out["logged_in"] = True
                return out
            provider = self._get_provider()
            try:
                if not provider.has_refresh_token():
                    raise RuntimeError("No approved Steam session to finalize")
                return self._finish_steam_approval(provider)
            except SteamTicketError as exc:
                return _steam_error_payload(exc)

    def credentials_start(self, body: dict[str, Any]) -> dict[str, Any]:
        with self._auth_lock:
            self._assert_not_updating()
            if self.runner.running:
                raise RuntimeError("Stop the run before signing in")
            with self._lock:
                if self._client is not None:
                    raise RuntimeError("Log out before switching accounts")
            username = str(body.get("username") or "")
            password = str(body.get("password") or "")
            provider = self._get_provider()
            try:
                res = provider.start_credentials_session(username, password)
                if str(res.get("status") or "") == "approved":
                    return self._resolve_steam_approval(provider, res, body)
            except SteamTicketError as exc:
                return _steam_error_payload(exc)
            return {"ok": True, **res}

    def credentials_submit_code(self, body: dict[str, Any]) -> dict[str, Any]:
        with self._auth_lock:
            self._assert_not_updating()
            if self.runner.running:
                raise RuntimeError("Stop the run before verifying Steam Guard")
            with self._lock:
                if self._client is not None:
                    raise RuntimeError("Log out before switching accounts")
            code = str(body.get("code") or "")
            raw_code_type = body.get("code_type")
            code_type = int(raw_code_type) if isinstance(raw_code_type, (int, float)) else None
            provider = self._get_provider()
            try:
                res = provider.submit_steam_guard_code(code, code_type_override=code_type)
                if str(res.get("status") or "") == "approved":
                    return self._resolve_steam_approval(provider, res, body)
            except SteamTicketError as exc:
                return _steam_error_payload(exc)
            return {"ok": True, **res}

    def qr_poll(self, body: dict[str, Any] | None = None) -> dict[str, Any]:
        with self._auth_lock:
            self._assert_not_updating()
            provider = self._get_provider()
            try:
                res = provider.poll_qr_session()
            except SteamTicketError as exc:
                return _steam_error_payload(exc)
            status = str(res.get("status") or "pending")
            if status == "approved":
                try:
                    return self._resolve_steam_approval(provider, res, body)
                except SteamTicketError as exc:
                    return _steam_error_payload(exc)
            challenge_url = str(res.get("challenge_url") or "")
            payload: dict[str, Any] = {
                "ok": True,
                "status": status,
                "challenge_url": challenge_url,
                "steam_id": res.get("steam_id"),
                "interval": res.get("interval"),
                "had_remote_interaction": bool(res.get("had_remote_interaction", False)),
            }
            if challenge_url:
                with self._lock:
                    changed = challenge_url != self._last_qr_url
                    if changed:
                        self._last_qr_url = challenge_url
                if changed:
                    payload["qr_svg"] = render_qr_svg(challenge_url)
            return payload

    def restore_session(self, body: dict[str, Any] | None = None) -> dict[str, Any]:
        body = body or {}
        api_key = str(body.get("api_key") or "").strip()
        device = body.get("device")
        token = str(body.get("refresh_token") or "").strip()
        with self._auth_lock:
            self._assert_not_updating()
            with self._lock:
                already_logged_in = self._client is not None and self._dashboard is not None
                if not already_logged_in and isinstance(device, dict):
                    self._device_state = dict(device)
            if already_logged_in:
                return self.session_payload()
            if api_key and not self.config.load_settings().get("api_key"):
                self.config.set_api_key(api_key)
            if not token:
                return {"ok": True, "restored": False, "reason": "no_saved_token"}
            provider = self._get_provider(token or None)
            try:
                payload = self._complete_uma_login(provider)
            except Exception as exc:
                to_close = None
                with self._lock:
                    if self._provider is provider and self._client is None:
                        self._provider = None
                        to_close = provider
                if to_close is not None:
                    to_close.close()
                return {"ok": True, "restored": False, "reason": str(exc)}
            payload["restored"] = True
            return payload

    def _teardown(self, *, forget_credentials: bool) -> None:
        with self._auth_lock:
            self.runner.stop()
            self.dailies.stop()
            with self._lock:
                client = self._client
                provider = self._provider
                brain = self._active_brain
                self._client = None
                self._provider = None
                self._active_brain = None
                self._raw_account_data = None
                self._raw_account_loaded_at = 0.0
                self._raw_account_utc_day = ""
                self._last_refresh_error = ""
                self._dashboard = None
                self._synced_finished_data_id = None
                if forget_credentials:
                    self._reset_runners()
                self._last_qr_url = ""
                self._uql_cache.clear()
                self._uql_key_last_at.clear()
            if brain is not None:
                close_fn = getattr(brain, "close", None)
                if callable(close_fn):
                    close_fn()
            if client is not None:
                client.close()
            if provider is not None:
                provider.close()
            if forget_credentials:
                self._forget_saved_token()
            else:
                self.runner.clear_account_data()

    def logout(self) -> dict[str, Any]:
        with self._auth_lock:
            self._assert_not_updating()
            self._teardown(forget_credentials=True)
        return {"ok": True, "logged_in": False}

    def set_turn_delay(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        current = self.config.load_settings()["turn_delay"]
        disabled = bool(body.get("disabled", False))
        min_val = float(body.get("min", current["restore_min"]))
        max_val = float(body.get("max", current["restore_max"]))
        saved_delay = self.config.set_turn_delay(min_val, max_val, disabled=disabled)
        with self._lock:
            if self._client is not None:
                apply_turn_delay(self._client, saved_delay)
        return {
            "ok": True,
            **saved_delay,
            "turn_delay": saved_delay,
        }

    def _build_mate_snapshots(
        self,
        mate_ids: list[int | None],
        mate_roles: list[str],
        existing_snaps: list[dict[str, Any] | None],
        raw_account: dict[str, Any] | None,
    ) -> list[dict[str, Any] | None]:
        by_tid = trained_chara_index(raw_account)
        snaps: list[dict[str, Any] | None] = [None, None]
        for idx in range(2):
            tid = mate_ids[idx] if idx < len(mate_ids) else None
            if tid is None:
                continue
            r_ov = mate_roles[idx] if idx < len(mate_roles) else None
            role_arg = None if r_ov in (None, "", "auto") else str(r_ov)
            if tid in by_tid:
                snap = strip_cm_mate(by_tid[tid], role_override=role_arg)
                snap["_snap_tid"] = int(tid)
                snaps[idx] = snap
            elif idx < len(existing_snaps) and isinstance(existing_snaps[idx], dict):
                old_snap = existing_snaps[idx]
                if int(old_snap.get("_snap_tid") or 0) == int(tid):
                    snap = strip_cm_mate(old_snap, role_override=role_arg)
                    snap["_snap_tid"] = int(tid)
                    snaps[idx] = snap
        return snaps

    def set_mode_selection(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        if not isinstance(body, dict):
            raise ValueError("Invalid mode selection payload")
        settings = self.config.load_settings()
        raw_scen = body.get("scenario_id", settings.get("selected_scenario", DEFAULT_SCENARIO_ID))
        raw_mode = body.get("mode", DEFAULT_MODEL_MODE)
        saved = self.config.set_selection(raw_scen, raw_mode)
        return {
            "ok": True,
            "selection": saved,
            "scenarios": scenario_capabilities(),
        }

    def set_parent_config(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        if not isinstance(body, dict):
            raise ValueError("Invalid parent config payload")
        if not any_parent_farmer_unlocked():
            raise ModeSealedError("Parent Farmer is not available")
        if "scenario_id" in body and body.get("scenario_id") is not None:
            sid = normalize_scenario_id(body.get("scenario_id"), -1)
            if not is_scenario_supported(sid):
                raise ValueError(f"Unsupported scenario: {body.get('scenario_id')}")
            if not is_model_unlocked(sid, "parent_farmer"):
                raise ModeSealedError(f"Parent Farmer is not available for {scenario_label(sid)}")
        patch = body.get("parent_config") if isinstance(body.get("parent_config"), dict) else body
        if not isinstance(patch, dict):
            raise ValueError("Invalid parent config payload")
        settings = self.config.load_settings()
        current = dict(settings.get("parent_config") or {})
        merged = {**current, **patch}
        valid_map = self.catalog.valid_parent_turn_programs() or None
        normalized = self.config.set_parent_config(
            merged,
            valid_turn_programs=valid_map,
        )
        return {
            "ok": True,
            "parent_enabled": True,
            "parent_config": normalized,
        }

    def set_score_config(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        if not isinstance(body, dict):
            raise ValueError("Invalid score config payload")
        patch = body.get("score_config") if isinstance(body.get("score_config"), dict) else body
        if not isinstance(patch, dict):
            raise ValueError("Invalid score config payload")
        settings = self.config.load_settings()
        current = dict(settings.get("score_config") or {})
        merged = {**current, **patch}
        normalized = self.config.set_score_config(merged)
        return {
            "ok": True,
            "score_config": normalized,
        }

    def set_loop_config(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        if not isinstance(body, dict):
            raise ValueError("Invalid loop config payload")
        patch = body.get("loop_config") if isinstance(body.get("loop_config"), dict) else body
        if not isinstance(patch, dict):
            raise ValueError("Invalid loop config payload")
        settings = self.config.load_settings()
        current = dict(settings.get("loop_config") or {})
        merged = {**current, **patch}
        normalized = self.config.set_loop_config(merged)
        if callable(getattr(self.runner, "set_loop_config", None)):
            self.runner.set_loop_config(normalized)
        return {
            "ok": True,
            "loop_config": normalized,
            "runner": self.runner.snapshot(),
        }

    def set_cm_config(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        patch = body.get("cm_config") if isinstance(body.get("cm_config"), dict) else body
        if not isinstance(patch, dict):
            raise ValueError("Invalid CM config payload")
        if not any_ace_factory_unlocked():
            raise ModeSealedError("Ace Factory is not available")
        settings = self.config.load_settings()
        current = dict(settings.get("cm_config") or {})
        merged = {**current, **patch}
        with self._lock:
            raw_account = dict(self._raw_account_data) if isinstance(self._raw_account_data, dict) else None
        normalized = self.config.set_cm_config(merged)
        snaps = self._build_mate_snapshots(
            normalized["mate_ids"],
            normalized["mate_roles"],
            normalized["mate_snapshots"],
            raw_account,
        )
        if snaps != normalized["mate_snapshots"]:
            normalized["mate_snapshots"] = snaps
            normalized = self.config.set_cm_config(normalized)
        return {
            "ok": True,
            "cm_enabled": True,
            "cm_config": normalized,
        }

    def set_burn_clocks(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        enabled = bool(body.get("burn_clocks", False))
        self.config.set_burn_clocks(enabled)
        self.runner.set_burn_clocks(enabled)
        return {
            "ok": True,
            "burn_clocks": enabled,
            "runner": self.runner.snapshot(),
        }

    def _probe_active_career(self, client: Any) -> tuple[dict[str, Any], int]:
        raw = unwrap_data(read_current_account(client))
        if not raw:
            raise RuntimeError("Account probe returned no data")
        active_light = raw.get("single_mode_chara_light") or raw.get("single_mode_chara")
        if not (isinstance(active_light, dict) and int(active_light.get("single_mode_chara_id") or 0) > 0):
            raise RuntimeError("no active career (start one in-game)")
        active_scen = int(active_light.get("scenario_id") or 0)
        if not is_scenario_supported(active_scen):
            raise RuntimeError(f"Scenario {active_scen} is not supported (only Grand Masters is supported)")
        return raw, active_scen

    def start_career_run(self, body: dict[str, Any]) -> dict[str, Any]:
        self.catalog_store.promote_pending_if_idle()
        with self._auth_lock:
            self._assert_not_updating()
            with self._lock:
                client = self._client
                raw_account = dict(self._raw_account_data) if isinstance(self._raw_account_data, dict) else None
            if client is None:
                raise RuntimeError("Not logged in")
            if self.runner.running:
                return {"ok": True, "already_running": True, "runner": self.runner.snapshot()}

            settings = self.config.load_settings()
            if not settings["api_key"]:
                raise BrainAPIError("Add an API key first")

            req_scen_raw = body.get("scenario_id") if isinstance(body, dict) else None
            req_mode_raw = body.get("mode") if isinstance(body, dict) else None
            if req_scen_raw is not None and not is_scenario_supported(normalize_scenario_id(req_scen_raw, -1)):
                raise ValueError(f"Unsupported scenario: {req_scen_raw}")
            req_scen = normalize_scenario_id(req_scen_raw, settings.get("selected_scenario", DEFAULT_SCENARIO_ID)) if req_scen_raw is not None else None
            cm_keys = (
                "cm_mode",
                "cm_preset",
                "cm_course",
                "track",
                "distance",
                "ground",
                "surface",
                "ground_condition",
                "weather",
                "season",
                "course_id",
                "inout",
                "cm_role",
                "cm_target",
                "cm_style",
                "mate_ids",
                "mate_roles",
                "mate_snapshots",
                "cm_mates",
            )
            cm_requested = bool(
                isinstance(body, dict)
                and (
                    body.get("cm_mode")
                    or (isinstance(body.get("cm_config"), dict) and body["cm_config"].get("cm_mode"))
                )
            )
            if req_mode_raw is not None:
                req_mode = normalize_model_mode(req_mode_raw, default="")
                if not req_mode:
                    raise ValueError(f"Unsupported model mode: {req_mode_raw}")
            elif cm_requested or (any_ace_factory_unlocked() and bool((settings.get("cm_config") or {}).get("cm_mode"))):
                req_mode = "ace_factory"
            else:
                req_mode = normalize_model_mode(settings.get("selected_mode"), DEFAULT_MODEL_MODE)

            if req_scen is not None and not is_model_unlocked(req_scen, req_mode):
                raise ModeSealedError(f"{model_label(req_mode)} is not available for {scenario_label(req_scen)}")
            if req_scen is None and req_mode != DEFAULT_MODEL_MODE:
                if not any(is_model_unlocked(sid, req_mode) for sid in supported_scenario_ids()):
                    raise ModeSealedError(f"{model_label(req_mode)} is not available")

            if self.dailies.running:
                raise ValueError("Stop Dailies before starting a career")
            probe_data, active_scen = self._probe_active_career(client)
            if req_scen is not None and active_scen != req_scen:
                raise ValueError(
                    f"Active career is {scenario_label(active_scen)}. Switch to that scenario to resume."
                )
            if not is_model_unlocked(active_scen, req_mode):
                raise ModeSealedError(f"{model_label(req_mode)} is not available for {scenario_label(active_scen)}")

            if raw_account and "trained_chara_array" not in probe_data and "trained_chara" not in probe_data:
                roster = raw_account.get("trained_chara_array", raw_account.get("trained_chara"))
                if isinstance(roster, list):
                    probe_data = {**probe_data, "trained_chara_array": roster}
            raw_account = probe_data

            burn_clocks = bool(body.get("burn_clocks", settings["burn_clocks"]))
            cm_options = None
            if req_mode == "ace_factory" and is_model_unlocked(active_scen, "ace_factory"):
                raw_cm = body.get("cm_config") if isinstance(body.get("cm_config"), dict) else settings.get("cm_config")
                if isinstance(body, dict) and any(k in body for k in cm_keys):
                    merged_cm = dict(raw_cm or {})
                    for k in cm_keys:
                        if k in body:
                            merged_cm[k] = body[k]
                    raw_cm = merged_cm
                cm_options = resolve_cm_options_for_account(raw_cm, raw_account)
                if cm_options is not None and int(cm_options.get("cm_role", 0)) in (2, 3):
                    if len(cm_options.get("cm_mates") or []) < 2:
                        raise ValueError("Select 2 veteran teammates for this CM role")
                    if isinstance(raw_cm, dict) and not raw_cm.get("cm_mates"):
                        selected_ids = [int(x) for x in (raw_cm.get("mate_ids") or []) if x is not None and not isinstance(x, bool)]
                        if len(set(selected_ids)) < 2:
                            raise ValueError("Select 2 different veteran teammates for this CM role")

            parent_options = None
            skill_options = None
            if req_mode == "parent_farmer" and is_model_unlocked(active_scen, "parent_farmer"):
                raw_parent = (
                    body.get("parent_config")
                    if isinstance(body, dict) and isinstance(body.get("parent_config"), dict)
                    else dict(settings.get("parent_config") or {})
                )
                if isinstance(body, dict):
                    merged_parent = dict(raw_parent or {})
                    for pk in ("filter_masks", "race_schedule", "schedule_preset", "filter_preset", "target_skills", "event_locks", "purchase_mode", "skill_whitelist", "skill_priorities", "skill_blacklist", "extra_skills", "running_style", "fallback_scoremax"):
                        if pk in body:
                            merged_parent[pk] = body[pk]
                    raw_parent = merged_parent
                valid_map = self.catalog.valid_parent_turn_programs() or None
                parent_options = build_parent_brain_options(
                    raw_parent,
                    valid_turn_programs=valid_map,
                )
                skill_options = build_terminal_skill_options(raw_parent)
            elif req_mode == "scoremaxxer":
                raw_score = (
                    body.get("score_config")
                    if isinstance(body, dict) and isinstance(body.get("score_config"), dict)
                    else dict(settings.get("score_config") or {})
                )
                if isinstance(body, dict):
                    merged_score = dict(raw_score or {})
                    for sk in ("filter_masks", "filter_preset", "purchase_mode", "skill_whitelist", "skill_priorities", "skill_blacklist", "fallback_scoremax"):
                        if sk in body:
                            merged_score[sk] = body[sk]
                    raw_score = merged_score
                skill_options = build_terminal_skill_options(raw_score)

            raw_loop = dict(settings.get("loop_config") or {})
            if isinstance(body, dict):
                if isinstance(body.get("loop_config"), dict):
                    raw_loop.update(body["loop_config"])
                for lk in ("enabled", "rest_min_minutes", "rest_max_minutes", "tp_refill"):
                    if lk in body:
                        raw_loop[lk] = body[lk]
                if "loop_enabled" in body:
                    raw_loop["enabled"] = bool(body["loop_enabled"])
            loop_config = normalize_loop_config(raw_loop)
            if req_mode not in ("scoremaxxer", "parent_farmer"):
                loop_config["enabled"] = False

            brain = self._brain_factory(settings["api_url"], settings["api_key"])
            brain.on_key_refresh = self._save_rotated_key
            apply_turn_delay(client, settings["turn_delay"])
            with self._lock:
                prev_brain = self._active_brain
                self._active_brain = brain
                self._apply_account_snapshot(raw_account)
            if prev_brain is not None and prev_brain is not brain:
                close_fn = getattr(prev_brain, "close", None)
                if callable(close_fn):
                    close_fn()
            try:
                self.runner.start(
                    client,
                    brain,
                    burn_clocks=burn_clocks,
                    cm_options=cm_options,
                    parent_options=parent_options,
                    skill_options=skill_options,
                    loop_config=loop_config,
                    scenario_id=active_scen,
                    mode=req_mode,
                    account_data=raw_account,
                )
            except BaseException:
                with self._lock:
                    if self._active_brain is brain:
                        self._active_brain = None
                close_fn = getattr(brain, "close", None)
                if callable(close_fn):
                    close_fn()
                raise
            return self.runner_status()

    def _save_rotated_key(self, api_key: str) -> None:
        try:
            self.config.set_rotated_api_key(str(api_key))
        except (OSError, ValueError) as exc:
            print(f"sweepy: brain key not persisted: {exc}", file=sys.stderr)

    def runner_status(self) -> dict[str, Any]:
        self._sync_runner_settlement()
        self.catalog_store.promote_pending_if_idle()
        snapshot = self._dashboard_runner()
        return {
            "ok": True,
            "runner": snapshot,
            "account": self._account_view(snapshot),
        }

    def final_turn_export(self) -> dict[str, Any]:
        export = self.runner.final_turn_export()
        if export is None:
            raise ValueError("No final-turn career state captured yet")
        chara = export["json"]["chara_info"]
        name = self.catalog.chara_name(chara.get("card_id"))
        if name.startswith("Unknown ("):
            name = None
        export["filename"] = export_filename(chara, name)
        return {"ok": True, **export}

    def stop_runner(self) -> dict[str, Any]:
        self.runner.stop()
        self.catalog_store.promote_pending_if_idle()
        return self.runner_status()

    def _merge_refreshed_account(self, raw_data: dict[str, Any], *, source: Any = None) -> dict[str, Any]:
        latest = unwrap_data(raw_data)
        if not latest:
            raise ValueError("Account refresh returned no data")
        with self._lock:
            if source is not None and source is not self._client:
                raise ValueError("Account changed during refresh")
            prev = dict(self._raw_account_data or {})
            if "user_info" in latest:
                merged = dict(latest)
                if "trained_chara_array" not in merged and "trained_chara" not in merged:
                    roster = prev.get("trained_chara_array", prev.get("trained_chara"))
                    if isinstance(roster, list):
                        merged["trained_chara_array"] = roster
                    for pkey in ("team_data_array", "trained_chara_favorite_array", "room_match_entry_chara_id_array"):
                        if pkey not in merged and isinstance(prev.get(pkey), list):
                            merged[pkey] = prev[pkey]
                elif "room_match_entry_chara_id_array" not in merged and isinstance(prev.get("room_match_entry_chara_id_array"), list):
                    merged["room_match_entry_chara_id_array"] = prev["room_match_entry_chara_id_array"]
                self._raw_account_loaded_at = time.monotonic()
                self._raw_account_utc_day = time.strftime("%Y-%m-%d", time.gmtime())
            else:
                merged = prev
                merged.pop("single_mode_chara_light", None)
                merged.pop("single_mode_chara", None)
                if "trained_chara_array" in latest or "trained_chara" in latest:
                    merged.pop("trained_chara_array", None)
                    merged.pop("trained_chara", None)
                merged.update(latest)
            self._apply_account_snapshot(merged)
            return merged

    def _utility_account(self, refresh: bool) -> dict[str, Any]:
        if refresh:
            self._assert_not_updating()
        acquired = refresh and self._auth_lock.acquire(blocking=False)
        try:
            if acquired:
                self._assert_not_updating()
            with self._lock:
                client = self._client
                raw = dict(self._raw_account_data) if isinstance(self._raw_account_data, dict) else None
            if client is None:
                raise ValueError("Not logged in")
            if refresh and (self.runner.running or self.dailies.running):
                raise CareerBusyError("Finish or stop the active run before refreshing account")
            if acquired and not self.runner.running and not self.dailies.running:
                raw = self._merge_refreshed_account(read_current_account(client), source=client)
            if raw is None:
                raise ValueError("No account data loaded")
            return raw
        finally:
            if acquired:
                self._auth_lock.release()

    def account_summary(self, *, refresh: bool = False) -> dict[str, Any]:
        raw_acc = self._utility_account(refresh)
        dashboard = self._account_view(self._dashboard_runner()) or self.catalog.format_account_status(raw_acc)
        summary = self.catalog.format_account_summary(raw_acc)
        vets = self.catalog.format_veterans(raw_acc)
        return {
            "ok": True,
            "account": dashboard,
            "summary": summary,
            "veterans": vets,
        }

    def collection_export(self, *, refresh: bool = False) -> dict[str, Any]:
        raw_acc = self._utility_account(refresh)
        payload = build_collection_export(raw_acc)
        return {
            "ok": True,
            "json": payload,
            "filename": export_filename({}, name="collection", suffix="umadump"),
            "counts": {
                "cards": len(payload.get("card_list") or []),
                "supports": len(payload.get("support_card_list") or []),
                "items": len(payload.get("item_list") or []),
            },
        }

    def veteran_roster(self, *, refresh: bool = False) -> dict[str, Any]:
        if not refresh:
            raw, rsession = self._cached_veterans_account()
            return self._roster_payload(raw, rsession)
        with self._auth_lock:
            self._assert_not_updating()
            raw, rsession = self._veterans_account(True)
            return self._roster_payload(raw, rsession)

    def _cached_veterans_account(self) -> tuple[dict[str, Any], str]:
        with self._lock:
            client = self._client
            raw_acc = dict(self._raw_account_data) if isinstance(self._raw_account_data, dict) else None
            rsession = self._roster_session
        if client is None:
            raise ValueError("Not logged in")
        if raw_acc is None:
            raise ValueError("No account data loaded")
        return unwrap_data(raw_acc), rsession

    def _roster_payload(self, raw: dict[str, Any], roster_session: str | None = None) -> dict[str, Any]:
        protected = _protected_veteran_reasons(raw)
        user_info = raw.get("user_info")
        account_vid = _positive_int(user_info.get("viewer_id")) if isinstance(user_info, dict) else 0
        fields = ("card_id", "factor_id_array", "factor_info_array", "win_saddle_id_array", "position_id")
        own = (*fields, "trained_chara_id", "rank_score", "scenario_id", "is_locked", "create_time",
              "rank", "wins", "rarity", "fans", "support_card_list")
        rows = []
        for vet in raw.get("trained_chara_array", raw.get("trained_chara")) or []:
            if not isinstance(vet, dict) or not vet.get("trained_chara_id"):
                continue
            row = {k: vet[k] for k in own if k in vet}
            tid = _positive_int(vet.get("trained_chara_id"))
            reason = protected.get(tid)
            owner_vid = _positive_int(vet.get("owner_viewer_id"))
            vet_vid = _positive_int(vet.get("viewer_id")) or account_vid
            if vet.get("is_locked") != 0:
                reason = "Locked"
            elif vet.get("use_type") != 0 or vet.get("is_saved") != 1:
                reason = "Unavailable"
            elif owner_vid > 0 and vet_vid > 0 and owner_vid != vet_vid:
                reason = "Unavailable"
            row["protected"] = reason
            row["parents"] = [
                {k: parent[k] for k in fields if k in parent}
                for parent in vet.get("succession_chara_array") or []
                if isinstance(parent, dict) and str(parent.get("position_id")) in ("10", "20")
            ]
            rows.append(row)
        if roster_session is None:
            with self._lock:
                roster_session = self._roster_session
        return {"ok": True, "veterans": rows, "roster_session": roster_session}

    def _apply_verified_trained_charas(self, client: Any, updated: list[dict[str, Any]]) -> tuple[dict[str, Any], str]:
        with self._lock:
            if client is not self._client:
                raise ValueError("Account changed during transfer")
            merged = dict(self._raw_account_data or {})
            merged["trained_chara_array"] = updated
            if "trained_chara" in merged:
                merged["trained_chara"] = updated
            self._raw_account_data = merged
            rsession = self._roster_session
        return unwrap_data(merged), rsession

    def transfer_veterans(self, body: dict[str, Any]) -> dict[str, Any]:
        requested = body.get("veterans")
        if body.get("confirmed") is not True or not isinstance(requested, list) or not requested:
            raise ValueError("Select and confirm veterans first")
        try:
            with self._auth_lock:
                self._assert_not_updating()
                with self._lock:
                    self._veterans_transfer_active += 1
                try:
                    return self._transfer_veterans_locked(body, requested)
                finally:
                    with self._lock:
                        self._veterans_transfer_active = max(0, self._veterans_transfer_active - 1)
        finally:
            self.catalog_store.promote_pending_if_idle()

    def _transfer_veterans_locked(self, body: dict[str, Any], requested: list[Any]) -> dict[str, Any]:
        with self._lock:
            client = self._client
            rsession = self._roster_session
        if not client or body.get("roster_session") != rsession:
            raise ValueError("Account changed. Refresh your roster.")
        if self.runner.running or self.dailies.running:
            raise CareerBusyError("Finish or stop the active run before transferring veterans")
        raw_before, before_session = self._veterans_account(True, sync_account=True)
        before = self._roster_payload(raw_before, before_session)
        current = {v["trained_chara_id"]: v for v in before["veterans"]}
        ids = []
        for item in requested:
            tid = item.get("trained_chara_id") if isinstance(item, dict) else None
            if type(tid) is not int or tid <= 0 or tid in ids or tid not in current:
                raise ValueError("Selection changed. Refresh your roster.")
            v = current[tid]
            if v["protected"] or any(v.get(k) != item.get(k) for k in ("card_id", "rank_score", "create_time")):
                raise ValueError("A selected veteran is protected or changed. Refresh your roster.")
            ids.append(tid)
        expected_ids = set(current.keys())
        transferred: list[int] = []
        partial_error: str | None = None
        raw_latest = raw_before
        latest_session = before_session
        batches = [ids[i : i + _TRANSFER_BATCH_SIZE] for i in range(0, len(ids), _TRANSFER_BATCH_SIZE)]
        for idx, batch in enumerate(batches):
            if idx > 0:
                timing = getattr(client, "timing", None)
                sleep_fn = getattr(client, "_sleep_interruptible", None)
                if timing is not None and callable(sleep_fn):
                    delay = 1.05
                    sample_fn = getattr(timing, "sample_retry_delay", None)
                    if callable(sample_fn):
                        delay = float(sample_fn(0.85, 1.45))
                    sleep_fn(delay)
            failure = None
            res = None
            try:
                res = client.call(
                    "trained_chara/remove",
                    {"trained_chara_id_array": batch},
                    retry_208=0,
                    retry_205=0,
                    transport_retries=0,
                    _ticket_refresh_budget=0,
                    _app_version_retry_budget=0,
                    _resource_version_retry_budget=0,
                    _transient_rc_budget=0,
                )
            except Exception as exc:
                failure = exc
                non_ambiguous = not getattr(exc, "ambiguous", False) and (
                    getattr(exc, "code", None) in (429, 101, 201, 203, 205, 501)
                    or getattr(exc, "recovery", None) == "abort"
                )
                if non_ambiguous:
                    if transferred:
                        partial_error = str(exc)
                        break
                    raise
            inner = unwrap_data(res) if isinstance(res, dict) else {}
            direct_updated = _valid_trained_chara_list(inner.get("trained_chara_array", inner.get("trained_chara")))
            if failure is None and direct_updated is not None:
                returned_ids = {row["trained_chara_id"] for row in direct_updated}
                if expected_ids - set(batch) - returned_ids:
                    raise ValueError("Transfer status unknown. Refresh your roster before trying again.")
                raw_latest, latest_session = self._apply_verified_trained_charas(client, direct_updated)
                batch_removed = [tid for tid in batch if tid not in returned_ids]
                transferred.extend(batch_removed)
                expected_ids = returned_ids
                if len(batch_removed) < len(batch):
                    break
                continue
            try:
                raw_after, after_session = self._veterans_account(True, sync_account=False)
            except Exception as exc:
                if failure is not None and not getattr(failure, "ambiguous", False):
                    if transferred:
                        partial_error = str(failure)
                        break
                    raise failure from exc
                raise ValueError("Transfer status unknown. Refresh your roster before trying again.") from exc
            after_payload = self._roster_payload(raw_after, after_session)
            remaining = {v["trained_chara_id"] for v in after_payload["veterans"]}
            if expected_ids - set(batch) - remaining:
                raise ValueError("Transfer status unknown. Refresh your roster before trying again.")
            raw_latest, latest_session = raw_after, after_session
            batch_removed = [tid for tid in batch if tid not in remaining]
            if failure is not None and not batch_removed and not transferred:
                raise ValueError("Transfer failed. All selected veterans are still on your roster.") from failure
            transferred.extend(batch_removed)
            expected_ids = remaining
            if failure is not None:
                partial_error = str(failure)
                break
            if len(batch_removed) < len(batch):
                break
        after = self._roster_payload(raw_latest, latest_session)
        after["transferred"] = transferred
        if partial_error:
            after["partial_error"] = partial_error
        return after

    def _veterans_account(self, refresh: bool, *, sync_account: bool = True) -> tuple[dict[str, Any], str]:
        with self._lock:
            client = self._client
            raw_acc = dict(self._raw_account_data) if isinstance(self._raw_account_data, dict) else None
            rsession = self._roster_session
        if client is None:
            raise ValueError("Not logged in")
        if refresh and (self.runner.running or self.dailies.running):
            raise CareerBusyError("Finish or stop the active run before refreshing veterans")
        if refresh and not self.runner.running and not self.dailies.running:
            if sync_account and callable(getattr(client, "refresh_account", None)):
                self._merge_refreshed_account(client.refresh_account(), source=client)
            res = client.load_trained_charas()
            inner = unwrap_data(res)
            updated = _valid_trained_chara_list(inner.get("trained_chara_array", inner.get("trained_chara")))
            if updated is None:
                raise ValueError("Could not verify roster")
            with self._lock:
                if client is not self._client:
                    raise ValueError("Account changed during refresh")
                merged = dict(self._raw_account_data or {})
                merged["trained_chara_array"] = updated
                if "trained_chara" in merged:
                    merged["trained_chara"] = updated
                for key in ("team_data_array", "trained_chara_favorite_array", "room_match_entry_chara_id_array"):
                    if isinstance(inner.get(key), list):
                        merged[key] = inner[key]
                self._raw_account_data = merged
                raw_acc = merged
                rsession = self._roster_session
        if raw_acc is None:
            raise ValueError("No account data loaded")
        return unwrap_data(raw_acc), rsession

    def veterans_export(self, *, refresh: bool = False) -> dict[str, Any]:
        if not refresh:
            raw, _ = self._cached_veterans_account()
            payload = build_veterans_export(raw)
        else:
            with self._auth_lock:
                self._assert_not_updating()
                raw, _ = self._veterans_account(True)
                payload = build_veterans_export(raw)
        return {
            "ok": True,
            "json": payload,
            "filename": export_filename({}, name="trained_chara_data", suffix="umadump"),
            "count": len(payload),
        }

    def career_archive_export(self) -> dict[str, Any]:
        export = self.runner.career_archive_export()
        if export is None:
            raise ValueError("No career archive captured in this session yet")
        return {"ok": True, **export}

    def race_replays_export(self) -> dict[str, Any]:
        export = self.runner.race_replays_export()
        return {"ok": True, **export}

    def dailies_status(self) -> dict[str, Any]:
        self.catalog_store.promote_pending_if_idle()
        snap = self.dailies.snapshot()
        settings = self.config.load_settings()
        snap["config"] = normalize_dailies_config(settings.get("dailies_config"))
        return {"ok": True, "dailies": snap}

    def set_dailies_config(self, body: dict[str, Any]) -> dict[str, Any]:
        self._assert_not_updating(settings_only=True)
        patch = body.get("config") if isinstance(body.get("config"), dict) else body
        if not isinstance(patch, dict):
            raise ValueError("Invalid dailies config payload")
        saved = self.config.set_dailies_config(patch)
        return {"ok": True, "dailies_config": saved}

    def start_dailies(self, body: dict[str, Any]) -> dict[str, Any]:
        self.catalog_store.promote_pending_if_idle()
        with self._auth_lock:
            self._assert_not_updating()
            with self._lock:
                client = self._client
                raw_acc = dict(self._raw_account_data) if isinstance(self._raw_account_data, dict) else None
                loaded_at = self._raw_account_loaded_at
                loaded_day = self._raw_account_utc_day
            if client is None:
                raise ValueError("Not logged in")
            if self.runner.running:
                raise CareerBusyError("Stop the career before running Dailies")
            if self.dailies.running:
                return {"ok": True, "already_running": True, "dailies": self.dailies.snapshot()}
            tasks = body.get("tasks") if isinstance(body, dict) else None
            effective_tasks = tasks if tasks is not None else "all"
            if not normalize_tasks(effective_tasks):
                raise ValueError("Select at least one daily task")
            patch = body.get("config") if isinstance(body.get("config"), dict) else None
            if patch is not None:
                cfg = self.config.set_dailies_config(patch)
            else:
                cfg = normalize_dailies_config(self.config.load_settings().get("dailies_config"))
            today_utc = time.strftime("%Y-%m-%d", time.gmtime())
            stale = (
                raw_acc is None
                or (loaded_at > 0.0 and (time.monotonic() - loaded_at) > 300.0)
                or (bool(loaded_day) and loaded_day != today_utc)
            )
            snap = self.dailies.start(
                client,
                tasks=effective_tasks,
                config=cfg,
                raw_account=raw_acc,
                on_account_refresh=lambda data: self._merge_refreshed_account(data, source=client),
                account_stale=stale,
            )
            return {"ok": True, "dailies": snap, "dailies_config": cfg}

    def stop_dailies(self) -> dict[str, Any]:
        self.dailies.stop()
        self.catalog_store.promote_pending_if_idle()
        return {"ok": True, "dailies": self.dailies.snapshot()}


    def _forget_device_state(self) -> None:
        with self._lock:
            self._device_state = None
        self.config.device_file.unlink(missing_ok=True)
        for backup in self.config.runtime_dir.glob("headless_device.json.old-*"):
            backup.unlink(missing_ok=True)

    def _forget_saved_token(self) -> None:
        self.config.refresh_file.unlink(missing_ok=True)
        self._forget_device_state()
        for backup in self.config.runtime_dir.glob("login-backup-*.tar.gz"):
            backup.unlink(missing_ok=True)

    def close(self) -> None:
        self.updater.close()
        self.catalog_store.close()
        self._teardown(forget_credentials=False)


def _make_handler_class(app_state: SweepyAppState) -> type[BaseHTTPRequestHandler]:
    class SweepyRequestHandler(BaseHTTPRequestHandler):
        server_version = "sweepy"
        sys_version = ""

        def log_message(self, format: str, *args: Any) -> None:
            return

        def _reject(self, reason: str) -> bool:
            self._send_json(403, {"ok": False, "error": reason})
            return False

        def _validate_local_request(self, *, is_post: bool = False) -> bool:
            host_vals = self.headers.get_all("Host") or []
            bound_port = int(getattr(self.server, "server_port", 0) or 0)
            if len(host_vals) != 1:
                return self._reject("Forbidden Host header")
            if bound_port > 0:
                if not _host_matches_bound_port(host_vals[0], bound_port):
                    return self._reject("Forbidden Host header")
            else:
                host_hdr = _host_without_port(host_vals[0])
                if not host_hdr or host_hdr not in _ALLOWED_LOCAL_HOSTS:
                    return self._reject("Forbidden Host header")
            if is_post:
                origin_vals = self.headers.get_all("Origin") or []
                if len(origin_vals) > 1:
                    return self._reject("Forbidden Origin header")
                origin = origin_vals[0] if origin_vals else ""
                if origin and not _origin_is_local(origin, bound_port=bound_port if bound_port > 0 else None):
                    return self._reject("Forbidden Origin header")
                fetch_vals = self.headers.get_all("Sec-Fetch-Site") or []
                if len(fetch_vals) > 1:
                    return self._reject("Cross-site request rejected")
                fetch_site = (fetch_vals[0] if fetch_vals else "").strip().casefold()
                if fetch_site and fetch_site not in _ALLOWED_FETCH_SITES:
                    return self._reject("Cross-site request rejected")
            return True

        def _validate_update_request(self, *, is_post: bool = False, require_token: bool = False) -> bool:
            host_vals = self.headers.get_all("Host") or []
            bound_port = int(getattr(self.server, "server_port", 0) or 0)
            if len(host_vals) != 1 or not _host_matches_bound_port(host_vals[0], bound_port):
                return self._reject("Forbidden Host header")
            fetch_vals = self.headers.get_all("Sec-Fetch-Site") or []
            if len(fetch_vals) > 1:
                return self._reject("Cross-site request rejected")
            fetch_site = (fetch_vals[0] if fetch_vals else "").strip().casefold()
            if fetch_site and fetch_site not in _ALLOWED_FETCH_SITES:
                return self._reject("Cross-site request rejected")
            if is_post:
                origin_vals = self.headers.get_all("Origin") or []
                if len(origin_vals) > 1:
                    return self._reject("Forbidden Origin header")
                origin = origin_vals[0] if origin_vals else ""
                if origin and not _origin_matches_bound_port(origin, bound_port):
                    return self._reject("Forbidden Origin header")
                media_type = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().casefold()
                if media_type != "application/json":
                    return self._reject("Content-Type must be application/json")
                if (self.headers.get("X-Sweepy-Update") or "").strip() != "1":
                    return self._reject("Missing update confirmation header")
                if require_token:
                    provided = (self.headers.get("X-Sweepy-Update-Token") or "").strip()
                    if not provided or not hmac.compare_digest(provided, app_state.update_token):
                        return self._reject("Invalid update token")
            return True

        def _send_bytes(
            self,
            status: int,
            content_type: str,
            data: bytes,
            *,
            cache_control: str = "no-store",
            extra_headers: dict[str, str] | None = None,
            close_after: bool = False,
            flush_now: bool = False,
        ) -> None:
            if close_after:
                self.close_connection = True
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", cache_control)
            if close_after:
                self.send_header("Connection", "close")
            for name, value in _SECURITY_HEADERS.items():
                self.send_header(name, value)
            if extra_headers:
                for name, value in extra_headers.items():
                    self.send_header(name, value)
            self.end_headers()
            try:
                if data:
                    self.wfile.write(data)
                if flush_now:
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                self.close_connection = True

        def _send_json(
            self,
            status: int,
            payload: dict[str, Any],
            *,
            close_after: bool = False,
            flush_now: bool = False,
        ) -> None:
            encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self._send_bytes(
                status,
                "application/json; charset=utf-8",
                encoded,
                close_after=close_after,
                flush_now=flush_now,
            )

        def _proxy_uql_translate(self, body: dict[str, Any]) -> None:
            payload = _build_uql_payload(body)
            cached_hit = app_state.uql_cache_get(payload)
            if cached_hit is not None:
                self._send_json(200, cached_hit)
                return
            api_key, wait_secs = app_state.uql_acquire_key_slot()
            if wait_secs < 0:
                self._send_json(401, {
                    "ok": False,
                    "error": "api_key_required",
                    "detail": "Add an API key for natural-language UQL. Raw UQL still works offline.",
                })
                return
            if wait_secs > 0:
                self._send_bytes(
                    429,
                    "application/json; charset=utf-8",
                    json.dumps({
                        "ok": False,
                        "error": "key_rate_limited",
                        "retry_after": wait_secs,
                        "detail": f"Wait {wait_secs}s before your next prompt.",
                    }, ensure_ascii=False).encode("utf-8"),
                    extra_headers={"Retry-After": str(wait_secs)},
                )
                return
            encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            req = UrlRequest(
                f"{app_state.uql_url}/v1/query",
                data=encoded,
                headers={
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "Authorization": f"Bearer {api_key}",
                    "User-Agent": _UQL_USER_AGENT,
                },
                method="POST",
            )
            try:
                with url_open(req, timeout=_UQL_TIMEOUT_SECONDS) as up:
                    raw = up.read(_UQL_MAX_RESPONSE_BYTES + 1)
                    if len(raw) > _UQL_MAX_RESPONSE_BYTES:
                        self._send_json(502, {"ok": False, "error": "uql_upstream", "detail": "UQL response too large."})
                        return
                    parsed = json.loads(raw.decode("utf-8"))
                    if not isinstance(parsed, dict):
                        self._send_json(502, {"ok": False, "error": "uql_upstream", "detail": "Invalid UQL response."})
                        return
                    app_state.uql_cache_put(payload, parsed)
                    self._send_json(200, _uql_trim_response(parsed))
            except HTTPError as exc:
                err_body = b""
                try:
                    try:
                        err_body = exc.read(8192)
                    except Exception:
                        err_body = b""
                    retry_hdr = str(exc.headers.get("Retry-After") or "") if exc.headers else ""
                    err_code = exc.code
                finally:
                    exc.close()
                status, err_payload, retry_after = _uql_upstream_error(err_code, err_body, retry_hdr)
                if status == 429 and retry_after > 0:
                    app_state.uql_sync_key_cooldown(api_key, retry_after)
                extra = {"Retry-After": str(retry_after)} if status == 429 and retry_after > 0 else None
                self._send_bytes(
                    status,
                    "application/json; charset=utf-8",
                    json.dumps(err_payload, ensure_ascii=False).encode("utf-8"),
                    extra_headers=extra,
                )
            except TimeoutError:
                self._send_json(504, {"ok": False, "error": "uql_timeout", "detail": "UQL translation timed out. Try a shorter prompt or raw UQL."})
            except URLError as exc:
                if isinstance(getattr(exc, "reason", None), TimeoutError):
                    self._send_json(504, {"ok": False, "error": "uql_timeout", "detail": "UQL translation timed out. Try a shorter prompt or raw UQL."})
                else:
                    self._send_json(502, {"ok": False, "error": "uql_offline", "detail": "Could not reach UQL translator. Raw UQL still works offline."})
            except Exception:
                self._send_json(502, {"ok": False, "error": "uql_upstream", "detail": "UQL translation failed. Raw UQL still works locally."})

        def _proxy_uql_stream(self, body: dict[str, Any]) -> None:
            payload = _build_uql_payload(body)
            cached_hit = app_state.uql_cache_get(payload)
            if cached_hit is not None:
                self._send_json(200, cached_hit)
                return
            api_key, wait_secs = app_state.uql_acquire_key_slot()
            if wait_secs < 0:
                self._send_json(401, {
                    "ok": False,
                    "error": "api_key_required",
                    "detail": "Add an API key for natural-language UQL. Raw UQL still works offline.",
                })
                return
            if wait_secs > 0:
                self._send_bytes(
                    429,
                    "application/json; charset=utf-8",
                    json.dumps({
                        "ok": False,
                        "error": "key_rate_limited",
                        "retry_after": wait_secs,
                        "detail": f"Wait {wait_secs}s before your next prompt.",
                    }, ensure_ascii=False).encode("utf-8"),
                    extra_headers={"Retry-After": str(wait_secs)},
                )
                return
            encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            req = UrlRequest(
                f"{app_state.uql_url}/v1/stream",
                data=encoded,
                headers={
                    "Content-Type": "application/json",
                    "Accept": "text/event-stream, application/json",
                    "Authorization": f"Bearer {api_key}",
                    "User-Agent": _UQL_USER_AGENT,
                },
                method="POST",
            )
            try:
                with url_open(req, timeout=_UQL_TIMEOUT_SECONDS) as up:
                    ctype = str(up.headers.get("Content-Type") or "").casefold()
                    if "application/json" in ctype:
                        raw = up.read(_UQL_MAX_RESPONSE_BYTES + 1)
                        if len(raw) > _UQL_MAX_RESPONSE_BYTES:
                            self._send_json(502, {"ok": False, "error": "uql_upstream", "detail": "UQL response too large."})
                            return
                        parsed = json.loads(raw.decode("utf-8"))
                        if not isinstance(parsed, dict):
                            self._send_json(502, {"ok": False, "error": "uql_upstream", "detail": "Invalid UQL response."})
                            return
                        app_state.uql_cache_put(payload, parsed)
                        self._send_json(200, _uql_trim_response(parsed))
                        return
                    self.close_connection = True
                    self.send_response(200)
                    self.send_header("Content-Type", "text/event-stream; charset=utf-8")
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("X-Accel-Buffering", "no")
                    self.send_header("Connection", "close")
                    for name, value in _SECURITY_HEADERS.items():
                        self.send_header(name, value)
                    self.end_headers()
                    total = 0
                    while True:
                        line = up.readline(65536)
                        if not line:
                            break
                        total += len(line)
                        if total > _UQL_MAX_RESPONSE_BYTES * 2:
                            break
                        out_line = line
                        skip_line = False
                        if line.startswith(b"data:"):
                            try:
                                ev = json.loads(line[5:].decode("utf-8"))
                                if isinstance(ev, dict) and ev.get("type") == "stage":
                                    skip_line = True
                                elif isinstance(ev, dict) and ev.get("type") == "done" and isinstance(ev.get("response"), dict):
                                    resp_obj = ev["response"]
                                    app_state.uql_cache_put(payload, resp_obj)
                                    trimmed_ev = {"type": "done", "response": _uql_trim_response(resp_obj)}
                                    out_line = ("data: " + json.dumps(trimmed_ev, ensure_ascii=False) + "\n").encode("utf-8")
                            except Exception:
                                out_line = line
                        if skip_line:
                            continue
                        try:
                            self.wfile.write(out_line)
                            self.wfile.flush()
                        except (BrokenPipeError, ConnectionResetError, OSError):
                            break
            except HTTPError as exc:
                err_body = b""
                try:
                    try:
                        err_body = exc.read(8192)
                    except Exception:
                        err_body = b""
                    retry_hdr = str(exc.headers.get("Retry-After") or "") if exc.headers else ""
                    err_code = exc.code
                finally:
                    exc.close()
                status, err_payload, retry_after = _uql_upstream_error(err_code, err_body, retry_hdr)
                if status == 429 and retry_after > 0:
                    app_state.uql_sync_key_cooldown(api_key, retry_after)
                extra = {"Retry-After": str(retry_after)} if status == 429 and retry_after > 0 else None
                self._send_bytes(
                    status,
                    "application/json; charset=utf-8",
                    json.dumps(err_payload, ensure_ascii=False).encode("utf-8"),
                    extra_headers=extra,
                )
            except TimeoutError:
                self._send_json(504, {"ok": False, "error": "uql_timeout", "detail": "UQL translation timed out. Try a shorter prompt or raw UQL."})
            except URLError as exc:
                if isinstance(getattr(exc, "reason", None), TimeoutError):
                    self._send_json(504, {"ok": False, "error": "uql_timeout", "detail": "UQL translation timed out. Try a shorter prompt or raw UQL."})
                else:
                    self._send_json(502, {"ok": False, "error": "uql_offline", "detail": "Could not reach UQL translator. Raw UQL still works offline."})
            except Exception:
                self._send_json(502, {"ok": False, "error": "uql_upstream", "detail": "UQL translation failed. Raw UQL still works locally."})

        def _send_index_html(self, path: Path) -> None:
            if not path.is_file():
                self._send_json(404, {"ok": False, "error": "Not found"})
                return
            html = path.read_text(encoding="utf-8")
            bid = app_state.boot_id
            html = html.replace('href="styles.css"', f'href="styles.css?v={bid}"')
            html = html.replace('src="uql.js"', f'src="uql.js?v={bid}" data-asset-src="uql.js"')
            html = html.replace('src="veterans.js"', f'src="veterans.js?v={bid}" data-asset-src="veterans.js"')
            html = html.replace('src="app.js"', f'src="app.js?v={bid}" data-asset-src="app.js"')
            self._send_bytes(200, "text/html; charset=utf-8", html.encode("utf-8"), cache_control="no-store")

        def _send_file(self, path: Path | None) -> None:
            target = path if (path is not None and path.is_file()) else None
            if target is None:
                self._send_json(404, {"ok": False, "error": "Not found"})
                return
            ext = target.suffix.lower()
            ctype = _MIME_OVERRIDES.get(ext) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            data = target.read_bytes()
            if ext in (".png", ".webp", ".woff2", ".svg", ".ico"):
                etag = f'W/"{app_state.boot_id}-{len(data)}"'
                if _etag_matches(self.headers.get("If-None-Match", ""), etag):
                    self.send_response(304)
                    self.send_header("Cache-Control", "no-cache")
                    self.send_header("ETag", etag)
                    for name, value in _SECURITY_HEADERS.items():
                        self.send_header(name, value)
                    self.end_headers()
                    return
                self._send_bytes(200, ctype, data, cache_control="no-cache", extra_headers={"ETag": etag})
                return
            self._send_bytes(200, ctype, data, cache_control="no-store")

        def _send_subdir_file(self, subdir: str, fname: str, ext: str) -> None:
            if not fname or "/" in fname or "\\" in fname or ".." in fname or not fname.endswith(ext):
                self._send_json(404, {"ok": False, "error": "Not found"})
                return
            base = (app_state.public_dir / subdir).resolve()
            cand = (base / fname).resolve()
            if not cand.is_relative_to(base):
                self._send_json(404, {"ok": False, "error": "Not found"})
                return
            self._send_file(cand)

        def _read_json_body(self) -> dict[str, Any]:
            if self.headers.get("Transfer-Encoding"):
                raise ValueError("chunked bodies unsupported")
            raw_len = self.headers.get("Content-Length", "0")
            if not raw_len.isdigit():
                raise ValueError("bad Content-Length")
            length = int(raw_len)
            if length <= 0:
                return {}
            if length > 2 * 1024 * 1024:
                raise ValueError("Request body exceeds 2 MiB limit")
            media_type = (self.headers.get("Content-Type") or "").split(";", 1)[0].strip().casefold()
            if media_type != "application/json":
                raise ValueError("Content-Type is not application/json")
            raw = self.rfile.read(length)
            if not raw:
                return {}
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                raise ValueError("body is not an object")
            return parsed

        def do_GET(self) -> None:
            target = urlsplit(self.path)
            path = target.path
            if path == "/api/health":
                if not self._validate_update_request(is_post=False):
                    return
                self._send_json(200, app_state.health_payload())
                return
            if path == "/api/update":
                if not self._validate_update_request(is_post=False):
                    return
                snap = app_state.updater.snapshot(trigger_background=False)
                restarting = snap.get("state") == STATE_RESTARTING
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "update": snap,
                        "update_token": app_state.update_token,
                        "catalog_version": app_state.current_catalog_version(),
                    },
                    close_after=restarting,
                    flush_now=restarting,
                )
                return
            if not self._validate_local_request(is_post=False):
                return

            if path in ("/", "/index.html"):
                self._send_index_html(app_state.public_dir / "index.html")
                return
            if path == "/styles.css":
                self._send_file(app_state.public_dir / "styles.css")
                return
            if path == "/uql.js" or path == "/api/uql" or path.startswith("/api/uql/"):
                if not sweepy_config.UQL_ENABLED:
                    self._send_json(403, {"ok": False, "error": "uql_sealed", "detail": "UQL is not available"})
                    return
                if path == "/uql.js":
                    self._send_file(app_state.public_dir / "uql.js")
                    return
            if path == "/veterans.js":
                self._send_file(app_state.public_dir / "veterans.js")
                return
            if path == "/data/lineage.json":
                self._send_file(app_state.catalog_store.resolve_path("data/lineage.json", web_only=True))
                return
            if path == "/app.js":
                self._send_file(app_state.public_dir / "app.js")
                return
            if path == "/grimoire-shader.js":
                self._send_file(app_state.public_dir / "grimoire-shader.js")
                return
            if path == "/sweepy3.webp":
                self._send_file(app_state.public_dir / "sweepy3.webp")
                return
            if path == "/sweepy-gm.webp":
                self._send_file(app_state.public_dir / "sweepy-gm.webp")
                return
            if path == "/sweepy-gl.webp":
                self._send_file(app_state.public_dir / "sweepy-gl.webp")
                return
            if path.startswith("/fonts/"):
                self._send_subdir_file("fonts", path[7:], ".woff2")
                return
            if path.startswith("/chara/"):
                self._send_subdir_file("chara", path[7:], ".png")
                return
            if path.startswith("/assets/parent/races/"):
                self._send_subdir_file("assets/parent/races", path[21:], ".webp")
                return
            if path.startswith("/assets/parent/icons/"):
                self._send_subdir_file("assets/parent/icons", path[21:], ".webp")
                return
            if path.startswith("/assets/sweepy_art/"):
                self._send_subdir_file("assets/sweepy_art", path[19:], ".webp")
                return
            if path == "/data/portrait_manifest.json":
                self._send_file(app_state.public_dir / "data" / "portrait_manifest.json")
                return
            if path == "/data/parent_races.json":
                self._send_file(app_state.catalog_store.resolve_path("data/parent_races.json", web_only=True))
                return
            if path == "/data/parent_skills.json":
                self._send_file(app_state.catalog_store.resolve_path("data/parent_skills.json", web_only=True))
                return
            if path == "/data/parent_events.json":
                self._send_file(app_state.catalog_store.resolve_path("data/parent_events.json", web_only=True))
                return
            if path in ("/sweepy2.png", "/favicon.ico"):
                self._send_file(app_state.public_dir / "sweepy2.png")
                return
            try:
                if path == "/api/session":
                    fetch_vals = self.headers.get_all("Sec-Fetch-Site") or []
                    if len(fetch_vals) > 1:
                        self._reject("Cross-site request rejected")
                        return
                    fetch_site = (fetch_vals[0] if fetch_vals else "").strip().casefold()
                    if fetch_site and fetch_site not in _ALLOWED_FETCH_SITES:
                        self._reject("Cross-site request rejected")
                        return
                    fresh = parse_qs(target.query).get("fresh") == ["1"]
                    self._send_json(200, app_state.session_payload(refresh=fresh))
                    return
                if path == "/api/skills/meta":
                    from sweepy.skill_shop import terminal_skill_meta

                    self._send_json(200, {"ok": True, "meta": terminal_skill_meta()})
                    return
                if path == "/api/career/runner":
                    self._send_json(200, app_state.runner_status())
                    return
                if path == "/api/career/final-turn-export":
                    export = app_state.final_turn_export()
                    if parse_qs(target.query).get("download") == ["1"]:
                        safe_name = str(export.get("filename") or "umadump.json").replace('"', "").replace(";", "")
                        raw_json = json.dumps(export["json"], indent=2, ensure_ascii=False).encode("utf-8")
                        self._send_bytes(
                            200,
                            "application/json; charset=utf-8",
                            raw_json,
                            extra_headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
                        )
                        return
                    self._send_json(200, export)
                    return
                if path == "/api/utilities/veterans":
                    qs = parse_qs(target.query)
                    if not sweepy_config.UQL_ENABLED and any(
                        str(v).strip() for k in ("uql", "query") for v in qs.get(k, [])
                    ):
                        self._send_json(403, {"ok": False, "error": "uql_sealed", "detail": "UQL is not available"})
                        return
                    fresh = qs.get("fresh") == ["1"]
                    self._send_json(200, app_state.veteran_roster(refresh=fresh))
                    return
                if path == "/api/account/summary":
                    fresh = parse_qs(target.query).get("fresh") == ["1"]
                    self._send_json(200, app_state.account_summary(refresh=fresh))
                    return
                if path == "/api/utilities/dailies":
                    self._send_json(200, app_state.dailies_status())
                    return
                if path in (
                    "/api/export/collection",
                    "/api/export/veterans",
                    "/api/export/career",
                    "/api/export/replays",
                ):
                    qs = parse_qs(target.query)
                    fresh = qs.get("fresh") == ["1"]
                    if path == "/api/export/collection":
                        export = app_state.collection_export(refresh=fresh)
                    elif path == "/api/export/veterans":
                        export = app_state.veterans_export(refresh=fresh)
                    elif path == "/api/export/career":
                        export = app_state.career_archive_export()
                    else:
                        export = app_state.race_replays_export()
                    if qs.get("download") == ["1"]:
                        safe_name = str(export.get("filename") or "umadump.json").replace('"', "").replace(";", "")
                        raw_json = json.dumps(export["json"], indent=2, ensure_ascii=False).encode("utf-8")
                        self._send_bytes(
                            200,
                            "application/json; charset=utf-8",
                            raw_json,
                            extra_headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
                        )
                        return
                    self._send_json(200, export)
                    return
            except UpdateBusyError as exc:
                self._send_json(409, {"ok": False, "error": "update_in_progress", "detail": str(exc)})
                return
            except CareerBusyError as exc:
                self._send_json(409, {"ok": False, "error": "career_running", "detail": str(exc)})
                return
            except BrainAPIError as exc:
                self._send_json(502, {"ok": False, "error": str(exc)})
                return
            except Exception as exc:
                status = 429 if getattr(exc, "code", None) == 429 else 400
                self._send_json(status, {"ok": False, "error": str(exc)})
                return

            self._send_json(404, {"ok": False, "error": f"Unknown route: {path}"})

        def _send_auth_payload(self, payload: dict[str, Any]) -> None:
            if payload.get("error") == "steam_unavailable":
                status = 503
            elif payload.get("ok") is False:
                status = 400
            else:
                status = 200
            self._send_json(status, payload)

        def do_POST(self) -> None:
            path = urlsplit(self.path).path
            if path.startswith("/api/update/"):
                require_tok = path in ("/api/update/apply", "/api/update/cancel")
                if not self._validate_update_request(is_post=True, require_token=require_tok):
                    return
                try:
                    body = self._read_json_body()
                    if path == "/api/update/check":
                        force_flag = bool(body.get("force", False))
                        app_state.catalog_store.trigger_background_check(force=force_flag)
                        status, snap = app_state.updater.request_check(
                            force=force_flag,
                            user_initiated=True,
                        )
                        self._send_json(
                            status,
                            {
                                "ok": True,
                                "update": snap,
                                "update_token": app_state.update_token,
                                "catalog_version": app_state.current_catalog_version(),
                            },
                        )
                        return
                    if path == "/api/update/apply":
                        if body.get("confirm") is not True:
                            self._send_json(
                                400,
                                {
                                    "ok": False,
                                    "error": "confirm_required",
                                    "detail": "Explicit update confirmation is required.",
                                },
                            )
                            return
                        expected_target = str(body.get("expected_target") or "").strip() or None
                        status, payload = app_state.updater.request_apply(expected_target=expected_target)
                        if status in (200, 202):
                            payload["update_token"] = app_state.update_token
                        self._send_json(
                            status,
                            payload,
                            close_after=(status in (200, 202)),
                            flush_now=(status in (200, 202)),
                        )
                        return
                    if path == "/api/update/dismiss":
                        snap = app_state.updater.dismiss(str(body.get("target_id") or ""))
                        self._send_json(200, {"ok": True, "update": snap})
                        return
                    if path == "/api/update/cancel":
                        status, payload = app_state.updater.cancel()
                        self._send_json(status, payload)
                        return
                except ValueError as exc:
                    redacted = _redact_for_log(str(exc), Path(__file__).resolve().parent.parent)
                    self._send_json(400, {"ok": False, "error": redacted})
                    return
                except Exception as exc:
                    redacted = _redact_for_log(str(exc), Path(__file__).resolve().parent.parent)
                    print(f"sweepy: update route error: {redacted}", file=sys.stderr)
                    self._send_json(
                        500,
                        {
                            "ok": False,
                            "error": "internal_error",
                            "detail": "An unexpected error occurred.",
                        },
                    )
                    return
                self._send_json(404, {"ok": False, "error": f"Unknown route: {path}"})
                return

            if not self._validate_local_request(is_post=True):
                return
            if not sweepy_config.UQL_ENABLED and (path == "/api/uql" or path.startswith("/api/uql/")):
                self._send_json(403, {"ok": False, "error": "uql_sealed", "detail": "UQL is not available"})
                return
            try:
                body = self._read_json_body()
                if path.startswith("/api/auth/") and (app_state.runner.running or app_state.dailies.running):
                    raise CareerBusyError("Finish or stop the active run before changing accounts")
                if path == "/api/config/brain":
                    self._send_json(200, app_state.configure_brain(body))
                    return
                if path == "/api/auth/credentials/start":
                    self._send_auth_payload(app_state.credentials_start(body))
                    return
                if path == "/api/auth/credentials/code":
                    self._send_auth_payload(app_state.credentials_submit_code(body))
                    return
                if path == "/api/auth/credentials/poll":
                    self._send_auth_payload(app_state.qr_poll(body))
                    return
                if path == "/api/auth/qr/start":
                    self._send_auth_payload(app_state.qr_start())
                    return
                if path == "/api/auth/qr/poll":
                    self._send_auth_payload(app_state.qr_poll(body))
                    return
                if path == "/api/auth/finalize":
                    self._send_auth_payload(app_state.finalize_steam_login())
                    return
                if path == "/api/auth/restore":
                    self._send_auth_payload(app_state.restore_session(body))
                    return
                if path == "/api/logout":
                    self._send_json(200, app_state.logout())
                    return
                if path == "/api/settings/turn-delay":
                    self._send_json(200, app_state.set_turn_delay(body))
                    return
                if path == "/api/settings/mode":
                    self._send_json(200, app_state.set_mode_selection(body))
                    return
                if path == "/api/settings/cm":
                    self._send_json(200, app_state.set_cm_config(body))
                    return
                if path == "/api/settings/parent":
                    self._send_json(200, app_state.set_parent_config(body))
                    return
                if path == "/api/settings/score":
                    self._send_json(200, app_state.set_score_config(body))
                    return
                if path == "/api/settings/loop":
                    self._send_json(200, app_state.set_loop_config(body))
                    return
                if path == "/api/career/runner/burn_clocks":
                    self._send_json(200, app_state.set_burn_clocks(body))
                    return
                if path == "/api/career/run":
                    self._send_json(200, app_state.start_career_run(body))
                    return
                if path == "/api/career/runner/stop":
                    self._send_json(200, app_state.stop_runner())
                    return
                if path == "/api/utilities/veterans/transfer":
                    if not sweepy_config.UQL_ENABLED and any(
                        str(body.get(k) or "").strip() for k in ("uql", "query")
                    ):
                        self._send_json(403, {"ok": False, "error": "uql_sealed", "detail": "UQL is not available"})
                        return
                    self._send_json(200, app_state.transfer_veterans(body))
                    return
                if path == "/api/utilities/dailies/config":
                    self._send_json(200, app_state.set_dailies_config(body))
                    return
                if path == "/api/utilities/dailies/run":
                    self._send_json(200, app_state.start_dailies(body))
                    return
                if path == "/api/utilities/dailies/stop":
                    self._send_json(200, app_state.stop_dailies())
                    return
                if path == "/api/uql/translate":
                    self._proxy_uql_translate(body)
                    return
                if path == "/api/uql/stream":
                    self._proxy_uql_stream(body)
                    return
            except UpdateBusyError as exc:
                self._send_json(409, {"ok": False, "error": "update_in_progress", "detail": str(exc)})
                return
            except CareerBusyError as exc:
                self._send_json(409, {"ok": False, "error": "career_running", "detail": str(exc)})
                return
            except ModeSealedError as exc:
                self._send_json(403, {"ok": False, "error": "mode_sealed", "detail": str(exc)})
                return
            except BrainAPIError as exc:
                self._send_json(502, {"ok": False, "online": False, "error": str(exc)})
                return
            except ValueError as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
                return
            except Exception as exc:
                status = 429 if getattr(exc, "code", None) == 429 else 400
                self._send_json(status, {"ok": False, "error": str(exc)})
                return

            self._send_json(404, {"ok": False, "error": f"Unknown route: {path}"})

    return SweepyRequestHandler


def _run_quiet(args: list[str]) -> str:
    kwargs: dict[str, Any] = {"capture_output": True, "text": True, "timeout": 5.0}
    if os.name == "nt":
        kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        done = subprocess.run(args, **kwargs)
    except (OSError, subprocess.SubprocessError):
        return ""
    return done.stdout or ""


def _proc_table_pids(port: int) -> list[int]:
    inodes: set[str] = set()
    for table in ("/proc/net/tcp", "/proc/net/tcp6"):
        try:
            rows = Path(table).read_text(encoding="utf-8").splitlines()[1:]
        except OSError:
            continue
        for row in rows:
            fields = row.split()
            if len(fields) < 10 or fields[3] != "0A":
                continue
            try:
                local_port = int(fields[1].rsplit(":", 1)[1], 16)
            except (IndexError, ValueError):
                continue
            if local_port == port:
                inodes.add(fields[9])
    if not inodes:
        return []
    pids: list[int] = []
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            handles = list((entry / "fd").iterdir())
        except OSError:
            continue
        for handle in handles:
            try:
                target = os.readlink(handle)
            except OSError:
                continue
            if target.startswith("socket:[") and target[8:-1] in inodes:
                pids.append(int(entry.name))
                break
    return pids


def _listener_pids(port: int) -> list[int]:
    if os.name == "nt":
        found: set[int] = set()
        for line in _run_quiet(["netstat", "-ano"]).splitlines():
            fields = line.split()
            if len(fields) < 5 or fields[0].upper() != "TCP" or fields[3].upper() != "LISTENING":
                continue
            if fields[1].rsplit(":", 1)[-1] == str(port) and fields[4].isdigit():
                found.add(int(fields[4]))
        return sorted(found)
    if Path("/proc/net/tcp").exists():
        return _proc_table_pids(port)
    listed = _run_quiet(["lsof", "-nP", f"-iTCP:{port}", "-sTCP:LISTEN", "-t"])
    return sorted({int(value) for value in listed.split() if value.isdigit()})


def _is_sweepy_process(pid: int) -> bool:
    if os.name == "nt":
        command = _run_quiet([
            "powershell", "-NoProfile", "-Command",
            f"(Get-CimInstance Win32_Process -Filter 'ProcessId={pid}').CommandLine",
        ])
        return "sweepy" in command.lower()
    cmdline_path = Path(f"/proc/{pid}/cmdline")
    if cmdline_path.exists():
        try:
            cmdline = cmdline_path.read_bytes().replace(b"\x00", b" ").lower()
        except OSError:
            return False
        try:
            cwd = str(Path(f"/proc/{pid}/cwd").resolve()).lower()
        except OSError:
            cwd = ""
        return b"sweepy" in cmdline or (b"main.py" in cmdline and "sweepy" in cwd)
    return "sweepy" in _run_quiet(["ps", "-p", str(pid), "-o", "command="]).lower()


def _terminate(pid: int, *, force: bool) -> None:
    if os.name == "nt":
        args = ["taskkill", "/PID", str(pid)] + (["/F"] if force else [])
        try:
            subprocess.run(
                args,
                capture_output=True,
                timeout=10.0,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except (OSError, subprocess.SubprocessError):
            return
        return
    try:
        os.kill(pid, signal.SIGKILL if force else signal.SIGTERM)
    except OSError:
        return


def _port_released(port: int, timeout: float) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not _listener_pids(port):
            return True
        time.sleep(0.1)
    return False


def _reclaim_port(port: int, *, expected_pid: int | None = None) -> bool:
    victims = [
        pid for pid in _listener_pids(port)
        if pid != os.getpid() and (
            (expected_pid is not None and pid == expected_pid)
            or _is_sweepy_process(pid)
        )
    ]
    if not victims:
        return False
    for pid in victims:
        _terminate(pid, force=False)
    if not _port_released(port, 3.0):
        for pid in victims:
            _terminate(pid, force=True)
        if not _port_released(port, 2.0):
            return False
    print("Stopped existing Sweepy process", file=sys.stderr, flush=True)
    return True


def _is_addr_in_use(exc: OSError) -> bool:
    wsa_in_use = getattr(errno, "WSAEADDRINUSE", 10048)
    return exc.errno in (errno.EADDRINUSE, wsa_in_use) or getattr(exc, "winerror", None) == 10048


class _LocalThreadingHTTPServer(ThreadingHTTPServer):
    block_on_close = False
    daemon_threads = True
    allow_reuse_address = os.name != "nt"


def _bind_local(
    host: str,
    port: int,
    handler_cls: type[BaseHTTPRequestHandler],
    *,
    restarted: bool = False,
    expected_pid: int | None = None,
) -> ThreadingHTTPServer:
    attempts = _RESTART_BIND_ATTEMPTS if restarted else 2
    delay = _RESTART_BIND_DELAY_SECONDS if restarted else 0.1
    last_exc: OSError | None = None
    for idx in range(attempts):
        try:
            return _LocalThreadingHTTPServer((host, port), handler_cls)
        except OSError as exc:
            if not _is_addr_in_use(exc):
                raise
            last_exc = exc
            if idx + 1 < attempts:
                time.sleep(delay)
    if not _reclaim_port(port, expected_pid=expected_pid):
        holders = ", ".join(str(pid) for pid in _listener_pids(port)) or "unknown"
        raise OSError(errno.EADDRINUSE, f"port {port} is held by another process (pid {holders})") from last_exc
    for idx in range(5):
        try:
            return _LocalThreadingHTTPServer((host, port), handler_cls)
        except OSError as exc:
            if not _is_addr_in_use(exc) or idx == 4:
                raise
            time.sleep(0.1)
    raise OSError(errno.EADDRINUSE, f"port {port} remained busy after reclaim") from last_exc


class SweepyWebServer:
    def __init__(
        self,
        host: str = "127.0.0.1",
        port: int = 1616,
        *,
        app_state: SweepyAppState | None = None,
        config: RuntimeConfig | None = None,
        public_dir: Path | str | None = None,
        restarted: bool = False,
        expected_parent_pid: int | None = None,
        auto_update_check: bool = False,
        runtime_dir_arg: str | None = None,
        api_url_arg: str | None = None,
    ) -> None:
        self.state = (
            app_state
            if app_state is not None
            else SweepyAppState(config=config, public_dir=public_dir, auto_update_check=auto_update_check)
        )
        handler_cls = _make_handler_class(self.state)
        self.httpd = _bind_local(
            host,
            int(port),
            handler_cls,
            restarted=restarted,
            expected_pid=expected_parent_pid,
        )
        self.host = str(self.httpd.server_address[0])
        self.port = int(self.httpd.server_address[1])
        self._close_lock = threading.Lock()
        self._closed = False
        self._pending_restart: dict[str, Any] | None = None

        cli_args = ["--port", str(self.port), "--no-browser"]
        if runtime_dir_arg:
            cli_args.extend(["--runtime-dir", str(Path(runtime_dir_arg).expanduser().resolve())])
        if api_url_arg:
            cli_args.extend(["--api-url", str(api_url_arg)])
        restart_cmd = [os.path.abspath(sys.executable), "-m", "sweepy.cli", *cli_args]
        self.state.updater.configure_restart(
            port=self.port,
            restart_cmd=restart_cmd,
            cli_args=cli_args,
            restart_callback=self.request_restart,
        )

    @property
    def url(self) -> str:
        return f"http://{self.host}:{self.port}"

    @property
    def pending_restart(self) -> dict[str, Any] | None:
        with self._close_lock:
            return dict(self._pending_restart) if isinstance(self._pending_restart, dict) else None

    def request_restart(self, plan: dict[str, Any]) -> None:
        with self._close_lock:
            if self._closed or self._pending_restart is not None:
                return
            self._pending_restart = dict(plan)
        self.state._restarting_flag = True

        def _trigger() -> None:
            time.sleep(_RESTART_FLUSH_GRACE_SECONDS)
            self.stop_serving()

        threading.Thread(target=_trigger, name="sweepy-restart-trigger", daemon=True).start()

    def serve_forever(self) -> None:
        self.httpd.serve_forever(poll_interval=0.1)

    def stop_serving(self) -> None:
        self.httpd.shutdown()

    def close(self) -> None:
        with self._close_lock:
            if self._closed:
                return
            self._closed = True
        try:
            self.httpd.server_close()
        finally:
            self.state.close()

    def shutdown(self) -> None:
        try:
            self.stop_serving()
        finally:
            self.close()

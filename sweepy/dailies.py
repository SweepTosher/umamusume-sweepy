from __future__ import annotations

import json
import random
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from sweepy.catalog import item_count
from sweepy.config import DEFAULT_DAILIES_CONFIG, normalize_dailies_config
from sweepy.stripper import unwrap_data

ALL_DAILY_TASKS: tuple[str, ...] = (
    "daily_races",
    "daily_legend_race",
    "club",
    "team_stadium",
)

TASK_LABELS: dict[str, str] = {
    "daily_races": "Daily Races",
    "daily_legend_race": "Legend Race",
    "club": "Club",
    "team_stadium": "Team Trials",
}

SHOE_NAMES: dict[int, str] = {
    1: "Sprint",
    4: "Mile",
    7: "Medium",
    10: "Long",
    13: "Dirt",
}

_TERMINAL_DAILY_CODES = frozenset(
    {
        101,
        104,
        203,
        206,
        209,
        210,
        211,
        212,
        215,
        216,
        338,
        703,
        704,
        705,
        706,
        708,
        709,
        917,
        1203,
        1204,
        1205,
        1206,
        1207,
        2004,
        2505,
        2512,
        7001,
        8001,
        90001,
        90002,
        99999,
    }
)
_RELOGIN_DAILY_CODES = frozenset({201, 202, 217, 1503})
_TASK_LOCAL_ABORT_CODES = frozenset({500} | (set(range(900, 968)) - {917}))
_EMPTY_TEAM_STADIUM_OPPONENT: dict[str, Any] = {
    "strength": 0,
    "opponent_viewer_id": 0,
    "evaluation_point": 0,
    "user_info": None,
    "team_data_array": None,
    "trained_chara_array": None,
    "winning_reward_guarantee_status": 0,
}


def _server_utc_str(client: Any) -> str:
    fn = getattr(client, "server_time_now", None)
    ts = float(fn()) if callable(fn) else time.time()
    return time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(ts))


def _resolve_running_style(cfg: dict[str, Any], vet: dict[str, Any] | None) -> int:
    style = _as_int(cfg.get("running_style")) or _as_int((vet or {}).get("running_style"), 2)
    if style == 5:
        return 1
    return style if 1 <= style <= 4 else 2


def _find_ticket_balance(fresh: dict[str, Any], item_id: int) -> int:
    for key in ("user_item", "user_item_array", "item_list"):
        items = fresh.get(key)
        if isinstance(items, dict):
            if _as_int(items.get("item_id")) == item_id:
                raw_num = items.get("number")
                return -1 if raw_num is None else max(0, _as_int(raw_num, -1))
        elif isinstance(items, list):
            for entry in items:
                if isinstance(entry, dict) and _as_int(entry.get("item_id")) == item_id:
                    raw_num = entry.get("number")
                    return -1 if raw_num is None else max(0, _as_int(raw_num, -1))
            if key == "item_list" or items:
                return 0
    return -1


def _pending_legend_stage(pending: dict[str, Any], default: int = -1) -> int:
    if pending.get("state") is not None:
        return _as_int(pending.get("state"), default)
    nested = pending.get("daily_legend_race_playing_info")
    if isinstance(nested, dict) and nested.get("state") is not None:
        return _as_int(nested.get("state"), default)
    return default


def _extract_circle_cooldown(
    my_id: int,
    *sources: dict[str, Any],
) -> str:
    for src in sources:
        if not isinstance(src, dict):
            continue
        users = src.get("circle_user_array")
        if isinstance(users, list):
            for entry in users:
                if isinstance(entry, dict) and _as_int(entry.get("viewer_id")) == my_id:
                    val = str(entry.get("item_request_end_time") or "").strip()
                    if val:
                        return val
        cuser = src.get("circle_user")
        if isinstance(cuser, dict):
            val = str(cuser.get("item_request_end_time") or "").strip()
            if val:
                return val
        cdata = src.get("circle_data")
        if isinstance(cdata, dict) and isinstance(cdata.get("circle_user"), dict):
            val = str(cdata["circle_user"].get("item_request_end_time") or "").strip()
            if val:
                return val
        direct = str(src.get("item_request_end_time") or "").strip()
        if direct:
            return direct
    return ""


class _StopDailies(Exception):
    pass


def _as_int(raw: Any, default: int = 0) -> int:
    if isinstance(raw, bool) or raw is None:
        return default
    if isinstance(raw, int):
        return raw
    try:
        return int(raw)
    except (TypeError, ValueError):
        return default


def read_current_account(client: Any, *, relogin: bool = False) -> dict[str, Any]:
    refresh = getattr(client, "refresh_account", None)
    if not callable(refresh):
        return client.login(read_info=False)
    return client.login(max_retries=0, read_info=False) if relogin else refresh()


def _item_amount(client: Any, raw_account: dict[str, Any] | None, item_id: int) -> int:
    imap = getattr(client, "item_map", None)
    if isinstance(imap, dict) and item_id in imap:
        return max(0, _as_int(imap.get(item_id), 0))
    data = unwrap_data(raw_account or {})
    items = data.get("item_list") or data.get("user_item_array") or data.get("user_item") or []
    return max(0, item_count(items, item_id))


def _sync_shoes_from_account(client: Any, fresh_account: dict[str, Any], stock: dict[int, int]) -> None:
    data = unwrap_data(fresh_account)
    imap = getattr(client, "item_map", None)
    if isinstance(data.get("item_list"), list):
        for iid in SHOE_NAMES:
            stock[iid] = 0
    for key in ("user_item", "user_item_array", "item_list", "item_info_array", "update_item_array", "current_item_data_array"):
        items = data.get(key)
        if isinstance(items, dict):
            iid = _as_int(items.get("item_id"))
            if iid in SHOE_NAMES and items.get("number") is not None:
                val = max(0, _as_int(items.get("number")))
                stock[iid] = val
                if isinstance(imap, dict):
                    imap[iid] = val
            continue
        if not isinstance(items, list):
            continue
        for entry in items:
            if not isinstance(entry, dict):
                continue
            iid = _as_int(entry.get("item_id"))
            if iid in SHOE_NAMES and entry.get("number") is not None:
                val = max(0, _as_int(entry.get("number")))
                stock[iid] = val
                if isinstance(imap, dict):
                    imap[iid] = val
    for iid in SHOE_NAMES:
        if isinstance(imap, dict) and iid in imap:
            stock[iid] = max(0, _as_int(imap.get(iid)))


_LEGENDS_LOCK = threading.RLock()
_LEGENDS_CACHE_KEY: tuple[str, int, int, int] | None = None
_LEGENDS_CACHE_VAL: list[dict[str, Any]] = []
_BUNDLED_LEGENDS_PATH = Path(__file__).parent / "data" / "daily_legends.json"


def clear_daily_legends_cache() -> None:
    global _LEGENDS_CACHE_KEY, _LEGENDS_CACHE_VAL
    with _LEGENDS_LOCK:
        _LEGENDS_CACHE_KEY = None
        _LEGENDS_CACHE_VAL = []


def get_daily_legends() -> list[dict[str, Any]]:
    global _LEGENDS_CACHE_KEY, _LEGENDS_CACHE_VAL
    from sweepy.catalog_store import resolve_catalog_file

    path = resolve_catalog_file("daily_legends.json")
    if not path.is_file():
        path = _BUNDLED_LEGENDS_PATH
    try:
        st = path.stat()
        key = (str(path), int(st.st_mtime_ns), int(st.st_size), int(getattr(st, "st_ino", 0)))
    except OSError:
        key = (str(path), 0, 0, 0)
    with _LEGENDS_LOCK:
        if _LEGENDS_CACHE_KEY == key and _LEGENDS_CACHE_VAL:
            return [dict(r) for r in _LEGENDS_CACHE_VAL]
    loaded: list[dict[str, Any]] | None = None
    from_fallback = False
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, list) and raw:
            rows = [dict(r) for r in raw if isinstance(r, dict) and r.get("id") is not None]
            if rows:
                loaded = rows
    except (OSError, ValueError, TypeError):
        loaded = None
    if loaded is None and path != _BUNDLED_LEGENDS_PATH:
        from_fallback = True
        try:
            raw = json.loads(_BUNDLED_LEGENDS_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                loaded = [dict(r) for r in raw if isinstance(r, dict) and r.get("id") is not None]
        except (OSError, ValueError, TypeError):
            loaded = []
    if loaded is None:
        loaded = []
    if not from_fallback and loaded and key[2] > 0:
        with _LEGENDS_LOCK:
            _LEGENDS_CACHE_KEY = key
            _LEGENDS_CACHE_VAL = [dict(r) for r in loaded]
    return [dict(r) for r in loaded]


DAILY_LEGENDS = get_daily_legends()


def _pick_veteran(
    raw_account: dict[str, Any], ground: str, distance: int, opponent_id: int = 0,
) -> dict[str, Any] | None:
    data = unwrap_data(raw_account)
    vets = data.get("trained_chara_array")
    if not isinstance(vets, list):
        vets = data.get("trained_chara") or []
    category = "short" if distance <= 1400 else "mile" if distance <= 1800 else "middle" if distance <= 2400 else "long"
    eligible = (
        v for v in vets
        if isinstance(v, dict) and _as_int(v.get("trained_chara_id")) > 0
        and (not opponent_id or (_as_int(v.get("card_id")) // 100 or _as_int(v.get("chara_id"))) not in (0, opponent_id))
        and _as_int(v.get(f"proper_ground_{ground}")) in (7, 8)
        and _as_int(v.get(f"proper_distance_{category}")) in (7, 8)
    )
    return max(eligible, key=lambda v: (_as_int(v.get("rank_score")), _as_int(v["trained_chara_id"])), default=None)


def _select_opponent(offers: list[dict[str, Any]], wanted_strength: int) -> dict[str, Any]:
    for offer in offers:
        if _as_int(offer.get("strength")) == wanted_strength:
            return offer
    ranked = sorted(
        offers,
        key=lambda o: (abs(_as_int(o.get("strength"), 2) - wanted_strength), _as_int(o.get("strength"), 2)),
    )
    return ranked[0]


def normalize_tasks(raw_tasks: Any) -> list[str]:
    if raw_tasks is None or raw_tasks == "all":
        return list(ALL_DAILY_TASKS)
    if isinstance(raw_tasks, str):
        items = [s.strip().lower() for s in raw_tasks.split(",") if s.strip()]
    elif isinstance(raw_tasks, (list, tuple)):
        items = [str(s or "").strip().lower() for s in raw_tasks]
    else:
        return []
    wanted = {item for item in items if item in TASK_LABELS}
    return [t for t in ALL_DAILY_TASKS if t in wanted]


@dataclass
class _TrialProgress:
    played: int = 0
    wins: int = 0
    pending: bool = False
    snapshot: dict[str, Any] | None = None

    def settle(self, result):
        if self.pending:
            self.played += 1
            if _as_int(result.get("final_win_type")) == 1:
                self.wins += 1
            self.pending = False

    def result(self):
        wins = "win" if self.wins == 1 else "wins"
        return {"ok": True, "matches": self.played, "wins": self.wins,
                "summary": f"Played {self.played} · {self.wins} {wins}"}


class DailyChoreRunner:
    def __init__(self, *, fast_sleep: bool = False) -> None:
        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._fast_sleep = bool(fast_sleep)
        self._running = False
        self._status = "idle"
        self._error: str | None = None
        self._last_action = ""
        self._step = ""
        self._step_started = time.monotonic()
        self._delay = 0.0
        self._match = ""
        self._started_at: float | None = None
        self._ended_at: float | None = None
        self._results: dict[str, dict[str, Any]] = {}
        self._total_tasks: int = 0
        self._history: list[dict[str, Any]] = []
        self._config: dict[str, Any] = dict(DEFAULT_DAILIES_CONFIG)

    @property
    def running(self) -> bool:
        with self._lock:
            return self._running

    def stop(self) -> None:
        self._stop_event.set()
        th = self._thread
        if th is not None and th.is_alive() and th is not threading.current_thread():
            th.join(timeout=5.0)

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            elapsed = 0.0
            if self._started_at is not None:
                end = self._ended_at if self._ended_at is not None else time.monotonic()
                elapsed = max(0.0, end - self._started_at)
            return {
                "running": self._running,
                "status": self._status,
                "error": self._error,
                "last_action": self._last_action,
                "step": self._step if self._running else "",
                "step_sec": round(time.monotonic() - self._step_started, 1),
                "delay_sec": round(self._delay, 1),
                "match": self._match,
                "elapsed_sec": round(elapsed, 1),
                "results": {k: dict(v) for k, v in self._results.items()},
                "total_tasks": self._total_tasks,
                "history": [dict(h) for h in self._history],
                "config": dict(self._config),
            }

    def _check_stop(self) -> None:
        if self._stop_event.is_set():
            raise _StopDailies()

    def _record(self, task: str, action: str, detail: str = "", delay_ms: int = 0) -> None:
        with self._lock:
            self._last_action = action
            self._history.append(
                {
                    "task": task,
                    "label": TASK_LABELS.get(task, task),
                    "action": action,
                    "detail": detail,
                    "delay_ms": int(delay_ms),
                    "ts": round(time.time(), 1),
                }
            )
            if len(self._history) > 120:
                del self._history[:-120]

    def _human_wait(
        self,
        client: Any,
        endpoint: str,
        humanize: bool,
        *,
        streak: int = 0,
        scale: float = 1.0,
    ) -> int:
        self._check_stop()
        timing = getattr(client, "timing", None)
        if not humanize or self._fast_sleep:
            delay = 0.0
        elif timing is not None and callable(getattr(timing, "sample_endpoint_delay", None)):
            try:
                delay = float(
                    timing.sample_endpoint_delay(
                        endpoint,
                        streak=streak,
                        scale=scale,
                        ignore_disabled=True,
                    )
                )
            except TypeError:
                delay = float(timing.sample_endpoint_delay(endpoint))
            delay = max(0.18, min(18.0, delay))
        else:
            delay = random.uniform(0.85, 2.75) * max(0.55, min(1.5, scale))
        with self._lock:
            self._step = endpoint
            self._step_started = time.monotonic()
            self._delay = delay
        if self._stop_event.wait(delay):
            raise _StopDailies()
        return int(round(delay * 1000))

    def _browse_pause(self, client: Any, humanize: bool, lo: float = 1.35, hi: float = 4.2) -> int:
        self._check_stop()
        if not humanize or self._fast_sleep:
            return 0
        timing = getattr(client, "timing", None)
        if timing is not None and callable(getattr(timing, "sample_browse_pause", None)):
            try:
                delay = float(timing.sample_browse_pause(lo, hi, ignore_disabled=True))
            except TypeError:
                delay = float(timing.sample_browse_pause(lo, hi))
        elif timing is not None and callable(getattr(timing, "uniform", None)):
            delay = float(timing.uniform(lo, hi))
        else:
            delay = random.uniform(lo, hi)
        delay = max(0.15, min(18.0, delay))
        with self._lock:
            self._step_started = time.monotonic()
            self._delay = delay
        if self._stop_event.wait(delay):
            raise _StopDailies()
        return int(round(delay * 1000))

    def _error_retry_pause(self, client: Any, humanize: bool, kind: str = "day_change", attempt: int = 0) -> int:
        self._check_stop()
        if self._fast_sleep:
            return 0
        timing = getattr(client, "timing", None)
        if timing is not None and callable(getattr(timing, "sample_error_retry_delay", None)):
            delay = float(timing.sample_error_retry_delay(kind, attempt, ignore_disabled=humanize))
        else:
            delay = random.uniform(1.8, 3.8) if humanize else 0.5
        delay = max(0.25, min(22.0, delay))
        with self._lock:
            self._step_started = time.monotonic()
            self._delay = delay
        if self._stop_event.wait(delay):
            raise _StopDailies()
        return int(round(delay * 1000))

    def start(
        self,
        client: Any,
        *,
        tasks: Any = None,
        config: dict[str, Any] | None = None,
        raw_account: dict[str, Any] | None = None,
        on_account_refresh: Callable[[dict[str, Any]], None] | None = None,
        account_stale: bool = False,
    ) -> dict[str, Any]:
        selected = normalize_tasks(tasks)
        if not selected:
            raise ValueError("Select a task")
        norm_cfg = normalize_dailies_config(config)
        with self._lock:
            if self._running:
                return self.snapshot()
            self._stop_event.clear()
            self._running = True
            self._status = "running"
            self._error = None
            self._last_action = "Starting"
            self._step = self._match = ""
            self._started_at = time.monotonic()
            self._ended_at = None
            self._results = {}
            self._total_tasks = len(selected)
            self._history = []
            self._config = norm_cfg
            th = threading.Thread(
                target=self._run_worker,
                args=(client, selected, norm_cfg, raw_account, on_account_refresh, bool(account_stale)),
                name="sweepy-dailies",
                daemon=True,
            )
            self._thread = th
            th.start()
        return self.snapshot()

    def run_sync(
        self,
        client: Any,
        *,
        tasks: Any = None,
        config: dict[str, Any] | None = None,
        raw_account: dict[str, Any] | None = None,
        on_account_refresh: Callable[[dict[str, Any]], None] | None = None,
        account_stale: bool = False,
    ) -> dict[str, Any]:
        selected = normalize_tasks(tasks)
        if not selected:
            raise ValueError("Select a task")
        norm_cfg = normalize_dailies_config(config)
        with self._lock:
            self._stop_event.clear()
            self._running = True
            self._status = "running"
            self._error = None
            self._last_action = "Starting"
            self._step = self._match = ""
            self._started_at = time.monotonic()
            self._ended_at = None
            self._results = {}
            self._total_tasks = len(selected)
            self._history = []
            self._config = norm_cfg
        self._run_worker(client, selected, norm_cfg, raw_account, on_account_refresh, bool(account_stale))
        return self.snapshot()

    def _order_tasks(self, client: Any, selected: list[str], humanize: bool) -> list[str]:
        middle = list(selected)
        if humanize and len(middle) > 1:
            timing = getattr(client, "timing", None)
            if timing is not None and callable(getattr(timing, "order_tasks", None)):
                return list(timing.order_tasks(middle, humanize=True))
            rng_keys = []
            for idx, task in enumerate(middle):
                r = float(timing.uniform(0.0, 1.0)) if timing is not None and callable(getattr(timing, "uniform", None)) else random.random()
                rng_keys.append((r, idx, task))
            rng_keys.sort()
            middle = [item[2] for item in rng_keys]
        return middle

    def _run_worker(
        self,
        client: Any,
        selected: list[str],
        cfg: dict[str, Any],
        raw_account: dict[str, Any] | None,
        on_account_refresh: Callable[[dict[str, Any]], None] | None,
        account_stale: bool = False,
    ) -> None:
        humanize = bool(cfg.get("humanize_timings", True))
        timing = getattr(client, "timing", None)
        if timing is not None and callable(getattr(timing, "begin_run", None)):
            timing.begin_run("dailies")
        ordered = self._order_tasks(client, selected, humanize)
        try:
            account_snapshot = dict(raw_account) if isinstance(raw_account, dict) else {}
            if account_stale or not unwrap_data(account_snapshot):
                ms = self._human_wait(client, "load/index", humanize)
                loaded = read_current_account(client)
                if isinstance(loaded, dict):
                    account_snapshot = loaded
                    if on_account_refresh is not None:
                        on_account_refresh(loaded)
                    self._record("account", "Refreshing account", "", ms)

            def sync_snapshot(loaded_res: Any) -> dict[str, Any]:
                nonlocal account_snapshot
                if isinstance(loaded_res, dict) and unwrap_data(loaded_res):
                    account_snapshot = loaded_res
                    if on_account_refresh is not None:
                        on_account_refresh(loaded_res)
                return account_snapshot

            trials = _TrialProgress()
            for idx, task in enumerate(ordered):
                self._check_stop()
                trials.snapshot = None
                with self._lock:
                    self._step = task
                    self._step_started = time.monotonic()
                    self._delay = 0
                if idx > 0:
                    ms = self._browse_pause(client, humanize)
                    if ms > 0:
                        self._record(task, TASK_LABELS.get(task, task), "", ms)
                stop_queue = False
                for _task_try in range(2):
                    try:
                        if task == "daily_races":
                            res = self._run_daily_races(client, account_snapshot, cfg, humanize, on_refresh=sync_snapshot)
                        elif task == "daily_legend_race":
                            res = self._run_daily_legend_race(client, account_snapshot, cfg, humanize, on_refresh=sync_snapshot)
                        elif task == "club":
                            res = self._run_club(client, account_snapshot, cfg, humanize, on_refresh=sync_snapshot)
                        elif task == "team_stadium":
                            res = self._run_team_stadium(client, account_snapshot, cfg, humanize, trials)
                        else:
                            res = {"ok": False, "summary": f"Unknown task: {task}"}
                        break
                    except _StopDailies:
                        raise
                    except Exception as exc:
                        code = getattr(exc, "code", None)
                        if (
                            _task_try == 0
                            and code in _RELOGIN_DAILY_CODES
                            and getattr(exc, "endpoint", None) not in ("load/index", "tool/start_session")
                            and getattr(exc, "recovery", None) != "abort"
                            and not getattr(exc, "ambiguous", False)
                            and callable(getattr(client, "login", None))
                        ):
                            kind = "day_change" if code == 1503 else "session"
                            ms = self._error_retry_pause(client, humanize, kind=kind, attempt=0)
                            try:
                                loaded = read_current_account(client, relogin=True)
                            except Exception as login_error:
                                exc = login_error
                                code = getattr(exc, "code", None)
                                stop_queue = True
                            else:
                                sync_snapshot(loaded)
                                self._record(task, f"Re-logged in after rc={code}; retrying", "", ms)
                                continue
                        abort_global = (
                            getattr(exc, "recovery", None) == "abort"
                            and code not in _TASK_LOCAL_ABORT_CODES
                        )
                        if (
                            code in _TERMINAL_DAILY_CODES
                            or code in _RELOGIN_DAILY_CODES
                            or abort_global
                            or getattr(exc, "ambiguous", False)
                        ):
                            stop_queue = True
                        message = str(exc)
                        if code == 102:
                            message = {
                                "daily_legend_race/index": "Legend list unavailable (102)",
                                "daily_legend_race/resume": "Could not resume race (102)",
                                "daily_legend_race/race_start": "Race start failed (102)",
                            }.get(getattr(exc, "endpoint", None), "Game server error (102)")
                        res = {"ok": False, "summary": message}
                        self._record(task, f"{TASK_LABELS.get(task, task)} failed", str(exc))
                        break
                with self._lock:
                    self._results[task] = res
                if stop_queue:
                    with self._lock:
                        self._status = "error"
                        self._error = res["summary"]
                        self._last_action = ""
                    return

            self._check_stop()
            with self._lock:
                self._step = "load/index"
                self._match = ""
                self._step_started = time.monotonic()
                self._delay = 0
            refreshed = trials.snapshot
            ms = 0
            if refreshed is None:
                ms = self._browse_pause(client, humanize, 0.8, 1.9)
                refreshed = read_current_account(client)
            if isinstance(refreshed, dict) and on_account_refresh is not None:
                on_account_refresh(refreshed)
            self._record("account", "Refreshing account", "", ms)
            with self._lock:
                self._status = "finished"
                self._last_action = ""
        except _StopDailies:
            with self._lock:
                self._status = "stopped"
                self._last_action = ""
        except Exception as exc:
            with self._lock:
                self._status = "error"
                self._error = str(exc)
                self._last_action = ""
        finally:
            with self._lock:
                self._running = False
                self._ended_at = time.monotonic()

    def _run_daily_races(
        self,
        client: Any,
        account: dict[str, Any],
        cfg: dict[str, Any],
        humanize: bool,
        *,
        on_refresh: Callable[[Any], Any] | None = None,
    ) -> dict[str, Any]:
        try:
            return self._play_daily_races(client, account, cfg, humanize, on_refresh=on_refresh)
        except Exception as exc:
            if getattr(exc, "code", None) == 920:
                return {"ok": True, "skipped": True, "runs": 0, "summary": "Closed"}
            raise

    def _play_daily_races(
        self,
        client: Any,
        account: dict[str, Any],
        cfg: dict[str, Any],
        humanize: bool,
        *,
        on_refresh: Callable[[Any], Any] | None = None,
    ) -> dict[str, Any]:
        ms = self._human_wait(client, "daily_race/index", humanize)
        idx_res = unwrap_data(client.daily_race_index())
        tickets = _item_amount(client, account, 96)
        records = idx_res.get("daily_race_record_array") if isinstance(idx_res.get("daily_race_record_array"), list) else []
        cleared = [
            r for r in records
            if isinstance(r, dict) and _as_int(r.get("is_cleared")) == 1 and _as_int(r.get("daily_race_id")) > 0
        ]
        t_word = "ticket" if tickets == 1 else "tickets"
        self._record("daily_races", "Checked daily races", f"{tickets} {t_word}, {len(cleared)} cleared", ms)
        if tickets <= 0:
            return {"ok": True, "runs": 0, "summary": "No tickets"}
        if not cleared:
            return {"ok": True, "runs": 0, "summary": "No cleared race"}
        rid = _as_int(cfg.get("daily_race_id"), 4)
        if rid not in range(1, 9):
            return {"ok": False, "runs": 0, "summary": f"Unknown daily race {rid}"}
        if not any(_as_int(r.get("daily_race_id")) == rid for r in cleared):
            return {"ok": True, "runs": 0, "summary": "Selected race not cleared · tickets kept"}
        distance = 1600 if rid <= 4 else 2000
        vet = _pick_veteran(account, "turf", distance)
        if vet is None:
            return {"ok": False, "runs": 0, "summary": f"No A/S racer for Turf {distance}m"}
        tid = _as_int(vet.get("trained_chara_id"))
        style = _resolve_running_style(cfg, vet)
        before_tickets = tickets
        ms = self._human_wait(client, "daily_race_skip/race_skip", humanize)
        try:
            skip_res = unwrap_data(client.daily_race_skip(rid, tid, tickets, style))
        except Exception as exc:
            code = getattr(exc, "code", None)
            if code == 102:
                self._human_wait(client, "load/index", humanize)
                loaded = read_current_account(client)
                if callable(on_refresh):
                    on_refresh(loaded)
                fresh = unwrap_data(loaded)
                remaining = _find_ticket_balance(fresh, 96)
                if remaining == 0:
                    imap = getattr(client, "__dict__", {}).get("item_map")
                    if isinstance(imap, dict):
                        imap[96] = 0
                    return {"ok": True, "runs": tickets, "summary": f"Used {tickets} tickets · balance confirmed"}
                if remaining != tickets:
                    return {"ok": False, "summary": "Ticket balance changed (102)"}
                ms = self._human_wait(client, "daily_race_skip/race_skip", humanize)
                skip_res = unwrap_data(client.daily_race_skip(rid, tid, tickets, style))
            elif code in (213, 501) and callable(getattr(client, "login", None)):
                self._human_wait(client, "load/index", humanize)
                loaded = read_current_account(client)
                if callable(on_refresh):
                    on_refresh(loaded)
                fresh = unwrap_data(loaded)
                remaining = _find_ticket_balance(fresh, 96)
                if remaining < 0:
                    raise
                imap = getattr(client, "__dict__", {}).get("item_map")
                if isinstance(imap, dict):
                    imap[96] = remaining
                if remaining == 0:
                    return {"ok": True, "runs": 0, "summary": "No tickets"}
                if remaining == tickets:
                    raise
                tickets = remaining
                before_tickets = tickets
                ms = self._human_wait(client, "daily_race_skip/race_skip", humanize)
                skip_res = unwrap_data(client.daily_race_skip(rid, tid, tickets, style))
            else:
                raise
        imap = getattr(client, "__dict__", {}).get("item_map")
        if isinstance(imap, dict) and _item_amount(client, account, 96) >= before_tickets:
            imap[96] = max(0, before_tickets - tickets)
        rewards = skip_res.get("race_reward_array") if isinstance(skip_res.get("race_reward_array"), list) else []
        rw_word = "reward" if len(rewards) == 1 else "rewards"
        self._record("daily_races", f"Skipped daily race {rid} × {tickets}", f"veteran {tid} · {len(rewards)} {rw_word}", ms)
        return {"ok": True, "runs": tickets, "daily_race_id": rid, "summary": f"Skipped race {rid} × {tickets}"}

    def _run_daily_legend_race(
        self,
        client: Any,
        account: dict[str, Any],
        cfg: dict[str, Any],
        humanize: bool,
        *,
        on_refresh: Callable[[Any], Any] | None = None,
    ) -> dict[str, Any]:
        try:
            return self._play_daily_legend_race(client, account, cfg, humanize, on_refresh=on_refresh)
        except Exception as exc:
            if getattr(exc, "code", None) in (958, 2101):
                return {"ok": True, "skipped": True, "runs": 0, "summary": "Closed"}
            raise

    def _resume_legend_start_102(self, client: Any, style: int, humanize: bool) -> bool:
        self._human_wait(client, "daily_legend_race/resume", humanize)
        pending = unwrap_data(client.daily_legend_race_resume())
        stage = _pending_legend_stage(pending, 0)
        if stage == 1:
            self._human_wait(client, "daily_legend_race/reflect_item_effect", humanize)
            client.daily_legend_race_reflect_item_effect([])
            self._human_wait(client, "daily_legend_race/race_start", humanize)
            client.daily_legend_race_start(style)
            return True
        if stage == 2:
            self._human_wait(client, "daily_legend_race/race_start", humanize)
            client.daily_legend_race_start(style)
            return True
        return stage in (3, 4)

    def _play_daily_legend_race(
        self,
        client: Any,
        account: dict[str, Any],
        cfg: dict[str, Any],
        humanize: bool,
        *,
        on_refresh: Callable[[Any], Any] | None = None,
    ) -> dict[str, Any]:
        lid = _as_int(cfg.get("daily_legend_race_id")) or DEFAULT_DAILIES_CONFIG["daily_legend_race_id"]
        race = next((r for r in get_daily_legends() if _as_int(r.get("id")) == lid), None)
        if not race:
            return {"ok": False, "runs": 0, "summary": "Unknown legend course"}
        settled_pending = 0
        pending_rank = 0
        pending_detail = ""
        playing = unwrap_data(account).get("daily_legend_race_playing_info") or {}
        index = None
        if not _as_int(playing.get("state")):
            self._human_wait(client, "daily_legend_race/index", humanize)
            try:
                index = unwrap_data(client.daily_legend_race_index())
            except Exception as exc:
                if getattr(exc, "code", None) != 102:
                    raise
                self._human_wait(client, "load/index", humanize)
                loaded = read_current_account(client)
                if callable(on_refresh):
                    on_refresh(loaded)
                fresh = unwrap_data(loaded)
                if fresh:
                    base = dict(unwrap_data(account))
                    base.pop("daily_legend_race_playing_info", None)
                    base.update(fresh)
                    account = base
                playing = unwrap_data(account).get("daily_legend_race_playing_info") or {}
        if index is None:
            if _as_int(playing.get("state")):
                self._human_wait(client, "daily_legend_race/resume", humanize)
                pending = unwrap_data(client.daily_legend_race_resume())
                stage = _pending_legend_stage(pending, -1)
                if stage in (1, 2):
                    nested_play = pending.get("daily_legend_race_playing_info") if isinstance(pending.get("daily_legend_race_playing_info"), dict) else {}
                    runner_id = _as_int(pending.get("trained_chara_id") or nested_play.get("trained_chara_id") or playing.get("trained_chara_id"))
                    data = unwrap_data(account)
                    vets = data.get("trained_chara_array", data.get("trained_chara")) or []
                    runner = next((v for v in vets if _as_int(v.get("trained_chara_id")) == runner_id), {})
                    raw_style = _as_int(runner.get("running_style"))
                    p_style = 1 if raw_style == 5 else (raw_style if 1 <= raw_style <= 4 else 2)
                    if stage == 1:
                        ms = self._human_wait(client, "daily_legend_race/reflect_item_effect", humanize)
                        client.daily_legend_race_reflect_item_effect([])
                        self._record("daily_legend_race", "Preparing racer", "", ms)
                    ms = self._human_wait(client, "daily_legend_race/race_start", humanize)
                    try:
                        client.daily_legend_race_start(p_style)
                    except Exception as exc:
                        if getattr(exc, "code", None) != 102 or not self._resume_legend_start_102(client, p_style, humanize):
                            raise
                    self._record("daily_legend_race", "Started pending legend race", f"style {p_style}", ms)
                if stage in (1, 2, 3, 4):
                    ms = self._human_wait(client, "daily_legend_race/replay_check", humanize)
                    result = unwrap_data(client.daily_legend_race_replay_check())
                    pending_rank = _as_int(result.get("rank"))
                    pending_detail = f" · rank {pending_rank}" if pending_rank > 0 else ""
                    settled_pending = 1
                    self._record("daily_legend_race", "Settled pending legend race", f"rank {pending_rank}" if pending_rank > 0 else "settled", ms)
                    if _item_amount(client, account, 168) <= 0:
                        return {"ok": True, "runs": 1, "rank": pending_rank, "summary": f"Finished pending race{pending_detail}"}
                elif stage != 0:
                    return {"ok": False, "runs": 0, "summary": "Unfinished race. Finish it in-game."}
            self._human_wait(client, "daily_legend_race/index", humanize)
            index = unwrap_data(client.daily_legend_race_index())
        tickets = _item_amount(client, account, 168)
        if tickets <= 0:
            if settled_pending:
                return {"ok": True, "runs": settled_pending, "rank": pending_rank, "summary": f"Finished pending race{pending_detail}"}
            return {"ok": True, "runs": 0, "summary": "No tickets"}
        records = index.get("daily_legend_race_record_array") or []
        if not any(_as_int(r.get("daily_legend_race_id")) == lid for r in records if isinstance(r, dict)):
            if settled_pending:
                return {"ok": True, "runs": settled_pending, "rank": pending_rank, "summary": f"Finished pending race{pending_detail}"}
            return {"ok": True, "runs": 0, "summary": "Selected legend unavailable"}
        vet = _pick_veteran(account, race["ground"], race["distance"], race["chara_id"])
        if vet is None:
            if settled_pending:
                return {"ok": True, "runs": settled_pending, "rank": pending_rank, "summary": f"Finished pending race{pending_detail}"}
            return {"ok": False, "runs": 0, "summary": "No eligible A/S racer"}
        tid = _as_int(vet.get("trained_chara_id"))
        style = _resolve_running_style(cfg, vet)

        runs = settled_pending
        rank = pending_rank
        detail = f"rank {pending_rank}" if pending_rank > 0 else ("settled" if settled_pending else "No tickets left")
        for run_idx in range(tickets):
            before_tickets = _item_amount(client, account, 168)
            if before_tickets <= 0:
                break
            repeat_scale = 0.84 if run_idx > 0 else 1.0
            resumed_ready = False
            ms = self._human_wait(client, "daily_legend_race/race_entry", humanize, streak=run_idx, scale=repeat_scale)
            try:
                client.daily_legend_race_entry(lid, tid)
            except Exception as exc:
                if getattr(exc, "code", None) != 102:
                    raise
                if not self._resume_legend_start_102(client, style, humanize):
                    return {"ok": False, "runs": runs, "summary": "Race entry unconfirmed (102)"}
                resumed_ready = True
            self._record("daily_legend_race", f"Entered legend race against {race['name']}", f"veteran {tid}", ms)

            if not resumed_ready:
                ms = self._human_wait(client, "daily_legend_race/reflect_item_effect", humanize, streak=run_idx, scale=repeat_scale)
                try:
                    client.daily_legend_race_reflect_item_effect([])
                except Exception as exc:
                    if getattr(exc, "code", None) != 102:
                        raise
                    if not self._resume_legend_start_102(client, style, humanize):
                        return {"ok": False, "runs": runs, "summary": "Race preparation unconfirmed (102)"}
                    resumed_ready = True
                self._record("daily_legend_race", "Preparing racer", "", ms)

            if not resumed_ready:
                ms = self._human_wait(client, "daily_legend_race/race_start", humanize, streak=run_idx, scale=repeat_scale)
                try:
                    client.daily_legend_race_start(style)
                except Exception as exc:
                    if getattr(exc, "code", None) != 102:
                        raise
                    if not self._resume_legend_start_102(client, style, humanize):
                        return {"ok": False, "runs": runs, "summary": "Race start unconfirmed (102)"}
                self._record("daily_legend_race", "Started legend race", f"style {style}", ms)

            ms = self._human_wait(client, "daily_legend_race/replay_check", humanize)
            end_res = unwrap_data(client.daily_legend_race_replay_check())
            rank = _as_int(end_res.get("rank"), 0)
            detail = f"rank {rank}" if rank > 0 else "settled"
            self._record("daily_legend_race", f"Settled legend race {lid}", detail, ms)
            imap = getattr(client, "item_map", None)
            if isinstance(imap, dict) and _item_amount(client, account, 168) >= before_tickets:
                imap[168] = max(0, before_tickets - 1)
            runs += 1
        summary = f"{race['name']} × {runs - settled_pending} · {detail}"
        if settled_pending:
            summary = f"Finished pending race{pending_detail} · {summary}"
        return {"ok": True, "runs": runs, "daily_legend_race_id": lid, "rank": rank, "summary": summary}

    def _run_club(
        self,
        client: Any,
        account: dict[str, Any],
        cfg: dict[str, Any],
        humanize: bool,
        *,
        on_refresh: Callable[[Any], Any] | None = None,
    ) -> dict[str, Any]:
        try:
            return self._play_club(client, account, cfg, humanize, on_refresh=on_refresh)
        except Exception as exc:
            if getattr(exc, "code", None) == 918:
                return {"ok": True, "skipped": True, "summary": "Closed"}
            raise

    def _play_club(
        self,
        client: Any,
        account: dict[str, Any],
        cfg: dict[str, Any],
        humanize: bool,
        *,
        on_refresh: Callable[[Any], Any] | None = None,
    ) -> dict[str, Any]:
        data = unwrap_data(account)
        circle_data = data.get("circle_data") if isinstance(data.get("circle_data"), dict) else {}
        circle_user = circle_data.get("circle_user") if isinstance(circle_data.get("circle_user"), dict) else {}
        circle_info = circle_data.get("circle_info") if isinstance(circle_data.get("circle_info"), dict) else {}
        cid = _as_int(circle_info.get("circle_id") or circle_user.get("circle_id") or circle_data.get("circle_id"), 0)
        if cid <= 0 and not circle_info:
            return {"ok": True, "skipped": True, "summary": "Not in a club"}

        ms = self._human_wait(client, "circle/room_enter", humanize)
        room = unwrap_data(client.circle_room_enter())
        donated_today = _as_int(room.get("daily_donated_count"))
        self._record("club", "Entered club room", f"Donations today: {donated_today}", ms)

        my_id = _as_int((data.get("user_info") or {}).get("viewer_id") or getattr(client, "viewer_id", 0))
        if not my_id:
            return {"ok": False, "summary": "Missing club member ID"}
        given: set[int] = set()
        totals: dict[int, int] = {}
        for donation in room.get("circle_item_donate_array") or []:
            if not isinstance(donation, dict):
                continue
            rid = _as_int(donation.get("request_id"))
            totals[rid] = totals.get(rid, 0) + _as_int(donation.get("item_num"))
            if _as_int(donation.get("viewer_id")) == my_id:
                given.add(rid)

        requests = [row for row in (room.get("circle_item_request_array") or []) if isinstance(row, dict)]
        now_utc = _server_utc_str(client)
        own_rows = [
            row for row in requests
            if _as_int(row.get("viewer_id")) == my_id and not _as_int(row.get("received"))
        ]
        own_is_end = any(
            (not str(row.get("end_time") or ""))
            or str(row.get("end_time")) <= now_utc
            or totals.get(_as_int(row.get("request_id") or row.get("id")), 0) >= 10
            for row in own_rows
        )
        own_request = any(
            (not str(row.get("end_time") or "")) or str(row.get("end_time")) > now_utc
            for row in own_rows
        )

        actions: list[str] = []
        received_any = False
        receive_res: dict[str, Any] = {}
        if own_rows and own_is_end:
            self._human_wait(client, "circle_item_request/receive", humanize)
            try:
                receive_res = unwrap_data(client.circle_receive_donations())
                own_request = False
                if receive_res.get("circle_item_donate_array"):
                    received_any = True
                    actions.append("Collected shoes")
            except Exception as exc:
                code = getattr(exc, "code", None)
                if code not in (5022, 5026):
                    raise
                if code == 5026:
                    own_request = False

        synced_stock = False
        if received_any:
            self._human_wait(client, "load/index", humanize)
            loaded = read_current_account(client)
            if callable(on_refresh):
                on_refresh(loaded)
            fresh_acc = unwrap_data(loaded)
            if fresh_acc:
                account = fresh_acc
                synced_stock = True

        stock = {iid: _item_amount(client, account, iid) for iid in SHOE_NAMES}
        if synced_stock:
            _sync_shoes_from_account(client, account, stock)
        sent = 0
        rejected = False
        donate_streak = 0
        for row in requests:
            if _as_int(row.get("received")):
                continue
            end = str(row.get("end_time") or "")
            if end and end <= _server_utc_str(client):
                continue
            if _as_int(row.get("viewer_id")) == my_id:
                continue
            rid = _as_int(row.get("request_id") or row.get("id"))
            iid = _as_int(row.get("item_id"))
            if donated_today >= 10 or rid <= 0 or rid in given or iid not in SHOE_NAMES:
                continue
            count = min(2, stock.get(iid, 0), 10 - totals.get(rid, 0))
            if count <= 0:
                continue
            self._human_wait(client, "circle_item_request/donate", humanize, streak=donate_streak)
            donate_streak += 1
            verify_208 = False
            try:
                reply = unwrap_data(client.circle_donate(rid, count, stock[iid]))
            except Exception as exc:
                code = getattr(exc, "code", None)
                if code in (500, 5020, 5021, 5026):
                    continue
                if code in (213, 501):
                    retried = False
                    if not synced_stock and callable(getattr(client, "login", None)):
                        old_own = stock[iid]
                        self._human_wait(client, "load/index", humanize)
                        loaded = read_current_account(client)
                        if callable(on_refresh):
                            on_refresh(loaded)
                        fresh_acc = unwrap_data(loaded)
                        synced_stock = True
                        if fresh_acc:
                            account = fresh_acc
                            _sync_shoes_from_account(client, account, stock)
                            new_own = stock[iid]
                            if new_own != old_own:
                                count = min(2, new_own, 10 - totals.get(rid, 0))
                                if count <= 0:
                                    continue
                                self._human_wait(client, "circle_item_request/donate", humanize)
                                try:
                                    reply = unwrap_data(client.circle_donate(rid, count, new_own))
                                    retried = True
                                except Exception as retry_exc:
                                    retry_code = getattr(retry_exc, "code", None)
                                    if retry_code in (500, 5020, 5021, 5026):
                                        continue
                                    if retry_code == 208:
                                        verify_208 = True
                                    elif retry_code not in (213, 501):
                                        raise
                    if not retried and not verify_208:
                        actions.append(f"Donation rejected ({code})")
                        rejected = True
                        break
                elif code == 208:
                    verify_208 = True
                else:
                    raise
            if verify_208:
                self._human_wait(client, "circle/room_enter", humanize)
                reply = unwrap_data(client.circle_room_enter())
                count = sum(
                    _as_int(d.get("item_num")) for d in reply.get("circle_item_donate_array") or []
                    if isinstance(d, dict) and _as_int(d.get("viewer_id")) == my_id and _as_int(d.get("request_id")) == rid
                )
                donated_today = max(donated_today + int(count > 0), _as_int(reply.get("daily_donated_count")))
                if not count:
                    rejected = True
                    actions.append("Donation unconfirmed (208)")
                    break
                sent += count
                stock[iid] = max(0, stock[iid] - count)
                imap = getattr(client, "item_map", None)
                if isinstance(imap, dict):
                    imap[iid] = stock[iid]
                given.add(rid)
                continue
            given.add(rid)
            stock[iid] = max(0, stock[iid] - count)
            imap = getattr(client, "item_map", None)
            if isinstance(imap, dict):
                imap[iid] = stock[iid]
            sent += count
            donated_today = max(donated_today + 1, _as_int(reply.get("daily_donated_count")))

        actions.append(f"Donated {sent} · {donated_today}/10 today")
        shoe = _as_int(cfg.get("club_shoe_id"), 1)
        cooldown = _extract_circle_cooldown(my_id, receive_res, room, unwrap_data(account), circle_user)
        if not own_request and (not cooldown or cooldown <= _server_utc_str(client)) and shoe in SHOE_NAMES:
            self._human_wait(client, "circle_chat/send_item_request", humanize)
            try:
                client.circle_send_item_request(shoe)
                actions.append(f"Requested {SHOE_NAMES[shoe]} shoes")
            except Exception as exc:
                if getattr(exc, "code", None) not in (5020, 5026):
                    raise
                actions.append("Request unavailable")
        return {"ok": not rejected, "summary": " · ".join(actions)}

    def _run_team_stadium(
        self,
        client: Any,
        account: dict[str, Any],
        cfg: dict[str, Any],
        humanize: bool,
        progress: _TrialProgress | None = None,
    ) -> dict[str, Any]:
        progress = progress or _TrialProgress()
        try:
            return self._play_trials(client, account, cfg, humanize, progress)
        except Exception as exc:
            if getattr(exc, "code", None) in (919, 2800):
                if progress.played:
                    return progress.result()
                return {"ok": True, "skipped": True, "summary": "Closed"}
            raise

    def _finish_trial_rounds(
        self,
        client: Any,
        start_res: dict[str, Any],
        humanize: bool,
        progress: _TrialProgress,
        match_scale: float,
    ) -> dict[str, Any]:
        played = progress.played
        rounds = start_res.get("race_result_array") if isinstance(start_res.get("race_result_array"), list) else []
        checked = max(0, _as_int(start_res.get("last_checked_round")))
        round_ids = sorted({
            (_as_int(row.get("round"), 0) or pos)
            for pos, row in enumerate(rounds, 1) if isinstance(row, dict)
        })
        for r_num in round_ids:
            if not checked < r_num <= 5:
                continue
            self._match = f"Match {played + 1} · Round {r_num}"
            ms = self._human_wait(client, "team_stadium/replay_check", humanize, streak=r_num - 1, scale=match_scale)
            reply = unwrap_data(client.team_stadium_replay_check(r_num))
            checked = max(r_num, _as_int(reply.get("last_checked_round")))
            self._record("team_stadium", f"Settled round {r_num}", "", ms)

        ms = self._human_wait(client, "team_stadium/all_race_end", humanize, scale=match_scale)
        end_res = unwrap_data(client.team_stadium_all_race_end())
        progress.settle(end_res)
        score = _as_int(((end_res.get("total_score_info") or {}).get("final_total_score")), 0)
        self._record("team_stadium", f"Finished match {progress.played}", f"score {score}", ms)
        return end_res

    def _play_trials(self, client, account, cfg, humanize, progress):
        self._human_wait(client, "team_stadium/index", humanize)
        index = unwrap_data(client.team_stadium_index())
        term_state = _as_int(index.get("term_state"), 1)
        race_status = _as_int(index.get("race_status"))
        if term_state != 1:
            if term_state == 2 and race_status == 2:
                ms = self._human_wait(client, "team_stadium/all_race_end", humanize)
                settled = unwrap_data(client.team_stadium_all_race_end())
                was_pending = progress.pending
                progress.settle(settled)
                if not was_pending:
                    self._record("team_stadium", "Settled pending match", "", ms)
                if progress.played:
                    return progress.result()
                return {"ok": True, "skipped": True, "matches": 0, "summary": "Settled pending match · Weekly tally"}
            if progress.played:
                return progress.result()
            return {"ok": True, "skipped": True, "matches": 0, "summary": "Weekly tally · skipped"}

        def balance(*sources):
            for source in sources:
                info = source.get("rp_info")
                if isinstance(info, dict):
                    value = _as_int(info.get("current_rp"), -1)
                    if value >= 0:
                        return value
            self._human_wait(client, "load/index", humanize)
            fresh = read_current_account(client)
            info = unwrap_data(fresh).get("rp_info")
            value = _as_int(info.get("current_rp"), -1) if isinstance(info, dict) else -1
            if value < 0:
                raise ValueError("Could not verify remaining RP")
            if value == 0:
                progress.snapshot = fresh
            return value

        pre_settled = False
        if race_status == 2:
            ms = self._human_wait(client, "team_stadium/all_race_end", humanize)
            settled = unwrap_data(client.team_stadium_all_race_end())
            was_pending = progress.pending
            progress.settle(settled)
            if not was_pending:
                pre_settled = True
                self._record("team_stadium", "Settled pending match", "", ms)
            rp = balance(settled)
        elif race_status == 1:
            ms = self._human_wait(client, "team_stadium/decide_frame_order", humanize)
            client.team_stadium_decide_frame_order(_EMPTY_TEAM_STADIUM_OPPONENT, 0)
            self._record("team_stadium", "Recovered pending frame order", "", ms)
            ms = self._human_wait(client, "team_stadium/start", humanize)
            start_res = unwrap_data(client.team_stadium_start([]))
            progress.pending = True
            rounds = start_res.get("race_result_array") if isinstance(start_res.get("race_result_array"), list) else []
            r_word = "round" if len(rounds) == 1 else "rounds"
            self._record("team_stadium", "Started recovered match", f"{len(rounds)} {r_word}", ms)
            end_res = self._finish_trial_rounds(client, start_res, humanize, progress, 1.0)
            rp = balance(end_res, start_res)
        else:
            rp = balance(index, unwrap_data(account))
        if rp <= 0 and not progress.played:
            return {"ok": True, "matches": 0, "summary": "Settled pending match" if pre_settled else "No RP left"}

        strength = _as_int(cfg.get("tt_opponent_strength"), 2)
        while rp > 0:
            self._check_stop()
            played = progress.played
            self._match = f"Match {played + 1} · {rp} RP left"
            match_scale = 0.90 if played > 0 else 1.0
            ms = self._human_wait(client, "team_stadium/opponent_list", humanize, streak=played, scale=match_scale)
            opp_res = unwrap_data(client.team_stadium_opponent_list())
            offers = opp_res.get("opponent_info_array") if isinstance(opp_res.get("opponent_info_array"), list) else []
            offers = [o for o in offers if isinstance(o, dict)]
            if not offers:
                self._record("team_stadium", "No opponents returned", "", ms)
                break
            chosen = _select_opponent(offers, strength)
            chosen_strength = _as_int(chosen.get("strength"), strength)
            self._record("team_stadium", f"Picked opponent tier {chosen_strength}", f"{rp} RP left", ms)

            ms = self._human_wait(client, "team_stadium/decide_frame_order", humanize, streak=played, scale=match_scale)
            client.team_stadium_decide_frame_order(chosen, chosen_strength)
            self._record("team_stadium", "Locked frame order", "", ms)

            ms = self._human_wait(client, "team_stadium/start", humanize, streak=played, scale=match_scale)
            start_res = unwrap_data(client.team_stadium_start([]))
            progress.pending = True
            rounds = start_res.get("race_result_array") if isinstance(start_res.get("race_result_array"), list) else []
            r_word = "round" if len(rounds) == 1 else "rounds"
            self._record("team_stadium", "Started Team Trials match", f"{len(rounds)} {r_word}", ms)

            end_res = self._finish_trial_rounds(client, start_res, humanize, progress, match_scale)
            rp = min(rp - 1, balance(end_res, start_res)) if rp > 1 else 0
            if rp > 0:
                self._browse_pause(client, humanize, 1.5, 4.0)

        return progress.result()

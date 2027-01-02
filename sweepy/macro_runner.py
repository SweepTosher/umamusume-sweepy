from __future__ import annotations

import hashlib
import os
import random
import threading
import time
from pathlib import Path
from typing import Any

from sweepy.brain_client import BrainAPIError, BrainClient
from sweepy.catalog import calc_succession_rank_point, item_count, selected_rental
from sweepy.config import (
    DEFAULT_MODEL_MODE,
    DEFAULT_PARENT_CONFIG,
    DEFAULT_SCENARIO_ID,
    ModeSealedError,
    build_parent_brain_options,
    build_terminal_skill_options,
    default_runtime_dir,
    is_model_unlocked,
    is_scenario_supported,
    model_label,
    normalize_loop_config,
    normalize_model_mode,
    scenario_label,
)
from sweepy.race_binary import decode_player_rank
from sweepy.skill_shop import resolve_terminal_evolutions, terminal_skill_bundle, terminal_skill_name
from sweepy.stripper import build_succession_lineage, strip_career_state
from sweepy.umadump_export import (
    FINAL_CAREER_TURN,
    build_career_archive_export,
    build_final_turn_payload,
    build_replays_export,
    export_filename,
    is_final_turn,
    scrub_export_secrets,
)


_AUTOBUY_SKILLS_ENV = "SWEEPY_AUTOBUY_SKILLS"
_AUTOBUY_SKILLS_FLAG = "autobuy_skills"
_ON_VALUES = frozenset({"1", "true", "on", "yes", "enabled"})
LEGACY_EVENT_ID = 205023
LEGACY_STORY_ID = 400005105
_SCENARIO_PREFIXES: dict[int, str] = {
    5: "single_mode_venus",
}
_GODDESS_LABELS: dict[int, str] = {
    9040: "Darley Arabian",
    9041: "Godolphin Barb",
    9042: "Byerley Turk",
}


def _autobuy_skills_flag_path(runtime_dir: Path | str | None = None) -> Path:
    if runtime_dir is not None:
        return Path(runtime_dir).expanduser().resolve() / _AUTOBUY_SKILLS_FLAG
    root = os.environ.get("UMA_RUNTIME_DIR", "").strip()
    base = Path(root).expanduser().resolve() if root else default_runtime_dir()
    return base / _AUTOBUY_SKILLS_FLAG


def _autobuy_skills_enabled(runtime_dir: Path | str | None = None) -> bool:
    try:
        raw = _autobuy_skills_flag_path(runtime_dir).read_text(encoding="utf-8").strip().casefold()
        return raw in _ON_VALUES
    except OSError:
        return os.environ.get(_AUTOBUY_SKILLS_ENV, "0").strip().casefold() in _ON_VALUES


_COMMAND_LABELS: dict[int, str] = {
    101: "Speed Training",
    102: "Power Training",
    103: "Guts Training",
    105: "Stamina Training",
    106: "Wit Training",
    301: "Outing",
    302: "Outing",
    303: "Outing",
    304: "Summer Outing",
    390: "Pal Outing",
    401: "Race",
    601: "Summer Speed",
    602: "Summer Stamina",
    603: "Summer Power",
    604: "Summer Guts",
    605: "Summer Wit",
    701: "Rest",
    801: "Infirmary",
}

_TRAINING_COMMAND_IDS: frozenset[int] = frozenset({101, 102, 103, 105, 106, 601, 602, 603, 604, 605})
_TERMINAL_RECOVERY_CODES: frozenset[int] = frozenset({101, 104, 203, 212, 215, 917, 2505, 2512})
_RELOGIN_RECOVERY_CODES: frozenset[int] = frozenset({201, 202, 217, 709, 1503})
_RACE_SIM_RETRY_CODES: frozenset[int] = frozenset({2000, 2001, 2002, 2003})
_TRANSIENT_RECOVERY_CODES: frozenset[int] = frozenset(
    {100, 102, 103, 105, 106, 200, 208, 429, 500, 502, 503, 504, 2000, 2001, 2002, 2003}
)


def _stat_sum_and_sp(chara: Any) -> tuple[int, int, int]:
    if not isinstance(chara, dict):
        return (0, 0, 0)
    turn = int(chara.get("turn") or 0)
    total = (
        int(chara.get("speed") or 0)
        + int(chara.get("stamina") or 0)
        + int(chara.get("power") or 0)
        + int(chara.get("guts") or 0)
        + int(chara.get("wiz") or 0)
    )
    sp = int(chara.get("skill_point") or 0)
    return (turn, total, sp)


class _StopCareerLoop(BaseException):
    pass


def _state_recovery_error_cls() -> type[BaseException]:
    try:
        from uma_headless import StateRecoveryError
        return StateRecoveryError
    except ImportError:
        return RuntimeError


def _is_action_rejection(exc: BaseException) -> bool:
    return (
        not getattr(exc, "ambiguous", False)
        and getattr(exc, "recovery", None) != "abort"
        and getattr(exc, "code", None) in (102, 205, 2501)
    )


def _is_skill_rejection(exc: BaseException) -> bool:
    return (
        not getattr(exc, "ambiguous", False)
        and getattr(exc, "recovery", None) != "abort"
        and getattr(exc, "code", None) in (102, 200, 205, 2501, 2502)
    )


def _unwrap_envelope(resp: Any) -> dict[str, Any]:
    if not isinstance(resp, dict):
        raise RuntimeError("UmaClient returned a non-dict envelope")
    inner = resp.get("data")
    if isinstance(inner, dict) and (
        "chara_info" in inner
        or "command_result" in inner
        or "home_info" in inner
        or "unchecked_event_array" in inner
        or "single_mode_start_common" in inner
        or "single_mode_load_common" in inner
        or "single_mode_factor_select_common" in inner
        or "single_mode_factor_lottery_common" in inner
        or "single_mode_finish_common" in inner
        or "race_start_info" in inner
        or "race_reward_info" in inner
        or "live_data_set" in inner
        or "venus_data_set" in inner
        or "succession_trained_chara_data" in inner
        or "tp_info" in inner
        or "friend_support_card_data" in inner
        or "summary_user_info_array" in inner
        or "user_info" in inner
    ):
        return dict(inner)
    return dict(resp)


_COMMON_WRAPPERS = ("single_mode_start_common", "single_mode_load_common")


def _normalize_career_state(raw: dict[str, Any]) -> dict[str, Any]:
    state = dict(raw)
    for wrapper_key in _COMMON_WRAPPERS:
        common = state.get(wrapper_key)
        if isinstance(common, dict):
            for lift_key in (
                "chara_info",
                "home_info",
                "live_data_set",
                "command_result",
                "unchecked_event_array",
                "race_condition_array",
                "race_random_program_array",
                "race_start_info",
                "race_history",
                "single_mode_finish_common",
                "venus_data_set",
                "succession_trained_chara_data",
                "single_mode_factor_select_common",
                "single_mode_factor_lottery_common",
                "resume_factor_select",
                "add_trained_chara_array",
            ):
                if state.get(lift_key) is None and lift_key in common:
                    state[lift_key] = common[lift_key]
    if state.get("unchecked_event_array") is None:
        state["unchecked_event_array"] = []
    if state.get("race_condition_array") is None:
        state["race_condition_array"] = []
    return state


def _merge_career_state(state: dict[str, Any], update_raw: dict[str, Any], *, clear_race: bool = False) -> None:
    update = _normalize_career_state(update_raw)
    has_wrapper = any(isinstance(update_raw.get(k), dict) for k in _COMMON_WRAPPERS)
    for key in (
        "chara_info",
        "home_info",
        "live_data_set",
        "venus_data_set",
        "race_reward_info",
        "command_result",
        "single_mode_finish_common",
        "succession_trained_chara_data",
        "single_mode_factor_select_common",
        "single_mode_factor_lottery_common",
        "resume_factor_select",
    ):
        val = update.get(key)
        if isinstance(val, dict):
            if key in ("live_data_set", "venus_data_set") and isinstance(state.get(key), dict):
                merged = dict(state[key])
                merged.update(val)
                state[key] = merged
            else:
                state[key] = val
    if "unchecked_event_array" in update_raw or has_wrapper:
        evs = update.get("unchecked_event_array")
        if isinstance(evs, list):
            state["unchecked_event_array"] = evs
    if "race_condition_array" in update_raw or has_wrapper:
        rca = update.get("race_condition_array")
        if isinstance(rca, list):
            state["race_condition_array"] = rca
    if "race_history" in update_raw or has_wrapper:
        rh = update.get("race_history")
        if isinstance(rh, list):
            state["race_history"] = rh
    if "add_trained_chara_array" in update_raw or has_wrapper:
        atc = update.get("add_trained_chara_array")
        if isinstance(atc, list):
            state["add_trained_chara_array"] = atc
    if clear_race:
        state["race_start_info"] = None
        state["race_scenario"] = None
    else:
        rsi = update.get("race_start_info")
        if ("race_start_info" in update_raw or has_wrapper) and rsi is not None:
            state["race_start_info"] = rsi
        if "race_scenario" in update_raw and update_raw.get("race_scenario") is not None:
            state["race_scenario"] = update_raw["race_scenario"]


def _race_phase_after_reload(state: dict[str, Any], turn: int, expected: int) -> int:
    chara = state.get("chara_info") or {}
    if int(chara.get("turn") or turn) != turn:
        return 0
    return int(chara.get("playing_state", expected))


def _event_choices(event: dict[str, Any]) -> list[Any]:
    contents = event.get("event_contents_info")
    if isinstance(contents, dict):
        choices = contents.get("choice_array")
        if isinstance(choices, list) and choices:
            return choices
    direct = event.get("choice_array")
    if isinstance(direct, list):
        return direct
    return []


_CRANE_PRIZE_FACES = ("WaraiB", "WaraiC", "WaraiD")
_CRANE_DEFAULT_DRESS_ID = 2
_CRANE_NORMAL_MOTION = "Catch01"
_CRANE_COUNT_VALUES = (6, 7, 8, 9, 10, 11, 12, 13)
_CRANE_COUNT_WEIGHTS = (234, 189, 153, 124, 100, 81, 66, 53)


def _sample_crane_plushie_count(timing: Any = None) -> int:
    if timing is not None and callable(getattr(timing, "weighted_choice", None)):
        return int(timing.weighted_choice(_CRANE_COUNT_VALUES, _CRANE_COUNT_WEIGHTS))
    return random.choices(_CRANE_COUNT_VALUES, weights=_CRANE_COUNT_WEIGHTS, k=1)[0]


def _crane_retry_ladder(first_count: int) -> tuple[int, ...]:
    if first_count > 6:
        return (first_count, 6, 0)
    return (first_count, 0)


def _build_crane_result(chara: Any, *, count: int | None = None, timing: Any = None) -> dict[str, Any]:
    resolved = _sample_crane_plushie_count(timing) if count is None else int(count)
    if resolved <= 0:
        return {
            "result_state": 1,
            "result_value": 0,
            "result_detail_array": None,
        }
    chara_map = chara if isinstance(chara, dict) else {}
    card_id = int(chara_map.get("card_id") or 0)
    if card_id >= 100000:
        chara_id = card_id // 100
    else:
        raw_cid = int(chara_map.get("chara_id") or 0)
        chara_id = raw_cid if raw_cid >= 1000 else 1001
    use_timing_face = timing is not None and callable(getattr(timing, "randint", None))
    return {
        "result_state": 3,
        "result_value": resolved,
        "result_detail_array": [
            {
                "get_id": i + 1,
                "chara_id": chara_id,
                "dress_id": _CRANE_DEFAULT_DRESS_ID,
                "motion": _CRANE_NORMAL_MOTION,
                "face": (
                    _CRANE_PRIZE_FACES[int(timing.randint(0, len(_CRANE_PRIZE_FACES) - 1))]
                    if use_timing_face
                    else random.choice(_CRANE_PRIZE_FACES)
                ),
            }
            for i in range(resolved)
        ],
    }


class MacroCareerRunner:
    def __init__(
        self,
        *,
        fast_sleep: bool = False,
        account_salt: str = "",
        runtime_dir: Path | str | None = None,
        on_between_runs: Any = None,
    ) -> None:
        self._lock = threading.RLock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._fast_sleep = bool(fast_sleep)
        self._account_salt = str(account_salt or "").strip()
        self._runtime_dir = Path(runtime_dir).expanduser().resolve() if runtime_dir is not None else None
        self._on_between_runs = on_between_runs
        self._between_loop_runs: bool = False

        self.client: Any = None
        self.brain: BrainClient | None = None
        self.burn_clocks: bool = False
        self._cm_options: dict[str, Any] | None = None
        self._parent_options: dict[str, Any] | None = None
        self._skill_options: dict[str, Any] | None = None
        self._loop_config: dict[str, Any] = normalize_loop_config(None)
        self._loop_blueprint: dict[str, Any] | None = None
        self._loop_run_index: int = 1
        self._loop_runs_completed: int = 0
        self._loop_phase: str = ""
        self._loop_rest_total_s: float = 0.0
        self._loop_rest_until_mono: float = 0.0
        self._loop_rest_until_epoch: float = 0.0
        self._terminal_evo_sig: tuple[Any, ...] | None = None
        self._scenario_id: int = 5
        self._expected_scenario_id: int | None = None
        self._model_mode: str = DEFAULT_MODEL_MODE

        self._running: bool = False
        self._finished: bool = False
        self._stopped: bool = False
        self._status: str = "idle"
        self._error: str | None = None
        self._result: dict[str, Any] | None = None
        self._latest_account_data: dict[str, Any] | None = None
        self._latest_account_data_version: int = 0
        self._final_turn_payload: dict[str, Any] | None = None
        self._latest_career_state: dict[str, Any] | None = None
        self._archive_manifest: dict[str, Any] = {}
        self._archive_turns: list[dict[str, Any]] = []
        self._archive_last_turn_key: tuple[int, int] | None = None
        self._archive_replays: list[dict[str, Any]] = []
        self._archive_replay_keys: set[tuple[int, int, int, str]] = set()
        self._terminal_skills_bought: bool = False
        self._career_failed_this_run: bool = False

        self._viewer_id_hash: str = ""
        self._pending_drained_stories: list[int] = []
        self._pending_settled_races: list[dict[str, int]] = []
        self._last_command: dict[str, Any] | None = None
        self._rejected_programs: list[list[int]] = []
        self._rejected_commands: list[list[int]] = []
        self._rejected_squares: list[list[int]] = []
        self._rejected_square_board: tuple[int, int, tuple[tuple[int, int], ...]] | None = None
        self._pending_square_attempt: dict[str, Any] | None = None
        self._command_attempts: list[list[int]] = []
        self._prev_endpoint_was_master_square: bool = False
        self._master_square_streak: int = 0
        self._last_training_failed: bool = False
        self._rejected_skills: list[int] = []
        self._rejected_wisdom: bool = False
        self._rejected_turn: int = 0
        self._lineage_attempt_key: Any = None

        self._api_calls: int = 0
        self._clocks_used: int = 0
        self._alarm_clock_inventory: int = 0
        self._alarm_clock_inventory_known: bool = False
        self._trainings_failed: int = 0
        self._started_at: float | None = None
        self._ended_at: float | None = None
        self._last_action: str = "IDLE"
        self._history: list[dict[str, Any]] = []
        self._telemetry_turn: int = 0
        self._telemetry_playing_state: int = 0
        self._telemetry_stats: dict[str, int] = {
            "hp": 100,
            "max_hp": 100,
            "mood": 3,
            "speed": 0,
            "stamina": 0,
            "power": 0,
            "guts": 0,
            "wit": 0,
            "sp": 0,
            "fans": 0,
        }
        self._telemetry_tokens: dict[str, int] = {
            "da": 0,
            "pa": 0,
            "vo": 0,
            "vi": 0,
            "me": 0,
        }
        self._telemetry_songs: dict[str, int] = {
            "mastered": 0,
            "staged": 0,
            "concerts_done": 0,
        }
        self._telemetry_gm: dict[str, Any] = {
            "venus_levels": [0, 0, 0],
            "active_goddess": 0,
            "active_goddess_label": "",
            "pyramid": [],
            "gm_race_wins": 0,
            "gm_race_total": 0,
        }
        self._telemetry_aptitudes: dict[str, Any] | None = None
        self._telemetry_race_history: list[dict[str, int]] = []
        self._telemetry_card_id: str = ""
        self._telemetry_support_card_ids: list[int] = []

    @property
    def running(self) -> bool:
        with self._lock:
            return self._running

    @property
    def between_loop_runs(self) -> bool:
        with self._lock:
            return self._between_loop_runs and not self._stop_event.is_set()

    def _invoke_between_runs(self) -> None:
        hook = self._on_between_runs
        if callable(hook):
            try:
                hook()
            except Exception:
                return

    @property
    def finished(self) -> bool:
        with self._lock:
            return self._finished

    @property
    def latest_account_data(self) -> dict[str, Any] | None:
        with self._lock:
            return dict(self._latest_account_data) if isinstance(self._latest_account_data, dict) else None

    def latest_account_snapshot(self) -> tuple[dict[str, Any] | None, int]:
        with self._lock:
            data = dict(self._latest_account_data) if isinstance(self._latest_account_data, dict) else None
            return data, self._latest_account_data_version

    def set_burn_clocks(self, enabled: bool) -> None:
        with self._lock:
            self.burn_clocks = bool(enabled)

    def set_cm_options(self, cm_options: dict[str, Any] | None) -> None:
        with self._lock:
            self._cm_options = dict(cm_options) if isinstance(cm_options, dict) else None

    def set_parent_options(self, parent_options: dict[str, Any] | None) -> None:
        with self._lock:
            self._parent_options = dict(parent_options) if isinstance(parent_options, dict) else None

    def set_skill_options(self, skill_options: dict[str, Any] | None) -> None:
        with self._lock:
            self._skill_options = build_terminal_skill_options(skill_options) if isinstance(skill_options, dict) else None

    def set_loop_config(self, loop_config: dict[str, Any] | None) -> None:
        with self._lock:
            self._loop_config = normalize_loop_config(loop_config)

    def _is_loop_enabled(self) -> bool:
        with self._lock:
            return bool(self._loop_config.get("enabled", False)) and self._model_mode in ("scoremaxxer", "parent_farmer")

    def stop(self) -> None:
        self._stop_event.set()
        thread = self._thread
        if thread is not None and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=5.0)

    def clear_account_data(self) -> None:
        with self._lock:
            self._latest_account_data = None
            self._latest_account_data_version += 1

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            account = self._latest_account_data or {}
            light = account.get("single_mode_chara_light") or account.get("single_mode_chara") or {}
            elapsed_sec = 0.0
            if self._started_at is not None:
                end_ts = self._ended_at if self._ended_at is not None else time.monotonic()
                elapsed_sec = max(0.0, end_ts - self._started_at)
            loop_cfg = dict(self._loop_config)
            rest_rem_s = 0.0
            if self._loop_phase in ("resting", "waiting_tp") and self._loop_rest_until_mono > 0.0:
                rest_rem_s = max(0.0, self._loop_rest_until_mono - time.monotonic())
            return {
                "running": self._running,
                "finished": self._finished,
                "stopped": self._stopped,
                "stop_requested": bool(self._running and self._stop_event.is_set()),
                "status": self._status,
                "error": self._error,
                "last_error": self._error,
                "result": dict(self._result) if isinstance(self._result, dict) else None,
                "burn_clocks": self.burn_clocks,
                "scenario_id": self._scenario_id,
                "mode": self._model_mode,
                "loop_enabled": bool(loop_cfg.get("enabled", False)),
                "loop_config": loop_cfg,
                "loop_run_index": int(self._loop_run_index),
                "loop_runs_completed": int(self._loop_runs_completed),
                "loop_phase": self._loop_phase,
                "loop_rest_remaining_sec": round(rest_rem_s, 1),
                "loop_rest_total_sec": round(float(self._loop_rest_total_s), 1),
                "turn": self._telemetry_turn,
                "playing_state": self._telemetry_playing_state,
                "stats": dict(self._telemetry_stats),
                "tokens": dict(self._telemetry_tokens),
                "songs": dict(self._telemetry_songs),
                "gm": {
                    "venus_levels": list(self._telemetry_gm["venus_levels"]),
                    "active_goddess": int(self._telemetry_gm["active_goddess"]),
                    "active_goddess_label": str(self._telemetry_gm["active_goddess_label"]),
                    "pyramid": [dict(item) for item in self._telemetry_gm["pyramid"]],
                    "gm_race_wins": int(self._telemetry_gm["gm_race_wins"]),
                    "gm_race_total": int(self._telemetry_gm["gm_race_total"]),
                },
                "aptitudes": dict(self._telemetry_aptitudes) if isinstance(self._telemetry_aptitudes, dict) else None,
                "race_history": [dict(r) for r in self._telemetry_race_history],
                "single_mode_chara_id": int(light.get("single_mode_chara_id") or 0),
                "card_id": self._telemetry_card_id,
                "support_card_ids": list(self._telemetry_support_card_ids),
                "api_calls": self._api_calls,
                "clocks_used": self._clocks_used,
                "trainings_failed": int(self._trainings_failed),
                "elapsed_sec": round(elapsed_sec, 1),
                "last_action": self._last_action,
                "history": [dict(item) for item in self._history],
                "final_turn_export_ready": self._final_turn_payload is not None,
                "cm_active": bool(isinstance(self._cm_options, dict) and self._cm_options.get("cm_mode")),
                "parent_active": self._model_mode == "parent_farmer",
                "parent_scheduled_count": (
                    len(self._parent_options.get("parent_race_schedule") or {})
                    if isinstance(self._parent_options, dict)
                    else 0
                ),
            }

    def _capture_final_turn_export(self, state: dict[str, Any]) -> None:
        if not isinstance(state, dict):
            return
        chara = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else None
        cleaned = scrub_export_secrets(state)
        with self._lock:
            self._latest_career_state = cleaned
            if chara is not None:
                t_val = int(chara.get("turn") or 0)
                p_val = int(chara.get("playing_state") or 0)
                if not self._archive_manifest and int(chara.get("card_id") or 0) > 0:
                    self._archive_manifest = {
                        "card_id": int(chara.get("card_id") or 0),
                        "single_mode_chara_id": int(chara.get("single_mode_chara_id") or 0),
                        "scenario_id": int(self._scenario_id),
                        "mode": self._model_mode,
                        "started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    }
                key = (t_val, p_val)
                if t_val > 0 and key != self._archive_last_turn_key:
                    self._archive_last_turn_key = key
                    snap_entry = {
                        "turn": t_val,
                        "playing_state": p_val,
                        "ts": round(time.time(), 3),
                        "state": cleaned,
                    }
                    self._archive_turns.append(snap_entry)
                    if len(self._archive_turns) > 120:
                        del self._archive_turns[:-120]
        if not is_final_turn(chara):
            return
        payload = build_final_turn_payload(state)
        if payload is None:
            return
        with self._lock:
            self._final_turn_payload = payload

    def _record_replay(
        self,
        *,
        turn: int,
        program_id: int,
        rank: int,
        scenario_b64: str,
        kind: str = "career",
    ) -> None:
        if not scenario_b64:
            return
        digest = hashlib.sha256(scenario_b64.encode("ascii", errors="ignore")).hexdigest()[:16]
        key = (int(turn), int(program_id), int(rank), digest)
        with self._lock:
            if key in self._archive_replay_keys:
                return
            self._archive_replay_keys.add(key)
            self._archive_replays.append(
                {
                    "turn": int(turn),
                    "program_id": int(program_id),
                    "kind": str(kind),
                    "rank": int(rank),
                    "race_scenario_b64": scenario_b64,
                    "ts": round(time.time(), 3),
                }
            )
            if len(self._archive_replays) > 40:
                del self._archive_replays[:-40]

    def career_archive_export(self) -> dict[str, Any] | None:
        with self._lock:
            final_payload = self._final_turn_payload
            latest_state = self._latest_career_state
            turns = list(self._archive_turns)
            log = [dict(item) for item in self._history]
            manifest = dict(self._archive_manifest)
        if final_payload is None and latest_state is None and not turns and not log:
            return None
        fallback_final = final_payload or (build_final_turn_payload(latest_state) if isinstance(latest_state, dict) else None)
        chara = (fallback_final or {}).get("chara_info") or (latest_state or {}).get("chara_info") or {}
        if not manifest and isinstance(chara, dict):
            manifest = {
                "card_id": int(chara.get("card_id") or 0),
                "scenario_id": int(self._scenario_id),
                "mode": self._model_mode,
            }
        payload = build_career_archive_export(manifest, turns, log, fallback_final)
        return {
            "json": payload,
            "filename": export_filename(chara if isinstance(chara, dict) else None, suffix="career"),
            "turn": chara.get("turn") if isinstance(chara, dict) else None,
            "turn_count": len(turns),
            "replay_count": len(self._archive_replays),
        }

    def race_replays_export(self) -> dict[str, Any]:
        with self._lock:
            replays = list(self._archive_replays)
            manifest = dict(self._archive_manifest)
        chara = {"card_id": manifest.get("card_id")} if manifest.get("card_id") else {}
        return {
            "json": build_replays_export(replays),
            "filename": export_filename(chara, name="race_replays", suffix="replays"),
            "count": len(replays),
        }

    def final_turn_export(self) -> dict[str, Any] | None:
        with self._lock:
            payload = self._final_turn_payload
        if payload is None:
            return None
        chara = payload.get("chara_info") or {}
        return {
            "json": payload,
            "filename": export_filename(chara),
            "turn": chara.get("turn"),
        }

    def start(
        self,
        client: Any,
        brain: BrainClient,
        *,
        burn_clocks: bool = False,
        cm_options: dict[str, Any] | None = None,
        parent_options: dict[str, Any] | None = None,
        skill_options: dict[str, Any] | None = None,
        loop_config: dict[str, Any] | None = None,
        scenario_id: int | None = None,
        mode: str | None = None,
        initial_state: dict[str, Any] | None = None,
        account_data: dict[str, Any] | None = None,
        max_steps: int = 1200,
    ) -> None:
        if not str(getattr(brain, "api_key", "") or "").strip():
            raise BrainAPIError("Brain API key is required to run a career")
        resolved_mode = self._resolve_mode_arg(mode, cm_options, parent_options)
        expected_scen = self._validate_requested_selection(scenario_id, resolved_mode)
        with self._lock:
            if self._running:
                raise RuntimeError("Runner already running")
            self._reset_run_state(
                burn_clocks=burn_clocks,
                cm_options=cm_options,
                parent_options=parent_options,
                skill_options=skill_options,
                loop_config=loop_config,
                scenario_id=expected_scen,
                mode=resolved_mode,
            )
            self._running = True
            self._status = "running"
            self._thread = threading.Thread(
                target=self._worker_entry,
                kwargs={
                    "client": client,
                    "brain": brain,
                    "burn_clocks": burn_clocks,
                    "initial_state": initial_state,
                    "account_data": account_data,
                    "max_steps": max_steps,
                },
                daemon=True,
            )
            try:
                self._thread.start()
            except RuntimeError:
                self._running = False
                self._status = "error"
                self._ended_at = time.monotonic()
                raise

    def run_sync(
        self,
        client: Any,
        brain: BrainClient,
        *,
        burn_clocks: bool = False,
        cm_options: dict[str, Any] | None = None,
        parent_options: dict[str, Any] | None = None,
        skill_options: dict[str, Any] | None = None,
        loop_config: dict[str, Any] | None = None,
        scenario_id: int | None = None,
        mode: str | None = None,
        initial_state: dict[str, Any] | None = None,
        account_data: dict[str, Any] | None = None,
        max_steps: int = 1200,
    ) -> dict[str, Any]:
        if not str(getattr(brain, "api_key", "") or "").strip():
            raise BrainAPIError("Brain API key is required to run a career")
        resolved_mode = self._resolve_mode_arg(mode, cm_options, parent_options)
        expected_scen = self._validate_requested_selection(scenario_id, resolved_mode)
        with self._lock:
            if self._running:
                raise RuntimeError("Runner already running")
            self._reset_run_state(
                burn_clocks=burn_clocks,
                cm_options=cm_options,
                parent_options=parent_options,
                skill_options=skill_options,
                loop_config=loop_config,
                scenario_id=expected_scen,
                mode=resolved_mode,
            )
            self._running = True
            self._status = "running"
        self._worker_entry(
            client=client,
            brain=brain,
            burn_clocks=burn_clocks,
            initial_state=initial_state,
            account_data=account_data,
            max_steps=max_steps,
        )
        return self.snapshot()

    def _resolve_mode_arg(
        self,
        mode: str | None,
        cm_options: dict[str, Any] | None,
        parent_options: dict[str, Any] | None = None,
    ) -> str:
        if mode is not None and str(mode).strip():
            return normalize_model_mode(mode, DEFAULT_MODEL_MODE)
        if isinstance(parent_options, dict) and parent_options.get("parent_mode"):
            return "parent_farmer"
        if isinstance(cm_options, dict) and cm_options.get("cm_mode"):
            return "ace_factory"
        return DEFAULT_MODEL_MODE

    def _validate_requested_selection(self, scenario_id: int | None, mode: str) -> int | None:
        if scenario_id is None:
            if mode != DEFAULT_MODEL_MODE and not any(
                is_model_unlocked(sid, mode) for sid in _SCENARIO_PREFIXES
            ):
                raise ModeSealedError(f"{model_label(mode)} is sealed")
            return None
        sid = int(scenario_id)
        if not is_scenario_supported(sid):
            raise ValueError(f"Unsupported scenario {sid}")
        if not is_model_unlocked(sid, mode):
            raise ModeSealedError(f"{model_label(mode)} is sealed for {scenario_label(sid)}")
        return sid

    def _reset_run_state(
        self,
        *,
        burn_clocks: bool,
        cm_options: dict[str, Any] | None = None,
        parent_options: dict[str, Any] | None = None,
        skill_options: dict[str, Any] | None = None,
        loop_config: dict[str, Any] | None = None,
        scenario_id: int | None = None,
        mode: str = DEFAULT_MODEL_MODE,
    ) -> None:
        self._stop_event.clear()
        self.burn_clocks = bool(burn_clocks)
        self._cm_options = dict(cm_options) if isinstance(cm_options, dict) else None
        self._parent_options = dict(parent_options) if isinstance(parent_options, dict) else None
        self._skill_options = build_terminal_skill_options(skill_options) if isinstance(skill_options, dict) else None
        self._loop_config = normalize_loop_config(loop_config)
        self._loop_blueprint = None
        self._loop_run_index = 1
        self._loop_runs_completed = 0
        self._loop_phase = "running"
        self._between_loop_runs = False
        self._loop_rest_total_s = 0.0
        self._loop_rest_until_mono = 0.0
        self._loop_rest_until_epoch = 0.0
        self._terminal_evo_sig = None
        self._expected_scenario_id = scenario_id
        self._scenario_id = scenario_id if scenario_id is not None else 5
        self._model_mode = normalize_model_mode(mode, DEFAULT_MODEL_MODE)
        self._finished = False
        self._stopped = False
        self._error = None
        self._result = None
        self._latest_account_data = None
        self._final_turn_payload = None
        self._latest_career_state = None
        self._archive_manifest = {}
        self._archive_turns = []
        self._archive_last_turn_key = None
        self._archive_replays = []
        self._archive_replay_keys = set()
        self._terminal_skills_bought = False
        self._career_failed_this_run = False
        self._pending_drained_stories = []
        self._pending_settled_races = []
        self._last_command = None
        self._rejected_programs = []
        self._rejected_commands = []
        self._rejected_squares = []
        self._rejected_square_board = None
        self._pending_square_attempt = None
        self._command_attempts = []
        self._prev_endpoint_was_master_square = False
        self._master_square_streak = 0
        self._last_training_failed = False
        self._rejected_skills = []
        self._rejected_wisdom = False
        self._rejected_turn = 0
        self._lineage_attempt_key = None
        self._resume_pending = False
        self._api_calls = 0
        self._clocks_used = 0
        self._alarm_clock_inventory = 0
        self._alarm_clock_inventory_known = False
        self._trainings_failed = 0
        self._started_at = time.monotonic()
        self._ended_at = None
        self._last_action = "STARTING"
        self._history = []
        self._telemetry_turn = 0
        self._telemetry_playing_state = 0
        self._telemetry_stats = {
            "hp": 100,
            "max_hp": 100,
            "mood": 3,
            "speed": 0,
            "stamina": 0,
            "power": 0,
            "guts": 0,
            "wit": 0,
            "sp": 0,
            "fans": 0,
        }
        self._telemetry_tokens = {"da": 0, "pa": 0, "vo": 0, "vi": 0, "me": 0}
        self._telemetry_songs = {"mastered": 0, "staged": 0, "concerts_done": 0}
        self._telemetry_gm = {
            "venus_levels": [0, 0, 0],
            "active_goddess": 0,
            "active_goddess_label": "",
            "pyramid": [],
            "gm_race_wins": 0,
            "gm_race_total": 0,
        }
        self._telemetry_aptitudes = None
        self._telemetry_race_history = []
        self._telemetry_card_id = ""
        self._telemetry_support_card_ids = []

    def _check_stop(self) -> None:
        if self._stop_event.is_set():
            raise _StopCareerLoop()

    def _sleep_fixed(self, seconds: float) -> None:
        self._check_stop()
        if self._fast_sleep or seconds <= 0:
            return
        timing = getattr(self.client, "timing", None)
        if timing is not None and bool(getattr(timing, "disabled", False)):
            if seconds < 0.15:
                return
        end_ts = time.monotonic() + seconds
        while True:
            self._check_stop()
            rem = end_ts - time.monotonic()
            if rem <= 0:
                break
            time.sleep(min(0.05, rem))

    def _sleep_turn_pacing(
        self,
        *,
        turn: int = 0,
        low_energy: bool = False,
        after_failure: bool = False,
    ) -> None:
        self._check_stop()
        if self._fast_sleep:
            return
        timing = getattr(self.client, "timing", None)
        if timing is None:
            return
        if callable(getattr(timing, "sample_turn_delay", None)):
            if not bool(getattr(timing, "disabled", False)):
                try:
                    target = float(
                        timing.sample_turn_delay(
                            turn=turn,
                            low_energy=low_energy,
                            after_failure=after_failure,
                        )
                    )
                except TypeError:
                    target = float(timing.sample_turn_delay())
                rem_fn = getattr(timing, "remaining_wait", None)
                last_ts = getattr(self.client, "_last_raw_call_ts", None)
                wait_s = float(rem_fn(target, last_ts, min_micro=0.14)) if callable(rem_fn) else target
                self._sleep_fixed(wait_s)
            return
        if callable(getattr(timing, "sleep_turn", None)):
            timing.sleep_turn()

    def _sleep_endpoint_pacing(
        self,
        endpoint: str,
        *,
        streak: int = 0,
        item_count: int = 1,
        scale: float = 1.0,
        fallback_floor: float = 0.0,
        allow_distraction: bool = True,
    ) -> None:
        self._check_stop()
        if self._fast_sleep:
            return
        timing = getattr(self.client, "timing", None)
        if timing is None or bool(getattr(timing, "disabled", False)):
            if fallback_floor > 0.0:
                self._sleep_fixed(fallback_floor)
            return
        sample_fn = getattr(timing, "sample_endpoint_delay", None)
        if not callable(sample_fn):
            if fallback_floor > 0.0:
                self._sleep_fixed(fallback_floor)
            return
        try:
            target = float(
                sample_fn(
                    endpoint,
                    streak=streak,
                    item_count=item_count,
                    scale=scale,
                    allow_distraction=allow_distraction,
                )
            )
        except TypeError:
            target = float(sample_fn(endpoint))
        rem_fn = getattr(timing, "remaining_wait", None)
        last_ts = getattr(self.client, "_last_raw_call_ts", None)
        wait_s = float(rem_fn(target, last_ts, min_micro=0.12)) if callable(rem_fn) else target
        self._sleep_fixed(max(fallback_floor, wait_s))

    def _sleep_retry_pacing(self, base_min: float, base_max: float) -> None:
        self._check_stop()
        if self._fast_sleep:
            return
        timing = getattr(self.client, "timing", None)
        retry_fn = getattr(timing, "sample_retry_delay", None) if timing is not None else None
        wait_s = float(retry_fn(base_min, base_max)) if callable(retry_fn) else ((base_min + base_max) * 0.5)
        self._sleep_fixed(wait_s)

    def _sleep_error_retry(self, kind: str = "dialog", attempt: int = 0) -> None:
        self._check_stop()
        if self._fast_sleep:
            return
        timing = getattr(self.client, "timing", None)
        err_fn = getattr(timing, "sample_error_retry_delay", None) if timing is not None else None
        if callable(err_fn):
            wait_s = float(err_fn(kind, attempt))
        else:
            idx = max(0, int(attempt))
            if kind == "cooltime":
                base = min(8.0, 1.15 * (1.55 ** min(idx, 4)))
            elif kind in ("day_change", "session"):
                base = min(14.0, 2.5 * (1.6 ** min(idx, 3)))
            else:
                base = min(16.0, 2.2 * (1.65 ** min(idx, 4)))
            retry_fn = getattr(timing, "sample_retry_delay", None) if timing is not None else None
            wait_s = float(retry_fn(base * 0.78, base * 1.32)) if callable(retry_fn) else base
        self._sleep_fixed(wait_s)

    def _relogin_and_reload(
        self,
        state: dict[str, Any],
        *,
        reason: str,
        clear_reward: bool = False,
        retry_kind: str = "day_change",
        attempt: int = 0,
    ) -> dict[str, Any]:
        self._sleep_error_retry(retry_kind, attempt)
        login_fn = getattr(self.client, "login", None)
        if callable(login_fn):
            self._before_game_call()
            login_res = login_fn(read_info=False)
            if isinstance(login_res, dict):
                self._sync_alarm_clock_inventory(_unwrap_envelope(login_res))
            raw_vid = str(getattr(self.client, "viewer_id", "") or "").strip()
            if raw_vid and raw_vid != "0":
                self._set_viewer_hash(self.client)
        loaded = self._reload_career_state(state, clear_reward=clear_reward, update_telemetry=False)
        self._update_telemetry(state)
        turn = int((state.get("chara_info") or {}).get("turn") or self._telemetry_turn or 0)
        self._record_history(turn, "Recovery", reason, "relogin")
        return loaded

    def _before_game_call(self) -> None:
        self._check_stop()
        with self._lock:
            self._api_calls += 1

    def _rpc(self, endpoint: str, payload: dict[str, Any] | None = None, **kwargs: Any) -> dict[str, Any]:
        self._before_game_call()
        return self.client.call(endpoint, payload or {}, **kwargs)

    def _scenario_ep(self, op: str) -> str:
        prefix = _SCENARIO_PREFIXES.get(self._scenario_id, "single_mode_venus")
        return f"{prefix}/{op}"

    def _load_career(self, expected: dict[str, Any], *, clock_check: bool = False) -> dict[str, Any]:
        self._before_game_call()
        loaded = _normalize_career_state(_unwrap_envelope(self.client.load_career(self._scenario_id)))
        chara = loaded.get("chara_info") or {}
        if not chara and not clock_check:
            raise RuntimeError("Career load returned no active trainee")
        expected_id = int(expected.get("single_mode_chara_id") or 0)
        actual_id = int(chara.get("single_mode_chara_id") or 0)
        scenario = int(chara.get("scenario_id") or self._scenario_id)
        if (expected_id and actual_id and expected_id != actual_id) or scenario != self._scenario_id:
            raise RuntimeError("Active career changed. Refresh and resume the new career.")
        return loaded

    def _record_history(self, turn: int, kind: str, action: str, detail: str = "") -> None:
        with self._lock:
            self._last_action = action
            entry = {
                "turn": int(turn),
                "kind": kind,
                "type": kind,
                "action": action,
                "detail": detail,
                "snapshot": detail,
                "ts": round(time.time(), 3),
            }
            self._history.append(entry)
            if len(self._history) > 80:
                self._history = self._history[-80:]

    def _is_master_square_phase(self, state: dict[str, Any]) -> bool:
        chara = state.get("chara_info") or {}
        try:
            return int(chara.get("playing_state") or 0) == 10
        except (AttributeError, TypeError, ValueError):
            return False

    def _square_board_signature(self, state: dict[str, Any]) -> tuple[int, int, tuple[tuple[int, int], ...]]:
        chara = state.get("chara_info") or {}
        chara = chara if isinstance(chara, dict) else {}
        live = state.get("live_data_set") or {}
        turn = int(chara.get("turn") or self._telemetry_turn or 0)
        playing_state = int(chara.get("playing_state") or 0)
        board = live.get("next_square_info_array") if isinstance(live, dict) else None
        offered = tuple(
            (int(row.get("square_id") or 0), int(row.get("square_num") or 0))
            for row in board
            if isinstance(row, dict)
        ) if isinstance(board, list) else ()
        return turn, playing_state, offered

    def _square_state_signature(self, state: dict[str, Any]) -> tuple[Any, ...] | None:
        chara = state.get("chara_info") or {}
        chara = chara if isinstance(chara, dict) else {}
        live = state.get("live_data_set") or {}
        performance = live.get("live_performance_info") if isinstance(live, dict) else None
        if not isinstance(performance, dict):
            return None
        raw_balances = [performance.get(key) for key in ("dance", "passion", "vocal", "visual", "mental")]
        if any(value is None for value in raw_balances):
            return None
        try:
            balances = tuple(int(value) for value in raw_balances)
        except (TypeError, ValueError):
            return None

        def song_ids(key: str) -> tuple[int, ...]:
            values = live.get(key) if isinstance(live, dict) else None
            if not isinstance(values, list):
                return ()
            ids = set()
            for value in values:
                try:
                    ids.add(int(value))
                except (TypeError, ValueError):
                    continue
            return tuple(sorted(ids))

        return (
            int(chara.get("turn") or self._telemetry_turn or 0),
            int(chara.get("playing_state") or 0),
            balances,
            song_ids("master_live_id_array"),
            song_ids("next_live_id_array"),
        )

    def _sync_rejected_squares(self, state: dict[str, Any]) -> None:
        if self._rejected_squares and (
            not self._is_master_square_phase(state)
            or self._rejected_square_board != self._square_board_signature(state)
        ):
            self._rejected_squares.clear()
            self._rejected_square_board = None

    def _reconcile_rejected_square(self, exc: BaseException, state: dict[str, Any]) -> None:
        attempt = self._pending_square_attempt
        self._pending_square_attempt = None
        if not isinstance(attempt, dict):
            return
        if getattr(exc, "endpoint", None) != "single_mode_live/master_square":
            return
        if getattr(exc, "ambiguous", False) or getattr(exc, "code", None) is None:
            return
        if attempt.get("playing_state") != 10 or not self._is_master_square_phase(state):
            return
        turn = int(attempt.get("turn") or 0)
        square_id = int(attempt.get("square_id") or 0)
        if turn <= 0 or square_id <= 0:
            return
        board = attempt.get("board")
        if not isinstance(board, tuple) or len(board) != 3 or not board[2]:
            return
        if square_id not in {offered_id for offered_id, _position in board[2]}:
            return
        if self._square_board_signature(state) != board:
            return
        before_state = attempt.get("state")
        if before_state is None or self._square_state_signature(state) != before_state:
            return
        pair = [turn, square_id]
        if self._rejected_square_board != board:
            self._rejected_squares.clear()
            self._rejected_square_board = board
        if pair not in self._rejected_squares:
            self._rejected_squares.append(pair)
            del self._rejected_squares[:-32]

    def _is_cm_active(self) -> bool:
        return bool(isinstance(self._cm_options, dict) and self._cm_options.get("cm_mode"))

    def _buy_terminal_skills(self, state: dict[str, Any]) -> None:
        if self._is_cm_active() or (self._scenario_id == 5 and self._model_mode in ("scoremaxxer", "parent_farmer")):
            return
        chara = state.get("chara_info")
        if not isinstance(chara, dict):
            return
        if int(chara.get("skill_point") or 0) <= 0:
            return
        finished = isinstance(state.get("single_mode_finish_common"), dict)
        turn = int(chara.get("turn") or 0)
        playing_state = int(chara.get("playing_state") or 0)
        pending_events = bool(state.get("unchecked_event_array") or [])
        at_finish_screen = turn >= FINAL_CAREER_TURN and playing_state == 5 and not pending_events
        if not finished and not at_finish_screen and turn <= FINAL_CAREER_TURN:
            return
        bundle = terminal_skill_bundle(chara, rejected_skills=self._rejected_skills)
        if not bundle:
            self._terminal_skills_bought = True
            return
        self._execute_rpc_step(
            {
                "endpoint": self._scenario_ep("gain_skills"),
                "payload": {"gain_skill_info_array": bundle, "current_turn": turn},
            },
            state,
        )
        self._terminal_skills_bought = True

    def _update_telemetry(self, state: dict[str, Any]) -> None:
        self._capture_final_turn_export(state)
        chara = state.get("chara_info")
        live = state.get("live_data_set")
        venus = state.get("venus_data_set")
        with self._lock:
            if isinstance(chara, dict):
                turn_val = int(chara.get("turn") or 0)
                if turn_val != self._rejected_turn:
                    self._rejected_skills.clear()
                    self._rejected_wisdom = False
                    self._rejected_turn = turn_val
                self._telemetry_turn = turn_val
                self._telemetry_playing_state = int(chara.get("playing_state") or 0)
                if int(chara.get("card_id") or 0) > 0:
                    self._telemetry_card_id = str(int(chara.get("card_id") or 0))
                raw_sups = chara.get("support_card_array")
                if isinstance(raw_sups, list) and raw_sups:
                    sup_pairs: list[tuple[int, int]] = []
                    for idx_s, row in enumerate(raw_sups):
                        if isinstance(row, dict):
                            scid = int(row.get("support_card_id") or 0)
                            pos = int(row.get("position") or (idx_s + 1))
                            if scid > 0:
                                sup_pairs.append((pos, scid))
                    sup_pairs.sort(key=lambda item: item[0])
                    if sup_pairs:
                        self._telemetry_support_card_ids = [scid for _, scid in sup_pairs]
                self._telemetry_stats = {
                    "hp": int(chara.get("vital") or 0),
                    "max_hp": int(chara.get("max_vital") or 100),
                    "mood": int(chara.get("motivation") or 3),
                    "speed": int(chara.get("speed") or 0),
                    "stamina": int(chara.get("stamina") or 0),
                    "power": int(chara.get("power") or 0),
                    "guts": int(chara.get("guts") or 0),
                    "wit": int(chara.get("wiz") or 0),
                    "sp": int(chara.get("skill_point") or 0),
                    "fans": int(chara.get("fans") or 0),
                }
                if chara.get("proper_ground_turf") is not None or chara.get("proper_distance_short") is not None:
                    self._telemetry_aptitudes = {
                        "ground": [
                            int(chara.get("proper_ground_turf") or 1),
                            int(chara.get("proper_ground_dirt") or 1),
                        ],
                        "distance": [
                            int(chara.get("proper_distance_short") or 1),
                            int(chara.get("proper_distance_mile") or 1),
                            int(chara.get("proper_distance_middle") or 1),
                            int(chara.get("proper_distance_long") or 1),
                        ],
                        "style": [
                            int(chara.get("proper_running_style_nige") or 1),
                            int(chara.get("proper_running_style_senko") or 1),
                            int(chara.get("proper_running_style_sashi") or 1),
                            int(chara.get("proper_running_style_oikomi") or 1),
                        ],
                        "source": "wire",
                    }
            raw_rh = state.get("race_history")
            if isinstance(raw_rh, list):
                rh_list: list[dict[str, int]] = []
                for row in raw_rh:
                    if isinstance(row, dict):
                        t_r = int(row.get("turn") or 0)
                        if t_r > 0:
                            rh_list.append({
                                "turn": t_r,
                                "program_id": int(row.get("program_id") or 0),
                                "result_rank": int(row.get("result_rank") or 0),
                            })
                self._telemetry_race_history = rh_list
            if isinstance(live, dict):
                perf = live.get("live_performance_info")
                if isinstance(perf, dict):
                    self._telemetry_tokens = {
                        "da": int(perf.get("dance") or 0),
                        "pa": int(perf.get("passion") or 0),
                        "vo": int(perf.get("vocal") or 0),
                        "vi": int(perf.get("visual") or 0),
                        "me": int(perf.get("mental") or 0),
                    }
                self._telemetry_songs = {
                    "mastered": len(live.get("master_live_id_array") or []),
                    "staged": len(live.get("next_live_id_array") or []),
                    "concerts_done": len(live.get("live_result_array") or []),
                }
            if isinstance(venus, dict):
                v_map: dict[int, int] = {}
                for row in venus.get("venus_chara_info_array") or []:
                    if isinstance(row, dict):
                        gcid = int(row.get("chara_id") or 0)
                        if gcid in (9040, 9041, 9042):
                            v_map[gcid] = int(row.get("venus_level") or 0)
                act_g = 0
                for eff in venus.get("venus_spirit_active_effect_info_array") or []:
                    if isinstance(eff, dict):
                        gid = int(eff.get("chara_id") or 0)
                        if gid in (9040, 9041, 9042):
                            act_g = gid
                            break
                pyramid: list[dict[str, int]] = []
                for sp in venus.get("spirit_info_array") or []:
                    if isinstance(sp, dict):
                        snum = int(sp.get("spirit_num") or 0)
                        if 1 <= snum <= 15:
                            pyramid.append({
                                "num": snum,
                                "spirit_id": int(sp.get("spirit_id") or 0),
                                "effect_group_id": int(sp.get("effect_group_id") or 0),
                            })
                pyramid.sort(key=lambda item: item["num"])
                rhist = [r for r in (venus.get("venus_race_history_array") or []) if isinstance(r, dict)]
                self._telemetry_gm = {
                    "venus_levels": [v_map.get(9040, 0), v_map.get(9041, 0), v_map.get(9042, 0)],
                    "active_goddess": act_g,
                    "active_goddess_label": _GODDESS_LABELS.get(act_g, ""),
                    "pyramid": pyramid,
                    "gm_race_wins": sum(1 for r in rhist if int(r.get("result_rank") or 99) == 1),
                    "gm_race_total": len(rhist),
                }

    def _bootstrap_or_resume_state(
        self,
        *,
        initial_state: dict[str, Any] | None,
        account_data: dict[str, Any] | None,
    ) -> dict[str, Any]:
        if isinstance(initial_state, dict):
            if isinstance(account_data, dict):
                acct_init = _unwrap_envelope(account_data)
                raw_init_items = acct_init.get("item_list")
                if raw_init_items is None:
                    raw_init_items = acct_init.get("user_item_array")
                if isinstance(raw_init_items, list):
                    self._alarm_clock_inventory = item_count(raw_init_items, 95)
                    self._alarm_clock_inventory_known = True
            normalized = _normalize_career_state(_unwrap_envelope(initial_state))
            chara = normalized.get("chara_info") if isinstance(normalized.get("chara_info"), dict) else {}
            inferred_scen = int(chara.get("scenario_id") or 0)
            if inferred_scen not in _SCENARIO_PREFIXES:
                if inferred_scen == 0 and isinstance(normalized.get("venus_data_set"), dict):
                    inferred_scen = 5
                elif not is_scenario_supported(inferred_scen):
                    raise RuntimeError(f"Career scenario {inferred_scen} is not supported (only Grand Masters is supported)")
            if self._expected_scenario_id is not None and inferred_scen != self._expected_scenario_id:
                raise RuntimeError(
                    f"Career scenario {inferred_scen}, not {scenario_label(self._expected_scenario_id)} ({self._expected_scenario_id})"
                )
            if not is_model_unlocked(inferred_scen, self._model_mode):
                raise ModeSealedError(f"{model_label(self._model_mode)} is sealed for {scenario_label(inferred_scen)}")
            self._scenario_id = inferred_scen
            if callable(getattr(self.client, "set_scenario", None)):
                self.client.set_scenario(inferred_scen)
            self._update_telemetry(normalized)
            return normalized

        if isinstance(account_data, dict):
            acct = _unwrap_envelope(account_data)
        else:
            self._before_game_call()
            acct = _unwrap_envelope(self.client.login(read_info=False))

        if isinstance(acct, dict):
            with self._lock:
                self._latest_account_data = acct
                self._latest_account_data_version += 1

        raw_items = acct.get("item_list")
        if raw_items is None:
            raw_items = acct.get("user_item_array")
        if isinstance(raw_items, list):
            self._alarm_clock_inventory = item_count(raw_items, 95)
            self._alarm_clock_inventory_known = True
        else:
            self._alarm_clock_inventory = 0
            self._alarm_clock_inventory_known = False
        active_light = acct.get("single_mode_chara_light") or acct.get("single_mode_chara")
        if isinstance(active_light, dict) and int(active_light.get("single_mode_chara_id") or 0) > 0:
            active_scen = int(active_light.get("scenario_id") or 0)
            if not is_scenario_supported(active_scen):
                raise RuntimeError(f"Career scenario {active_scen} is not supported (only Grand Masters is supported)")
            if self._expected_scenario_id is not None and active_scen != self._expected_scenario_id:
                raise RuntimeError(
                    f"Career scenario {active_scen}, not {scenario_label(self._expected_scenario_id)} ({self._expected_scenario_id})"
                )
            if not is_model_unlocked(active_scen, self._model_mode):
                raise ModeSealedError(f"{model_label(self._model_mode)} is sealed for {scenario_label(active_scen)}")
            self._scenario_id = active_scen
            self._sleep_endpoint_pacing(self._scenario_ep("load"), allow_distraction=False)
            loaded = self._load_career(active_light)
            self._update_telemetry(loaded)
            turn = int((loaded.get("chara_info") or {}).get("turn") or 1)
            self._record_history(turn, "Resume", f"Resumed active {scenario_label(active_scen)} career", f"Turn {turn}")
            return loaded

        raise RuntimeError(
            "no active career (start one in-game)"
        )

    def _apply_event_result(self, state: dict[str, Any], result: dict[str, Any]) -> None:
        pending = state.get("unchecked_event_array")
        turn = (state.get("chara_info") or {}).get("turn")
        _merge_career_state(state, _unwrap_envelope(result))
        if pending and state.get("unchecked_event_array") == pending:
            self._reload_career_state(state, update_telemetry=False)
            if state.get("unchecked_event_array") == pending and (state.get("chara_info") or {}).get("turn") == turn:
                raise RuntimeError("Event queue unchanged after reload")

    def _drain_single_choice_events(self, state: dict[str, Any]) -> bool:
        for ev_idx in range(64):
            self._check_stop()
            events = state.get("unchecked_event_array") or []
            if not isinstance(events, list) or not events:
                return False
            ev = events[0]
            if not isinstance(ev, dict):
                return False
            raw_event_id = ev.get("event_id")
            if isinstance(raw_event_id, int) and not isinstance(raw_event_id, bool) and raw_event_id > 0:
                event_id = raw_event_id
            else:
                raise RuntimeError(f"Queued event has no usable event_id: {raw_event_id!r}")
            story_id = ev.get("story_id")
            story_int = 0
            if isinstance(story_id, int) and not isinstance(story_id, bool):
                story_int = story_id
            elif isinstance(story_id, str) and story_id.strip().isdigit():
                story_int = int(story_id.strip())
            choices = _event_choices(ev)
            if len(choices) > 1 or event_id == LEGACY_EVENT_ID or story_int == LEGACY_STORY_ID:
                return True
            turn = int((state.get("chara_info") or {}).get("turn") or 1)
            raw_chara_id = ev.get("chara_id")
            if isinstance(raw_chara_id, int) and not isinstance(raw_chara_id, bool):
                chara_id = raw_chara_id
            elif isinstance(raw_chara_id, str) and raw_chara_id.strip().isdigit():
                chara_id = int(raw_chara_id.strip())
            else:
                chara_id = 0
            self._sleep_endpoint_pacing(self._scenario_ep("check_event"), streak=ev_idx)
            res = self._rpc(
                self._scenario_ep("check_event"),
                {
                    "event_id": event_id,
                    "chara_id": chara_id,
                    "choice_number": 0,
                    "current_turn": turn,
                },
            )
            if story_int > 0:
                self._pending_drained_stories.append(story_int)
            self._apply_event_result(state, res)
            self._update_telemetry(state)
        raise RuntimeError("64 undrained single-choice events in a row")

    def _complete_minigame_if_active(self, state: dict[str, Any]) -> bool:
        chara = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else {}
        if int(chara.get("playing_state") or 0) != 6:
            return False
        events = state.get("unchecked_event_array") or []
        if isinstance(events, list) and events:
            return False
        rec_err_cls = _state_recovery_error_cls()
        turn = max(1, int(chara.get("turn") or 1))
        endpoint = self._scenario_ep("minigame_end")
        timing = getattr(self.client, "timing", None)
        ladder = _crane_retry_ladder(_sample_crane_plushie_count(timing))
        for idx, count in enumerate(ladder):
            self._check_stop()
            chara_now = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else chara
            turn_now = max(1, int(chara_now.get("turn") or turn))
            if int(chara_now.get("playing_state") or 0) != 6 or turn_now != turn or state.get("unchecked_event_array"):
                return True
            mg_result = _build_crane_result(chara_now, count=count, timing=timing)
            if idx == 0:
                self._sleep_endpoint_pacing(endpoint, item_count=count)
            else:
                self._sleep_retry_pacing(0.35, 0.85)
            try:
                res = self._rpc(
                    endpoint,
                    {"result": mg_result, "current_turn": turn_now},
                )
            except rec_err_cls as exc:
                if not _is_action_rejection(exc) or idx + 1 >= len(ladder):
                    raise
                next_count = ladder[idx + 1]
                self._record_history(
                    turn_now,
                    "Recovery",
                    f"Claw machine ({mg_result['result_value']} plushies) rejected; retrying with {next_count}",
                    "minigame_fallback",
                )
                self._reload_career_state(state, update_telemetry=False)
                self._update_telemetry(state)
                continue
            _merge_career_state(state, _unwrap_envelope(res))
            if (state.get("chara_info") or {}).get("playing_state") == 6 and not state.get("unchecked_event_array"):
                self._reload_career_state(state, update_telemetry=False)
            self._update_telemetry(state)
            got = int(mg_result["result_value"])
            label = f"Won claw machine ({got} plushies)" if got > 0 else "Completed claw machine"
            self._record_history(turn_now, "Minigame", label, f"Turn {turn_now}")
            return True
        return False

    def _set_viewer_hash(self, client: Any) -> None:
        raw_vid = str(getattr(client, "viewer_id", "") or "").strip()
        if not raw_vid or raw_vid == "0":
            raise RuntimeError("Client viewer identity is unavailable")
        material = f"{self._account_salt}:{raw_vid}" if self._account_salt else raw_vid
        self._viewer_id_hash = hashlib.sha256(material.encode("utf-8")).hexdigest()

    def _sync_alarm_clock_inventory(self, data: dict[str, Any]) -> None:
        if isinstance(data, dict):
            for key in ("user_item", "user_item_array", "item_list", "update_item_array"):
                ui = data.get(key)
                if isinstance(ui, dict):
                    if int(ui.get("item_id") or 0) == 95 and ui.get("number") is not None:
                        self._alarm_clock_inventory = max(0, int(ui["number"]))
                        self._alarm_clock_inventory_known = True
                        return
                elif isinstance(ui, list):
                    for entry in ui:
                        if (
                            isinstance(entry, dict)
                            and int(entry.get("item_id") or 0) == 95
                            and entry.get("number") is not None
                        ):
                            self._alarm_clock_inventory = max(0, int(entry["number"]))
                            self._alarm_clock_inventory_known = True
                            return
        imap = getattr(self.client, "item_map", None)
        if isinstance(imap, dict) and 95 in imap and imap[95] is not None:
            self._alarm_clock_inventory = max(0, int(imap[95]))
            self._alarm_clock_inventory_known = True

    def _clocks_budget(self, state: dict[str, Any]) -> tuple[int, int]:
        if not self._alarm_clock_inventory_known:
            imap = getattr(self.client, "item_map", None)
            if isinstance(imap, dict) and 95 in imap and imap[95] is not None:
                self._alarm_clock_inventory = max(0, int(imap[95]))
                self._alarm_clock_inventory_known = True
        home = state.get("home_info") or {}
        free_clocks = max(0, int(home.get("available_free_continue_num") or 0))
        avail_cont = home.get("available_continue_num")
        if isinstance(avail_cont, int) and not isinstance(avail_cont, bool):
            career_cap = max(0, avail_cont)
            if self._alarm_clock_inventory_known:
                total_avail = min(career_cap, free_clocks + max(0, self._alarm_clock_inventory))
            else:
                total_avail = career_cap
        else:
            total_avail = max(0, free_clocks + max(0, self._alarm_clock_inventory))
        return total_avail, min(free_clocks, total_avail)

    def _apply_continue(
        self, state: dict[str, Any], data: dict[str, Any], cont_type: int,
    ) -> None:
        home = state.get("home_info") or {}
        before = self._alarm_clock_inventory if self._alarm_clock_inventory_known else None
        with self._lock:
            self._clocks_used += 1
        self._sync_alarm_clock_inventory(data)
        if cont_type == 2 and before is not None:
            self._alarm_clock_inventory = min(self._alarm_clock_inventory, max(0, before - 1))
        _merge_career_state(state, data)
        current = dict(state.get("home_info") or {})
        for key, used in (("available_continue_num", 1), ("available_free_continue_num", int(cont_type == 1))):
            if isinstance(home.get(key), int) and not isinstance(home[key], bool):
                remaining = max(0, home[key] - used)
                reported = current.get(key)
                current[key] = min(remaining, max(0, int(reported))) if reported is not None else remaining
        if current:
            state["home_info"] = current

    def _refresh_home_info_for_clock(self, state: dict[str, Any]) -> bool:
        home = state.get("home_info") or {}
        avail_raw = home.get("available_continue_num")
        has_avail = isinstance(avail_raw, int) and not isinstance(avail_raw, bool)
        if not has_avail or int(avail_raw) > 0:
            current = state.get("chara_info") or {}
            fresh = self._load_career(current, clock_check=True)
            chara = fresh.get("chara_info") or {}
            if current.get("playing_state") in (3, 14) and (
                chara.get("turn", current.get("turn")) != current.get("turn")
                or chara.get("playing_state", current["playing_state"]) != current["playing_state"]
            ):
                state.clear()
                state.update(fresh)
                self._update_telemetry(state)
                return False
            if isinstance(fresh.get("home_info"), dict):
                state["home_info"] = fresh["home_info"]
        return True

    def _decode_race_payload(
        self,
        payload: dict[str, Any],
        state: dict[str, Any],
        sm_cid: int,
        default_rank: int,
        *,
        allow_state_scenario: bool = False,
    ) -> tuple[int, int]:
        vds = payload.get("venus_data_set") if isinstance(payload.get("venus_data_set"), dict) else {}
        state_vds = state.get("venus_data_set") if isinstance(state.get("venus_data_set"), dict) else {}
        rsi = (
            payload.get("race_start_info")
            or vds.get("race_start_info")
            or state.get("race_start_info")
            or state_vds.get("race_start_info")
            or {}
        )
        pid = int(rsi.get("program_id") or 0) if isinstance(rsi, dict) and rsi.get("program_id") else 0
        horses = rsi.get("race_horse_data") if isinstance(rsi, dict) else None
        scenario_b64 = payload.get("race_scenario") or vds.get("race_scenario")
        if allow_state_scenario and not isinstance(scenario_b64, str):
            scenario_b64 = state.get("race_scenario") or state_vds.get("race_scenario")
        rank = default_rank
        if isinstance(scenario_b64, str) and isinstance(horses, list) and sm_cid > 0:
            rank = decode_player_rank(scenario_b64, horses, sm_cid)
            turn = int(((state.get("chara_info") or {}).get("turn")) or self._telemetry_turn or 0)
            kind = "venus" if self._scenario_id == 5 else "career"
            self._record_replay(turn=turn, program_id=pid, rank=rank, scenario_b64=scenario_b64, kind=kind)
        return rank, pid

    def _reload_career_state(
        self,
        state: dict[str, Any],
        *,
        clear_reward: bool = False,
        reset_master_square: bool = True,
        update_telemetry: bool = True,
    ) -> dict[str, Any]:
        loaded = self._load_career(state.get("chara_info") or {})
        state.clear()
        state.update(loaded)
        if clear_reward:
            state.pop("race_reward_info", None)
        if reset_master_square:
            self._prev_endpoint_was_master_square = False
            self._master_square_streak = 0
        if update_telemetry:
            self._update_telemetry(state)
        return loaded

    def _record_rejected_program(self, turn: int, pid: int) -> None:
        pair = [turn, pid]
        if pid > 0 and pair not in self._rejected_programs:
            self._rejected_programs.append(pair)
            del self._rejected_programs[:-32]

    def _execute_race_macro(
        self,
        op: str,
        params: dict[str, Any],
        state: dict[str, Any],
    ) -> None:
        chara = state.get("chara_info") or {}
        turn = int(chara.get("turn") or params.get("current_turn") or 1)
        pid = int(
            params.get("program_id")
            or (state.get("race_start_info") or {}).get("program_id")
            or chara.get("race_program_id")
            or 0
        )
        mandatory = bool(params.get("mandatory", False))
        raw_target_rank = params.get("target_rank")
        if raw_target_rank is None or isinstance(raw_target_rank, bool):
            target_rank = 18
        else:
            target_rank = max(0, min(18, int(raw_target_rank)))
        phase = str(params.get("phase") or "start")
        rec_err_cls = _state_recovery_error_cls()

        if op == "race_macro":
            if pid <= 0:
                raise BrainAPIError("race_macro missing positive program_id")
            if [turn, pid] in self._rejected_programs:
                self._record_history(turn, "Race", f"Program {pid} already raced this turn", "Skipped")
                return
            state.pop("race_reward_info", None)
            live = state.get("race_start_info") or {}
            live_pid = int(live.get("program_id") or 0) if isinstance(live, dict) else 0
            if pid > 0 and live_pid == pid:
                entry_res = None
                self._record_history(turn, "Race", f"Program {pid} already entered", "Starting")
            else:
                entry_res = None
                for _entry_try in range(2):
                    self._sleep_endpoint_pacing(self._scenario_ep("race_entry"))
                    try:
                        entry_res = self._rpc(
                            self._scenario_ep("race_entry"),
                            {"program_id": pid, "current_turn": turn},
                        )
                        break
                    except rec_err_cls as exc:
                        code = getattr(exc, "code", None)
                        if code == 1503 and _entry_try == 0:
                            self._relogin_and_reload(state, reason="Date changed (1503) during race entry")
                            turn = int((state.get("chara_info") or {}).get("turn") or turn)
                            cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                            if cur_ps in (2, 3, 4):
                                break
                            continue
                        if code not in (102, 205):
                            raise
                        entry_res = None
                        self._record_history(
                            turn, "Race", f"Program {pid} was already entered", "Starting directly"
                        )
                        break

            if entry_res is not None:
                _merge_career_state(state, _unwrap_envelope(entry_res))
                self._update_telemetry(state)
                has_multi_choice = self._drain_single_choice_events(state)
                if has_multi_choice:
                    self._record_history(turn, "Race", f"Entered race {pid} (awaiting pre-race choice)", "Multi-choice")
                    return
            cur_ps_after_entry = int((state.get("chara_info") or {}).get("playing_state") or 0)
            if cur_ps_after_entry == 3:
                phase = "end"
            elif cur_ps_after_entry == 4:
                phase = "out"
            else:
                phase = "start"

        if op == "race_resume_macro":
            has_multi_choice = self._drain_single_choice_events(state)
            if has_multi_choice:
                return

        if phase == "start":
            requested_style = int((self._parent_options or {}).get("parent_running_style") or 0) if self._model_mode == "parent_farmer" else 0
            running_style = params.get("running_style")
            if requested_style in (1, 2, 3, 4) and running_style is not None:
                running_style = requested_style
            if (
                isinstance(running_style, int)
                and not isinstance(running_style, bool)
                and 1 <= running_style <= 4
                and pid > 0
            ):
                self._sleep_endpoint_pacing(
                    self._scenario_ep("change_running_style"),
                    allow_distraction=False,
                )
                try:
                    style_res = self._rpc(
                        self._scenario_ep("change_running_style"),
                        {"program_id": pid, "running_style": running_style, "current_turn": turn},
                    )
                    _merge_career_state(state, _unwrap_envelope(style_res))
                except rec_err_cls as exc:
                    if getattr(exc, "code", None) not in (102, 205, 1503):
                        raise
                    if requested_style:
                        if exc.code == 1503:
                            self._relogin_and_reload(state, reason="Date changed (1503) during style selection")
                        else:
                            self._reload_career_state(state)
                        current = state.get("chara_info") or {}
                        if current.get("playing_state") != 2 or current.get("turn") != turn:
                            return
                        if current.get("race_running_style") != requested_style:
                            raise RuntimeError("Running style change rejected. Check the race in game.") from exc

        rank = 0
        sm_cid = int((state.get("chara_info") or {}).get("single_mode_chara_id") or 0)

        if phase == "start":
            start_res = None
            for _start_try in range(3):
                self._sleep_endpoint_pacing(self._scenario_ep("race_start"))
                try:
                    start_res = self._rpc(
                        self._scenario_ep("race_start"),
                        {"is_short": 1, "current_turn": turn},
                    )
                    break
                except rec_err_cls as exc:
                    code = getattr(exc, "code", None)
                    if code == 102:
                        loaded = self._reload_career_state(state)
                        cur_ps = _race_phase_after_reload(state, turn, 3)
                        if cur_ps == 4:
                            phase = "out"
                            break
                        if cur_ps != 3:
                            return
                        start_res = {"data": loaded}
                        break
                    if code == 1503 and _start_try < 2:
                        loaded = self._relogin_and_reload(
                            state,
                            reason="Date changed (1503) during race start",
                            attempt=_start_try,
                        )
                        turn = int((state.get("chara_info") or {}).get("turn") or turn)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 4:
                            phase = "out"
                            break
                        if cur_ps == 3:
                            start_res = {"data": loaded}
                            break
                        if cur_ps != 2 and not state.get("race_start_info"):
                            return
                        continue
                    if (code in _RACE_SIM_RETRY_CODES or code == 208) and _start_try < 2:
                        self._sleep_error_retry("cooltime" if code == 208 else "dialog", _start_try)
                        loaded = self._reload_career_state(state)
                        turn = int((state.get("chara_info") or {}).get("turn") or turn)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 4:
                            phase = "out"
                            break
                        if cur_ps == 3:
                            start_res = {"data": loaded}
                            break
                        if cur_ps != 2 and not state.get("race_start_info"):
                            return
                        continue
                    if code != 205:
                        raise
                    self._reload_career_state(state)
                    cur_turn = int((state.get("chara_info") or {}).get("turn") or turn)
                    cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                    if cur_ps == 4:
                        phase = "out"
                        break
                    if cur_ps == 3 and state.get("race_start_info"):
                        start_res = {"data": dict(state)}
                        break
                    self._record_rejected_program(cur_turn, pid)
                    self._record_history(cur_turn, "Race", f"Program {pid} refused to start (205)", "Reloaded")
                    return

            if phase == "start" and start_res is not None:
                start_data = _unwrap_envelope(start_res)
                _merge_career_state(state, start_data)
                rank, decoded_pid = self._decode_race_payload(start_data, state, sm_cid, rank)
                if pid <= 0 and decoded_pid > 0:
                    pid = decoded_pid
                phase = "end"
        elif phase == "end":
            rank, _ = self._decode_race_payload(state, state, sm_cid, 0, allow_state_scenario=True)

        if phase == "end" and rank > 0:
            if self._scenario_id == 4 and self.burn_clocks:
                can_clock = True
                clock_limit = 1
            else:
                can_clock = mandatory and target_rank < 18
                clock_limit = target_rank

            if can_clock and rank > clock_limit and not self._refresh_home_info_for_clock(state):
                return
            clocks_available, free_clocks = self._clocks_budget(state)
            refused_once = False
            skip_to_out = False
            while can_clock and rank > clock_limit and clocks_available > 0:
                cont_type = 1 if free_clocks > 0 else 2
                self._sleep_endpoint_pacing(self._scenario_ep("continue"))
                need_race_restart = False
                try:
                    cont_res = self._rpc(
                        self._scenario_ep("continue"),
                        {"current_turn": turn, "continue_type": cont_type},
                    )
                except rec_err_cls as exc:
                    code = getattr(exc, "code", None)
                    if code == 1503:
                        self._relogin_and_reload(state, reason="Date changed (1503) during clock retry")
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        if cur_ps == 4:
                            skip_to_out = True
                            break
                        if cur_ps == 2:
                            need_race_restart = True
                        elif not state.get("race_start_info") and cur_ps not in (2, 3, 4):
                            return
                        else:
                            clocks_available, free_clocks = self._clocks_budget(state)
                            if refused_once or clocks_available <= 0:
                                break
                            refused_once = True
                            continue
                    elif code in (102, 208):
                        self._sleep_error_retry("cooltime" if code == 208 else "dialog", 0)
                        self._reload_career_state(state)
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        if cur_ps == 4:
                            skip_to_out = True
                            break
                        if cur_ps == 2:
                            need_race_restart = True
                        elif not state.get("race_start_info") and cur_ps not in (2, 3, 4):
                            return
                        else:
                            break
                    elif code != 205:
                        raise
                    else:
                        self._reload_career_state(state)
                        cur_chara = state.get("chara_info") or {}
                        cur_turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        self._record_rejected_program(cur_turn, pid)
                        turn = cur_turn
                        if cur_ps == 4:
                            skip_to_out = True
                            break
                        if cur_ps == 2:
                            need_race_restart = True
                        elif not state.get("race_start_info"):
                            return
                        else:
                            clocks_available, free_clocks = self._clocks_budget(state)
                            next_cont_type = 1 if free_clocks > 0 else 2
                            if refused_once or clocks_available <= 0 or next_cont_type == cont_type:
                                break
                            refused_once = True
                            self._sleep_retry_pacing(0.65, 1.45)
                            continue

                if not need_race_restart:
                    self._apply_continue(state, _unwrap_envelope(cont_res), cont_type)
                remaining, reported_free = self._clocks_budget(state)
                clocks_available = min(clocks_available - 1, remaining)
                free_clocks = min(free_clocks - int(cont_type == 1), reported_free)
                if self._drain_single_choice_events(state):
                    return

                self._sleep_endpoint_pacing(self._scenario_ep("race_start"), scale=0.82)
                try:
                    retry_res = self._rpc(
                        self._scenario_ep("race_start"),
                        {"is_short": 1, "current_turn": turn},
                    )
                except rec_err_cls as exc:
                    rc_retry = getattr(exc, "code", None)
                    if rc_retry in (102, 1503):
                        if rc_retry == 1503:
                            self._relogin_and_reload(state, reason="Date changed (1503) during clock race restart")
                        else:
                            self._reload_career_state(state)
                        cur_ps = _race_phase_after_reload(state, turn, 3)
                        if cur_ps == 4:
                            skip_to_out = True
                            break
                        if cur_ps != 3:
                            return
                        retry_res = dict(state)
                    elif rc_retry in _RACE_SIM_RETRY_CODES or rc_retry == 208:
                        self._sleep_error_retry("cooltime" if rc_retry == 208 else "dialog", 0)
                        retry_res = {"data": self._reload_career_state(state)}
                        if int((state.get("chara_info") or {}).get("playing_state") or 0) == 2:
                            retry_res = self._rpc(
                                self._scenario_ep("race_start"),
                                {"is_short": 1, "current_turn": turn},
                            )
                    elif rc_retry == 205:
                        retry_res = {"data": self._reload_career_state(state)}
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 4:
                            skip_to_out = True
                            break
                        if not state.get("race_start_info") and cur_ps not in (2, 3, 4):
                            return
                    else:
                        raise
                retry_data = _unwrap_envelope(retry_res)
                _merge_career_state(state, retry_data)
                rank, _ = self._decode_race_payload(retry_data, state, sm_cid, 0)
                self._record_history(
                    turn,
                    "Race",
                    f"Clock used · retry {self._clocks_used}",
                    f"Program {pid} · rank {rank}" if rank else f"Program {pid}",
                )

            if skip_to_out:
                phase = "out"


        result_rank = rank
        if phase == "end":
            for _end_try in range(4):
                self._sleep_endpoint_pacing(self._scenario_ep("race_end"), fallback_floor=0.16)
                try:
                    end_res = self._rpc(
                        self._scenario_ep("race_end"),
                        {"current_turn": turn},
                    )
                except rec_err_cls as exc:
                    end_code = getattr(exc, "code", None)
                    if end_code == 1503:
                        loaded = self._relogin_and_reload(
                            state,
                            reason="Date changed (1503) during race finish",
                            attempt=_end_try,
                        )
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        if cur_ps == 4 or isinstance(state.get("race_reward_info"), dict):
                            end_res = {"data": loaded}
                        elif cur_ps == 2:
                            self._sleep_endpoint_pacing(self._scenario_ep("race_start"), scale=0.82)
                            rs_res = self._rpc(
                                self._scenario_ep("race_start"),
                                {"is_short": 1, "current_turn": turn},
                            )
                            rs_data = _unwrap_envelope(rs_res)
                            _merge_career_state(state, rs_data)
                            result_rank, _ = self._decode_race_payload(rs_data, state, sm_cid, result_rank)
                            continue
                        elif not state.get("race_start_info") and not state.get("race_reward_info") and cur_ps not in (2, 3, 4):
                            self._record_rejected_program(turn, pid)
                            return
                        else:
                            continue
                    elif end_code == 208 and _end_try < 3:
                        self._sleep_error_retry("cooltime", _end_try)
                        loaded = self._reload_career_state(state)
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        if cur_ps == 4 or isinstance(state.get("race_reward_info"), dict):
                            end_res = {"data": loaded}
                        elif not state.get("race_start_info") and not state.get("race_reward_info") and cur_ps not in (2, 3, 4):
                            self._record_rejected_program(turn, pid)
                            return
                        else:
                            continue
                    elif end_code == 205:
                        loaded = self._reload_career_state(state)
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        if cur_ps == 4 or isinstance(state.get("race_reward_info"), dict):
                            end_res = {"data": loaded}
                        elif cur_ps == 2 and _end_try < 2:
                            self._sleep_endpoint_pacing(self._scenario_ep("race_start"), scale=0.82)
                            rs_res = self._rpc(
                                self._scenario_ep("race_start"),
                                {"is_short": 1, "current_turn": turn},
                            )
                            rs_data = _unwrap_envelope(rs_res)
                            _merge_career_state(state, rs_data)
                            result_rank, _ = self._decode_race_payload(rs_data, state, sm_cid, result_rank)
                            continue
                        else:
                            self._record_rejected_program(turn, pid)
                            self._record_history(turn, "Race", f"Program {pid} already settled (205)", "Reloaded")
                            return
                    elif end_code != 102:
                        raise
                    else:
                        loaded = self._reload_career_state(state)
                        if _race_phase_after_reload(loaded, turn, 4) != 4:
                            return
                        if not state.get("race_start_info") and not state.get("race_reward_info"):
                            cur_turn = int((state.get("chara_info") or {}).get("turn") or turn)
                            self._record_rejected_program(cur_turn, pid)
                            self._record_history(cur_turn, "Race", f"Program {pid} already settled (102)", "Skipped")
                            return
                        end_res = {"data": loaded}
                end_data = _unwrap_envelope(end_res)
                _merge_career_state(state, end_data)
                reward_info = end_data.get("race_reward_info") or {}
                if isinstance(reward_info, dict) and reward_info.get("result_rank") is not None:
                    result_rank = int(reward_info["result_rank"])
                phase = "out"
                break

        if phase == "out":
            out_res = None
            for _out_try in range(2):
                self._sleep_endpoint_pacing(self._scenario_ep("race_out"))
                try:
                    out_res = self._rpc(
                        self._scenario_ep("race_out"),
                        {"current_turn": turn},
                    )
                    break
                except rec_err_cls as exc:
                    out_code = getattr(exc, "code", None)
                    if out_code == 1503 and _out_try == 0:
                        self._relogin_and_reload(state, reason="Date changed (1503) during race exit")
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        if cur_ps == 4 or isinstance(state.get("race_reward_info"), dict):
                            continue
                        self._record_rejected_program(turn, pid)
                        return
                    if out_code not in (102, 205):
                        raise
                    self._reload_career_state(state, clear_reward=True)
                    cur_turn = int((state.get("chara_info") or {}).get("turn") or turn)
                    self._record_rejected_program(cur_turn, pid)
                    self._record_history(cur_turn, "Race", f"Program {pid} already out", "Reloaded")
                    return
            if out_res is None:
                return
            _merge_career_state(state, _unwrap_envelope(out_res), clear_race=True)
            reward_info = state.get("race_reward_info")
            if isinstance(reward_info, dict) and reward_info.get("result_rank") is not None:
                result_rank = int(reward_info["result_rank"])
            state.pop("race_reward_info", None)
            self._record_rejected_program(turn, pid)
            if pid > 0 and result_rank > 0:
                self._pending_settled_races.append({
                    "turn": turn,
                    "program_id": pid,
                    "result_rank": result_rank,
                })
            self._record_history(
                turn,
                "Race",
                f"Program {pid} finished P{result_rank}" if result_rank else f"Program {pid} finished",
                f"Rank {result_rank}" if result_rank else "Rank unavailable",
            )
            has_multi = self._drain_single_choice_events(state)
            if not has_multi and int((state.get("chara_info") or {}).get("turn") or 0) <= turn:
                self._reload_career_state(state, clear_reward=True)
            else:
                self._update_telemetry(state)

    def _execute_venus_race_macro(
        self,
        params: dict[str, Any],
        state: dict[str, Any],
    ) -> None:
        chara = state.get("chara_info") or {}
        turn = int(chara.get("turn") or params.get("current_turn") or 1)
        phase = str(params.get("phase") or "entry")
        rec_err_cls = _state_recovery_error_cls()
        rank = 0
        sm_cid = int(chara.get("single_mode_chara_id") or 0)

        if phase == "entry":
            for _ve_try in range(2):
                self._sleep_endpoint_pacing("single_mode_venus/venus_race_entry")
                try:
                    entry_res = self._rpc(
                        "single_mode_venus/venus_race_entry",
                        {"current_turn": turn},
                    )
                    _merge_career_state(state, _unwrap_envelope(entry_res))
                    self._update_telemetry(state)
                    if self._drain_single_choice_events(state):
                        return
                    break
                except rec_err_cls as exc:
                    ve_code = getattr(exc, "code", None)
                    if ve_code == 1503 and _ve_try == 0:
                        self._relogin_and_reload(state, reason="Date changed (1503) during GM race entry")
                        turn = int((state.get("chara_info") or {}).get("turn") or turn)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps in (13, 14, 15):
                            break
                        continue
                    if ve_code not in (102, 205):
                        raise
                    break
            cur_ps_ve = int((state.get("chara_info") or {}).get("playing_state") or 0)
            phase = "out" if cur_ps_ve == 15 else ("end" if cur_ps_ve == 14 else "start")

        if phase == "start":
            start_res = None
            for _vs_try in range(3):
                self._sleep_endpoint_pacing("single_mode_venus/venus_race_start")
                try:
                    start_res = self._rpc(
                        "single_mode_venus/venus_race_start",
                        {"is_short": 1, "current_turn": turn},
                    )
                    break
                except rec_err_cls as exc:
                    vs_code = getattr(exc, "code", None)
                    if vs_code == 102:
                        loaded = self._reload_career_state(state)
                        cur_ps = _race_phase_after_reload(state, turn, 14)
                        if cur_ps == 15:
                            phase = "out"
                            break
                        if cur_ps != 14:
                            return
                        start_res = {"data": loaded}
                        break
                    if vs_code == 1503 and _vs_try < 2:
                        loaded = self._relogin_and_reload(
                            state,
                            reason="Date changed (1503) during GM race start",
                            attempt=_vs_try,
                        )
                        turn = int((state.get("chara_info") or {}).get("turn") or turn)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 15:
                            phase = "out"
                            break
                        if cur_ps == 14:
                            start_res = {"data": loaded}
                            break
                        if cur_ps != 13:
                            return
                        continue
                    if (vs_code in _RACE_SIM_RETRY_CODES or vs_code == 208) and _vs_try < 2:
                        self._sleep_error_retry("cooltime" if vs_code == 208 else "dialog", _vs_try)
                        loaded = self._reload_career_state(state)
                        turn = int((state.get("chara_info") or {}).get("turn") or turn)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 15:
                            phase = "out"
                            break
                        if cur_ps == 14:
                            start_res = {"data": loaded}
                            break
                        if cur_ps != 13:
                            return
                        continue
                    if vs_code == 205:
                        self._reload_career_state(state)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 15:
                            phase = "out"
                            break
                        if cur_ps == 14:
                            start_res = {"data": dict(state)}
                            break
                        return
                    raise
            if phase == "start" and start_res is not None:
                start_data = _unwrap_envelope(start_res)
                _merge_career_state(state, start_data)
                rank, _ = self._decode_race_payload(start_data, state, sm_cid, rank)
                phase = "end"
        elif phase == "end":
            rank, _ = self._decode_race_payload(state, state, sm_cid, rank, allow_state_scenario=True)

        if phase == "end" and self.burn_clocks and rank > 1:
            if not self._refresh_home_info_for_clock(state):
                return
            clocks_available, free_clocks = self._clocks_budget(state)
            refused_once = False
            while self.burn_clocks and rank > 1 and clocks_available > 0:
                cont_type = 1 if free_clocks > 0 else 2
                self._sleep_endpoint_pacing("single_mode_venus/venus_race_continue")
                try:
                    cont_res = self._rpc(
                        "single_mode_venus/venus_race_continue",
                        {"current_turn": turn, "continue_type": cont_type},
                    )
                except rec_err_cls as exc:
                    vc_code = getattr(exc, "code", None)
                    if vc_code == 1503:
                        self._relogin_and_reload(state, reason="Date changed (1503) during GM clock retry")
                    elif vc_code in (102, 208):
                        self._sleep_error_retry("cooltime" if vc_code == 208 else "dialog", 0)
                        self._reload_career_state(state)
                    elif vc_code != 205:
                        raise
                    else:
                        self._reload_career_state(state)
                    cur_chara = state.get("chara_info") or {}
                    turn = int(cur_chara.get("turn") or turn)
                    cur_ps = int(cur_chara.get("playing_state") or 0)
                    if cur_ps == 15:
                        phase = "out"
                        break
                    if cur_ps not in (13, 14):
                        return
                    if cur_ps == 13:
                        self._sleep_endpoint_pacing("single_mode_venus/venus_race_start", scale=0.82)
                        retry_res = self._rpc(
                            "single_mode_venus/venus_race_start",
                            {"is_short": 1, "current_turn": turn},
                        )
                        retry_data = _unwrap_envelope(retry_res)
                        _merge_career_state(state, retry_data)
                        rank, _ = self._decode_race_payload(retry_data, state, sm_cid, 0)
                        remaining, reported_free = self._clocks_budget(state)
                        clocks_available = min(clocks_available - 1, remaining)
                        free_clocks = min(free_clocks - int(cont_type == 1), reported_free)
                        continue
                    clocks_available, free_clocks = self._clocks_budget(state)
                    next_cont_type = 1 if free_clocks > 0 else 2
                    if vc_code in (102, 208) or refused_once or clocks_available <= 0 or (vc_code == 205 and next_cont_type == cont_type):
                        break
                    refused_once = True
                    self._sleep_retry_pacing(0.65, 1.45)
                    continue

                self._apply_continue(state, _unwrap_envelope(cont_res), cont_type)
                remaining, free_clocks = self._clocks_budget(state)
                clocks_available = min(clocks_available - 1, remaining)
                if self._drain_single_choice_events(state):
                    return

                self._sleep_endpoint_pacing("single_mode_venus/venus_race_start", scale=0.82)
                try:
                    retry_res = self._rpc(
                        "single_mode_venus/venus_race_start",
                        {"is_short": 1, "current_turn": turn},
                    )
                except rec_err_cls as exc:
                    rs_code = getattr(exc, "code", None)
                    if rs_code in (102, 1503):
                        if rs_code == 1503:
                            self._relogin_and_reload(state, reason="Date changed (1503) during GM clock restart")
                        else:
                            self._reload_career_state(state)
                        cur_ps = _race_phase_after_reload(state, turn, 14)
                        if cur_ps == 15:
                            phase = "out"
                            break
                        if cur_ps != 14:
                            return
                        retry_res = dict(state)
                    elif rs_code in _RACE_SIM_RETRY_CODES or rs_code == 208:
                        self._sleep_error_retry("cooltime" if rs_code == 208 else "dialog", 0)
                        retry_res = {"data": self._reload_career_state(state)}
                        if int((state.get("chara_info") or {}).get("playing_state") or 0) == 13:
                            retry_res = self._rpc(
                                "single_mode_venus/venus_race_start",
                                {"is_short": 1, "current_turn": turn},
                            )
                    elif rs_code == 205:
                        retry_res = {"data": self._reload_career_state(state)}
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 15:
                            phase = "out"
                            break
                        if cur_ps not in (13, 14):
                            return
                    else:
                        raise
                retry_data = _unwrap_envelope(retry_res)
                _merge_career_state(state, retry_data)
                rank, _ = self._decode_race_payload(retry_data, state, sm_cid, 0)
                self._record_history(
                    turn,
                    "GM Race",
                    f"Clock used · retry {self._clocks_used}",
                    f"Grand Masters race · rank {rank}" if rank else "Grand Masters race",
                )

        result_rank = rank
        if phase == "end":
            for _vend_try in range(3):
                self._sleep_endpoint_pacing("single_mode_venus/venus_race_end", fallback_floor=0.16)
                try:
                    end_res = self._rpc(
                        "single_mode_venus/venus_race_end",
                        {"current_turn": turn},
                    )
                except rec_err_cls as exc:
                    vend_code = getattr(exc, "code", None)
                    if vend_code == 1503 and _vend_try < 2:
                        loaded = self._relogin_and_reload(
                            state,
                            reason="Date changed (1503) during GM race finish",
                            attempt=_vend_try,
                        )
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        cur_ps = int(cur_chara.get("playing_state") or 0)
                        if cur_ps == 15:
                            end_res = {"data": loaded}
                        elif cur_ps == 14:
                            continue
                        else:
                            return
                    elif vend_code == 208 and _vend_try < 2:
                        self._sleep_error_retry("cooltime", _vend_try)
                        loaded = self._reload_career_state(state)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 15:
                            end_res = {"data": loaded}
                        elif cur_ps == 14:
                            continue
                        else:
                            return
                    elif vend_code == 205:
                        loaded = self._reload_career_state(state)
                        cur_ps = int((state.get("chara_info") or {}).get("playing_state") or 0)
                        if cur_ps == 15:
                            end_res = {"data": loaded}
                        else:
                            return
                    elif vend_code != 102:
                        raise
                    else:
                        loaded = self._reload_career_state(state)
                        if _race_phase_after_reload(loaded, turn, 15) != 15:
                            return
                        end_res = {"data": loaded}
                end_data = _unwrap_envelope(end_res)
                _merge_career_state(state, end_data)
                end_vds = end_data.get("venus_data_set") if isinstance(end_data.get("venus_data_set"), dict) else {}
                reward_info = end_data.get("race_reward_info") or end_vds.get("race_reward_info") or {}
                if isinstance(reward_info, dict) and reward_info.get("result_rank") is not None:
                    result_rank = int(reward_info["result_rank"])
                phase = "out"
                break

        if phase == "out":
            out_res = None
            for _vout_try in range(2):
                self._sleep_endpoint_pacing("single_mode_venus/venus_race_out")
                try:
                    out_res = self._rpc(
                        "single_mode_venus/venus_race_out",
                        {"current_turn": turn},
                    )
                    break
                except rec_err_cls as exc:
                    vout_code = getattr(exc, "code", None)
                    if vout_code == 1503 and _vout_try == 0:
                        self._relogin_and_reload(state, reason="Date changed (1503) during GM race exit")
                        cur_chara = state.get("chara_info") or {}
                        turn = int(cur_chara.get("turn") or turn)
                        if int(cur_chara.get("playing_state") or 0) == 15:
                            continue
                        return
                    if vout_code not in (102, 205):
                        raise
                    self._reload_career_state(state, clear_reward=True)
                    return
            if out_res is None:
                return
            out_data = _unwrap_envelope(out_res)
            _merge_career_state(state, out_data, clear_race=True)
            reward = out_data.get("race_reward_info") or (out_data.get("venus_data_set") or {}).get("race_reward_info")
            if not reward and not result_rank:
                reward = state.get("race_reward_info") or (state.get("venus_data_set") or {}).get("race_reward_info")
            if isinstance(reward, dict) and reward.get("result_rank"):
                result_rank = int(reward["result_rank"])
            state.pop("race_reward_info", None)
            if isinstance(state.get("venus_data_set"), dict):
                state["venus_data_set"] = {
                    key: value for key, value in state["venus_data_set"].items()
                    if key not in ("race_start_info", "race_scenario", "race_reward_info")
                }
            self._record_history(
                turn,
                "GM Race",
                f"Grand Masters race finished P{result_rank}" if result_rank else "Grand Masters race finished",
                f"Rank {result_rank}" if result_rank else "Rank unavailable",
            )
            has_multi = self._drain_single_choice_events(state)
            if not has_multi and int((state.get("chara_info") or {}).get("turn") or 0) <= turn:
                self._reload_career_state(state, clear_reward=True)
            else:
                self._update_telemetry(state)

    def _execute_rpc_step(self, params: dict[str, Any], state: dict[str, Any]) -> None:
        endpoint = str(params.get("endpoint") or "").strip()
        payload = dict(params.get("payload") or {})
        if not endpoint:
            raise BrainAPIError("rpc_step missing endpoint")

        turn = int((state.get("chara_info") or {}).get("turn") or payload.get("current_turn") or 1)

        if endpoint.endswith("/master_square"):
            self._sleep_endpoint_pacing(
                endpoint,
                streak=self._master_square_streak,
                fallback_floor=0.08 if self._prev_endpoint_was_master_square else 0.0,
            )
            self._sync_rejected_squares(state)
            prev_live = state.get("live_data_set")
            before_songs = (
                set(prev_live.get("master_live_id_array") or [])
                if isinstance(prev_live, dict) and prev_live.get("master_live_id_array") is not None
                else None
            )
            prev_mastered = int(self._telemetry_songs.get("mastered") or 0)
            self._pending_square_attempt = {
                "turn": turn,
                "square_id": int(payload.get("square_id") or 0),
                "playing_state": 10,
                "board": self._square_board_signature(state),
                "state": self._square_state_signature(state),
            } if self._is_master_square_phase(state) else None
            res = self._rpc(endpoint, payload)
            self._pending_square_attempt = None
            self._rejected_squares.clear()
            self._rejected_square_board = None
            _merge_career_state(state, _unwrap_envelope(res))
            self._reload_career_state(state, reset_master_square=False)
            self._prev_endpoint_was_master_square = True
            self._master_square_streak += 1
            sq_id = payload.get("square_id", "")
            after_songs = set((state.get("live_data_set") or {}).get("master_live_id_array") or [])
            gained = sorted(after_songs - before_songs) if before_songs is not None else []
            is_song = (
                bool(gained)
                if before_songs is not None
                else int(self._telemetry_songs.get("mastered") or 0) > prev_mastered
            )
            lesson = params.get("lesson")
            lesson = lesson if isinstance(lesson, dict) else {}
            lesson_kind = str(lesson.get("kind") or "").strip().casefold()
            lesson_label = str(lesson.get("label") or "").strip()
            lesson_detail = str(lesson.get("detail") or "").strip()
            if lesson_label:
                history_kind = "Song" if is_song or lesson_kind == "song" else "Lesson"
                if history_kind == "Song" and gained:
                    label = f"{lesson_label} {gained[0]}"
                else:
                    label = lesson_label
                detail = lesson_detail or f"Songs: {self._telemetry_songs['mastered']}"
                if lesson_detail:
                    detail = f"{lesson_detail} · Songs: {self._telemetry_songs['mastered']}"
                action = f"{label} · slot {sq_id}"
                if lesson_detail:
                    action = f"{action} · {lesson_detail}"
                self._record_history(turn, history_kind, action, detail)
            elif is_song:
                label = f"Learned song {gained[0]}" if gained else "Learned song"
                self._record_history(turn, "Song", f"{label} · slot {sq_id}", f"Songs: {self._telemetry_songs['mastered']}")
            else:
                self._record_history(turn, "Lesson", f"Technique lesson · slot {sq_id}", f"Songs: {self._telemetry_songs['mastered']}")
            return

        if endpoint.endswith("/spirit_use"):
            self._prev_endpoint_was_master_square = False
            self._master_square_streak = 0
            self._sleep_endpoint_pacing(endpoint)
            try:
                res = self._rpc(endpoint, payload)
            except _state_recovery_error_cls() as exc:
                if not _is_action_rejection(exc):
                    raise
                self._rejected_wisdom = True
                self._rejected_turn = turn
                self._reload_career_state(state)
                self._record_history(turn, "Recovery", "Goddess Wisdom refused by server", "Reloaded")
                return
            _merge_career_state(state, _unwrap_envelope(res))
            self._reload_career_state(state)
            g_label = str(self._telemetry_gm.get("active_goddess_label") or "Goddess Wisdom")
            self._record_history(turn, "Wisdom", f"Activated {g_label}", f"Turn {turn}")
            return

        if endpoint.endswith("/factor_select"):
            self._prev_endpoint_was_master_square = False
            self._master_square_streak = 0
            req_turn = int(payload.get("current_turn") or turn)
            skill_ids = payload.get("skill_id_array")
            career_failed = bool(payload.get("career_failed"))
            self._sleep_endpoint_pacing(endpoint)
            try:
                if callable(getattr(self.client, "factor_select", None)):
                    self._before_game_call()
                    res = self.client.factor_select(skill_id_array=skill_ids, current_turn=req_turn)
                else:
                    res = self._rpc(endpoint, {"skill_id_array": skill_ids, "current_turn": req_turn})
            except _state_recovery_error_cls() as exc:
                if not _is_action_rejection(exc):
                    raise
                if isinstance(skill_ids, list) and len(skill_ids) > 0 and callable(getattr(self.client, "factor_select", None)):
                    res = None
                    if len(skill_ids) > 1:
                        for cand_sid in skill_ids:
                            try:
                                self._before_game_call()
                                res = self.client.factor_select(skill_id_array=[cand_sid], current_turn=req_turn)
                                skill_ids = [cand_sid]
                                break
                            except _state_recovery_error_cls() as rejected:
                                if not _is_action_rejection(rejected):
                                    raise
                    if res is None:
                        skill_ids = None
                        self._before_game_call()
                        res = self.client.factor_select(skill_id_array=None, current_turn=req_turn)
                else:
                    self._reload_career_state(state)
                    if (
                        isinstance(state.get("single_mode_factor_select_common"), dict)
                        or isinstance(state.get("single_mode_factor_lottery_common"), dict)
                        or isinstance(state.get("resume_factor_select"), dict)
                        or self._is_career_settled(state)
                    ):
                        return
                    raise
            _merge_career_state(state, _unwrap_envelope(res))
            self._update_telemetry(state)
            if career_failed:
                self._record_history(turn, "Finish", "Career failed · rolling sparks", f"Turn {turn}")
            else:
                ev_cnt = len(skill_ids) if isinstance(skill_ids, list) else 0
                self._record_history(turn, "Evolution", f"Evolved {ev_cnt} skill(s)", f"Turn {turn}")
            return

        if endpoint.endswith("/finish"):
            self._prev_endpoint_was_master_square = False
            self._master_square_streak = 0
            req_turn = int(payload.get("current_turn") or turn)
            lottery_id = int(payload.get("factor_lottery_id") or 1)
            career_failed = bool(payload.get("career_failed"))
            self._sleep_endpoint_pacing(endpoint)
            if callable(getattr(self.client, "finish_career", None)):
                self._before_game_call()
                res = self.client.finish_career(current_turn=req_turn, factor_lottery_id=lottery_id)
            else:
                res = self._rpc(
                    endpoint,
                    {"is_force_delete": False, "current_turn": req_turn, "factor_lottery_id": lottery_id},
                )
            _merge_career_state(state, _unwrap_envelope(res))
            self._capture_loop_blueprint(state)
            self._update_telemetry(state)
            self._record_history(
                turn,
                "Finish",
                "Settled failed career" if career_failed else "Settled career",
                f"Turn {turn}",
            )
            return

        if endpoint.endswith("/gain_skills"):
            self._prev_endpoint_was_master_square = False
            self._master_square_streak = 0
            raw_arr = payload.get("gain_skill_info_array")
            if not isinstance(raw_arr, list):
                raw_arr = payload.get("skill_select_array") or payload.get("skill_Select_array") or []
            skill_items = [
                {"skill_id": int(item["skill_id"]), "level": int(item.get("level", item.get("skill_level", 1)))}
                for item in raw_arr
                if isinstance(item, dict) and int(item.get("skill_id") or 0) > 0
            ]
            if not skill_items:
                raise BrainAPIError("gain_skills missing skill items")
            req_turn = int(payload.get("current_turn") or turn)
            self._sleep_endpoint_pacing(endpoint, item_count=len(skill_items))
            def _send_gain(items: list[dict[str, int]]) -> Any:
                if callable(getattr(self.client, "gain_skills", None)):
                    self._before_game_call()
                    return self.client.gain_skills(items, req_turn)
                return self._rpc(
                    endpoint,
                    {"gain_skill_info_array": items, "current_turn": req_turn},
                )

            try:
                res = _send_gain(skill_items)
            except _state_recovery_error_cls() as exc:
                if not _is_skill_rejection(exc):
                    raise
                if len(skill_items) > 1:
                    bought_any = False
                    for sk_idx, item in enumerate(skill_items):
                        self._sleep_endpoint_pacing(
                            endpoint,
                            streak=sk_idx,
                            item_count=1,
                            scale=0.35,
                            allow_distraction=False,
                        )
                        try:
                            res_i = _send_gain([item])
                            _merge_career_state(state, _unwrap_envelope(res_i))
                            bought_any = True
                        except _state_recovery_error_cls() as exc_i:
                            if not _is_skill_rejection(exc_i):
                                raise
                            self._rejected_turn = turn
                            sid = int(item["skill_id"])
                            if sid not in self._rejected_skills:
                                self._rejected_skills.append(sid)
                    self._rejected_turn = turn
                    self._reload_career_state(state)
                    if bought_any:
                        self._record_history(turn, "Skill", f"Bought terminal skills", f"SP left: {(state.get('chara_info') or {}).get('skill_point', 0)}")
                        return
                    self._record_history(turn, "Recovery", "Skill purchase refused by server", "Reloaded")
                    return
                self._rejected_turn = turn
                for item in skill_items:
                    sid = int(item["skill_id"])
                    if sid not in self._rejected_skills:
                        self._rejected_skills.append(sid)
                self._reload_career_state(state)
                self._record_history(turn, "Recovery", "Skill purchase refused by server", "Reloaded")
                return
            _merge_career_state(state, _unwrap_envelope(res))
            self._reload_career_state(state)
            sids_str = ", ".join(terminal_skill_name(it["skill_id"]) for it in skill_items)
            label = f"Learned skill {sids_str}" if len(skill_items) == 1 else f"Learned {len(skill_items)} skills ({sids_str})"
            self._record_history(turn, "Skill", label, f"SP left: {(state.get('chara_info') or {}).get('skill_point', 0)}")
            return

        self._prev_endpoint_was_master_square = False
        self._master_square_streak = 0

        if endpoint.endswith("/load"):
            self._reload_career_state(state, reset_master_square=False)
            return

        if endpoint.endswith("/exec_command"):
            raw_cmd_id = int(payload.get("command_id") or 0)
            eff_cmd_id = raw_cmd_id if raw_cmd_id != 0 else int(payload.get("command_group_id") or 0)
            partners: list[int] = []
            cmd_type = 0
            cmd_array = (
                (state.get("home_info") or {}).get("command_info_array")
                or (state.get("live_data_set") or {}).get("command_info_array")
                or []
            )
            if isinstance(cmd_array, list):
                for row in cmd_array:
                    if not isinstance(row, dict):
                        continue
                    row_id = int(row.get("command_id") or row.get("command_group_id") or 0)
                    if row_id > 0 and row_id == eff_cmd_id:
                        partners = [int(p) for p in (row.get("training_partner_array") or []) if p is not None]
                        cmd_type = int(row.get("command_type") or 0)
                        break
            is_training = cmd_type == 1 or eff_cmd_id in _TRAINING_COMMAND_IDS
            chara_before = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else {}
            hp_before = int(chara_before["vital"]) if chara_before.get("vital") is not None else 100
            max_hp_before = max(1, int(chara_before.get("max_vital") or 100))
            pre_turn, pre_sum, pre_sp = _stat_sum_and_sp(state.get("chara_info"))
            try:
                self._sleep_turn_pacing(
                    turn=turn,
                    low_energy=(hp_before < max_hp_before * 0.45),
                    after_failure=self._last_training_failed,
                )
            except TypeError:
                self._sleep_turn_pacing()
            try:
                res = self._rpc(endpoint, payload)
            except _state_recovery_error_cls() as exc:
                code = getattr(exc, "code", None)
                if not _is_action_rejection(exc) or code == 102:
                    raise
                same_turn = [pair for pair in self._command_attempts if pair[0] == turn]
                if len(same_turn) >= 3:
                    raise
                self._command_attempts.append([turn, eff_cmd_id])
                del self._command_attempts[:-64]
                self._reload_career_state(state)
                pair = [turn, eff_cmd_id]
                if pair not in self._rejected_commands:
                    self._rejected_commands.append(pair)
                    del self._rejected_commands[:-32]
                self._record_history(
                    turn, "Recovery", f"Command {eff_cmd_id} refused by the server ({code})", "Reloaded"
                )
                return
            res_data = _unwrap_envelope(res)
            response_state = _normalize_career_state(res_data)
            cmd_res = response_state.get("command_result") or {}
            self._last_command = {
                "turn": turn,
                "command_id": int(cmd_res.get("command_id") or cmd_res.get("command_group_id") or eff_cmd_id),
                "result_state": int(cmd_res.get("result_state", 0)),
                "partners": partners,
            }
            _merge_career_state(state, res_data)
            if not isinstance(response_state.get("home_info"), dict) or not isinstance(response_state.get("chara_info"), dict):
                self._reload_career_state(state, update_telemetry=False)
            self._prev_endpoint_was_master_square = False
            self._update_telemetry(state)
            post_turn, post_sum, post_sp = _stat_sum_and_sp(state.get("chara_info"))
            training_failed = bool(
                is_training
                and pre_sum > 0
                and post_turn > pre_turn
                and (post_sum < pre_sum or (post_sum == pre_sum and post_sp <= pre_sp))
            )
            self._last_training_failed = training_failed
            if training_failed:
                with self._lock:
                    self._trainings_failed += 1
            label = _COMMAND_LABELS.get(eff_cmd_id, f"Command {eff_cmd_id}")
            st = self._telemetry_stats
            detail = (
                f"Training failed · HP {st['hp']}/{st['max_hp']}"
                if training_failed
                else f"HP {st['hp']}/{st['max_hp']} · SPD {st['speed']} WIT {st['wit']}"
            )
            self._record_history(
                turn,
                "Turn",
                label,
                detail,
            )
            return

        if endpoint.endswith(("/check_event", "/live_start", "/minigame_end")):
            req_payload = dict(payload)
            timing = getattr(self.client, "timing", None)
            if endpoint.endswith("/minigame_end") and not isinstance(req_payload.get("result"), dict):
                req_payload["result"] = _build_crane_result(state.get("chara_info"), timing=timing)
            if endpoint.endswith("/check_event"):
                self._sleep_endpoint_pacing("check_event_choice")
            elif endpoint.endswith("/live_start"):
                self._sleep_endpoint_pacing(endpoint)
            else:
                mg_res_pre = req_payload.get("result") if isinstance(req_payload.get("result"), dict) else {}
                self._sleep_endpoint_pacing(endpoint, item_count=int(mg_res_pre.get("result_value") or 0))
            res = self._rpc(endpoint, req_payload)
            if endpoint.endswith("/check_event"):
                self._apply_event_result(state, res)
            else:
                _merge_career_state(state, _unwrap_envelope(res))
            self._update_telemetry(state)
            if endpoint.endswith("/check_event"):
                choice_num = req_payload.get("choice_number", 0)
                self._record_history(turn, "Choice", f"Event {req_payload.get('event_id')} -> choice {choice_num}", "Brain choice")
            elif endpoint.endswith("/live_start"):
                self._record_history(turn, "Concert", "Started Grand Live concert", f"Songs: {self._telemetry_songs['mastered']}")
            else:
                mg_res = req_payload.get("result") if isinstance(req_payload.get("result"), dict) else {}
                got = int(mg_res.get("result_value") or 0)
                label = f"Won claw machine ({got} plushies)" if got > 0 else "Completed minigame"
                self._record_history(turn, "Minigame", label, f"Turn {turn}")
            return

        if endpoint.endswith("/race_entry"):
            pid = int(payload.get("program_id") or 0)
            if pid <= 0:
                raise BrainAPIError("rpc_step race_entry missing program_id")
            self._execute_race_macro(
                "race_macro",
                {
                    "program_id": pid,
                    "current_turn": turn,
                    "mandatory": bool(payload.get("mandatory", False)),
                    "target_rank": int(payload.get("target_rank", 18) or 18),
                },
                state,
            )
            return

        if endpoint.endswith(("/continue", "/venus_race_continue")):
            rec_err_cls = _state_recovery_error_cls()
            self._sleep_endpoint_pacing(endpoint)
            try:
                res = self._rpc(endpoint, payload)
            except rec_err_cls as exc:
                if getattr(exc, "code", None) != 205:
                    raise
                self._reload_career_state(state)
                cur_turn = int((state.get("chara_info") or {}).get("turn") or turn)
                cur_pid = int((state.get("race_start_info") or {}).get("program_id") or 0)
                if cur_pid > 0:
                    self._record_rejected_program(cur_turn, cur_pid)
                self._record_history(cur_turn, "Recovery", f"{endpoint} refused (205)", "Reloaded")
                return
            self._apply_continue(state, _unwrap_envelope(res), int(payload.get("continue_type") or 0))
            self._update_telemetry(state)
            self._record_history(turn, "RPC", endpoint, f"Turn {turn}")
            return

        self._sleep_endpoint_pacing(endpoint)
        res = self._rpc(endpoint, payload)
        _merge_career_state(state, _unwrap_envelope(res))
        self._update_telemetry(state)
        self._record_history(turn, "RPC", endpoint, f"Turn {turn}")


    def _ensure_succession_lineage(
        self,
        state: dict[str, Any] | None,
        *,
        account_data: dict[str, Any] | None = None,
        pre_data: dict[str, Any] | None = None,
        rental_vid: int = 0,
        rental_tid: int = 0,
    ) -> None:
        if self._scenario_id != 5 or not isinstance(state, dict):
            return
        existing = state.get("succession_trained_chara_data")
        existing_len = len(existing) if isinstance(existing, list) else 0
        if pre_data is None and existing_len >= 6:
            return
        with self._lock:
            acct = account_data if isinstance(account_data, dict) else self._latest_account_data
            acct_ver = self._latest_account_data_version
        chara = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else {}
        raw_add = state.get("add_trained_chara_array")
        add_len = len(raw_add) if isinstance(raw_add, list) else 0
        attempt_key = (
            int(chara.get("single_mode_chara_id") or 0),
            int(chara.get("succession_trained_chara_id_1") or 0),
            int(chara.get("succession_trained_chara_id_2") or 0),
            add_len,
            acct_ver if account_data is None else -1,
        )
        if pre_data is None and self._lineage_attempt_key == attempt_key:
            return
        lineage = build_succession_lineage(
            state,
            account_data=acct,
            pre_data=pre_data,
            rental_viewer_id=int(rental_vid or 0),
            rental_trained_chara_id=int(rental_tid or 0),
        )
        if pre_data is None:
            self._lineage_attempt_key = attempt_key
        if lineage and len(lineage) > existing_len:
            state["succession_trained_chara_data"] = lineage

    def _decide_recovering(self, brain: BrainClient, state: dict[str, Any]) -> dict[str, Any]:
        turn = self._telemetry_turn
        probe_resets = 0
        stat_resets = 0
        transient_retries = 0
        while True:
            self._check_stop()
            self._sync_rejected_squares(state)
            self._ensure_succession_lineage(state)
            stripped = strip_career_state(state, scenario_id=self._scenario_id)
            delta: dict[str, Any] = {
                "drained_stories": list(self._pending_drained_stories),
                "settled_races": list(self._pending_settled_races),
                "last_command": dict(self._last_command) if isinstance(self._last_command, dict) else None,
                "needs_post_square_reload": False,
                "rejected_programs": [list(item) for item in self._rejected_programs],
                "rejected_commands": [list(item) for item in self._rejected_commands],
                "rejected_squares": [list(item) for item in self._rejected_squares],
            }
            if self._scenario_id == 5:
                delta["rejected_skills"] = list(self._rejected_skills)
                delta["rejected_wisdom"] = bool(self._rejected_wisdom)
            options = {
                "burn_clocks": bool(self.burn_clocks),
                "resume": self._resume_pending,
                "scenario_id": self._scenario_id,
                "mode": self._model_mode,
            }
            if isinstance(self._cm_options, dict) and self._cm_options.get("cm_mode"):
                options.update(self._cm_options)
            if self._model_mode == "parent_farmer":
                if isinstance(self._parent_options, dict) and self._parent_options:
                    options.update(self._parent_options)
                else:
                    options.update(build_parent_brain_options(DEFAULT_PARENT_CONFIG))

            def _on_gm_wait(info: dict[str, Any]) -> None:
                self._check_stop()
                elapsed_s = int(round(float(info.get("elapsed_ms") or 0) / 1000.0))
                q_depth = int(info.get("queue_depth") or 0)
                st_label = str(info.get("status") or "running")
                if st_label == "queued" and q_depth > 0:
                    msg = f"Queued ({q_depth}) · {elapsed_s}s"
                else:
                    msg = f"Searching · {elapsed_s}s"
                with self._lock:
                    self._last_action = msg

            try:
                try:
                    decision = brain.decide(
                        self._viewer_id_hash,
                        stripped,
                        delta,
                        options,
                        scenario_id=self._scenario_id,
                        on_wait=_on_gm_wait if self._scenario_id == 5 else None,
                    )
                except TypeError as exc:
                    if exc.__traceback__.tb_next is not None:
                        raise
                    try:
                        decision = brain.decide(
                            self._viewer_id_hash,
                            stripped,
                            delta,
                            options,
                            scenario_id=self._scenario_id,
                        )
                    except TypeError as exc:
                        if exc.__traceback__.tb_next is not None:
                            raise
                        decision = brain.decide(self._viewer_id_hash, stripped, delta, options)
            except BrainAPIError as exc:
                status = getattr(exc, "status_code", None)
                code = getattr(exc, "code", None)
                msg = str(exc)
                is_transient_status = (
                    status in (502, 503, 504)
                    and code not in ("scenario_unavailable", "gm_disabled")
                )
                is_transient_transport = (
                    status is None
                    and code != "cancelled"
                    and (msg.startswith("decide request failed (") or msg.startswith("job poll failed ("))
                )
                if (is_transient_status or is_transient_transport) and transient_retries < 3:
                    transient_retries += 1
                    label = f"HTTP {status}" if status is not None else "network error"
                    self._record_history(turn, "Recovery", f"Brain transient failure ({label}); retry {transient_retries}/3", "retry")
                    self._sleep_error_retry("dialog", transient_retries - 1)
                    continue
                if status == 422 and code == "stat_regression" and stat_resets < 2:
                    stat_resets += 1
                    note = f"Stats dropped; brain session reset {stat_resets}/2"
                elif status == 429 and code == "probe_cap" and probe_resets < 4:
                    probe_resets += 1
                    note = f"probe cap reached; session reset {probe_resets}/4"
                else:
                    raise
                self._record_history(turn, "Recovery", note, "retry")
                self._close_brain_career(brain)
                self._resume_pending = True
                self._sleep_retry_pacing(0.75, 1.55)
                self._reload_career_state(state)
                turn = self._telemetry_turn
                continue
            self._check_stop()
            self._resume_pending = False
            self._pending_drained_stories.clear()
            self._pending_settled_races.clear()
            self._last_command = None
            return decision

    def _close_brain_career(self, brain: BrainClient) -> None:
        try:
            try:
                brain.close_career(self._viewer_id_hash, scenario_id=self._scenario_id)
            except TypeError as exc:
                if exc.__traceback__.tb_next is not None:
                    raise
                brain.close_career(self._viewer_id_hash)
        except Exception as exc:
            self._record_history(
                self._telemetry_turn, "Cleanup", f"Brain session close failed: {exc}", "close_failed"
            )

    @staticmethod
    def _format_countdown(seconds: float) -> str:
        secs = max(0, int(round(seconds)))
        hours, rem = divmod(secs, 3600)
        mins, sec = divmod(rem, 60)
        if hours > 0:
            return f"{hours}h {mins:02d}m"
        if mins > 0:
            return f"{mins}m {sec:02d}s"
        return f"{sec}s"

    def _capture_loop_blueprint(
        self,
        state: dict[str, Any] | None,
        account_data: dict[str, Any] | None = None,
    ) -> None:
        if not isinstance(state, dict):
            return
        chara = state.get("chara_info")
        if not isinstance(chara, dict):
            return
        card_id = int(chara.get("card_id") or 0)
        if card_id <= 0:
            return
        prev = dict(self._loop_blueprint or {})
        raw_sups = chara.get("support_card_array")
        sup_pairs: list[tuple[int, int]] = []
        friend_card_id = int(prev.get("friend_card_id") or 0)
        friend_viewer_id = int(prev.get("friend_viewer_id") or 0)
        friend_lb = int(prev.get("friend_lb") or 0)
        if isinstance(raw_sups, list) and raw_sups:
            for idx_s, row in enumerate(raw_sups):
                if not isinstance(row, dict):
                    continue
                pos = int(row.get("position") or (idx_s + 1))
                scid = int(row.get("support_card_id") or 0)
                if scid <= 0:
                    continue
                if pos == 6:
                    friend_card_id = scid
                    owner_vid = int(row.get("owner_viewer_id") or 0)
                    if owner_vid > 0:
                        friend_viewer_id = owner_vid
                    lb_val = row.get("limit_break_count")
                    if lb_val is not None and not isinstance(lb_val, bool):
                        friend_lb = int(lb_val)
                elif 1 <= pos <= 5:
                    sup_pairs.append((pos, scid))
        sup_pairs.sort(key=lambda item: item[0])
        support_card_ids = [scid for _, scid in sup_pairs] if len(sup_pairs) == 5 else list(prev.get("support_card_ids") or [])

        p1 = int(chara.get("succession_trained_chara_id_1") or 0)
        p2 = int(chara.get("succession_trained_chara_id_2") or 0)
        if p1 <= 0 and "succession_trained_chara_id_1" not in chara:
            p1 = int(prev.get("parent_id_1") or 0)
        if p2 <= 0 and "succession_trained_chara_id_2" not in chara:
            p2 = int(prev.get("parent_id_2") or 0)

        acct = _unwrap_envelope(account_data) if isinstance(account_data, dict) else (self._latest_account_data or {})
        my_vid = int((acct.get("user_info") or {}).get("viewer_id") or 0) if isinstance(acct, dict) else 0
        light_acct = acct.get("single_mode_chara_light") if isinstance(acct, dict) and isinstance(acct.get("single_mode_chara_light"), dict) else {}

        rental = chara.get("rental_succession_trained_chara")
        if not isinstance(rental, dict):
            rental = state.get("rental_succession_trained_chara")
        if not isinstance(rental, dict):
            rental = light_acct.get("rental_succession_trained_chara")
        rental_vid = int((rental or {}).get("viewer_id") or prev.get("rental_viewer_id") or 0)
        rental_tid = int((rental or {}).get("trained_chara_id") or prev.get("rental_trained_chara_id") or 0)
        rental_slot = int(prev.get("rental_slot") or 0)
        rental_card_id = int((rental or {}).get("card_id") or prev.get("rental_card_id") or 0)
        rental_saddles = list(prev.get("rental_saddles") or [])
        rental_factors = list(prev.get("rental_factors") or [])
        rental_is_circle = bool((rental or {}).get("is_circle_member", prev.get("rental_is_circle_member", False)))
        rental_is_event = bool((rental or {}).get("is_event_rental", prev.get("rental_is_event_rental", False)))

        def _extract_factor_sig(row_obj: dict[str, Any]) -> list[int]:
            out_f: list[int] = []
            for f_item in row_obj.get("factor_info_array") or []:
                if isinstance(f_item, dict):
                    fid = int(f_item.get("factor_id") or 0)
                    if fid > 0:
                        out_f.append(fid)
            if not out_f:
                for f_raw in row_obj.get("factor_id_array") or []:
                    if not isinstance(f_raw, bool) and int(f_raw or 0) > 0:
                        out_f.append(int(f_raw))
            return sorted(out_f)

        pool_rows: list[dict[str, Any]] = []
        for src_obj in (state, acct if isinstance(acct, dict) else {}):
            for list_k in ("add_trained_chara_array", "trained_chara_array", "trained_chara"):
                raw_list = src_obj.get(list_k)
                if isinstance(raw_list, list):
                    for r_item in raw_list:
                        if isinstance(r_item, dict):
                            pool_rows.append(r_item)
        for slot_i, pid in ((1, p1), (2, p2)):
            if pid <= 0:
                continue
            for row_item in pool_rows:
                if int(row_item.get("trained_chara_id") or 0) != pid:
                    continue
                o_vid = int(row_item.get("owner_viewer_id") or 0)
                o_tid = int(row_item.get("owner_trained_chara_id") or 0)
                r_vid = int(row_item.get("viewer_id") or 0)
                is_saved = int(row_item.get("is_saved", 1))
                is_foreign_owner = o_vid > 0 and (my_vid <= 0 or o_vid != my_vid)
                is_foreign_viewer = r_vid > 0 and my_vid > 0 and r_vid != my_vid
                if is_foreign_owner or is_foreign_viewer or is_saved == 0:
                    rental_slot = slot_i
                    if is_foreign_owner:
                        rental_vid = o_vid
                        if o_tid > 0:
                            rental_tid = o_tid
                    elif is_foreign_viewer:
                        rental_vid = r_vid
                        if rental_tid <= 0:
                            rental_tid = o_tid or pid
                    elif o_tid > 0 and rental_tid <= 0:
                        rental_tid = o_tid
                    cid_r = int(row_item.get("card_id") or 0)
                    if cid_r > 0:
                        rental_card_id = cid_r
                    if isinstance(row_item.get("win_saddle_id_array"), list):
                        rental_saddles = sorted({int(x) for x in row_item["win_saddle_id_array"] if not isinstance(x, bool) and int(x) > 0})
                    fsig = _extract_factor_sig(row_item)
                    if fsig:
                        rental_factors = fsig
                    break

        fin_common = state.get("single_mode_finish_common")
        fin_tc = fin_common.get("trained_chara") if isinstance(fin_common, dict) else None
        if isinstance(fin_tc, dict):
            for sc_row in fin_tc.get("succession_chara_array") or []:
                if not isinstance(sc_row, dict):
                    continue
                pos_id = int(sc_row.get("position_id") or 0)
                if pos_id not in (10, 20):
                    continue
                o_vid = int(sc_row.get("owner_viewer_id") or 0)
                if o_vid > 0 and (my_vid <= 0 or o_vid != my_vid):
                    rental_slot = 1 if pos_id == 10 else 2
                    rental_vid = o_vid
                    cid_r = int(sc_row.get("card_id") or 0)
                    if cid_r > 0:
                        rental_card_id = cid_r
                    if isinstance(sc_row.get("win_saddle_id_array"), list):
                        rental_saddles = sorted({int(x) for x in sc_row["win_saddle_id_array"] if not isinstance(x, bool) and int(x) > 0})
                    fsig = _extract_factor_sig(sc_row)
                    if fsig:
                        rental_factors = fsig
                    break

        deck_id = int(prev.get("deck_id") or 1)
        if support_card_ids and isinstance(acct, dict):
            want_set = set(support_card_ids)
            for deck in acct.get("support_card_deck_array") or []:
                if not isinstance(deck, dict):
                    continue
                d_cards = [int(x) for x in (deck.get("support_card_id_array") or []) if x is not None]
                if len(d_cards) == len(support_card_ids) and set(d_cards) == want_set:
                    did = int(deck.get("deck_id") or 0)
                    if did > 0:
                        deck_id = did
                        break

        parent_style = int((self._parent_options or {}).get("parent_running_style") or 0)
        chara_style = int(chara.get("race_running_style") or 0)
        running_style = parent_style if parent_style > 0 else (chara_style if chara_style > 0 else int(prev.get("running_style") or 0))

        self._loop_blueprint = {
            "card_id": card_id,
            "scenario_id": int(chara.get("scenario_id") or self._scenario_id or 5),
            "support_card_ids": support_card_ids,
            "friend_card_id": friend_card_id,
            "friend_viewer_id": friend_viewer_id,
            "friend_lb": friend_lb,
            "parent_id_1": p1,
            "parent_id_2": p2,
            "rental_viewer_id": rental_vid,
            "rental_trained_chara_id": rental_tid,
            "rental_slot": rental_slot,
            "rental_card_id": rental_card_id,
            "rental_saddles": rental_saddles,
            "rental_factors": rental_factors,
            "rental_is_circle_member": rental_is_circle,
            "rental_is_event_rental": rental_is_event,
            "deck_id": deck_id,
            "running_style": running_style,
        }

    def _reset_per_career_state(self) -> None:
        self._terminal_skills_bought = False
        self._career_failed_this_run = False
        self._terminal_evo_sig = None
        self._pending_drained_stories = []
        self._pending_settled_races = []
        self._last_command = None
        self._rejected_programs = []
        self._rejected_commands = []
        self._rejected_squares = []
        self._rejected_square_board = None
        self._pending_square_attempt = None
        self._command_attempts = []
        self._prev_endpoint_was_master_square = False
        self._master_square_streak = 0
        self._last_training_failed = False
        self._rejected_skills = []
        self._rejected_wisdom = False
        self._rejected_turn = 0
        self._lineage_attempt_key = None
        self._resume_pending = True
        self._final_turn_payload = None
        self._archive_manifest = {}
        self._archive_turns = []
        self._archive_last_turn_key = None
        self._archive_replays = []
        self._archive_replay_keys = set()

    def _is_career_settled(self, state: dict[str, Any]) -> bool:
        if isinstance(state.get("single_mode_finish_common"), dict):
            return True
        chara = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else {}
        career_st = int(chara.get("state") or 0)
        turn = int(chara.get("turn") or 0)
        return career_st == 4 or turn > FINAL_CAREER_TURN

    def _maybe_handle_terminal_state(
        self,
        state: dict[str, Any],
        brain: BrainClient,
    ) -> str:
        if self._is_cm_active() or self._scenario_id != 5 or self._model_mode not in ("scoremaxxer", "parent_farmer"):
            return "delegate"
        if self._skill_options is None and not self._is_loop_enabled():
            return "delegate"
        if state.get("unchecked_event_array"):
            return "delegate"

        chara = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else {}
        turn = int(chara.get("turn") or 0)
        ps = int(chara.get("playing_state") or 0)
        career_st = int(chara.get("state") or 0)

        if self._is_career_settled(state):
            self._close_brain_career(brain)
            return "career_done"

        if career_st in (1, 2):
            self._career_failed_this_run = True

        factor_common = state.get("single_mode_factor_select_common")
        if not isinstance(factor_common, dict):
            factor_common = state.get("single_mode_factor_lottery_common")
        if not isinstance(factor_common, dict):
            resume_fs = state.get("resume_factor_select")
            if isinstance(resume_fs, dict) and (
                isinstance(resume_fs.get("factor_select_info_array"), list)
                or int(resume_fs.get("select_lottery_id") or 0) > 0
                or ps in (11, 20)
            ):
                factor_common = resume_fs
        if isinstance(factor_common, dict) or ps == 20:
            if self._model_mode == "scoremaxxer" or self._is_loop_enabled():
                entries = (factor_common.get("factor_select_info_array") if isinstance(factor_common, dict) else None) or []
                lottery_id = int((factor_common.get("select_lottery_id") if isinstance(factor_common, dict) else 0) or 0)
                if lottery_id <= 0:
                    lottery_id = next(
                        (
                            int(r["lottery_id"])
                            for r in entries
                            if isinstance(r, dict) and int(r.get("lottery_id") or 0) > 0
                        ),
                        1,
                    )
                self._execute_rpc_step(
                    {
                        "endpoint": self._scenario_ep("finish"),
                        "payload": {
                            "current_turn": max(1, turn),
                            "factor_lottery_id": lottery_id,
                            "career_failed": self._career_failed_this_run,
                        },
                    },
                    state,
                )
                self._close_brain_career(brain)
                return "career_done"
            self._close_brain_career(brain)
            return "career_done"

        if ps in (2, 3, 4, 12, 13, 14, 15):
            return "delegate"

        career_failed = career_st in (1, 2)
        at_factor_select = ps == 11
        at_terminal = career_failed or at_factor_select or (ps == 5 and turn >= FINAL_CAREER_TURN) or career_st == 3
        if not at_terminal:
            return "delegate"

        opts = self._skill_options if isinstance(self._skill_options, dict) else build_terminal_skill_options(None)
        purchase_mode = str(opts.get("purchase_mode") or "auto").strip().lower()

        if career_failed:
            settle_failed = self._is_loop_enabled() or (self._model_mode == "scoremaxxer" and purchase_mode != "manual")
            if not settle_failed:
                self._close_brain_career(brain)
                with self._lock:
                    self._finished = True
                    self._status = "finished"
                    self._error = None
                    self._loop_phase = ""
                    self._result = {
                        "reason": "career_failed",
                        "turn": turn,
                        "runs_completed": int(self._loop_runs_completed),
                    }
                    self._last_action = f"FINISHED: career failed on turn {turn}"
                self._record_history(
                    turn,
                    "Finish",
                    "Career failed",
                    f"Turn {turn}",
                )
                return "stop_loop_done"
            self._execute_rpc_step(
                {
                    "endpoint": self._scenario_ep("factor_select"),
                    "payload": {
                        "skill_id_array": None,
                        "current_turn": max(1, turn),
                        "career_failed": True,
                    },
                },
                state,
            )
            return "continue"

        if not at_factor_select:
            if purchase_mode == "manual":
                self._close_brain_career(brain)
                with self._lock:
                    self._finished = True
                    self._status = "finished"
                    self._error = None
                    self._loop_phase = ""
                    self._result = {
                        "reason": "manual_skills_ready",
                        "turn": turn,
                        "runs_completed": int(self._loop_runs_completed),
                    }
                    self._last_action = "FINISHED: manual skill purchase (buy in-game)"
                self._record_history(
                    turn,
                    "Finish",
                    "Paused for manual skill purchase",
                    "Buy skills in-game",
                )
                return "stop_loop_done"

            if not self._terminal_skills_bought:
                bundle = terminal_skill_bundle(
                    chara,
                    purchase_mode=purchase_mode,
                    filter_masks=opts.get("filter_masks"),
                    skill_whitelist=opts.get("skill_whitelist"),
                    skill_priorities=opts.get("skill_priorities"),
                    skill_blacklist=opts.get("skill_blacklist"),
                    fallback_scoremax=bool(opts.get("fallback_scoremax", True)),
                    rejected_skills=self._rejected_skills,
                )
                if bundle:
                    for start_i in range(0, len(bundle), 64):
                        chunk = bundle[start_i : start_i + 64]
                        self._execute_rpc_step(
                            {
                                "endpoint": self._scenario_ep("gain_skills"),
                                "payload": {
                                    "gain_skill_info_array": chunk,
                                    "current_turn": max(1, turn),
                                },
                            },
                            state,
                        )
                    self._terminal_skills_bought = True
                    return "continue"
                self._terminal_skills_bought = True

        if self._model_mode == "scoremaxxer" or self._is_loop_enabled():
            fresh_chara = state.get("chara_info") if isinstance(state.get("chara_info"), dict) else chara
            resume_fs = state.get("resume_factor_select")
            if isinstance(resume_fs, dict) and isinstance(resume_fs.get("skill_id_array"), list):
                evo_cands = [int(x) for x in resume_fs["skill_id_array"] if not isinstance(x, bool) and int(x) > 0]
            else:
                evo_cands = resolve_terminal_evolutions(fresh_chara)
            fs_sig = (max(1, turn), int(fresh_chara.get("skill_point") or 0), tuple(evo_cands))
            if evo_cands and self._terminal_evo_sig == fs_sig:
                evo_cands = []
            self._terminal_evo_sig = fs_sig
            self._execute_rpc_step(
                {
                    "endpoint": self._scenario_ep("factor_select"),
                    "payload": {
                        "skill_id_array": evo_cands or None,
                        "current_turn": max(1, turn),
                    },
                },
                state,
            )
            return "continue"

        self._close_brain_career(brain)
        return "career_done"

    def _wait_loop_rest(self, next_run: int) -> bool:
        with self._lock:
            cfg = dict(self._loop_config)
        lo_s = max(0.0, float(cfg.get("rest_min_minutes", 1.0)) * 60.0)
        hi_s = max(lo_s, float(cfg.get("rest_max_minutes", 3.0)) * 60.0)
        wait_s = 0.0 if self._fast_sleep else (random.uniform(lo_s, hi_s) if hi_s > lo_s else lo_s)
        if wait_s <= 0.0:
            self._check_stop()
            return self._is_loop_enabled()
        end_mono = time.monotonic() + wait_s
        end_epoch = time.time() + wait_s
        with self._lock:
            self._loop_phase = "resting"
            self._status = "resting"
            self._loop_rest_total_s = wait_s
            self._loop_rest_until_mono = end_mono
            self._loop_rest_until_epoch = end_epoch
            self._last_action = f"Resting {self._format_countdown(wait_s)} before run {next_run}"
        self._record_history(
            self._telemetry_turn,
            "Rest",
            f"Resting {self._format_countdown(wait_s)} before run {next_run}",
            f"Runs done: {self._loop_runs_completed}",
        )
        try:
            while True:
                self._check_stop()
                if not self._is_loop_enabled():
                    return False
                rem = end_mono - time.monotonic()
                if rem <= 0.0:
                    return True
                with self._lock:
                    self._last_action = f"Resting {self._format_countdown(rem)} before run {next_run}"
                if self._stop_event.wait(min(0.25, rem)):
                    self._check_stop()
        finally:
            with self._lock:
                self._loop_rest_total_s = 0.0
                self._loop_rest_until_mono = 0.0
                self._loop_rest_until_epoch = 0.0

    def _wait_for_tp_regen(self, wait_s: float, current_tp: int, need_tp: int = 30) -> bool:
        if self._fast_sleep or wait_s <= 0.0:
            self._check_stop()
            return self._is_loop_enabled()
        end_mono = time.monotonic() + wait_s
        end_epoch = time.time() + wait_s
        with self._lock:
            self._loop_phase = "waiting_tp"
            self._between_loop_runs = True
            self._status = "resting"
            self._loop_rest_total_s = wait_s
            self._loop_rest_until_mono = end_mono
            self._loop_rest_until_epoch = end_epoch
            self._last_action = f"Waiting for TP ({current_tp}/{need_tp} · {self._format_countdown(wait_s)})"
        self._invoke_between_runs()
        self._record_history(
            self._telemetry_turn,
            "TP",
            f"Waiting {self._format_countdown(wait_s)} for TP ({current_tp}/{need_tp})",
            "Auto-loop",
        )
        try:
            while True:
                self._check_stop()
                if not self._is_loop_enabled():
                    return False
                rem = end_mono - time.monotonic()
                if rem <= 0.0:
                    self._invoke_between_runs()
                    return True
                with self._lock:
                    self._last_action = f"Waiting for TP ({current_tp}/{need_tp} · {self._format_countdown(rem)})"
                if self._stop_event.wait(min(0.5, rem)):
                    self._check_stop()
        finally:
            with self._lock:
                self._between_loop_runs = False
                if self._loop_phase == "waiting_tp":
                    self._loop_phase = "starting"
                self._loop_rest_total_s = 0.0
                self._loop_rest_until_mono = 0.0
                self._loop_rest_until_epoch = 0.0

    @staticmethod
    def _extract_friend_candidates(data: dict[str, Any]) -> tuple[list[dict[str, Any]], list[int]]:
        friend_data = data.get("friend_support_card_data") if isinstance(data.get("friend_support_card_data"), dict) else data
        summaries = friend_data.get("summary_user_info_array") or []
        cards = friend_data.get("support_card_data_array") or []
        by_key: dict[tuple[int, int], dict[str, Any]] = {}
        for row in cards:
            if not isinstance(row, dict):
                continue
            vid = int(row.get("viewer_id") or 0)
            scid = int(row.get("support_card_id") or 0)
            if vid > 0 and scid > 0:
                by_key[(vid, scid)] = row
        friend_state_by_vid: dict[int, int] = {}
        for info in summaries:
            if not isinstance(info, dict):
                continue
            vid = int(info.get("viewer_id") or 0)
            if vid > 0:
                friend_state_by_vid[vid] = int(info.get("friend_state") or 0)
        out: list[dict[str, Any]] = []
        vids: list[int] = []
        seen: set[tuple[int, int]] = set()
        for info in summaries:
            if not isinstance(info, dict):
                continue
            vid = int(info.get("viewer_id") or 0)
            scid = int(info.get("support_card_id") or 0)
            if scid <= 0 and isinstance(info.get("user_support_card"), dict):
                scid = int(info["user_support_card"].get("support_card_id") or 0)
            if vid <= 0 or scid <= 0 or (vid, scid) in seen:
                continue
            seen.add((vid, scid))
            vids.append(vid)
            card_row = by_key.get((vid, scid)) or (info.get("user_support_card") if isinstance(info.get("user_support_card"), dict) else {})
            out.append({
                "viewer_id": vid,
                "support_card_id": scid,
                "limit_break_count": int(card_row.get("limit_break_count") or 0),
                "exp": int(card_row.get("exp") or 0),
                "friend_state": int(info.get("friend_state") or 0),
            })
        for (vid, scid), card_row in by_key.items():
            if (vid, scid) in seen:
                continue
            seen.add((vid, scid))
            vids.append(vid)
            out.append({
                "viewer_id": vid,
                "support_card_id": scid,
                "limit_break_count": int(card_row.get("limit_break_count") or 0),
                "exp": int(card_row.get("exp") or 0),
                "friend_state": friend_state_by_vid.get(vid, 0),
            })
        return out, vids

    def _select_loop_friend(
        self,
        blueprint: dict[str, Any],
        pre_data: dict[str, Any],
    ) -> tuple[int, int]:
        want_scid = int(blueprint.get("friend_card_id") or 0)
        want_vid = int(blueprint.get("friend_viewer_id") or 0)
        want_lb = int(blueprint.get("friend_lb") or 0)
        if want_scid <= 0:
            return (0, 0)

        def _pick(cands: list[dict[str, Any]]) -> tuple[int, int] | None:
            if want_vid > 0:
                for row in cands:
                    if row["viewer_id"] == want_vid and row["support_card_id"] == want_scid:
                        return (want_vid, want_scid)
            matching = [row for row in cands if row["support_card_id"] == want_scid]
            if not matching:
                return None
            qualified = [row for row in matching if row["limit_break_count"] >= want_lb] or matching
            qualified.sort(
                key=lambda r: (
                    1 if r["friend_state"] > 0 else 0,
                    r["limit_break_count"],
                    r["exp"],
                ),
                reverse=True,
            )
            best = qualified[0]
            return (best["viewer_id"], best["support_card_id"])

        cands, seen_vids = self._extract_friend_candidates(pre_data)
        picked = _pick(cands)
        if picked is not None:
            return picked

        reload_fn = getattr(self.client, "pre_single_mode_reload_friends", None)
        if callable(reload_fn):
            exclude: list[int] = list(dict.fromkeys(seen_vids))
            for _ in range(5):
                self._check_stop()
                self._sleep_endpoint_pacing("pre_single_mode/index", allow_distraction=False)
                self._before_game_call()
                res = reload_fn(exclude_viewer_ids=exclude)
                with self._lock:
                    self._api_calls += 1
                next_cands, next_vids = self._extract_friend_candidates(_unwrap_envelope(res))
                picked = _pick(next_cands)
                if picked is not None:
                    return picked
                for vid in next_vids:
                    if vid not in exclude:
                        exclude.append(vid)

        return (0, 0)

    @staticmethod
    def _live_tp_info(tp_info: dict[str, Any], server_now: float) -> dict[str, int]:
        cur = int(tp_info.get("current_tp") or 0)
        mx = int(tp_info.get("max_tp") or 100)
        rec = int(tp_info.get("max_recovery_time") or 0)
        if cur < mx and rec > 0 and server_now > 0.0:
            rem = rec - int(server_now)
            if rem <= 0:
                cur = mx
            else:
                missing = (rem + 599) // 600
                if missing > mx:
                    missing = mx
                calc = mx - missing
                if calc > cur:
                    cur = calc
        return {
            "current_tp": cur,
            "max_tp": mx,
            "max_recovery_time": rec,
        }

    @staticmethod
    def _compute_succession_rank_point(
        card_id: int,
        acct: dict[str, Any],
        p1: int,
        p2: int,
        pre_data: dict[str, Any] | None = None,
        rental_vid: int = 0,
        rental_tid: int = 0,
    ) -> int:
        own_by_tid: dict[int, dict[str, Any]] = {}
        vets = acct.get("trained_chara_array") or acct.get("trained_chara") or []
        if isinstance(vets, list):
            for row in vets:
                if isinstance(row, dict) and int(row.get("trained_chara_id") or 0) > 0:
                    own_by_tid[int(row["trained_chara_id"])] = row

        rental_by_key: dict[tuple[int, int], dict[str, Any]] = {}
        rental_by_tid: dict[int, dict[str, Any]] = {}
        if isinstance(pre_data, dict):
            for section_key in ("succession_trained_chara_data", "event_succession_trained_chara_data"):
                section = pre_data.get(section_key)
                if not isinstance(section, dict):
                    continue
                for list_key in ("succession_trained_chara_array", "trained_chara_array", "trained_chara"):
                    rows = section.get(list_key)
                    if not isinstance(rows, list):
                        continue
                    for row in rows:
                        if not isinstance(row, dict):
                            continue
                        vet = row["trained_chara"] if isinstance(row.get("trained_chara"), dict) else row
                        tid = int(vet.get("trained_chara_id") or 0)
                        vid = int(vet.get("viewer_id") or row.get("viewer_id") or 0)
                        if tid <= 0:
                            continue
                        if vid > 0:
                            rental_by_key[(vid, tid)] = vet
                        rental_by_tid.setdefault(tid, vet)

        def _resolve(pid: int) -> dict[str, Any] | None:
            if pid <= 0:
                return None
            if pid in own_by_tid:
                return own_by_tid[pid]
            if rental_vid > 0 and (rental_vid, pid) in rental_by_key:
                return rental_by_key[(rental_vid, pid)]
            return rental_by_tid.get(pid)

        p1_row = _resolve(int(p1))
        p2_row = _resolve(int(p2))
        if p1_row is None and rental_tid > 0:
            p1_row = rental_by_key.get((rental_vid, int(rental_tid))) if rental_vid > 0 else None
            if p1_row is None:
                p1_row = _resolve(int(rental_tid))
        elif p2_row is None and rental_tid > 0:
            p2_row = rental_by_key.get((rental_vid, int(rental_tid))) if rental_vid > 0 else None
            if p2_row is None:
                p2_row = _resolve(int(rental_tid))
        return calc_succession_rank_point(int(card_id), p1_row, p2_row)

    @staticmethod
    def _extract_rental_candidates(pre_data: dict[str, Any] | None) -> list[tuple[int, int, dict[str, Any], bool, dict[str, Any] | None]]:
        out: list[tuple[int, int, dict[str, Any], bool, dict[str, Any] | None]] = []
        if not isinstance(pre_data, dict):
            return out
        for section_key, is_event in (
            ("succession_trained_chara_data", False),
            ("event_succession_trained_chara_data", True),
        ):
            section = pre_data.get(section_key)
            if not isinstance(section, dict):
                continue
            summaries: dict[int, dict[str, Any]] = {}
            for s_row in section.get("summary_user_info_array") or []:
                if isinstance(s_row, dict):
                    svid = int(s_row.get("viewer_id") or 0)
                    if svid > 0:
                        summaries[svid] = s_row
            for list_key in ("succession_trained_chara_array", "trained_chara_array", "trained_chara"):
                rows = section.get(list_key)
                if not isinstance(rows, list):
                    continue
                for row in rows:
                    if not isinstance(row, dict):
                        continue
                    vet = row["trained_chara"] if isinstance(row.get("trained_chara"), dict) else row
                    tid = int(vet.get("trained_chara_id") or 0)
                    vid = int(vet.get("viewer_id") or row.get("viewer_id") or 0)
                    if tid > 0 and vid > 0:
                        out.append((vid, tid, vet, is_event, summaries.get(vid)))
        return out

    @staticmethod
    def _is_circle_member_viewer(viewer_id: int, acct: dict[str, Any], summary: dict[str, Any] | None) -> bool:
        if viewer_id <= 0:
            return False
        circle_data = acct.get("circle_data") if isinstance(acct, dict) else None
        my_circle_id = 0
        if isinstance(circle_data, dict):
            cinfo = circle_data.get("circle_info")
            if isinstance(cinfo, dict):
                my_circle_id = int(cinfo.get("circle_id") or 0)
            for cu in circle_data.get("circle_user_array") or []:
                if isinstance(cu, dict) and int(cu.get("viewer_id") or 0) == viewer_id:
                    return True
        if my_circle_id > 0 and isinstance(summary, dict):
            sc = summary.get("circle_info")
            if isinstance(sc, dict) and int(sc.get("circle_id") or 0) == my_circle_id:
                return True
        return False

    @staticmethod
    def _max_daily_rentals(acct: dict[str, Any], pre_data: dict[str, Any]) -> int:
        best = 0
        for src in (pre_data, acct):
            if not isinstance(src, dict):
                continue
            cdef = src.get("common_define")
            if isinstance(cdef, dict):
                for key in ("new_single_mode_trained_chara_rental_max_num", "single_mode_trained_chara_rental_max_num"):
                    val = int(cdef.get(key) or 0)
                    if val > best:
                        best = val
            for key in ("single_mode_trained_chara_rental_max_num", "single_mode_rental_succession_max_num"):
                val = int(src.get(key) or 0)
                if val > best:
                    best = val
        return best if best > 0 else 5

    def _start_next_loop_career(self, *, previous_chara_id: int = 0) -> tuple[dict[str, Any] | None, str | None]:
        next_run = self._loop_run_index + 1
        blueprint = dict(self._loop_blueprint or {})
        if not blueprint or int(blueprint.get("card_id") or 0) <= 0:
            return None, "Loop stopped: missing career launch setup"
        if len(blueprint.get("support_card_ids") or []) != 5:
            return None, "Loop stopped: incomplete support card deck"
        if int(blueprint.get("friend_card_id") or 0) <= 0:
            return None, "Loop stopped: missing friend support card"
        p1 = int(blueprint.get("parent_id_1") or 0)
        p2 = int(blueprint.get("parent_id_2") or 0)
        has_rental_hint = (
            int(blueprint.get("rental_viewer_id") or 0) > 0
            or int(blueprint.get("rental_trained_chara_id") or 0) > 0
            or int(blueprint.get("rental_slot") or 0) in (1, 2)
        )
        if (p1 <= 0 and p2 <= 0) or ((p1 <= 0 or p2 <= 0) and not has_rental_hint):
            return None, "Loop stopped: missing succession parents"

        with self._lock:
            self._loop_phase = "starting"
            self._status = "running"
            self._last_action = f"Preparing run {next_run}..."

        while True:
            self._check_stop()
            if not self._is_loop_enabled():
                return None, f"Loop ended after {self._loop_runs_completed} run(s)"

            refresh_fn = getattr(self.client, "refresh_account", None)
            if callable(refresh_fn):
                self._before_game_call()
                acct_res = refresh_fn()
            elif callable(getattr(self.client, "login", None)):
                self._before_game_call()
                acct_res = self.client.login(read_info=False)
            else:
                acct_res = self._latest_account_data or {}
            with self._lock:
                self._api_calls += 1
            acct = _unwrap_envelope(acct_res) if isinstance(acct_res, dict) else {}
            if acct:
                self._sync_alarm_clock_inventory(acct)
                with self._lock:
                    self._latest_account_data = acct
                    self._latest_account_data_version += 1

            active_light = acct.get("single_mode_chara_light") or acct.get("single_mode_chara")
            if isinstance(active_light, dict) and int(active_light.get("single_mode_chara_id") or 0) > 0:
                active_cid = int(active_light.get("single_mode_chara_id") or 0)
                if previous_chara_id > 0 and active_cid == previous_chara_id:
                    return None, "Loop paused: previous career is still active on server"
                loaded = self._load_career(active_light)
                self._reset_per_career_state()
                with self._lock:
                    self._loop_run_index = next_run
                    self._loop_phase = "running"
                    self._between_loop_runs = False
                self._update_telemetry(loaded)
                self._capture_loop_blueprint(loaded, acct)
                self._record_history(
                    int((loaded.get("chara_info") or {}).get("turn") or 1),
                    "Loop",
                    f"Resumed run {next_run}",
                    f"Completed: {self._loop_runs_completed}",
                )
                return loaded, None

            pre_data: dict[str, Any] = {}
            pre_fn = getattr(self.client, "pre_single_mode", None)
            if callable(pre_fn):
                self._sleep_endpoint_pacing("pre_single_mode/index", allow_distraction=False)
                self._before_game_call()
                pre_res = pre_fn()
                with self._lock:
                    self._api_calls += 1
                pre_data = _unwrap_envelope(pre_res) if isinstance(pre_res, dict) else {}

            tp_info_raw = (
                dict(pre_data["tp_info"])
                if isinstance(pre_data.get("tp_info"), dict)
                else (
                    dict(acct["tp_info"])
                    if isinstance(acct.get("tp_info"), dict)
                    else (
                        dict(getattr(self.client, "tp_info", None) or {})
                        or {"current_tp": 100, "max_tp": 100, "max_recovery_time": 0}
                    )
                )
            )
            srv_now_fn = getattr(self.client, "server_time_now", None)
            now_srv_tp = float(srv_now_fn()) if callable(srv_now_fn) else time.time()
            tp_info = self._live_tp_info(tp_info_raw, now_srv_tp)
            use_tp = 30
            current_tp = int(tp_info.get("current_tp") or 0)
            with self._lock:
                tp_policy = str(self._loop_config.get("tp_refill") or "stop").strip().lower()

            if current_tp < use_tp:
                if tp_policy in ("bottles", "bottles_carats"):
                    needed = ((use_tp - current_tp) + 29) // 30
                    items_live = acct.get("item_list") or acct.get("user_item_array") or []
                    own_bottles = item_count(items_live, 32)
                    if own_bottles <= 0 and isinstance(getattr(self.client, "item_map", None), dict):
                        own_bottles = int(self.client.item_map.get(32) or 0)
                    use_bottles_fn = getattr(self.client, "use_tp_bottles", None)
                    if own_bottles >= needed and callable(use_bottles_fn):
                        self._sleep_endpoint_pacing("item/use_recovery_item", allow_distraction=False)
                        self._before_game_call()
                        rec_res = use_bottles_fn(count=needed, client_own_num=own_bottles)
                        with self._lock:
                            self._api_calls += 1
                        rec_data = _unwrap_envelope(rec_res) if isinstance(rec_res, dict) else {}
                        if isinstance(rec_data.get("tp_info"), dict):
                            tp_info = dict(rec_data["tp_info"])
                        elif isinstance(getattr(self.client, "tp_info", None), dict):
                            tp_info = dict(self.client.tp_info)
                        current_tp = int(tp_info.get("current_tp") or 0)
                        left_bottles = max(0, own_bottles - needed)
                        self._record_history(
                            self._telemetry_turn,
                            "TP",
                            f"Used Toughness 30 -> {current_tp} TP",
                            f"{needed}x ({left_bottles} left)",
                        )
                    elif tp_policy == "bottles":
                        return None, f"Loop paused: low TP ({current_tp}/{use_tp}) and 0 Toughness 30 left"

                if current_tp < use_tp and tp_policy in ("bottles_carats", "carats"):
                    needed = ((use_tp - current_tp) + 29) // 30
                    coin_info = acct.get("coin_info") if isinstance(acct.get("coin_info"), dict) else (getattr(self.client, "coin_info", None) or {})
                    total_carats = int(coin_info.get("fcoin") or 0) + int(coin_info.get("coin") or 0)
                    recover_fn = getattr(self.client, "recover_tp", None)
                    if not callable(recover_fn):
                        return None, f"Loop paused: low TP ({current_tp}/{use_tp})"
                    if coin_info and total_carats < needed * 10:
                        return None, f"Loop paused: low TP ({current_tp}/{use_tp}) and insufficient Carats ({total_carats})"
                    self._sleep_endpoint_pacing("user/recovery_trainer_point", allow_distraction=False)
                    self._before_game_call()
                    rec_res = recover_fn(count=needed)
                    with self._lock:
                        self._api_calls += 1
                    rec_data = _unwrap_envelope(rec_res) if isinstance(rec_res, dict) else {}
                    if isinstance(rec_data.get("tp_info"), dict):
                        tp_info = dict(rec_data["tp_info"])
                    elif isinstance(getattr(self.client, "tp_info", None), dict):
                        tp_info = dict(self.client.tp_info)
                    current_tp = int(tp_info.get("current_tp") or 0)
                    self._record_history(
                        self._telemetry_turn,
                        "TP",
                        f"Refilled TP with Carats -> {current_tp}",
                        f"{needed}x (+{needed * 30} TP)",
                    )
                    if current_tp < use_tp:
                        return None, f"Loop paused: TP still low ({current_tp}/{use_tp})"
                elif current_tp < use_tp and tp_policy == "wait":
                    missing_tp = use_tp - current_tp
                    max_tp = int(tp_info.get("max_tp") or 100)
                    max_rec = int(tp_info.get("max_recovery_time") or 0)
                    now_srv = float(self.client.server_time_now()) if callable(getattr(self.client, "server_time_now", None)) else time.time()
                    if max_rec > 0 and max_tp > current_tp:
                        time_to_full = max(0.0, max_rec - now_srv)
                        sec_per_tp = 600.0
                        full_minus_target = max(0, max_tp - use_tp)
                        wait_s = max(60.0, time_to_full - full_minus_target * sec_per_tp)
                    else:
                        wait_s = float(missing_tp * 600)
                    if not self._wait_for_tp_regen(wait_s, current_tp, use_tp):
                        return None, f"Loop ended after {self._loop_runs_completed} run(s)"
                    continue
                elif current_tp < use_tp:
                    return None, f"Loop paused: low TP ({current_tp}/{use_tp})"

            friend_vid, friend_scid = self._select_loop_friend(blueprint, pre_data)
            if friend_vid <= 0 or friend_scid <= 0:
                return None, f"Loop paused: friend support card {blueprint.get('friend_card_id')} not available"

            rental_vid = int(blueprint.get("rental_viewer_id") or 0)
            rental_tid = int(blueprint.get("rental_trained_chara_id") or 0)
            rental_slot = int(blueprint.get("rental_slot") or 0)
            rental_card_id = int(blueprint.get("rental_card_id") or 0)
            rental_saddles = [int(x) for x in (blueprint.get("rental_saddles") or [])]
            rental_factors = [int(x) for x in (blueprint.get("rental_factors") or [])]
            rental_is_circle = bool(blueprint.get("rental_is_circle_member", False))
            rental_is_event = bool(blueprint.get("rental_is_event_rental", False))
            start_p1 = p1
            start_p2 = p2
            used_rentals = 0
            max_rentals = self._max_daily_rentals(acct, pre_data)
            my_vid = int((acct.get("user_info") or {}).get("viewer_id") or 0) if isinstance(acct, dict) else 0
            raw_vets = acct.get("trained_chara_array") or acct.get("trained_chara")
            need_rental = p1 <= 0 or p2 <= 0
            own_ids: set[int] = set()
            if isinstance(raw_vets, list) and raw_vets:
                for row in raw_vets:
                    if not isinstance(row, dict):
                        continue
                    tid_r = int(row.get("trained_chara_id") or 0)
                    if tid_r <= 0:
                        continue
                    if int(row.get("is_saved", 1)) == 0:
                        continue
                    o_vid = int(row.get("owner_viewer_id") or 0)
                    if o_vid > 0 and (my_vid <= 0 or o_vid != my_vid):
                        continue
                    r_vid = int(row.get("viewer_id") or 0)
                    if r_vid > 0 and my_vid > 0 and r_vid != my_vid:
                        continue
                    own_ids.add(tid_r)
                if p1 in own_ids and p2 in own_ids:
                    rental_vid = 0
                    rental_tid = 0
                    rental_is_circle = False
                    rental_is_event = False
                    need_rental = False
                else:
                    need_rental = True
            if need_rental:
                if pre_data.get("single_mode_rental_succession_num") is not None:
                    used_rentals = int(pre_data.get("single_mode_rental_succession_num") or 0)
                else:
                    used_rentals = int(acct.get("single_mode_rental_succession_num") or 0)
                if used_rentals >= max_rentals:
                    return None, f"Loop paused: daily friend parent borrows exhausted ({used_rentals}/{max_rentals})"
                borrowed_pid = 0
                if own_ids:
                    if p1 in own_ids and p2 not in own_ids:
                        start_p1 = p1
                        start_p2 = 0
                        borrowed_pid = p2
                    elif p2 in own_ids and p1 not in own_ids:
                        start_p1 = 0
                        start_p2 = p2
                        borrowed_pid = p1
                    else:
                        return None, "Loop paused: own succession parent is no longer in your roster"
                elif p1 <= 0 and p2 > 0:
                    start_p1 = 0
                    start_p2 = p2
                elif p2 <= 0 and p1 > 0:
                    start_p1 = p1
                    start_p2 = 0
                elif rental_slot == 1:
                    start_p1 = 0
                    start_p2 = p2
                    borrowed_pid = p1
                elif rental_slot == 2:
                    start_p1 = p1
                    start_p2 = 0
                    borrowed_pid = p2

                has_rental_catalog = (
                    isinstance(pre_data.get("succession_trained_chara_data"), dict)
                    or isinstance(pre_data.get("event_succession_trained_chara_data"), dict)
                )
                candidates = self._extract_rental_candidates(pre_data)
                matched_cand: tuple[int, int, dict[str, Any], bool, dict[str, Any] | None] | None = None
                if candidates or has_rental_catalog:
                    if rental_vid > 0 and rental_tid > 0:
                        matched_cand = next((c for c in candidates if c[0] == rental_vid and c[1] == rental_tid), None)
                    elif rental_vid > 0:
                        by_vid = [c for c in candidates if c[0] == rental_vid]
                        if rental_card_id > 0:
                            by_vid = [c for c in by_vid if int(c[2].get("card_id") or 0) == rental_card_id]
                        if rental_factors and by_vid:
                            def _cand_factors(vet_obj: dict[str, Any]) -> list[int]:
                                f_out = [
                                    int(fi.get("factor_id") or 0)
                                    for fi in (vet_obj.get("factor_info_array") or [])
                                    if isinstance(fi, dict) and int(fi.get("factor_id") or 0) > 0
                                ]
                                if not f_out:
                                    f_out = [
                                        int(fr)
                                        for fr in (vet_obj.get("factor_id_array") or [])
                                        if not isinstance(fr, bool) and int(fr or 0) > 0
                                    ]
                                return sorted(f_out)

                            by_fac = [c for c in by_vid if _cand_factors(c[2]) == rental_factors]
                            if by_fac:
                                by_vid = by_fac
                            elif any(_cand_factors(c[2]) for c in by_vid):
                                by_vid = []
                        if len(by_vid) == 1:
                            matched_cand = by_vid[0]
                        elif len(by_vid) > 1:
                            def _cand_score(c_item: tuple[int, int, dict[str, Any], bool, dict[str, Any] | None]) -> int:
                                sc = 0
                                vet_c = c_item[2]
                                if rental_saddles and isinstance(vet_c.get("win_saddle_id_array"), list):
                                    s_set = {int(x) for x in vet_c["win_saddle_id_array"] if not isinstance(x, bool) and int(x) > 0}
                                    if sorted(s_set) == rental_saddles:
                                        sc += 10
                                return sc
                            matched_cand = max(by_vid, key=_cand_score)
                    elif rental_tid > 0 or borrowed_pid > 0:
                        target_tid = rental_tid if rental_tid > 0 else borrowed_pid
                        by_tid = [c for c in candidates if c[1] == target_tid]
                        if rental_card_id > 0:
                            by_tid = [c for c in by_tid if int(c[2].get("card_id") or 0) == rental_card_id]
                        if len(by_tid) == 1:
                            matched_cand = by_tid[0]
                    if matched_cand is None:
                        return None, "Loop paused: borrowed friend parent is no longer available"
                    rental_vid = matched_cand[0]
                    rental_tid = matched_cand[1]
                    rental_is_event = matched_cand[3]
                    rental_is_circle = self._is_circle_member_viewer(rental_vid, acct, matched_cand[4]) or rental_is_circle
                    if isinstance(self._loop_blueprint, dict):
                        self._loop_blueprint["rental_viewer_id"] = rental_vid
                        self._loop_blueprint["rental_trained_chara_id"] = rental_tid
                        self._loop_blueprint["rental_is_circle_member"] = rental_is_circle
                        self._loop_blueprint["rental_is_event_rental"] = rental_is_event
                if rental_vid <= 0 or rental_tid <= 0:
                    return None, "Loop paused: borrowed friend parent cannot be auto-rented"

            items = acct.get("item_list") or acct.get("user_item_array") or []
            current_money = item_count(items, 59)
            if current_money <= 0 and isinstance(getattr(self.client, "item_map", None), dict):
                current_money = int(self.client.item_map.get(59) or 0)
            succ_rp = self._compute_succession_rank_point(
                int(blueprint["card_id"]),
                acct,
                start_p1,
                start_p2,
                pre_data=pre_data,
                rental_vid=rental_vid,
                rental_tid=rental_tid,
            )

            running_style = int(blueprint.get("running_style") or 0)
            if running_style <= 0 and isinstance(pre_data.get("default_running_style_array"), list):
                want_cid = int(blueprint["card_id"])
                for entry in pre_data["default_running_style_array"]:
                    if isinstance(entry, dict) and int(entry.get("card_id") or 0) == want_cid:
                        rs_val = int(entry.get("running_style") or 0)
                        if rs_val > 0:
                            running_style = rs_val
                        break

            start_fn = getattr(self.client, "start_career", None)
            if not callable(start_fn):
                return None, "Loop stopped: client does not support starting careers"

            self._sleep_endpoint_pacing(self._scenario_ep("start"), allow_distraction=False)
            self._before_game_call()
            now_srv_start = float(srv_now_fn()) if callable(srv_now_fn) else time.time()
            tp_info = self._live_tp_info(tp_info, now_srv_start)
            current_tp = int(tp_info.get("current_tp") or 0)
            start_kwargs: dict[str, Any] = {
                "card_id": int(blueprint["card_id"]),
                "support_card_ids": list(blueprint["support_card_ids"]),
                "friend_viewer_id": friend_vid,
                "friend_card_id": friend_scid,
                "parent_id_1": start_p1,
                "parent_id_2": start_p2,
                "scenario_id": int(blueprint.get("scenario_id") or self._scenario_id or 5),
                "deck_id": int(blueprint.get("deck_id") or 1),
                "use_tp": use_tp,
                "tp_info": tp_info,
                "current_money": current_money,
                "succession_rank_point": succ_rp,
                "rental_viewer_id": rental_vid,
                "rental_trained_chara_id": rental_tid,
                "running_style": running_style,
            }
            if rental_is_circle or rental_is_event:
                start_kwargs["rental_is_circle_member"] = rental_is_circle
                start_kwargs["rental_is_event_rental"] = rental_is_event
            try:
                start_res = start_fn(**start_kwargs)
            except _state_recovery_error_cls() as start_exc:
                if rental_vid > 0 and _is_skill_rejection(start_exc):
                    return None, f"Loop paused: borrowed friend parent could not be rented (rc={getattr(start_exc, 'code', '?')})"
                raise
            with self._lock:
                self._api_calls += 1

            fresh_state = _normalize_career_state(_unwrap_envelope(start_res))
            self._reset_per_career_state()
            self._ensure_succession_lineage(
                fresh_state,
                account_data=acct,
                pre_data=pre_data,
                rental_vid=rental_vid,
                rental_tid=rental_tid,
            )
            with self._lock:
                self._loop_run_index = next_run
                self._loop_phase = "running"
                self._between_loop_runs = False
                self._status = "running"
                new_chara = fresh_state.get("chara_info") if isinstance(fresh_state.get("chara_info"), dict) else {}
                if acct:
                    updated_acct = dict(acct)
                    if rental_vid > 0 and "single_mode_rental_succession_num" not in fresh_state:
                        updated_acct["single_mode_rental_succession_num"] = used_rentals + 1
                    if isinstance(new_chara, dict) and int(new_chara.get("single_mode_chara_id") or 0) > 0:
                        updated_acct["single_mode_chara_light"] = {
                            "single_mode_chara_id": int(new_chara.get("single_mode_chara_id") or 0),
                            "card_id": int(new_chara.get("card_id") or blueprint["card_id"]),
                            "scenario_id": int(new_chara.get("scenario_id") or self._scenario_id),
                            "turn": int(new_chara.get("turn") or 1),
                            "succession_trained_chara_id_1": new_chara.get("succession_trained_chara_id_1", start_p1),
                            "succession_trained_chara_id_2": new_chara.get("succession_trained_chara_id_2", start_p2),
                        }
                        if rental_tid > 0:
                            rental = selected_rental(pre_data, rental_vid, rental_tid)
                            updated_acct["single_mode_chara_light"]["rental_succession_trained_chara"] = rental or {
                                "viewer_id": rental_vid, "trained_chara_id": rental_tid,
                            }
                        updated_acct["add_trained_chara_array"] = fresh_state.get("add_trained_chara_array") or []
                    if isinstance(fresh_state.get("tp_info"), dict):
                        updated_acct["tp_info"] = dict(fresh_state["tp_info"])
                    elif isinstance(tp_info, dict):
                        updated_acct["tp_info"] = {**tp_info, "current_tp": max(0, current_tp - use_tp)}
                    self._latest_account_data = updated_acct
                    self._latest_account_data_version += 1
            self._update_telemetry(fresh_state)
            self._capture_loop_blueprint(fresh_state, acct)
            self._record_history(
                int((fresh_state.get("chara_info") or {}).get("turn") or 1),
                "Loop",
                f"Started run {next_run}",
                f"TP {max(0, current_tp - use_tp)} · Runs done: {self._loop_runs_completed}",
            )
            return fresh_state, None


    def _worker_entry(
        self,
        *,
        client: Any,
        brain: BrainClient,
        burn_clocks: bool,
        initial_state: dict[str, Any] | None,
        account_data: dict[str, Any] | None,
        max_steps: int,
    ) -> None:
        self.client = client
        self.brain = brain
        timing = getattr(client, "timing", None)
        try:
            if timing is not None and callable(getattr(timing, "begin_run", None)):
                timing.begin_run("career")
            self._check_stop()
            self._set_viewer_hash(client)
            rec_err_cls = _state_recovery_error_cls()
            state = self._bootstrap_or_resume_state(
                initial_state=initial_state,
                account_data=account_data,
            )
            self._ensure_succession_lineage(state, account_data=account_data)
            self._capture_loop_blueprint(state, account_data)
            self._resume_pending = True

            while True:
                self._check_stop()
                consecutive_recoveries = 0
                repeated_reject_key: tuple[str, int | None] | None = None
                repeated_reject_count = 0
                career_completed_this_run = False
                run_chara_id = int((state.get("chara_info") or {}).get("single_mode_chara_id") or 0)

                for _step in range(max_steps):
                    self._check_stop()
                    if self._finished:
                        break
                    try:
                        self._drain_single_choice_events(state)
                        self._check_stop()
                        if self._complete_minigame_if_active(state):
                            self._check_stop()
                            self._drain_single_choice_events(state)
                            self._check_stop()

                        term_outcome = self._maybe_handle_terminal_state(state, brain)
                        if term_outcome == "continue":
                            consecutive_recoveries = 0
                            repeated_reject_key = None
                            repeated_reject_count = 0
                            continue
                        if term_outcome == "stop_loop_done":
                            break
                        if term_outcome == "career_done":
                            career_completed_this_run = True
                            break

                        if (
                            _autobuy_skills_enabled(self._runtime_dir)
                            and not self._terminal_skills_bought
                            and not self._is_cm_active()
                            and self._model_mode != "parent_farmer"
                        ):
                            self._buy_terminal_skills(state)

                        decision = self._decide_recovering(brain, state)

                        op = decision["op"]
                        params = decision["params"]

                        if op == "rpc_step":
                            self._execute_rpc_step(params, state)
                        elif op in ("race_macro", "race_resume_macro"):
                            self._prev_endpoint_was_master_square = False
                            self._master_square_streak = 0
                            self._execute_race_macro(op, params, state)
                        elif op == "venus_race_macro":
                            self._prev_endpoint_was_master_square = False
                            self._master_square_streak = 0
                            self._execute_venus_race_macro(params, state)
                        elif op == "terminal_skills":
                            if not _autobuy_skills_enabled(self._runtime_dir):
                                raise BrainAPIError("Skill purchases are disabled")
                            skill_arr = (
                                params.get("gain_skill_info_array")
                                or params.get("skill_select_array")
                                or params.get("skill_Select_array")
                                or []
                            )
                            if not skill_arr and not self._is_cm_active():
                                skill_arr = terminal_skill_bundle(state.get("chara_info"))
                            step_payload: dict[str, Any] = {"gain_skill_info_array": skill_arr}
                            if params.get("current_turn") is not None:
                                step_payload["current_turn"] = params.get("current_turn")
                            self._execute_rpc_step(
                                {"endpoint": self._scenario_ep("gain_skills"), "payload": step_payload},
                                state,
                            )
                        elif op == "terminal_finish":
                            raise BrainAPIError("Career ending is disabled")
                        else:
                            raise BrainAPIError(f"Unsupported brain opcode: {op!r}")

                        consecutive_recoveries = 0
                        repeated_reject_key = None
                        repeated_reject_count = 0
                    except _StopCareerLoop:
                        raise
                    except BrainAPIError as exc:
                        if getattr(exc, "status_code", None) == 409:
                            self._close_brain_career(brain)
                            if getattr(exc, "code", None) == "career_complete":
                                career_completed_this_run = True
                                break
                        raise
                    except rec_err_cls as exc:
                        mode = str(getattr(exc, "recovery", "reconcile") or "reconcile")
                        code = getattr(exc, "code", None)
                        ep = str(getattr(exc, "endpoint", "") or "")
                        ambiguous = bool(getattr(exc, "ambiguous", False))
                        if mode == "abort" or code in _TERMINAL_RECOVERY_CODES:
                            raise RuntimeError(f"Unrecoverable game error: {exc}") from exc
                        consecutive_recoveries += 1
                        is_transient = (
                            ambiguous
                            or code is None
                            or code in _TRANSIENT_RECOVERY_CODES
                            or code in _RELOGIN_RECOVERY_CODES
                        )
                        if not is_transient:
                            rkey = (ep, code)
                            if rkey == repeated_reject_key:
                                repeated_reject_count += 1
                            else:
                                repeated_reject_key = rkey
                                repeated_reject_count = 1
                            if repeated_reject_count > 3:
                                raise RuntimeError(f"Repeated rejection ({repeated_reject_count - 1}x): {exc}") from exc
                        else:
                            repeated_reject_key = None
                            repeated_reject_count = 0
                        if consecutive_recoveries > 6:
                            raise RuntimeError(f"6 consecutive recovery failures: {exc}") from exc

                        while True:
                            self._check_stop()
                            if code == 1503:
                                retry_kind = "day_change"
                            elif code in _RELOGIN_RECOVERY_CODES or mode in ("rebootstrap_and_reconcile", "replace_identity_and_rebootstrap"):
                                retry_kind = "session"
                            elif code in (205, 208, 2501, 2502):
                                retry_kind = "cooltime"
                            else:
                                retry_kind = "dialog"

                            self._sleep_error_retry(retry_kind, consecutive_recoveries - 1)
                            need_relogin = (
                                mode in ("rebootstrap_and_reconcile", "replace_identity_and_rebootstrap")
                                or code in _RELOGIN_RECOVERY_CODES
                                or consecutive_recoveries >= 2
                            )
                            try:
                                if need_relogin and callable(getattr(self.client, "login", None)):
                                    self._before_game_call()
                                    login_res = self.client.login(read_info=False)
                                    if isinstance(login_res, dict):
                                        self._sync_alarm_clock_inventory(_unwrap_envelope(login_res))
                                    self._set_viewer_hash(self.client)
                                self._reload_career_state(state, update_telemetry=False)
                                self._reconcile_rejected_square(exc, state)
                                self._update_telemetry(state)
                            except rec_err_cls as rec_exc:
                                rec_mode = str(getattr(rec_exc, "recovery", "reconcile") or "reconcile")
                                rec_code = getattr(rec_exc, "code", None)
                                if rec_mode == "abort" or rec_code in _TERMINAL_RECOVERY_CODES:
                                    raise RuntimeError(f"Unrecoverable game error during recovery: {rec_exc}") from rec_exc
                                if consecutive_recoveries >= 6:
                                    raise RuntimeError(f"6 consecutive recovery failures: {rec_exc}") from rec_exc
                                self._record_history(
                                    self._telemetry_turn,
                                    "Recovery",
                                    f"Recovery retry ({consecutive_recoveries}/6): {rec_exc}",
                                    "retry",
                                )
                                consecutive_recoveries += 1
                                code = rec_code
                                mode = rec_mode
                                continue
                            break
                        turn = int((state.get("chara_info") or {}).get("turn") or 0)
                        self._record_history(turn, "Recovery", f"State reconciled ({consecutive_recoveries}/6)", mode)
                else:
                    if not self._finished and not career_completed_this_run:
                        raise RuntimeError(f"Run hit max_steps={max_steps}")

                if self._finished:
                    break

                if career_completed_this_run:
                    finished_chara_id = int((state.get("chara_info") or {}).get("single_mode_chara_id") or 0) or run_chara_id
                    if not self._is_loop_enabled():
                        with self._lock:
                            self._loop_runs_completed += 1
                            done_count = self._loop_runs_completed
                            reason = "career_failed" if self._career_failed_this_run else "career_complete"
                            self._finished = True
                            self._status = "finished"
                            self._error = None
                            self._loop_phase = ""
                            self._result = {
                                "reason": reason,
                                "turn": self._telemetry_turn,
                                "runs_completed": done_count,
                            }
                            self._last_action = (
                                f"FINISHED: career failed on turn {self._telemetry_turn}"
                                if self._career_failed_this_run
                                else "FINISHED: career_complete"
                            )
                        self._record_history(
                            self._telemetry_turn,
                            "Finish",
                            "Career failed" if self._career_failed_this_run else "career complete",
                            f"Turn {self._telemetry_turn}" if self._career_failed_this_run else "career_complete",
                        )
                        break

                    if not self._is_career_settled(state):
                        stop_reason = "Loop paused: career ended without settling on server"
                        with self._lock:
                            done_count = self._loop_runs_completed
                            self._finished = True
                            self._status = "finished"
                            self._error = None
                            self._loop_phase = ""
                            self._result = {
                                "reason": "loop_paused",
                                "detail": stop_reason,
                                "turn": self._telemetry_turn,
                                "runs_completed": done_count,
                            }
                            self._last_action = f"FINISHED: {stop_reason}"
                        self._record_history(
                            self._telemetry_turn,
                            "Loop",
                            stop_reason,
                            f"Completed: {done_count}",
                        )
                        break

                    with self._lock:
                        self._loop_runs_completed += 1
                        done_count = self._loop_runs_completed
                        self._between_loop_runs = True
                    try:
                        self._invoke_between_runs()
                        if not self._wait_loop_rest(self._loop_run_index + 1):
                            with self._lock:
                                self._finished = True
                                self._status = "finished"
                                self._error = None
                                self._loop_phase = ""
                                self._result = {
                                    "reason": "loop_stopped_after_run",
                                    "turn": self._telemetry_turn,
                                    "runs_completed": done_count,
                                }
                                self._last_action = f"FINISHED: loop ended after {done_count} run(s)"
                            self._record_history(
                                self._telemetry_turn,
                                "Finish",
                                f"Loop ended after {done_count} run(s)",
                                "Loop disabled",
                            )
                            break
                        self._invoke_between_runs()
                    finally:
                        with self._lock:
                            self._between_loop_runs = False

                    next_state, stop_reason = self._start_next_loop_career(previous_chara_id=finished_chara_id)
                    if next_state is None:
                        with self._lock:
                            self._finished = True
                            self._status = "finished"
                            self._error = None
                            self._loop_phase = ""
                            self._result = {
                                "reason": "loop_paused",
                                "detail": stop_reason or "Loop paused",
                                "turn": self._telemetry_turn,
                                "runs_completed": done_count,
                            }
                            self._last_action = f"FINISHED: {stop_reason or 'Loop paused'}"
                        self._record_history(
                            self._telemetry_turn,
                            "Loop",
                            stop_reason or "Loop paused",
                            f"Completed: {done_count}",
                        )
                        break

                    state = next_state
                    continue
                break
        except _StopCareerLoop:
            with self._lock:
                self._stopped = True
                self._status = "stopped"
                self._last_action = "STOPPED"
        except Exception as exc:
            with self._lock:
                if self._stop_event.is_set():
                    self._stopped = True
                    self._status = "stopped"
                    self._last_action = "STOPPED"
                else:
                    self._error = str(exc)
                    self._status = "error"
                    self._last_action = f"ERROR: {type(exc).__name__}"
        finally:
            with self._lock:
                self._ended_at = time.monotonic()
                self._running = False
                self._between_loop_runs = False
                self._loop_phase = ""
                if self._status in ("running", "resting"):
                    self._status = "finished" if self._finished else "idle"

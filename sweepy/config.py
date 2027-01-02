from __future__ import annotations

import json
import math
import os
import secrets
import shutil
from pathlib import Path
import sys
import tempfile
import threading
from typing import Any
from urllib.parse import urlsplit

_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})

CM_ENABLED = False
UQL_ENABLED = True
DEFAULT_API_URL = "https://mayano.top/sweepy"
DEFAULT_UQL_URL = "https://mayano.top/bourbongpt"


def default_api_url() -> str:
    return (os.environ.get("SWEEPY_API_URL") or DEFAULT_API_URL).strip().rstrip("/") or DEFAULT_API_URL

DEFAULT_SCENARIO_ID = 5
DEFAULT_MODEL_MODE = "scoremaxxer"
MODEL_MODES: tuple[str, ...] = ("scoremaxxer", "parent_farmer", "ace_factory")

MODEL_METADATA: dict[str, dict[str, str]] = {
    "scoremaxxer": {"label": "Scoremaxxer"},
    "parent_farmer": {"label": "Parent Farmer"},
    "ace_factory": {"label": "Ace Factory"},
}

SCENARIO_REGISTRY: dict[int, dict[str, Any]] = {
    5: {
        "id": 5,
        "slug": "grand_masters",
        "label": "Grand Masters",
        "models": {
            "scoremaxxer": True,
            "parent_farmer": True,
            "ace_factory": False,
        },
    },
}

_SCENARIO_ALIASES: dict[str, int] = {
    "5": 5,
    "gm": 5,
    "venus": 5,
    "grand_masters": 5,
    "grand-masters": 5,
    "grandmasters": 5,
}

_MODEL_ALIASES: dict[str, str] = {
    "scoremaxxer": "scoremaxxer",
    "score": "scoremaxxer",
    "scoremax": "scoremaxxer",
    "parent_farmer": "parent_farmer",
    "parent-farmer": "parent_farmer",
    "parent": "parent_farmer",
    "parents": "parent_farmer",
    "ace_factory": "ace_factory",
    "ace-factory": "ace_factory",
    "ace": "ace_factory",
    "cm": "ace_factory",
}


class ModeSealedError(PermissionError):
    pass


def supported_scenario_ids() -> tuple[int, ...]:
    return tuple(SCENARIO_REGISTRY.keys())


def is_scenario_supported(scenario_id: Any) -> bool:
    if isinstance(scenario_id, bool) or scenario_id is None:
        return False
    try:
        return int(scenario_id) in SCENARIO_REGISTRY
    except (TypeError, ValueError):
        return False


def normalize_scenario_id(raw: Any, default: int = DEFAULT_SCENARIO_ID) -> int:
    if raw is None or isinstance(raw, bool):
        return default
    if isinstance(raw, str):
        key = raw.strip().lower()
        if not key:
            return default
        if key in _SCENARIO_ALIASES:
            return _SCENARIO_ALIASES[key]
        try:
            iv = int(key, 10)
        except ValueError:
            return default
    else:
        try:
            iv = int(raw)
        except (TypeError, ValueError):
            return default
    return iv if iv in SCENARIO_REGISTRY else default


def normalize_model_mode(raw: Any, default: str = DEFAULT_MODEL_MODE) -> str:
    if raw is None or isinstance(raw, bool):
        return default
    key = str(raw).strip().lower()
    if not key:
        return default
    return _MODEL_ALIASES.get(key, default)


_KNOWN_SCENARIO_LABELS: dict[int, str] = {
    1: "URA Finale",
    2: "Unity Cup",
    3: "Grand Live",
    4: "Trackblazer",
    5: "Grand Masters",
}


def scenario_label(scenario_id: Any) -> str:
    if is_scenario_supported(scenario_id):
        return str(SCENARIO_REGISTRY[int(scenario_id)]["label"])
    if not isinstance(scenario_id, bool) and scenario_id is not None:
        try:
            known = _KNOWN_SCENARIO_LABELS.get(int(scenario_id))
        except (TypeError, ValueError):
            return f"Scenario {scenario_id}"
        if known:
            return known
    return f"Scenario {scenario_id}"


def model_label(mode: Any) -> str:
    norm = normalize_model_mode(mode)
    meta = MODEL_METADATA.get(norm)
    return str(meta["label"]) if meta else norm


def is_model_unlocked(scenario_id: int, mode: str) -> bool:
    if not is_scenario_supported(scenario_id):
        return False
    entry = SCENARIO_REGISTRY[int(scenario_id)]
    norm = normalize_model_mode(mode, default="")
    if norm not in MODEL_MODES:
        return False
    models = entry["models"]
    if norm == "ace_factory":
        return bool(models.get("ace_factory", False) or CM_ENABLED)
    return bool(models.get(norm, False))


def any_ace_factory_unlocked() -> bool:
    return any(is_model_unlocked(sid, "ace_factory") for sid in SCENARIO_REGISTRY)


def any_parent_farmer_unlocked() -> bool:
    return any(is_model_unlocked(sid, "parent_farmer") for sid in SCENARIO_REGISTRY)


def scenario_capabilities() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for sid in sorted(SCENARIO_REGISTRY.keys()):
        entry = SCENARIO_REGISTRY[sid]
        out.append({
            "id": int(entry["id"]),
            "scenario_id": int(entry["id"]),
            "slug": str(entry["slug"]),
            "label": str(entry["label"]),
            "models": [
                {
                    "id": mode_id,
                    "label": MODEL_METADATA[mode_id]["label"],
                    "unlocked": is_model_unlocked(sid, mode_id),
                }
                for mode_id in MODEL_MODES
            ],
        })
    return out


DEFAULT_TURN_DELAY: dict[str, Any] = {
    "min": 1.6,
    "max": 3.7,
    "restore_min": 1.6,
    "restore_max": 3.7,
    "disabled": False,
}

DEFAULT_CM_CONFIG: dict[str, Any] = {
    "cm_mode": False,
    "cm_preset": "sagittarius",
    "cm_course": "sagittarius",
    "track": "Nakayama",
    "distance": 2500,
    "ground": 1,
    "ground_condition": 1,
    "weather": 1,
    "season": 4,
    "course_id": 10506,
    "inout": 1,
    "cm_role": 0,
    "cm_target": "carry",
    "cm_style": 0,
    "mate_ids": [None, None],
    "mate_roles": ["auto", "auto"],
    "mate_snapshots": [None, None],
}

PARENT_FILTER_ROW_WIDTHS: tuple[int, ...] = (14, 4, 2, 4, 2, 4, 4, 4, 2)
PARENT_FILTER_FULL_MASKS: tuple[int, ...] = tuple((1 << w) - 1 for w in PARENT_FILTER_ROW_WIDTHS)
PARENT_SCHEDULE_TURN_MIN = 13
PARENT_SCHEDULE_TURN_MAX = 72

PARENT_MAX_TARGET_SKILLS = 64
PARENT_MAX_EVENT_LOCKS = 256

DEFAULT_SKILL_PRIORITY = 2
SKILL_PRIORITY_LEVELS: tuple[int, ...] = (1, 2, 3)

DEFAULT_PARENT_CONFIG: dict[str, Any] = {
    "filter_masks": list(PARENT_FILTER_FULL_MASKS),
    "race_schedule": {},
    "schedule_preset": "none",
    "filter_preset": "all",
    "purchase_mode": "auto",
    "skill_whitelist": [],
    "skill_priorities": {},
    "skill_blacklist": [],
    "extra_skills": 0,
    "running_style": 0,
    "target_skills": [],
    "event_locks": {},
    "fallback_scoremax": True,
}

DEFAULT_SCORE_CONFIG: dict[str, Any] = {
    "filter_masks": list(PARENT_FILTER_FULL_MASKS),
    "filter_preset": "all",
    "purchase_mode": "auto",
    "skill_whitelist": [],
    "skill_priorities": {},
    "skill_blacklist": [],
    "fallback_scoremax": True,
}

LOOP_TP_POLICIES: tuple[str, ...] = ("stop", "wait", "bottles", "bottles_carats", "carats")

DEFAULT_LOOP_CONFIG: dict[str, Any] = {
    "enabled": False,
    "rest_min_minutes": 1.0,
    "rest_max_minutes": 3.0,
    "tp_refill": "stop",
}


CM_ROLE_ALIASES: dict[str, int] = {
    "solo": 0,
    "ace1": 0,
    "raw": 0,
    "ace1_raw": 0,
    "ace": 1,
    "ace2": 1,
    "support": 2,
    "debuffer": 2,
    "deb": 2,
    "blocker": 3,
    "blk": 3,
}

CM_STYLE_ALIASES: dict[str, int] = {
    "auto": 0,
    "front": 1,
    "nige": 1,
    "pace": 2,
    "senko": 2,
    "late": 3,
    "sashi": 3,
    "end": 4,
    "oikomi": 4,
    "runaway": 5,
    "oonige": 5,
}


def parse_cm_int_or_alias(val: Any, aliases: dict[str, int], lo: int, hi: int, default: int) -> int:
    if val is None or isinstance(val, bool):
        return default
    if isinstance(val, str):
        key = val.strip().lower()
        if not key:
            return default
        if key in aliases:
            return aliases[key]
        try:
            iv = int(key, 10)
        except ValueError:
            return default
    else:
        try:
            iv = int(val)
        except (TypeError, ValueError):
            return default
    return max(lo, min(hi, iv))


def normalize_cm_role(raw_role: Any, target: Any = None) -> int:
    role = parse_cm_int_or_alias(raw_role, CM_ROLE_ALIASES, 0, 3, 0)
    if role == 1 and str(target or "carry").strip().lower() == "debuffer":
        return 2
    return role


def normalize_cm_style(raw_style: Any) -> int:
    return parse_cm_int_or_alias(raw_style, CM_STYLE_ALIASES, 0, 5, 0)


def apply_turn_delay(client: Any, delay_cfg: dict[str, Any]) -> None:
    timing = getattr(client, "timing", None)
    if timing is None:
        return
    timing.disabled = bool(delay_cfg.get("disabled", False))
    if not timing.disabled:
        timing.turn_min = float(delay_cfg.get("min", 1.6))
        timing.turn_max = float(delay_cfg.get("max", 3.7))


def _normalize_cm_config(raw: Any) -> dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    cm_mode = bool(src.get("cm_mode", False))
    raw_course = src.get("cm_course", "sagittarius")
    course_dict = raw_course if isinstance(raw_course, dict) else {}
    if isinstance(raw_course, str):
        cm_course: Any = raw_course.strip() or "sagittarius"
    elif isinstance(raw_course, dict):
        cm_course = dict(raw_course)
    else:
        cm_course = "sagittarius"

    raw_preset = src.get("cm_preset", cm_course if isinstance(cm_course, str) else course_dict.get("slug", "custom"))
    cm_preset = str(raw_preset or "custom").strip() or "custom"

    raw_track = src.get("track", course_dict.get("track", DEFAULT_CM_CONFIG["track"]))
    track = str(raw_track or DEFAULT_CM_CONFIG["track"]).strip() or DEFAULT_CM_CONFIG["track"]
    distance = parse_cm_int_or_alias(
        src.get("distance", course_dict.get("distance")),
        {},
        1000,
        3600,
        int(DEFAULT_CM_CONFIG["distance"]),
    )
    ground = parse_cm_int_or_alias(
        src.get("ground", src.get("surface", course_dict.get("ground", course_dict.get("surface")))),
        {"turf": 1, "grass": 1, "shiba": 1, "dirt": 2, "sand": 2},
        1,
        2,
        int(DEFAULT_CM_CONFIG["ground"]),
    )
    ground_condition = parse_cm_int_or_alias(
        src.get("ground_condition", course_dict.get("ground_condition")),
        {"firm": 1, "good": 2, "soft": 3, "yielding": 3, "heavy": 4, "bad": 4},
        1,
        4,
        int(DEFAULT_CM_CONFIG["ground_condition"]),
    )
    weather = parse_cm_int_or_alias(
        src.get("weather", course_dict.get("weather")),
        {"sunny": 1, "clear": 1, "cloudy": 2, "rainy": 3, "rain": 3, "snowy": 4, "snow": 4},
        1,
        4,
        int(DEFAULT_CM_CONFIG["weather"]),
    )
    season = parse_cm_int_or_alias(
        src.get("season", course_dict.get("season")),
        {"spring": 1, "summer": 2, "autumn": 3, "fall": 3, "winter": 4},
        1,
        4,
        int(DEFAULT_CM_CONFIG["season"]),
    )
    raw_cid = src.get("course_id", course_dict.get("course_id"))
    course_id: int | None = None
    if raw_cid is not None and not isinstance(raw_cid, bool) and str(raw_cid).strip() != "":
        try:
            cid_v = int(raw_cid)
            if cid_v > 0:
                course_id = cid_v
        except (TypeError, ValueError):
            course_id = None
    inout = parse_cm_int_or_alias(
        src.get("inout", course_dict.get("inout")),
        {"inner": 1, "in": 1, "outer": 2, "out": 2},
        1,
        2,
        int(DEFAULT_CM_CONFIG["inout"]),
    )

    cm_role = parse_cm_int_or_alias(src.get("cm_role", 0), CM_ROLE_ALIASES, 0, 3, 0)

    raw_target = str(src.get("cm_target") or "carry").strip().lower()
    cm_target = raw_target if raw_target in ("carry", "debuffer") else "carry"

    cm_style = normalize_cm_style(src.get("cm_style", 0))

    raw_ids = src.get("mate_ids")
    mate_ids: list[int | None] = [None, None]
    if isinstance(raw_ids, (list, tuple)):
        for i in range(min(2, len(raw_ids))):
            v = raw_ids[i]
            if v is not None and str(v).strip() != "" and not isinstance(v, bool):
                try:
                    mate_ids[i] = int(v)
                except (TypeError, ValueError):
                    mate_ids[i] = None

    raw_roles = src.get("mate_roles")
    mate_roles: list[str] = ["auto", "auto"]
    if isinstance(raw_roles, (list, tuple)):
        for i in range(min(2, len(raw_roles))):
            rv = str(raw_roles[i] or "auto").strip().lower()
            mate_roles[i] = rv if rv in ("auto", "ace", "debuffer", "blocker") else "auto"

    raw_snaps = src.get("mate_snapshots")
    mate_snapshots: list[dict[str, Any] | None] = [None, None]
    if isinstance(raw_snaps, (list, tuple)):
        for i in range(min(2, len(raw_snaps))):
            if isinstance(raw_snaps[i], dict):
                mate_snapshots[i] = dict(raw_snaps[i])

    return {
        "cm_mode": cm_mode,
        "cm_preset": cm_preset,
        "cm_course": cm_course,
        "track": track,
        "distance": distance,
        "ground": ground,
        "ground_condition": ground_condition,
        "weather": weather,
        "season": season,
        "course_id": course_id,
        "inout": inout,
        "cm_role": cm_role,
        "cm_target": cm_target,
        "cm_style": cm_style,
        "mate_ids": mate_ids,
        "mate_roles": mate_roles,
        "mate_snapshots": mate_snapshots,
    }


def _normalize_skill_priorities(raw: Any, whitelist: list[int]) -> dict[str, int]:
    if not isinstance(raw, dict) or not whitelist:
        return {}
    allowed_set = set(whitelist)
    parsed: dict[int, int] = {}
    for raw_k, raw_v in raw.items():
        if isinstance(raw_k, bool) or isinstance(raw_v, bool) or raw_v is None:
            continue
        try:
            sid = int(raw_k)
            tier = int(raw_v)
        except (TypeError, ValueError):
            continue
        if sid in allowed_set and tier in SKILL_PRIORITY_LEVELS:
            parsed[sid] = tier
    return {str(sid): parsed[sid] for sid in whitelist if sid in parsed}


def _normalize_skill_blacklist(raw: Any, whitelist: list[int]) -> list[int]:
    if not isinstance(raw, (list, tuple)):
        return []
    wl_set = set(whitelist)
    out: list[int] = []
    seen: set[int] = set()
    for item in raw:
        if type(item) is not int or not (0 < item < 2**31):
            continue
        if item in wl_set or item in seen:
            continue
        seen.add(item)
        out.append(item)
        if len(out) >= 1024:
            break
    return out


def order_skills_by_priority(whitelist: list[int], priorities: dict[str, int] | None = None) -> list[int]:
    if not whitelist or not priorities:
        return list(whitelist)
    indexed = [
        (int(priorities.get(str(sid), DEFAULT_SKILL_PRIORITY)), idx, sid)
        for idx, sid in enumerate(whitelist)
    ]
    indexed.sort(key=lambda item: (item[0], item[1]))
    return [item[2] for item in indexed]


def _normalize_event_lock_key(raw_key: Any) -> str:
    text = str(raw_key or "").strip()
    if not text:
        return ""
    if ":" in text:
        parts = text.split(":", 1)
        if parts[0].isdigit() and parts[1].isdigit():
            sid = int(parts[0])
            oid = int(parts[1])
            if sid > 0 and oid > 0:
                return f"{sid}:{oid}"
        return ""
    if text.isdigit():
        sid = int(text)
        if sid > 0:
            return str(sid)
    return ""


def normalize_parent_config(
    raw: Any,
    *,
    valid_turn_programs: dict[int, set[int]] | None = None,
) -> dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    raw_masks = src.get("filter_masks")
    filter_masks: list[int] = list(PARENT_FILTER_FULL_MASKS)
    if isinstance(raw_masks, (list, tuple)):
        for r_idx, width in enumerate(PARENT_FILTER_ROW_WIDTHS):
            if r_idx >= len(raw_masks):
                break
            full = (1 << width) - 1
            val = raw_masks[r_idx]
            if isinstance(val, bool) or val is None:
                continue
            try:
                iv = int(val)
            except (TypeError, ValueError):
                continue
            masked = iv & full
            filter_masks[r_idx] = masked if masked > 0 else full

    raw_sched = src.get("race_schedule")
    race_schedule: dict[str, int] = {}
    if isinstance(raw_sched, dict):
        for raw_turn, raw_pid in raw_sched.items():
            if isinstance(raw_turn, bool) or isinstance(raw_pid, bool):
                continue
            try:
                turn = int(raw_turn)
                pid = int(raw_pid)
            except (TypeError, ValueError):
                continue
            if not (PARENT_SCHEDULE_TURN_MIN <= turn <= PARENT_SCHEDULE_TURN_MAX) or pid <= 0:
                continue
            if valid_turn_programs is not None:
                allowed = valid_turn_programs.get(turn)
                if not allowed or pid not in allowed:
                    continue
            race_schedule[str(turn)] = pid
    elif isinstance(raw_sched, (list, tuple)) and len(raw_sched) >= PARENT_SCHEDULE_TURN_MAX + 1:
        for turn in range(PARENT_SCHEDULE_TURN_MIN, PARENT_SCHEDULE_TURN_MAX + 1):
            raw_pid = raw_sched[turn]
            if isinstance(raw_pid, bool) or raw_pid is None:
                continue
            try:
                pid = int(raw_pid)
            except (TypeError, ValueError):
                continue
            if pid <= 0:
                continue
            if valid_turn_programs is not None:
                allowed = valid_turn_programs.get(turn)
                if not allowed or pid not in allowed:
                    continue
            race_schedule[str(turn)] = pid

    ordered_schedule = {str(t): race_schedule[str(t)] for t in sorted(int(k) for k in race_schedule)}
    raw_sp = str(src.get("schedule_preset") or ("none" if not ordered_schedule else "custom")).strip() or "custom"
    if not ordered_schedule and raw_sp == "custom":
        raw_sp = "none"
    all_full = all(filter_masks[i] == PARENT_FILTER_FULL_MASKS[i] for i in range(len(PARENT_FILTER_ROW_WIDTHS)))
    raw_fp = str(src.get("filter_preset") or ("all" if all_full else "custom")).strip() or "custom"
    if all_full and raw_fp == "custom":
        raw_fp = "all"

    raw_ts = src.get("target_skills")
    target_skills: list[int] = []
    seen_ts: set[int] = set()
    if isinstance(raw_ts, (list, tuple)):
        for item in raw_ts:
            if isinstance(item, bool) or item is None:
                continue
            try:
                sid = int(item)
            except (TypeError, ValueError):
                continue
            if sid <= 0 or sid in seen_ts:
                continue
            seen_ts.add(sid)
            target_skills.append(sid)
            if len(target_skills) >= PARENT_MAX_TARGET_SKILLS:
                break

    purchase_mode = src.get("purchase_mode", "auto")
    if purchase_mode not in ("auto", "whitelist", "manual"):
        purchase_mode = "manual"
    allowed = src.get("skill_whitelist")
    skill_whitelist = list(dict.fromkeys(
        sid for sid in allowed if type(sid) is int and 0 < sid < 2**31
    ))[:1024] if isinstance(allowed, list) else []
    skill_priorities = _normalize_skill_priorities(src.get("skill_priorities"), skill_whitelist)
    skill_blacklist = _normalize_skill_blacklist(src.get("skill_blacklist"), skill_whitelist)
    extra_skills = src.get("extra_skills")
    running_style = src.get("running_style")

    raw_el = src.get("event_locks")
    event_locks: dict[str, int] = {}
    if isinstance(raw_el, dict):
        for raw_k, raw_ci in raw_el.items():
            key = _normalize_event_lock_key(raw_k)
            if not key or isinstance(raw_ci, bool) or raw_ci is None:
                continue
            try:
                ci = int(raw_ci)
            except (TypeError, ValueError):
                continue
            if not (0 <= ci <= 4):
                continue
            event_locks[key] = ci

    ordered_locks = {k: event_locks[k] for k in sorted(event_locks)[:PARENT_MAX_EVENT_LOCKS]}

    return {
        "filter_masks": filter_masks,
        "race_schedule": ordered_schedule,
        "schedule_preset": raw_sp,
        "filter_preset": raw_fp,
        "purchase_mode": purchase_mode,
        "skill_whitelist": skill_whitelist,
        "skill_priorities": skill_priorities,
        "skill_blacklist": skill_blacklist,
        "extra_skills": extra_skills if type(extra_skills) is int and 0 <= extra_skills <= 99 else 0,
        "running_style": running_style if type(running_style) is int and 0 <= running_style <= 4 else 0,
        "target_skills": target_skills,
        "event_locks": ordered_locks,
        "fallback_scoremax": bool(src.get("fallback_scoremax", True)),
    }


def normalize_score_config(raw: Any) -> dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    raw_masks = src.get("filter_masks")
    filter_masks: list[int] = list(PARENT_FILTER_FULL_MASKS)
    if isinstance(raw_masks, (list, tuple)):
        for r_idx, width in enumerate(PARENT_FILTER_ROW_WIDTHS):
            if r_idx >= len(raw_masks):
                break
            full = (1 << width) - 1
            val = raw_masks[r_idx]
            if isinstance(val, bool) or val is None:
                continue
            try:
                iv = int(val)
            except (TypeError, ValueError):
                continue
            masked = iv & full
            filter_masks[r_idx] = masked if masked > 0 else full
    all_full = all(filter_masks[i] == PARENT_FILTER_FULL_MASKS[i] for i in range(len(PARENT_FILTER_ROW_WIDTHS)))
    raw_fp = str(src.get("filter_preset") or ("all" if all_full else "custom")).strip() or "custom"
    if all_full and raw_fp == "custom":
        raw_fp = "all"
    purchase_mode = src.get("purchase_mode", "auto")
    if purchase_mode not in ("auto", "whitelist", "manual"):
        purchase_mode = "auto"
    allowed = src.get("skill_whitelist")
    skill_whitelist = list(dict.fromkeys(
        sid for sid in allowed if type(sid) is int and 0 < sid < 2**31
    ))[:1024] if isinstance(allowed, list) else []
    skill_priorities = _normalize_skill_priorities(src.get("skill_priorities"), skill_whitelist)
    skill_blacklist = _normalize_skill_blacklist(src.get("skill_blacklist"), skill_whitelist)
    return {
        "filter_masks": filter_masks,
        "filter_preset": raw_fp,
        "purchase_mode": purchase_mode,
        "skill_whitelist": skill_whitelist,
        "skill_priorities": skill_priorities,
        "skill_blacklist": skill_blacklist,
        "fallback_scoremax": bool(src.get("fallback_scoremax", True)),
    }


def normalize_loop_config(raw: Any) -> dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    enabled = bool(src.get("enabled", False))
    lo = max(0.0, min(120.0, _as_float(src.get("rest_min_minutes", 1.0), 1.0)))
    hi = max(lo, min(120.0, _as_float(src.get("rest_max_minutes", 3.0), 3.0)))
    raw_tp = str(src.get("tp_refill") or "stop").strip().lower()
    tp_refill = raw_tp if raw_tp in LOOP_TP_POLICIES else "stop"
    return {
        "enabled": enabled,
        "rest_min_minutes": round(lo, 2),
        "rest_max_minutes": round(hi, 2),
        "tp_refill": tp_refill,
    }


def build_terminal_skill_options(raw: Any) -> dict[str, Any]:
    cfg = normalize_score_config(raw)
    return {
        "purchase_mode": cfg["purchase_mode"],
        "filter_masks": list(cfg["filter_masks"]),
        "skill_whitelist": list(cfg["skill_whitelist"]),
        "skill_priorities": dict(cfg["skill_priorities"]),
        "skill_blacklist": list(cfg["skill_blacklist"]),
        "fallback_scoremax": bool(cfg["fallback_scoremax"]),
    }


def build_parent_brain_options(
    raw: Any,
    *,
    valid_turn_programs: dict[int, set[int]] | None = None,
) -> dict[str, Any]:
    cfg = normalize_parent_config(
        raw,
        valid_turn_programs=valid_turn_programs,
    )
    sched_pids79 = [0] * 79
    for turn_str, pid in cfg["race_schedule"].items():
        turn = int(turn_str)
        if PARENT_SCHEDULE_TURN_MIN <= turn <= PARENT_SCHEDULE_TURN_MAX:
            sched_pids79[turn] = int(pid)
    ordered_wl = order_skills_by_priority(cfg["skill_whitelist"], cfg["skill_priorities"])
    return {
        "parent_mode": True,
        "parent_filter_masks": list(cfg["filter_masks"]),
        "parent_race_schedule": dict(cfg["race_schedule"]),
        "parent_sched_pids79": sched_pids79,
        "parent_purchase_mode": cfg["purchase_mode"],
        "parent_skill_whitelist": ordered_wl if cfg["purchase_mode"] == "whitelist" else [],
        "parent_extra_skills": cfg["extra_skills"] if cfg["purchase_mode"] == "whitelist" else 0,
        "parent_running_style": cfg["running_style"],
        "parent_target_skills": list(cfg["target_skills"]),
        "parent_event_locks": dict(cfg["event_locks"]),
    }


DEFAULT_DAILIES_CONFIG: dict[str, Any] = {
    "humanize_timings": True,
    "daily_race_id": 4,
    "daily_legend_race_id": 10026,
    "club_shoe_id": 1,
    "tt_opponent_strength": 2,
    "running_style": 0,
}

VALID_CLUB_SHOE_IDS = (1, 4, 7, 10, 13)


def normalize_dailies_config(raw: Any) -> dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}

    def _int_clamped(key: str, default: int, lo: int, hi: int) -> int:
        val = src.get(key)
        if isinstance(val, bool) or val is None:
            return default
        try:
            iv = int(val)
        except (TypeError, ValueError):
            return default
        return max(lo, min(hi, iv))

    shoe_id = _int_clamped("club_shoe_id", DEFAULT_DAILIES_CONFIG["club_shoe_id"], 1, 13)
    if shoe_id not in VALID_CLUB_SHOE_IDS:
        shoe_id = DEFAULT_DAILIES_CONFIG["club_shoe_id"]
    return {
        "humanize_timings": bool(src.get("humanize_timings", True)),
        "daily_race_id": _int_clamped("daily_race_id", DEFAULT_DAILIES_CONFIG["daily_race_id"], 1, 8),
        "daily_legend_race_id": _int_clamped("daily_legend_race_id", 0, 0, 99999) or DEFAULT_DAILIES_CONFIG["daily_legend_race_id"],
        "club_shoe_id": shoe_id,
        "tt_opponent_strength": _int_clamped("tt_opponent_strength", DEFAULT_DAILIES_CONFIG["tt_opponent_strength"], 1, 3),
        "running_style": _int_clamped("running_style", 0, 0, 4),
    }


def _disk_payload(settings: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "api_url": settings.get("api_url", ""),
        "turn_delay": settings.get("turn_delay"),
        "burn_clocks": bool(settings.get("burn_clocks", False)),
        "selected_scenario": normalize_scenario_id(settings.get("selected_scenario")),
        "selected_mode": normalize_model_mode(settings.get("selected_mode")),
    }
    if "cm_config" in settings:
        out["cm_config"] = _normalize_cm_config(settings.get("cm_config"))
    if "parent_config" in settings:
        out["parent_config"] = normalize_parent_config(settings.get("parent_config"))
    if "score_config" in settings:
        out["score_config"] = normalize_score_config(settings.get("score_config"))
    if "loop_config" in settings:
        out["loop_config"] = normalize_loop_config(settings.get("loop_config"))
    if "dailies_config" in settings:
        out["dailies_config"] = normalize_dailies_config(settings.get("dailies_config"))
    return out


def validate_brain_url(api_url: str) -> str:
    cleaned = str(api_url or "").strip().rstrip("/")
    if not cleaned:
        raise ValueError("api_url is empty")
    if any(char.isspace() or ord(char) < 0x20 or ord(char) == 0x7F for char in cleaned):
        raise ValueError("api_url has whitespace or control characters")
    parsed = urlsplit(cleaned)
    if parsed.scheme not in ("https", "http"):
        raise ValueError("api_url must start with https:// or http://")
    if not parsed.hostname:
        raise ValueError("api_url must include a host")
    try:
        port = parsed.port
    except ValueError:
        raise ValueError("api_url port is not 1-65535") from None
    if port is not None and not 1 <= port <= 65535:
        raise ValueError("api_url port is not 1-65535")
    if parsed.username or parsed.password:
        raise ValueError("api_url has embedded credentials")
    if parsed.query or parsed.fragment:
        raise ValueError("api_url has a query or fragment")
    if parsed.scheme == "http" and parsed.hostname.casefold() not in _LOOPBACK_HOSTS:
        raise ValueError("Use https for non-local api_url")
    return cleaned


def resolve_uql_url(raw_url: str | None = None) -> str:
    candidate = (raw_url if raw_url is not None else (os.environ.get("SWEEPY_UQL_URL") or DEFAULT_UQL_URL)).strip().rstrip("/")
    return validate_brain_url(candidate or DEFAULT_UQL_URL)


def ensure_private_dir(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    if os.name == "posix":
        os.chmod(path, 0o700)
    return path


def atomic_write_json(path: Path, payload: Any) -> None:
    ensure_private_dir(path.parent)
    encoded = (json.dumps(payload, indent=2, ensure_ascii=False, sort_keys=True) + "\n").encode("utf-8")
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".json", dir=str(path.parent))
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


def _as_float(value: Any, default: float) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default


def _normalize_turn_delay(raw: Any) -> dict[str, Any]:
    src = raw if isinstance(raw, dict) else {}
    disabled = bool(src.get("disabled", False))
    restore_min = max(0.0, _as_float(src.get("restore_min", src.get("min", 1.6)), 1.6))
    restore_max = max(restore_min, _as_float(src.get("restore_max", src.get("max", 3.7)), 3.7))
    if disabled:
        cur_min = 0.0
        cur_max = 0.0
    else:
        cur_min = max(0.0, _as_float(src.get("min", restore_min), restore_min))
        cur_max = max(cur_min, _as_float(src.get("max", restore_max), restore_max))
        restore_min = cur_min
        restore_max = cur_max
    return {
        "min": round(cur_min, 3),
        "max": round(cur_max, 3),
        "restore_min": round(restore_min, 3),
        "restore_max": round(restore_max, 3),
        "disabled": disabled,
    }


def default_runtime_dir() -> Path:
    base = os.environ.get("XDG_DATA_HOME")
    root = Path(base).expanduser() if base else Path.home() / ".local" / "share"
    return (root / "sweepy" / "uma_runtime").resolve()


def _migrate_legacy_runtime(target: Path, legacy: Path) -> None:
    if legacy == target or not legacy.is_dir():
        return
    try:
        target.mkdir(parents=True, exist_ok=True)
        for item in legacy.iterdir():
            dest = target / item.name
            if dest.exists():
                continue
            if item.is_dir():
                shutil.copytree(item, dest)
            else:
                shutil.copy2(item, dest)
    except OSError:
        return


class RuntimeConfig:
    def __init__(self, runtime_dir: Path | str | None = None) -> None:
        if runtime_dir is None:
            env_dir = os.environ.get("UMA_RUNTIME_DIR")
            if env_dir:
                resolved = Path(env_dir).expanduser().resolve()
            else:
                resolved = default_runtime_dir()
                _migrate_legacy_runtime(
                    resolved, (Path(__file__).resolve().parent.parent / "uma_runtime").resolve()
                )
        else:
            resolved = Path(runtime_dir).expanduser().resolve()
        self.runtime_dir = ensure_private_dir(resolved)
        self.settings_path = self.runtime_dir / "settings.json"
        self.refresh_file = self.runtime_dir / "steam_refresh.token"
        self.device_file = self.runtime_dir / "headless_device.json"
        self.salt_file = self.runtime_dir / "account_salt"
        self._lock = threading.RLock()
        self._memory_api_key = (os.environ.get("SWEEPY_API_KEY") or "").strip()
        self._api_key_seed_pending = False
        self._api_key_rotated = False
        self._ensure_defaults()
        self._adopt_disk_api_key()

    def _default_settings(self) -> dict[str, Any]:
        api_url = default_api_url()
        api_key = (os.environ.get("SWEEPY_API_KEY") or "").strip()
        return {
            "api_url": api_url,
            "api_key": api_key,
            "turn_delay": dict(DEFAULT_TURN_DELAY),
            "burn_clocks": False,
            "selected_scenario": DEFAULT_SCENARIO_ID,
            "selected_mode": DEFAULT_MODEL_MODE,
            "cm_config": _normalize_cm_config(DEFAULT_CM_CONFIG),
            "parent_config": normalize_parent_config(DEFAULT_PARENT_CONFIG),
            "score_config": normalize_score_config(DEFAULT_SCORE_CONFIG),
            "loop_config": normalize_loop_config(DEFAULT_LOOP_CONFIG),
            "dailies_config": normalize_dailies_config(None),
        }

    def _ensure_defaults(self) -> None:
        with self._lock:
            if not self.settings_path.is_file():
                atomic_write_json(self.settings_path, _disk_payload(self._default_settings()))
            elif os.name == "posix":
                os.chmod(self.settings_path, 0o600)

    def _backup_corrupt_settings(self, reason: str, defaults: dict[str, Any]) -> dict[str, Any]:
        corrupt = self.settings_path.with_name(self.settings_path.name + ".corrupt")
        try:
            os.replace(self.settings_path, corrupt)
        except OSError:
            corrupt = None
        location = f" (saved as {corrupt})" if corrupt is not None else ""
        print(f"sweepy: settings.json {reason}, using defaults{location}", file=sys.stderr)
        return defaults

    def load_settings(self) -> dict[str, Any]:
        with self._lock:
            defaults = self._default_settings()
            if not self.settings_path.is_file():
                atomic_write_json(self.settings_path, _disk_payload(defaults))
                return defaults
            try:
                raw = json.loads(self.settings_path.read_text(encoding="utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                return self._backup_corrupt_settings("unreadable", defaults)
            if not isinstance(raw, dict):
                return self._backup_corrupt_settings("is not an object", defaults)
            api_url = str(raw.get("api_url") or defaults["api_url"]).strip().rstrip("/")
            if not api_url:
                api_url = defaults["api_url"]
            sel_scen = normalize_scenario_id(raw.get("selected_scenario"), DEFAULT_SCENARIO_ID)
            sel_mode = normalize_model_mode(raw.get("selected_mode"), DEFAULT_MODEL_MODE)
            if not is_model_unlocked(sel_scen, sel_mode):
                sel_mode = DEFAULT_MODEL_MODE
            return {
                "api_url": api_url,
                "api_key": self._memory_api_key,
                "turn_delay": _normalize_turn_delay(raw.get("turn_delay")),
                "burn_clocks": bool(raw.get("burn_clocks", False)),
                "selected_scenario": sel_scen,
                "selected_mode": sel_mode,
                "cm_config": _normalize_cm_config(raw.get("cm_config")),
                "parent_config": normalize_parent_config(raw.get("parent_config")),
                "score_config": normalize_score_config(raw.get("score_config")),
                "loop_config": normalize_loop_config(raw.get("loop_config")),
                "dailies_config": normalize_dailies_config(raw.get("dailies_config")),
            }

    def save_settings(self, settings: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            defaults = self._default_settings()
            api_url = validate_brain_url(settings.get("api_url") or defaults["api_url"])
            sel_scen = normalize_scenario_id(settings.get("selected_scenario"), DEFAULT_SCENARIO_ID)
            sel_mode = normalize_model_mode(settings.get("selected_mode"), DEFAULT_MODEL_MODE)
            if not is_model_unlocked(sel_scen, sel_mode):
                sel_mode = DEFAULT_MODEL_MODE
            normalized = {
                "api_url": api_url,
                "api_key": str(settings.get("api_key") or "").strip(),
                "turn_delay": _normalize_turn_delay(settings.get("turn_delay")),
                "burn_clocks": bool(settings.get("burn_clocks", False)),
                "selected_scenario": sel_scen,
                "selected_mode": sel_mode,
                "cm_config": _normalize_cm_config(settings.get("cm_config")),
                "parent_config": normalize_parent_config(settings.get("parent_config")),
                "score_config": normalize_score_config(settings.get("score_config")),
                "loop_config": normalize_loop_config(settings.get("loop_config")),
                "dailies_config": normalize_dailies_config(settings.get("dailies_config")),
            }
            self._memory_api_key = normalized["api_key"]
            self._api_key_seed_pending = False
            self._api_key_rotated = False
            atomic_write_json(self.settings_path, _disk_payload(normalized))
            return normalized

    def update_settings(self, **patch: Any) -> dict[str, Any]:
        with self._lock:
            current = self.load_settings()
            current.update(patch)
            return self.save_settings(current)

    def set_brain_config(self, api_url: str, api_key: str | None = None) -> dict[str, Any]:
        with self._lock:
            current = self.load_settings()
            validated = validate_brain_url(api_url)
            current["api_url"] = validated
            if api_key is not None:
                current["api_key"] = str(api_key).strip()
            return self.save_settings(current)

    def _adopt_disk_api_key(self) -> None:
        with self._lock:
            try:
                raw = json.loads(self.settings_path.read_text(encoding="utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                return
            if not isinstance(raw, dict) or "api_key" not in raw:
                return
            legacy = str(raw.pop("api_key") or "").strip()
            try:
                atomic_write_json(self.settings_path, raw)
            except OSError:
                return
            if legacy and not self._memory_api_key:
                self._memory_api_key = legacy
                self._api_key_seed_pending = True

    def account_salt(self) -> str:
        with self._lock:
            env_salt = (os.environ.get("SWEEPY_ACCOUNT_SALT") or "").strip()
            if len(env_salt) >= 32:
                return env_salt
            for _ in range(2):
                try:
                    stored = self.salt_file.read_text(encoding="utf-8").strip()
                except (OSError, UnicodeDecodeError):
                    stored = ""
                if len(stored) >= 32:
                    return stored
                salt = secrets.token_hex(32)
                flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
                try:
                    fd = os.open(self.salt_file, flags, 0o600)
                except FileExistsError:
                    continue
                try:
                    os.write(fd, (salt + "\n").encode("ascii"))
                    os.fsync(fd)
                finally:
                    os.close(fd)
                return salt
            raise RuntimeError("account_salt could not be persisted")

    def has_pending_api_key_seed(self) -> bool:
        with self._lock:
            return bool(self._api_key_seed_pending)

    def consume_api_key_seed_info(self) -> tuple[str, bool]:
        with self._lock:
            if not self._api_key_seed_pending:
                return "", False
            self._api_key_seed_pending = False
            rotated = self._api_key_rotated
            self._api_key_rotated = False
            return self._memory_api_key, rotated

    def consume_api_key_seed(self) -> str:
        seed, _ = self.consume_api_key_seed_info()
        return seed

    def set_api_key(self, api_key: str) -> None:
        with self._lock:
            self._memory_api_key = str(api_key or "").strip()
            self._api_key_seed_pending = False
            self._api_key_rotated = False

    def set_dailies_config(self, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            current = self.load_settings()
            merged = {**(current.get("dailies_config") or {}), **(patch or {})}
            normalized = normalize_dailies_config(merged)
            current["dailies_config"] = normalized
            self.save_settings(current)
            return normalized

    def set_rotated_api_key(self, api_key: str) -> None:
        with self._lock:
            cleaned = str(api_key or "").strip()
            if not cleaned:
                return
            self._memory_api_key = cleaned
            self._api_key_seed_pending = True
            self._api_key_rotated = True

    def set_turn_delay(self, min_val: float, max_val: float, disabled: bool = False) -> dict[str, Any]:
        with self._lock:
            current = self.load_settings()
            prev = current["turn_delay"]
            if disabled:
                next_delay = _normalize_turn_delay({
                    "min": 0.0,
                    "max": 0.0,
                    "restore_min": prev.get("restore_min", 1.6),
                    "restore_max": prev.get("restore_max", 3.7),
                    "disabled": True,
                })
            else:
                low = max(0.0, _as_float(min_val, 1.6))
                high = max(low, _as_float(max_val, 3.7))
                next_delay = _normalize_turn_delay({
                    "min": low,
                    "max": high,
                    "restore_min": low,
                    "restore_max": high,
                    "disabled": False,
                })
            current["turn_delay"] = next_delay
            saved = self.save_settings(current)
            return saved["turn_delay"]

    def set_burn_clocks(self, burn_clocks: bool) -> dict[str, Any]:
        return self.update_settings(burn_clocks=bool(burn_clocks))

    def set_cm_config(self, cm_config: dict[str, Any]) -> dict[str, Any]:
        saved = self.update_settings(cm_config=_normalize_cm_config(cm_config))
        return saved["cm_config"]

    def set_parent_config(
        self,
        parent_config: dict[str, Any],
        *,
        valid_turn_programs: dict[int, set[int]] | None = None,
    ) -> dict[str, Any]:
        saved = self.update_settings(
            parent_config=normalize_parent_config(
                parent_config,
                valid_turn_programs=valid_turn_programs,
            )
        )
        return saved["parent_config"]

    def set_score_config(self, score_config: dict[str, Any]) -> dict[str, Any]:
        saved = self.update_settings(score_config=normalize_score_config(score_config))
        return saved["score_config"]

    def set_loop_config(self, loop_config: dict[str, Any]) -> dict[str, Any]:
        saved = self.update_settings(loop_config=normalize_loop_config(loop_config))
        return saved["loop_config"]

    def set_selection(self, scenario_id: Any, mode: Any = DEFAULT_MODEL_MODE) -> dict[str, Any]:
        with self._lock:
            if not is_scenario_supported(normalize_scenario_id(scenario_id, -1)):
                raise ValueError(f"Unsupported scenario: {scenario_id}")
            sid = normalize_scenario_id(scenario_id)
            raw_mode = DEFAULT_MODEL_MODE if mode is None else mode
            norm_mode = normalize_model_mode(raw_mode, default="")
            if norm_mode not in MODEL_MODES:
                raise ValueError(f"Unsupported model mode: {mode}")
            if not is_model_unlocked(sid, norm_mode):
                raise ModeSealedError(f"{model_label(norm_mode)} is not available for {scenario_label(sid)}")
            saved = self.update_settings(selected_scenario=sid, selected_mode=norm_mode)
            return {
                "scenario_id": int(saved["selected_scenario"]),
                "mode": str(saved["selected_mode"]),
            }


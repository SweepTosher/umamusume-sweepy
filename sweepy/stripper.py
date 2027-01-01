from __future__ import annotations

from typing import Any

from sweepy.config import normalize_cm_role, normalize_cm_style


_ALLOWED_TOP_KEYS = frozenset({
    "chara_info",
    "home_info",
    "live_data_set",
    "race_start_info",
    "race_condition_array",
    "race_history",
    "unchecked_event_array",
    "single_mode_finish_common",
    "race_reward_info",
    "command_result",
})

_GM_EXTRA_TOP_KEYS = frozenset({
    "venus_data_set",
    "succession_trained_chara_data",
    "single_mode_factor_select_common",
})


def allowed_top_keys_for_scenario(scenario_id: int = 5) -> frozenset[str]:
    if int(scenario_id) == 5:
        return (_ALLOWED_TOP_KEYS - {"live_data_set"}) | _GM_EXTRA_TOP_KEYS
    return _ALLOWED_TOP_KEYS

_PRIVATE_KEY_MARKERS = ("viewerid", "steamid", "authkey", "sessionticket", "deviceid", "udid")

_PRIVATE_EXACT_KEYS = frozenset({"friendcode", "trainername", "ownername", "ownertrainername"})


def _norm_key(value: Any) -> str:
    return "".join(ch for ch in str(value).lower() if ch.isalnum())

_LIFT_START_KEYS = (
    "chara_info",
    "home_info",
    "unchecked_event_array",
    "race_condition_array",
    "race_start_info",
    "race_history",
    "single_mode_finish_common",
    "single_mode_factor_select_common",
    "venus_data_set",
    "succession_trained_chara_data",
)


def _scrub_private(value: Any) -> Any:
    if isinstance(value, dict):
        cleaned: dict[Any, Any] = {}
        for key, item in value.items():
            norm = _norm_key(key)
            if norm in _PRIVATE_EXACT_KEYS:
                continue
            if any(marker in norm for marker in _PRIVATE_KEY_MARKERS):
                continue
            cleaned[key] = _scrub_private(item)
        return cleaned
    if isinstance(value, list):
        return [_scrub_private(item) for item in value]
    return value


def strip_career_state(raw_data: dict[str, Any], *, scenario_id: int | None = None) -> dict[str, Any]:
    if not isinstance(raw_data, dict):
        raise TypeError("raw_data is not a dict")

    source = (
        dict(raw_data.get("data"))
        if isinstance(raw_data.get("data"), dict)
        and "chara_info" not in raw_data
        and "single_mode_start_common" not in raw_data
        and "live_data_set" not in raw_data
        and "venus_data_set" not in raw_data
        else dict(raw_data)
    )

    start_common = source.get("single_mode_start_common")
    if isinstance(start_common, dict):
        for key in _LIFT_START_KEYS:
            if source.get(key) is None and key in start_common:
                source[key] = start_common[key]

    load_common = source.get("single_mode_load_common")
    if isinstance(load_common, dict):
        for key in _LIFT_START_KEYS:
            if source.get(key) is None and key in load_common:
                source[key] = load_common[key]

    if scenario_id is None:
        chara = source.get("chara_info")
        detected = int(chara.get("scenario_id") or 0) if isinstance(chara, dict) else 0
        eff_scenario = detected if detected > 0 else 5
    else:
        eff_scenario = int(scenario_id)
    allowed_keys = allowed_top_keys_for_scenario(eff_scenario)

    out: dict[str, Any] = {}
    for key, value in source.items():
        if key not in allowed_keys:
            continue
        if key == "live_data_set" and isinstance(value, dict):
            lds_copy = {
                lds_key: lds_val
                for lds_key, lds_val in value.items()
                if lds_key not in ("evaluation_info_array", "not_up_parameter_info", "not_down_parameter_info")
            }
            out["live_data_set"] = lds_copy
            continue
        if key == "race_start_info":
            if isinstance(value, dict):
                pid = value.get("program_id")
                out["race_start_info"] = {"program_id": pid} if pid is not None else {}
            else:
                out["race_start_info"] = None
            continue
        if key == "race_condition_array":
            if isinstance(value, list):
                compacted: list[dict[str, int]] = []
                for row in value:
                    if isinstance(row, dict) and row.get("program_id") is not None:
                        compacted.append({"program_id": int(row["program_id"])})
                out["race_condition_array"] = compacted
            else:
                out["race_condition_array"] = []
            continue
        out[key] = value

    return _scrub_private(out)


_CM_MATE_INT_FIELDS = (
    "card_id",
    "speed",
    "stamina",
    "power",
    "guts",
    "wiz",
    "running_style",
    "proper_distance_short",
    "proper_distance_mile",
    "proper_distance_middle",
    "proper_distance_long",
    "proper_ground_turf",
    "proper_ground_dirt",
    "proper_running_style_nige",
    "proper_running_style_senko",
    "proper_running_style_sashi",
    "proper_running_style_oikomi",
)


def strip_cm_mate(
    raw_mate: dict[str, Any],
    *,
    role_override: str | None = None,
    style_override: int | None = None,
) -> dict[str, Any]:
    if not isinstance(raw_mate, dict):
        raise TypeError("raw_mate must be a dict")
    cleaned: dict[str, Any] = {}
    for field in _CM_MATE_INT_FIELDS:
        val = raw_mate.get(field)
        if val is not None and not isinstance(val, bool):
            try:
                cleaned[field] = int(val)
            except (TypeError, ValueError):
                continue

    if "power" not in cleaned and raw_mate.get("pow") is not None:
        cleaned["power"] = int(raw_mate["pow"])
    if "wiz" not in cleaned and raw_mate.get("wisdom") is not None:
        cleaned["wiz"] = int(raw_mate["wisdom"])
    if isinstance(raw_mate.get("stats"), (list, tuple)) and len(raw_mate["stats"]) >= 5:
        cleaned["stats"] = [int(x) for x in raw_mate["stats"][:5]]

    if style_override is not None and 1 <= int(style_override) <= 5:
        cleaned["running_style"] = int(style_override)
    elif "running_style" not in cleaned:
        alt_style = raw_mate.get("racingStyle") or raw_mate.get("style")
        if alt_style is not None and not isinstance(alt_style, bool):
            st_i = int(alt_style)
            cleaned["running_style"] = st_i if 1 <= st_i <= 5 else 2

    if isinstance(raw_mate.get("aptitudes"), (list, tuple)):
        cleaned["aptitudes"] = [str(x) for x in raw_mate["aptitudes"][:3]]

    raw_skills = raw_mate.get("skills")
    if raw_skills is None:
        raw_skills = raw_mate.get("skill_array")
    skill_array: list[dict[str, int]] = []
    if isinstance(raw_skills, (list, tuple)):
        for item in raw_skills[:64]:
            if isinstance(item, dict) and item.get("skill_id") is not None:
                skill_array.append({"skill_id": int(item["skill_id"])})
            elif isinstance(item, (list, tuple)) and len(item) >= 1:
                skill_array.append({"skill_id": int(item[0])})
            elif isinstance(item, int) and not isinstance(item, bool):
                skill_array.append({"skill_id": int(item)})
    cleaned["skill_array"] = skill_array

    role_str = str(role_override if role_override is not None else (raw_mate.get("role") or "")).strip().lower()
    if role_str and role_str != "auto":
        cleaned["role"] = role_str
        if "deb" in role_str:
            cleaned["is_debuffer"] = True
        elif "block" in role_str:
            cleaned["is_blocker"] = True
    else:
        if bool(raw_mate.get("is_debuffer")) or (
            raw_mate.get("style") == 6 and "racingStyle" in raw_mate
        ):
            cleaned["is_debuffer"] = True
        if bool(raw_mate.get("is_blocker")):
            cleaned["is_blocker"] = True

    return _scrub_private(cleaned)


def unwrap_data(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return {}
    inner = raw.get("data")
    return inner if isinstance(inner, dict) else raw


def trained_chara_index(raw_account_data: dict[str, Any] | None) -> dict[int, dict[str, Any]]:
    data = unwrap_data(raw_account_data)
    by_tid: dict[int, dict[str, Any]] = {}
    for tc in data.get("trained_chara_array") or []:
        if isinstance(tc, dict) and tc.get("trained_chara_id") is not None:
            try:
                by_tid[int(tc["trained_chara_id"])] = tc
            except (TypeError, ValueError):
                continue
    return by_tid


def _safe_int(val: Any) -> int:
    if val is None or isinstance(val, bool):
        return 0
    try:
        return int(val)
    except (TypeError, ValueError):
        return 0


def _extract_lineage_factors(row: dict[str, Any]) -> list[dict[str, int]]:
    out: list[dict[str, int]] = []
    raw_info = row.get("factor_info_array")
    if isinstance(raw_info, list):
        for item in raw_info:
            fid = _safe_int(item.get("factor_id") if isinstance(item, dict) else item)
            if fid > 0:
                out.append({"factor_id": fid})
        if out:
            return out
    raw_ids = row.get("factor_id_array")
    if isinstance(raw_ids, list):
        for item in raw_ids:
            fid = _safe_int(item)
            if fid > 0:
                out.append({"factor_id": fid})
    return out


def _pack_lineage_ancestor(row: dict[str, Any] | None, position_id: int) -> dict[str, Any] | None:
    if not isinstance(row, dict):
        return None
    card_id = _safe_int(row.get("card_id"))
    chara_id = _safe_int(row.get("chara_id"))
    if chara_id <= 0 and card_id >= 100000:
        chara_id = card_id // 100
    factors = _extract_lineage_factors(row)
    raw_saddles = row.get("win_saddle_id_array")
    saddles: list[int] | None = None
    if isinstance(raw_saddles, list):
        saddles = sorted({v for v in (_safe_int(x) for x in raw_saddles) if v > 0})
    if card_id <= 0 and chara_id <= 0 and not factors:
        return None
    entry: dict[str, Any] = {"position_id": int(position_id)}
    if card_id > 0:
        entry["card_id"] = card_id
    if chara_id > 0:
        entry["chara_id"] = chara_id
    entry["factor_info_array"] = factors
    if saddles is not None:
        entry["win_saddle_id_array"] = saddles
    return entry


def _extract_lineage_grandparents(parent_row: dict[str, Any]) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    raw = parent_row.get("succession_chara_array")
    if not isinstance(raw, list) or not raw:
        raw = parent_row.get("parents")
    if not isinstance(raw, list):
        return None, None
    gp_l: dict[str, Any] | None = None
    gp_r: dict[str, Any] | None = None
    fallback: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        pos = _safe_int(item.get("position_id"))
        if pos in (10, 11, 21) and gp_l is None:
            gp_l = item
        elif pos in (20, 12, 22) and gp_r is None:
            gp_r = item
        else:
            fallback.append(item)
    for item in fallback:
        if gp_l is None:
            gp_l = item
        elif gp_r is None:
            gp_r = item
        else:
            break
    return gp_l, gp_r


def build_succession_lineage(
    state: dict[str, Any] | None,
    account_data: dict[str, Any] | None = None,
    pre_data: dict[str, Any] | None = None,
    *,
    rental_viewer_id: int = 0,
    rental_trained_chara_id: int = 0,
) -> list[dict[str, Any]] | None:
    if not isinstance(state, dict):
        return None
    chara = state.get("chara_info")
    if not isinstance(chara, dict):
        return None
    acct = unwrap_data(account_data) if isinstance(account_data, dict) else {}
    my_vid = _safe_int((acct.get("user_info") or {}).get("viewer_id") if isinstance(acct.get("user_info"), dict) else 0)
    light = acct.get("single_mode_chara_light")
    if not isinstance(light, dict):
        light = acct.get("single_mode_chara") if isinstance(acct.get("single_mode_chara"), dict) else {}

    p1_id = _safe_int(chara.get("succession_trained_chara_id_1"))
    p2_id = _safe_int(chara.get("succession_trained_chara_id_2"))
    if p1_id <= 0 and "succession_trained_chara_id_1" not in chara:
        p1_id = _safe_int(light.get("succession_trained_chara_id_1"))
    if p2_id <= 0 and "succession_trained_chara_id_2" not in chara:
        p2_id = _safe_int(light.get("succession_trained_chara_id_2"))

    rental = chara.get("rental_succession_trained_chara")
    if not isinstance(rental, dict):
        rental = state.get("rental_succession_trained_chara")
    if not isinstance(rental, dict):
        rental = light.get("rental_succession_trained_chara")
    if not isinstance(rental, dict):
        rental = {}
    r_vid = _safe_int(rental_viewer_id) or _safe_int(rental.get("viewer_id"))
    r_tid = _safe_int(rental_trained_chara_id) or _safe_int(rental.get("trained_chara_id"))

    if p1_id <= 0 and p2_id <= 0 and r_tid <= 0:
        return None

    add_rows: list[dict[str, Any]] = []
    own_by_tid: dict[int, dict[str, Any]] = {}
    for src in (state, acct):
        if not isinstance(src, dict):
            continue
        raw_add = src.get("add_trained_chara_array")
        if isinstance(raw_add, list):
            for item in raw_add:
                if isinstance(item, dict):
                    add_rows.append(item)
        for lk in ("trained_chara_array", "trained_chara"):
            raw_own = src.get(lk)
            if isinstance(raw_own, list):
                for item in raw_own:
                    if isinstance(item, dict):
                        tid = _safe_int(item.get("trained_chara_id"))
                        if tid > 0 and tid not in own_by_tid:
                            own_by_tid[tid] = item

    rental_by_key: dict[tuple[int, int], dict[str, Any]] = {}
    rental_by_tid: dict[int, dict[str, Any]] = {}
    for src in (pre_data, state, acct):
        if not isinstance(src, dict):
            continue
        for sec_k in ("succession_trained_chara_data", "event_succession_trained_chara_data"):
            sec = src.get(sec_k)
            if not isinstance(sec, dict):
                continue
            for lk in ("succession_trained_chara_array", "trained_chara_array", "trained_chara"):
                rows = sec.get(lk)
                if not isinstance(rows, list):
                    continue
                for row in rows:
                    if not isinstance(row, dict):
                        continue
                    vet = row["trained_chara"] if isinstance(row.get("trained_chara"), dict) else row
                    tid = _safe_int(vet.get("trained_chara_id"))
                    vid = _safe_int(vet.get("viewer_id") or row.get("viewer_id"))
                    if tid <= 0:
                        continue
                    if vid > 0 and (vid, tid) not in rental_by_key:
                        rental_by_key[(vid, tid)] = vet
                    rental_by_tid.setdefault(tid, vet)

    def _is_foreign(row: dict[str, Any]) -> bool:
        o_vid = _safe_int(row.get("owner_viewer_id"))
        v_id = _safe_int(row.get("viewer_id"))
        is_saved = _safe_int(row.get("is_saved")) if "is_saved" in row else 1
        return (
            (o_vid > 0 and (my_vid <= 0 or o_vid != my_vid))
            or (v_id > 0 and my_vid > 0 and v_id != my_vid)
            or is_saved == 0
        )

    def _find_in_add(pid: int, *, want_rental: bool) -> dict[str, Any] | None:
        if want_rental and r_vid > 0 and r_tid > 0:
            for row in add_rows:
                if _safe_int(row.get("owner_viewer_id")) == r_vid and _safe_int(row.get("owner_trained_chara_id")) == r_tid:
                    return row
                if _safe_int(row.get("viewer_id")) == r_vid and _safe_int(row.get("trained_chara_id")) == r_tid:
                    return row
        if pid > 0:
            for row in add_rows:
                if _safe_int(row.get("trained_chara_id")) == pid and (want_rental or _is_foreign(row)):
                    return row
            for row in add_rows:
                if _safe_int(row.get("trained_chara_id")) == pid:
                    return row
        return None

    rental_slot = 0
    if r_tid > 0:
        if p1_id <= 0 and p2_id > 0:
            rental_slot = 1
        elif p2_id <= 0 and p1_id > 0:
            rental_slot = 2
        elif p1_id == r_tid and p2_id != r_tid:
            rental_slot = 1
        elif p2_id == r_tid and p1_id != r_tid:
            rental_slot = 2
        else:
            for s_idx, pid in ((1, p1_id), (2, p2_id)):
                if pid <= 0:
                    continue
                for row in add_rows:
                    if _safe_int(row.get("trained_chara_id")) == pid and _is_foreign(row):
                        rental_slot = s_idx
                        break
                if rental_slot:
                    break
            if rental_slot == 0 and p1_id <= 0 and p2_id <= 0:
                rental_slot = 1

    def _resolve_slot(slot_idx: int, pid: int) -> dict[str, Any] | None:
        if slot_idx == rental_slot:
            hit = _find_in_add(pid, want_rental=True)
            if hit is not None:
                return hit
            if r_vid > 0 and r_tid > 0 and (r_vid, r_tid) in rental_by_key:
                return rental_by_key[(r_vid, r_tid)]
            if r_vid > 0 and pid > 0 and (r_vid, pid) in rental_by_key:
                return rental_by_key[(r_vid, pid)]
            if r_tid > 0 and r_tid in rental_by_tid:
                return rental_by_tid[r_tid]
            if pid > 0 and pid in rental_by_tid:
                return rental_by_tid[pid]
            if pid > 0 and pid in own_by_tid:
                return own_by_tid[pid]
            if _safe_int(rental.get("card_id")) > 0 or _extract_lineage_factors(rental):
                return rental
            return None
        if pid > 0:
            for row in add_rows:
                if _safe_int(row.get("trained_chara_id")) == pid and _is_foreign(row):
                    return row
            if pid in own_by_tid:
                return own_by_tid[pid]
            hit = _find_in_add(pid, want_rental=False)
            if hit is not None:
                return hit
            if r_vid > 0 and (r_vid, pid) in rental_by_key:
                return rental_by_key[(r_vid, pid)]
            if pid in rental_by_tid:
                return rental_by_tid[pid]
        return None

    p1_row = _resolve_slot(1, p1_id)
    p2_row = _resolve_slot(2, p2_id)
    if p1_row is None and r_tid > 0 and rental_slot == 0:
        p1_row = _resolve_slot(1, r_tid)
    elif p2_row is None and r_tid > 0 and rental_slot == 0:
        p2_row = _resolve_slot(2, r_tid)

    out: list[dict[str, Any]] = []
    for base_pos, gp_l_pos, gp_r_pos, parent_row in (
        (10, 11, 12, p1_row),
        (20, 21, 22, p2_row),
    ):
        if parent_row is None:
            continue
        p_packed = _pack_lineage_ancestor(parent_row, base_pos)
        if p_packed is not None:
            out.append(p_packed)
        gp_l, gp_r = _extract_lineage_grandparents(parent_row)
        gl_packed = _pack_lineage_ancestor(gp_l, gp_l_pos)
        if gl_packed is not None:
            out.append(gl_packed)
        gr_packed = _pack_lineage_ancestor(gp_r, gp_r_pos)
        if gr_packed is not None:
            out.append(gr_packed)
    return out or None


def resolve_cm_options_for_account(
    cm_cfg: dict[str, Any] | None,
    raw_account_data: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    if not isinstance(cm_cfg, dict) or not bool(cm_cfg.get("cm_mode")):
        return None

    by_tid = trained_chara_index(raw_account_data)

    raw_explicit = cm_cfg.get("cm_mates")
    resolved_mates: list[dict[str, Any]] = []
    if isinstance(raw_explicit, (list, tuple)):
        if len(raw_explicit) > 2:
            raise ValueError(f"Expected at most 2 teammates, got {len(raw_explicit)}")
        mate_roles = cm_cfg.get("mate_roles") if isinstance(cm_cfg.get("mate_roles"), (list, tuple)) else []
        for idx, item in enumerate(raw_explicit):
            if item is None:
                continue
            r_ov = str(mate_roles[idx]) if idx < len(mate_roles) and mate_roles[idx] else None
            resolved_mates.append(strip_cm_mate(item, role_override=r_ov))
    else:
        mate_ids = cm_cfg.get("mate_ids") if isinstance(cm_cfg.get("mate_ids"), (list, tuple)) else []
        mate_roles = cm_cfg.get("mate_roles") if isinstance(cm_cfg.get("mate_roles"), (list, tuple)) else []
        mate_snaps = cm_cfg.get("mate_snapshots") if isinstance(cm_cfg.get("mate_snapshots"), (list, tuple)) else []
        for idx in range(min(2, max(len(mate_ids), len(mate_snaps)))):
            raw_tid = mate_ids[idx] if idx < len(mate_ids) else None
            r_ov = str(mate_roles[idx]) if idx < len(mate_roles) and mate_roles[idx] else None
            snap = mate_snaps[idx] if idx < len(mate_snaps) else None
            if raw_tid is not None and not isinstance(raw_tid, bool):
                tid = int(raw_tid)
                if tid in by_tid:
                    resolved_mates.append(strip_cm_mate(by_tid[tid], role_override=r_ov))
                elif isinstance(snap, dict) and int(snap.get("_snap_tid") or 0) == tid:
                    resolved_mates.append(strip_cm_mate(snap, role_override=r_ov))
                else:
                    raise ValueError(f"Selected teammate veteran {tid} not found in account veterans")

    cm_role = normalize_cm_role(cm_cfg.get("cm_role", 0), cm_cfg.get("cm_target"))
    cm_style = normalize_cm_style(cm_cfg.get("cm_style", 0))
    env_keys = ("track", "distance", "ground", "surface", "ground_condition", "weather", "season", "course_id", "inout")
    raw_course = cm_cfg.get("cm_course")
    has_env_fields = isinstance(raw_course, dict) or any(cm_cfg.get(k) is not None for k in env_keys)
    if has_env_fields:
        if isinstance(raw_course, dict):
            course_payload: dict[str, Any] = dict(raw_course)
        elif isinstance(raw_course, str) and raw_course.strip():
            course_payload = {"slug": raw_course.strip()}
        else:
            course_payload = {}
        if "surface" in course_payload and "ground" not in course_payload:
            course_payload["ground"] = course_payload.pop("surface")
        if cm_cfg.get("course_id") is not None:
            course_payload["course_id"] = int(cm_cfg["course_id"])
        for k in ("track", "inout", "ground_condition", "weather", "season"):
            if cm_cfg.get(k) is not None:
                course_payload[k] = cm_cfg[k]
        if cm_cfg.get("distance") is not None:
            course_payload["distance"] = int(cm_cfg["distance"])
        if cm_cfg.get("ground") is not None:
            course_payload["ground"] = cm_cfg["ground"]
        elif cm_cfg.get("surface") is not None:
            course_payload["ground"] = cm_cfg["surface"]
        cm_course_out: Any = _scrub_private(course_payload)
    else:
        cm_course_out = raw_course or "sagittarius"
    return {
        "cm_mode": True,
        "cm_course": cm_course_out,
        "cm_role": cm_role,
        "cm_style": cm_style,
        "cm_mates": resolved_mates,
    }

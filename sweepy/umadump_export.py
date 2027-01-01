from __future__ import annotations

import copy
import re
from datetime import datetime, timezone
from typing import Any, Mapping

REQUIRED_NUMBER_FIELDS = (
    "card_id",
    "speed",
    "stamina",
    "power",
    "guts",
    "wiz",
    "motivation",
    "skill_point",
    "race_running_style",
    "proper_distance_short",
    "proper_distance_mile",
    "proper_distance_middle",
    "proper_distance_long",
    "proper_running_style_nige",
    "proper_running_style_senko",
    "proper_running_style_sashi",
    "proper_running_style_oikomi",
    "proper_ground_turf",
    "proper_ground_dirt",
)

OPTIONAL_NUMBER_FIELDS = (
    "fans",
    "talent_level",
    "turn",
    "single_mode_chara_id",
    "scenario_id",
)

OPTIONAL_EXTRA_STATE_KEYS = (
    "race_history",
    "venus_data_set",
    "live_data_set",
    "single_mode_finish_common",
    "succession_trained_chara_data",
)

COLLECTION_ARRAY_KEYS = (
    "card_list",
    "support_card_list",
    "support_card_deck_array",
    "chara_list",
    "item_list",
    "piece_list",
    "cloth_list",
    "music_list",
    "login_trophy_info_array",
    "honor_list",
)

COLLECTION_MAP_KEYS = (
    "coin_info",
    "tp_info",
    "rp_info",
    "user_info",
    "team_stadium_user",
    "circle_data",
    "honor_info",
)

_PRIVATE_KEY_MARKERS = (
    "authkey",
    "sessionticket",
    "deviceid",
    "udid",
    "steamid",
    "accesstoken",
    "refreshtoken",
)
_PRIVATE_EXACT_KEYS = frozenset(
    {
        "auth_key",
        "session_ticket",
        "device_id",
        "udid",
        "steam_id",
        "access_token",
        "refresh_token",
        "adid",
    }
)

SKILL_FIELDS = ("skill_id", "level")
HINT_FIELDS = ("group_id", "rarity", "level")
FINAL_CAREER_TURN = 78
_UNSAFE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_SPACE = re.compile(r"\s+")
_INT_STR = re.compile(r"^-?\d+$")


def _int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        text = value.strip()
        if _INT_STR.match(text):
            try:
                return int(text, 10)
            except ValueError:
                return None
    return None


def _iso_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def scrub_export_secrets(value: Any) -> Any:
    if isinstance(value, Mapping):
        cleaned: dict[str, Any] = {}
        for k, v in value.items():
            ks = str(k)
            kl = ks.lower()
            compact = kl.replace("_", "").replace("-", "")
            if kl in _PRIVATE_EXACT_KEYS or any(marker in compact for marker in _PRIVATE_KEY_MARKERS):
                continue
            cleaned[ks] = scrub_export_secrets(v)
        return cleaned
    if isinstance(value, list):
        return [scrub_export_secrets(item) for item in value]
    if isinstance(value, tuple):
        return [scrub_export_secrets(item) for item in value]
    return copy.deepcopy(value)


def _unwrap_data(raw: Mapping[str, Any] | None) -> Mapping[str, Any]:
    if not isinstance(raw, Mapping):
        return {}
    inner = raw.get("data")
    if isinstance(inner, Mapping):
        return inner
    return raw


def _rows(values: Any, fields: tuple[str, ...]) -> list[dict[str, int]] | None:
    if not isinstance(values, (list, tuple)):
        return None
    rows: list[dict[str, int]] = []
    for value in values:
        if not isinstance(value, Mapping):
            return None
        row: dict[str, int] = {}
        for field in fields:
            number = _int(value.get(field))
            if number is None:
                return None
            row[field] = number
        rows.append(row)
    return rows


def is_final_turn(chara: Mapping[str, Any] | None) -> bool:
    turn = _int((chara or {}).get("turn"))
    return turn is not None and turn >= FINAL_CAREER_TURN


def build_final_turn_payload(state: Mapping[str, Any] | None) -> dict[str, Any] | None:
    if not isinstance(state, Mapping):
        return None
    chara = state.get("chara_info")
    if not isinstance(chara, Mapping):
        return None

    info: dict[str, Any] = {}
    for field in REQUIRED_NUMBER_FIELDS:
        number = _int(chara.get(field))
        if number is None:
            return None
        info[field] = number

    skills = _rows(chara.get("skill_array"), SKILL_FIELDS)
    if skills is None:
        return None
    info["skill_array"] = skills

    tips = _rows(chara.get("skill_tips_array") or [], HINT_FIELDS)
    if tips is None:
        return None
    info["skill_tips_array"] = tips

    for field in OPTIONAL_NUMBER_FIELDS:
        number = _int(chara.get(field))
        if number is not None:
            info[field] = number

    effects = chara.get("chara_effect_id_array")
    if isinstance(effects, (list, tuple)):
        parsed_effects = [_int(item) for item in effects]
        info["chara_effect_id_array"] = [val for val in parsed_effects if val is not None]
    if isinstance(chara.get("fast_learner"), bool):
        info["fast_learner"] = chara["fast_learner"]
    supports = chara.get("support_card_array")
    if isinstance(supports, (list, tuple)):
        info["support_card_array"] = scrub_export_secrets(supports)

    out: dict[str, Any] = {"chara_info": info}
    for key in OPTIONAL_EXTRA_STATE_KEYS:
        val = state.get(key)
        if val is not None:
            out[key] = scrub_export_secrets(val)
    return out


def build_collection_export(
    raw_account: Mapping[str, Any] | None,
    *,
    exported_at: str | None = None,
) -> dict[str, Any]:
    data = _unwrap_data(raw_account)
    out: dict[str, Any] = {
        "schema": "sweepy-umadump-collection-v1",
        "exported_at": exported_at or _iso_now(),
    }
    for key in COLLECTION_ARRAY_KEYS:
        val = data.get(key)
        if isinstance(val, list):
            out[key] = scrub_export_secrets(val)
        else:
            out[key] = []
    for key in COLLECTION_MAP_KEYS:
        val = data.get(key)
        if isinstance(val, Mapping):
            out[key] = scrub_export_secrets(val)
    extra: dict[str, Any] = {}
    for key in (
        "directory_card_num",
        "support_user_num",
        "add_friend_point",
        "single_mode_rental_succession_num",
        "single_mode_succession_free_rental_time",
        "res_version",
    ):
        if key in data and data[key] is not None:
            extra[key] = scrub_export_secrets(data[key])
    if extra:
        out["extra_data"] = extra
    return out


def build_veterans_export(
    raw_account: Mapping[str, Any] | None,
    *,
    exported_at: str | None = None,
) -> list[dict[str, Any]]:
    del exported_at
    data = _unwrap_data(raw_account)
    raw_vets = data.get("trained_chara_array")
    if not isinstance(raw_vets, list):
        alt = data.get("trained_chara")
        raw_vets = alt if isinstance(alt, list) else []
    user_info = data.get("user_info")
    account_vid = _int(user_info.get("viewer_id")) if isinstance(user_info, Mapping) else None
    fav_by_tid: dict[int, tuple[int, str]] = {}
    raw_favs = data.get("trained_chara_favorite_array")
    if isinstance(raw_favs, list):
        for fav in raw_favs:
            if not isinstance(fav, Mapping):
                continue
            ftid = _int(fav.get("trained_chara_id"))
            if ftid is None or ftid <= 0:
                continue
            icon_type = _int(fav.get("icon_type")) or _int(fav.get("type")) or 0
            memo = str(fav.get("memo") or "")
            fav_by_tid[ftid] = (icon_type, memo)
    out: list[dict[str, Any]] = []
    for vet in raw_vets:
        if not isinstance(vet, Mapping):
            continue
        tid = _int(vet.get("trained_chara_id"))
        if tid is None or tid <= 0:
            continue
        if _int(vet.get("is_saved")) == 0:
            continue
        owner_vid = _int(vet.get("owner_viewer_id")) or 0
        vet_vid = _int(vet.get("viewer_id")) or account_vid or 0
        if owner_vid > 0 and vet_vid > 0 and owner_vid != vet_vid:
            continue
        cleaned = scrub_export_secrets(vet)
        if not isinstance(cleaned, dict):
            continue
        if tid in fav_by_tid:
            icon_type, memo = fav_by_tid[tid]
            cleaned.setdefault("icon_type", icon_type)
            cleaned.setdefault("memo", memo)
        out.append(cleaned)
    return out


def build_career_archive_export(
    manifest: Mapping[str, Any] | None,
    turns: list[Mapping[str, Any]] | None,
    log: list[Mapping[str, Any]] | None,
    final_turn: Mapping[str, Any] | None = None,
    *,
    exported_at: str | None = None,
) -> dict[str, Any]:
    return {
        "schema": "sweepy-umadump-career-v1",
        "exported_at": exported_at or _iso_now(),
        "manifest": scrub_export_secrets(dict(manifest or {})),
        "turns": scrub_export_secrets(list(turns or [])),
        "log": scrub_export_secrets(list(log or [])),
        "final_turn": scrub_export_secrets(final_turn) if final_turn is not None else None,
    }


def build_replays_export(
    replays: list[Mapping[str, Any]] | None,
    *,
    exported_at: str | None = None,
) -> dict[str, Any]:
    return {
        "schema": "sweepy-umadump-replays-v1",
        "exported_at": exported_at or _iso_now(),
        "race_replays": scrub_export_secrets(list(replays or [])),
    }


def _slug(text: Any, fallback: str) -> str:
    cleaned = _SPACE.sub("_", _UNSAFE.sub("", str(text or "")).strip())
    return cleaned.strip("._")[:80] or fallback


def export_filename(
    chara: Mapping[str, Any] | None,
    name: str | None = None,
    moment: datetime | None = None,
    *,
    suffix: str = "",
) -> str:
    chara = chara or {}
    label = name or chara.get("name")
    card_id = _int(chara.get("card_id"))
    fallback = f"card_{card_id}" if card_id is not None else "umadump"
    when = moment or datetime.now()
    tail = f"_{_slug(suffix, 'dump')}" if suffix else ""
    return f"{_slug(label, fallback)}{tail}_{when:%Y%m%d-%H%M%S}.json"

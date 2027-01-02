from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

from sweepy.config import scenario_label
from sweepy.stripper import unwrap_data


CM_PRESETS: tuple[dict[str, Any], ...] = (
    {"slug": "capricorn", "name": "Capricorn (Chukyo 1200m Turf)", "course_id": 10701, "distance": 1200, "surface": 1, "distance_type": 1},
    {"slug": "aquarius", "name": "Aquarius (Tokyo 1600m Dirt)", "course_id": 10611, "distance": 1600, "surface": 2, "distance_type": 2},
    {"slug": "cancer", "name": "Cancer (Tokyo 1600m Turf)", "course_id": 10602, "distance": 1600, "surface": 1, "distance_type": 2},
    {"slug": "scorpio", "name": "Scorpio (Tokyo 2000m Turf)", "course_id": 10604, "distance": 2000, "surface": 1, "distance_type": 3},
    {"slug": "aries", "name": "Aries (Nakayama 2000m Turf)", "course_id": 10504, "distance": 2000, "surface": 1, "distance_type": 3},
    {"slug": "taurus", "name": "Taurus (Tokyo 2400m Turf)", "course_id": 10606, "distance": 2400, "surface": 1, "distance_type": 3},
    {"slug": "sagittarius", "name": "Sagittarius (Nakayama 2500m Turf)", "course_id": 10506, "distance": 2500, "surface": 1, "distance_type": 4},
    {"slug": "pisces", "name": "Pisces (Hanshin 3200m Turf)", "course_id": 10914, "distance": 3200, "surface": 1, "distance_type": 4},
)


def _load_json_dict(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        loaded = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError):
        return {}
    return loaded if isinstance(loaded, dict) else {}


def _as_int(raw: Any, default: int = 0) -> int:
    if raw is None or isinstance(raw, bool):
        return default
    if isinstance(raw, int):
        return raw
    if isinstance(raw, float):
        if raw != raw or raw in (float("inf"), float("-inf")):
            return default
        return int(raw)
    if isinstance(raw, str):
        text = raw.strip()
        if not text:
            return default
        try:
            return int(text, 10)
        except ValueError:
            try:
                numeric = float(text)
            except ValueError:
                return default
            if numeric != numeric or numeric in (float("inf"), float("-inf")):
                return default
            return int(numeric)
    return default


def item_count(items: Any, item_id: int) -> int:
    if not isinstance(items, list):
        return 0
    for row in items:
        if isinstance(row, dict) and _as_int(row.get("item_id")) == item_id:
            return _as_int(row.get("number"))
    return 0


_DEFAULT_PUBLIC_DIR = (Path(__file__).resolve().parent.parent / "public").resolve()
_LINEAGE_LOCK = threading.RLock()
_LINEAGE_CACHE: dict[tuple[str, int, int, int], tuple[dict[int, int], dict[int, frozenset[int]], dict[int, int]]] = {}


def clear_lineage_cache() -> None:
    with _LINEAGE_LOCK:
        _LINEAGE_CACHE.clear()


def _resolve_public_data_path(rel_path: str, public_dir: Path | str | None = None, catalog_store: Any = None) -> Path:
    if catalog_store is not None:
        return catalog_store.resolve_path(rel_path, public_dir=Path(public_dir).resolve() if public_dir is not None else None)
    if public_dir is not None:
        resolved = Path(public_dir).resolve()
        if resolved != _DEFAULT_PUBLIC_DIR:
            return resolved / rel_path
    from sweepy.catalog_store import resolve_catalog_file

    return resolve_catalog_file(rel_path, public_dir=_DEFAULT_PUBLIC_DIR)


def _load_lineage_tables(
    public_dir: Path | str | None = None,
    *,
    catalog_store: Any = None,
) -> tuple[dict[int, int], dict[int, frozenset[int]], dict[int, int]]:
    lineage_path = _resolve_public_data_path("data/lineage.json", public_dir=public_dir, catalog_store=catalog_store)
    try:
        st = lineage_path.stat()
        cache_key = (str(lineage_path), int(st.st_mtime_ns), int(st.st_size), int(getattr(st, "st_ino", 0)))
    except OSError:
        cache_key = (str(lineage_path), 0, 0, 0)
    with _LINEAGE_LOCK:
        cached = _LINEAGE_CACHE.get(cache_key)
        if cached is not None:
            return cached
    raw = _load_json_dict(lineage_path)
    points: dict[int, int] = {}
    raw_points = raw.get("points")
    if isinstance(raw_points, dict):
        for k, v in raw_points.items():
            ki = _as_int(k, 0)
            if ki > 0:
                points[ki] = _as_int(v, 0)
    groups: dict[int, frozenset[int]] = {}
    raw_groups = raw.get("groups")
    if isinstance(raw_groups, dict):
        for k, v in raw_groups.items():
            cid = _as_int(k, 0)
            if cid > 0 and isinstance(v, list):
                groups[cid] = frozenset(_as_int(x, 0) for x in v if _as_int(x, 0) > 0)
    g1_groups: dict[int, int] = {}
    raw_g1_groups = raw.get("g1_groups")
    if isinstance(raw_g1_groups, dict):
        for k, v in raw_g1_groups.items():
            si = _as_int(k, 0)
            gi = _as_int(v, 0)
            if si > 0 and gi > 0:
                g1_groups[si] = gi
    raw_g1 = raw.get("g1")
    if isinstance(raw_g1, dict):
        for k in raw_g1.keys():
            si = _as_int(k, 0)
            if si > 0 and si not in g1_groups:
                g1_groups[si] = si
    elif isinstance(raw_g1, list):
        for k in raw_g1:
            si = _as_int(k, 0)
            if si > 0 and si not in g1_groups:
                g1_groups[si] = si
    tables = (points, groups, g1_groups)
    if cache_key[2] > 0:
        with _LINEAGE_LOCK:
            _LINEAGE_CACHE[cache_key] = tables
    return tables


def _chara_id_from_card(card_id: Any) -> int:
    cid = _as_int(card_id, 0)
    if cid >= 100000:
        return cid // 100
    return cid


def _extract_win_saddles(row: Any) -> list[int]:
    if not isinstance(row, dict):
        return []
    raw = row.get("win_saddle_id_array")
    if not isinstance(raw, list):
        return []
    out: list[int] = []
    for item in raw:
        val = _as_int(item, 0)
        if val > 0:
            out.append(val)
    return out


def selected_rental(src: dict[str, Any], viewer: int, tid: int) -> dict[str, Any] | None:
    if viewer <= 0 or tid <= 0:
        return None
    for field in ("succession_trained_chara_data", "event_succession_trained_chara_data"):
        rows = src.get(field)
        if isinstance(rows, dict):
            rows = rows.get("succession_trained_chara_array") or rows.get("trained_chara_array") or rows.get("trained_chara")
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict):
                continue
            vet = row["trained_chara"] if isinstance(row.get("trained_chara"), dict) else row
            if (_as_int(vet.get("viewer_id") or row.get("viewer_id")) == viewer
                    and _as_int(vet.get("trained_chara_id")) == tid
                    and isinstance(vet.get("win_saddle_id_array"), list)):
                return {"viewer_id": viewer, "trained_chara_id": tid, "win_saddle_id_array": _extract_win_saddles(vet)}
    return None


def _extract_grandparents(parent_row: Any) -> list[dict[str, Any]]:
    if not isinstance(parent_row, dict):
        return []
    raw = parent_row.get("succession_chara_array")
    if not isinstance(raw, list) or not raw:
        raw = parent_row.get("parents")
    if not isinstance(raw, list):
        return []
    by_pos: dict[int, dict[str, Any]] = {}
    fallback: list[dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        pos = _as_int(item.get("position_id"), 0)
        if pos in (10, 20):
            by_pos[pos] = item
        elif _as_int(item.get("card_id"), 0) > 0:
            fallback.append(item)
    if by_pos:
        return [by_pos[pos] for pos in (10, 20) if pos in by_pos]
    return fallback[:2]


def calc_succession_rank_point(
    card_id: int,
    parent_1: dict[str, Any] | None,
    parent_2: dict[str, Any] | None,
    public_dir: Path | str | None = None,
    *,
    catalog_store: Any = None,
) -> int:
    points, groups, g1_groups = _load_lineage_tables(public_dir, catalog_store=catalog_store)
    trainee_cid = _chara_id_from_card(card_id)

    def _rel2(a: int, b: int) -> int:
        if a <= 0 or b <= 0 or a == b:
            return 0
        ga = groups.get(a)
        gb = groups.get(b)
        if not ga or not gb:
            return 0
        return sum(points.get(r, 0) for r in ga if r in gb)

    def _rel3(a: int, b: int, c: int) -> int:
        if a <= 0 or b <= 0 or c <= 0 or a == b or a == c or b == c:
            return 0
        ga = groups.get(a)
        gb = groups.get(b)
        gc = groups.get(c)
        if not ga or not gb or not gc:
            return 0
        return sum(points.get(r, 0) for r in ga if r in gb and r in gc)

    def _saddle_pts(wins_a: list[int], wins_b: list[int]) -> int:
        if not wins_a or not wins_b or not g1_groups:
            return 0
        a_groups = {g1_groups[w] for w in wins_a if w in g1_groups}
        b_groups = {g1_groups[w] for w in wins_b if w in g1_groups}
        return 3 * len(a_groups & b_groups)

    total = 0
    p1_cid = 0
    p1_wins: list[int] = []
    if isinstance(parent_1, dict):
        p1_cid = _chara_id_from_card(parent_1.get("card_id"))
        p1_wins = _extract_win_saddles(parent_1)
        total += _rel2(trainee_cid, p1_cid)
        for gp in _extract_grandparents(parent_1):
            total += _rel3(trainee_cid, p1_cid, _chara_id_from_card(gp.get("card_id")))
            total += _saddle_pts(p1_wins, _extract_win_saddles(gp))

    p2_cid = 0
    p2_wins: list[int] = []
    if isinstance(parent_2, dict):
        p2_cid = _chara_id_from_card(parent_2.get("card_id"))
        p2_wins = _extract_win_saddles(parent_2)
        total += _rel2(trainee_cid, p2_cid)
        for gp in _extract_grandparents(parent_2):
            total += _rel3(trainee_cid, p2_cid, _chara_id_from_card(gp.get("card_id")))
            total += _saddle_pts(p2_wins, _extract_win_saddles(gp))

    if isinstance(parent_1, dict) and isinstance(parent_2, dict):
        total += _rel2(p1_cid, p2_cid)
        total += _saddle_pts(p1_wins, p2_wins)

    return total


class Catalog:
    def __init__(self, public_dir: Path | str | None = None, *, catalog_store: Any = None) -> None:
        if public_dir is None:
            resolved = Path(__file__).resolve().parent.parent / "public"
        else:
            resolved = Path(public_dir).resolve()
        self.public_dir = resolved
        self._catalog_store = catalog_store
        chara_names_path = _resolve_public_data_path("data/chara_names.json", public_dir=public_dir, catalog_store=catalog_store)
        cm_courses_path = _resolve_public_data_path("data/cm_courses.json", public_dir=public_dir, catalog_store=catalog_store)
        parent_races_path = _resolve_public_data_path("data/parent_races.json", public_dir=public_dir, catalog_store=catalog_store)
        self.chara_names: dict[str, str] = {
            str(k): str(v) for k, v in _load_json_dict(chara_names_path).items()
        }
        cm_raw = _load_json_dict(cm_courses_path)
        raw_presets = cm_raw.get("presets")
        raw_courses = cm_raw.get("courses")
        self.cm_presets: list[dict[str, Any]] = (
            [dict(p) for p in raw_presets if isinstance(p, dict)]
            if isinstance(raw_presets, list) and raw_presets
            else [
                {
                    "slug": str(p["slug"]),
                    "name": str(p["name"]),
                    "course_id": int(p["course_id"]),
                    "track": str(p["name"]).split("(")[1].split()[0] if "(" in str(p["name"]) else "Tokyo",
                    "distance": int(p["distance"]),
                    "ground": int(p["surface"]),
                    "distance_type": int(p["distance_type"]),
                    "turn": 1,
                    "inout": 1,
                    "ground_condition": 1,
                    "weather": 1,
                    "season": 1,
                }
                for p in CM_PRESETS
            ]
        )
        self.cm_courses: list[dict[str, Any]] = (
            [dict(c) for c in raw_courses if isinstance(c, dict)]
            if isinstance(raw_courses, list) and raw_courses
            else list(self.cm_presets)
        )
        self.parent_raw: dict[str, Any] = _load_json_dict(parent_races_path)
        raw_routes = self.parent_raw.get("chara_routes")
        self._parent_chara_routes: dict[str, dict[str, Any]] = (
            {str(k): dict(v) for k, v in raw_routes.items() if isinstance(v, dict)}
            if isinstance(raw_routes, dict)
            else {}
        )
        raw_banners = self.parent_raw.get("banner_race_ids")
        self._parent_banner_race_ids: list[int] = (
            [int(x) for x in raw_banners if isinstance(x, int)]
            if isinstance(raw_banners, list)
            else []
        )
        self._parent_valid_turn_programs: dict[int, set[int]] = {}
        raw_turns = self.parent_raw.get("turns")
        if isinstance(raw_turns, list):
            for t_row in raw_turns:
                if not isinstance(t_row, dict):
                    continue
                t_val = _as_int(t_row.get("turn"), 0)
                if t_val <= 0:
                    continue
                pids: set[int] = set()
                for r_row in t_row.get("races") or []:
                    if isinstance(r_row, dict):
                        pid = _as_int(r_row.get("program_id"), 0)
                        if pid > 0:
                            pids.add(pid)
                if pids:
                    self._parent_valid_turn_programs[t_val] = pids
        self._hydrate_master_pack()

    def _hydrate_master_pack(self) -> None:
        pack_env = os.environ.get("UMA_MASTER_PACK_DIR", "").strip()
        if not pack_env:
            return
        pack_dir = Path(pack_env).expanduser()
        if not pack_dir.is_dir():
            return
        try:
            cn_path = pack_dir / "chara_names.json"
            if cn_path.is_file():
                for k, v in _load_json_dict(cn_path).items():
                    self.chara_names.setdefault(str(k), str(v))
            cr_path = pack_dir / "courses.json"
            if cr_path.is_file():
                p_courses = _load_json_dict(cr_path).get("courses")
                if isinstance(p_courses, list):
                    existing = {int(c["course_id"]) for c in self.cm_courses if c.get("course_id") is not None}
                    for crow in p_courses:
                        if isinstance(crow, dict) and crow.get("course_id") is not None:
                            cid = int(crow["course_id"])
                            if cid not in existing:
                                self.cm_courses.append(dict(crow))
                                existing.add(cid)
        except (OSError, ValueError, TypeError, KeyError):
            return

    def cm_metadata(self) -> dict[str, Any]:
        tracks = sorted({str(c.get("track") or "") for c in self.cm_courses if c.get("track")})
        return {
            "presets": list(self.cm_presets),
            "courses": list(self.cm_courses),
            "tracks": tracks,
            "ground_conditions": [
                {"id": 1, "label": "Firm"},
                {"id": 2, "label": "Good"},
                {"id": 3, "label": "Soft"},
                {"id": 4, "label": "Heavy"},
            ],
            "weathers": [
                {"id": 1, "label": "Sunny"},
                {"id": 2, "label": "Cloudy"},
                {"id": 3, "label": "Rainy"},
                {"id": 4, "label": "Snowy"},
            ],
            "seasons": [
                {"id": 1, "label": "Spring"},
                {"id": 2, "label": "Summer"},
                {"id": 3, "label": "Autumn"},
                {"id": 4, "label": "Winter"},
            ],
            "styles": [
                {"id": 0, "label": "Auto"},
                {"id": 1, "label": "Front"},
                {"id": 2, "label": "Pace"},
                {"id": 3, "label": "Late"},
                {"id": 4, "label": "End"},
                {"id": 5, "label": "Runaway"},
            ],
            "modes": [
                {"id": 0, "slug": "solo", "label": "Solo", "mates_required": 0, "mates_max": 0},
                {"id": 1, "slug": "ace", "label": "Ace", "mates_required": 0, "mates_max": 2},
                {"id": 2, "slug": "support", "label": "Support (Debuffer)", "mates_required": 2, "mates_max": 2},
                {"id": 3, "slug": "blocker", "label": "Support (Blocker)", "mates_required": 2, "mates_max": 2},
            ],
            "ace_targets": [
                {"id": "carry", "label": "Carry"},
                {"id": "debuffer", "label": "Debuffer"},
            ],
            "support_subroles": [
                {"id": 2, "label": "Debuffer"},
                {"id": 3, "label": "Blocker"},
            ],
        }

    def valid_parent_turn_programs(self) -> dict[int, set[int]]:
        return {t: set(pids) for t, pids in self._parent_valid_turn_programs.items()}

    def parent_metadata(self) -> dict[str, Any]:
        filter_rows = self.parent_raw.get("filter_rows")
        schedule_presets = self.parent_raw.get("schedule_presets")
        turns = self.parent_raw.get("turns")
        return {
            "version": int(self.parent_raw.get("version") or 1),
            "scenario_id": int(self.parent_raw.get("scenario_id") or 5),
            "filter_rows": list(filter_rows) if isinstance(filter_rows, list) else [],
            "schedule_presets": list(schedule_presets) if isinstance(schedule_presets, list) else [],
            "turns": list(turns) if isinstance(turns, list) else [],
            "chara_routes": {k: dict(v) for k, v in self._parent_chara_routes.items()},
            "banner_race_ids": list(self._parent_banner_race_ids),
            "cm_presets": list(self.cm_presets),
        }

    def chara_name(self, card_id: int | str) -> str:
        cid = str(card_id or "")
        return self.chara_names.get(cid, f"Unknown ({cid})")

    def calc_succession_rank_point(
        self,
        card_id: int,
        parent_1: dict[str, Any] | None,
        parent_2: dict[str, Any] | None,
    ) -> int:
        return calc_succession_rank_point(
            card_id,
            parent_1,
            parent_2,
            public_dir=self.public_dir,
            catalog_store=self._catalog_store,
        )

    def _g1_wins(self, row: dict[str, Any]) -> list[int]:
        races = self.parent_raw.get("g1_saddle_races", {})
        return sorted({races[str(s)] for s in _extract_win_saddles(row) if str(s) in races})

    def _parent_g1_wins(
        self, chara: dict[str, Any], account: dict[str, Any], career: dict[str, Any],
    ) -> list[list[int] | None]:
        ids = [_as_int(chara.get(f"succession_trained_chara_id_{n}")) for n in (1, 2)]
        rental = (chara.get("rental_succession_trained_chara") or career.get("rental_succession_trained_chara")
                  or account.get("rental_succession_trained_chara"))
        rental = rental if isinstance(rental, dict) else {}
        tid = _as_int(rental.get("trained_chara_id"))
        viewer = _as_int(rental.get("viewer_id"))
        slot = None
        if tid > 0:
            if 0 in ids:
                slot = ids.index(0)
            elif tid in ids:
                slot = ids.index(tid)
        wins: list[list[int] | None] = [None, None]
        if slot is not None and isinstance(rental.get("win_saddle_id_array"), list):
            wins[slot] = self._g1_wins(rental)
        for src in (career, account):
            for field in ("add_trained_chara_array", "trained_chara_array", "trained_chara"):
                rows = src.get(field)
                if not isinstance(rows, list):
                    continue
                for vet in rows:
                    if not isinstance(vet, dict) or not isinstance(vet.get("win_saddle_id_array"), list):
                        continue
                    key = _as_int(vet.get("trained_chara_id"))
                    for i, target in enumerate(ids):
                        if wins[i] is not None:
                            continue
                        if i == slot:
                            original = (_as_int(vet.get("owner_viewer_id")), _as_int(vet.get("owner_trained_chara_id")))
                            if not viewer or ((viewer, tid) != original and (key != tid or _as_int(vet.get("viewer_id")) != viewer)):
                                continue
                        elif target <= 0 or key != target or (i == 1 and target == ids[0] and slot is None):
                            continue
                        wins[i] = self._g1_wins(vet)
            if slot is not None and wins[slot] is None:
                row = selected_rental(src, viewer, tid)
                if row:
                    wins[slot] = self._g1_wins(row)
        return wins

    def format_account_status(
        self,
        raw_data: dict[str, Any],
        career_data: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        data = unwrap_data(raw_data)
        user_info = data.get("user_info") if isinstance(data.get("user_info"), dict) else {}
        tp_info = data.get("tp_info") if isinstance(data.get("tp_info"), dict) else {}
        items = data.get("item_list") or data.get("user_item_array") or []

        career_src = data.get("single_mode_chara_light") or data.get("single_mode_chara")
        career_id = career_src.get("single_mode_chara_id") if isinstance(career_src, dict) else None
        gm_preview: dict[str, Any] | None = None
        raw_rh = None
        wire_race_history: list[dict[str, int]] = []
        inner = unwrap_data(career_data)
        if inner:
            if not isinstance(inner.get("chara_info"), dict):
                for wrap_k in ("single_mode_load_common", "single_mode_start_common"):
                    wrapped = inner.get(wrap_k)
                    if isinstance(wrapped, dict) and isinstance(wrapped.get("chara_info"), dict):
                        inner = {**inner, **wrapped}
                        break
            if isinstance(inner.get("chara_info"), dict):
                details = inner["chara_info"]
                detail_id = details.get("single_mode_chara_id")
                if isinstance(career_src, dict) and (not detail_id or detail_id == career_id):
                    career_src = {**career_src, **details}
                else:
                    career_src = details
            raw_rh = inner.get("race_history")
            if isinstance(raw_rh, list):
                for row in raw_rh:
                    if isinstance(row, dict):
                        t_r = _as_int(row.get("turn"), 0)
                        pid_r = _as_int(row.get("program_id"), 0)
                        rk_r = _as_int(row.get("result_rank"), 0)
                        if t_r > 0:
                            wire_race_history.append({
                                "turn": t_r,
                                "program_id": pid_r,
                                "result_rank": rk_r,
                            })
            venus = inner.get("venus_data_set")
            if isinstance(venus, dict):
                v_map: dict[int, int] = {}
                for row in venus.get("venus_chara_info_array") or []:
                    if isinstance(row, dict):
                        gcid = _as_int(row.get("chara_id"), 0)
                        if gcid in (9040, 9041, 9042):
                            v_map[gcid] = _as_int(row.get("venus_level"), 0)
                act_g = 0
                for eff in venus.get("venus_spirit_active_effect_info_array") or []:
                    if isinstance(eff, dict):
                        gid = _as_int(eff.get("chara_id"), 0)
                        if gid in (9040, 9041, 9042):
                            act_g = gid
                            break
                pyramid: list[dict[str, int]] = []
                for sp in venus.get("spirit_info_array") or []:
                    if isinstance(sp, dict):
                        snum = _as_int(sp.get("spirit_num"), 0)
                        if 1 <= snum <= 15:
                            pyramid.append({
                                "num": snum,
                                "spirit_id": _as_int(sp.get("spirit_id"), 0),
                                "effect_group_id": _as_int(sp.get("effect_group_id"), 0),
                            })
                pyramid.sort(key=lambda item: item["num"])
                rhist = [r for r in (venus.get("venus_race_history_array") or []) if isinstance(r, dict)]
                gm_preview = {
                    "venus_levels": [v_map.get(9040, 0), v_map.get(9041, 0), v_map.get(9042, 0)],
                    "active_goddess": act_g,
                    "pyramid": pyramid,
                    "gm_race_wins": sum(1 for r in rhist if _as_int(r.get("result_rank"), 99) == 1),
                    "gm_race_total": len(rhist),
                }

        career_out: dict[str, Any] | None = None
        if isinstance(career_src, dict) and int(career_src.get("card_id") or career_src.get("single_mode_chara_id") or 0) > 0:
            cid = str(career_src.get("card_id") or "")
            cid_int = _as_int(career_src.get("card_id"), 0)
            chara_id = cid_int // 100 if cid_int >= 100000 else cid_int
            scen_id = int(career_src.get("scenario_id") or 0)
            career_out = {
                "active": True,
                "single_mode_chara_id": int(career_src.get("single_mode_chara_id") or career_id or 0),
                "card_id": cid,
                "chara_id": chara_id,
                "name": self.chara_name(cid),
                "turn": int(career_src.get("turn") or 0),
                "fans": _as_int(career_src.get("fans"), 0),
                "scenario_id": scen_id,
                "scenario_label": scenario_label(scen_id) if scen_id > 0 else "",
            }
            career_out["parent_g1_wins"] = self._parent_g1_wins(career_src, data, inner)
            if isinstance(inner.get("win_saddle_id_array"), list):
                career_out["won_g1s"] = self._g1_wins(inner)
            stats = {
                name: _as_int(career_src[key], 0)
                for name, key in (
                    ("hp", "vital"), ("max_hp", "max_vital"), ("mood", "motivation"),
                    ("speed", "speed"), ("stamina", "stamina"), ("power", "power"),
                    ("guts", "guts"), ("wit", "wiz"), ("sp", "skill_point"), ("fans", "fans"),
                ) if career_src.get(key) is not None
            }
            if stats:
                career_out["stats"] = stats
            if career_src.get("proper_ground_turf") is not None or career_src.get("proper_distance_short") is not None:
                career_out["aptitudes"] = {
                    "ground": [
                        _as_int(career_src.get("proper_ground_turf"), 1),
                        _as_int(career_src.get("proper_ground_dirt"), 1),
                    ],
                    "distance": [
                        _as_int(career_src.get("proper_distance_short"), 1),
                        _as_int(career_src.get("proper_distance_mile"), 1),
                        _as_int(career_src.get("proper_distance_middle"), 1),
                        _as_int(career_src.get("proper_distance_long"), 1),
                    ],
                    "style": [
                        _as_int(career_src.get("proper_running_style_nige"), 1),
                        _as_int(career_src.get("proper_running_style_senko"), 1),
                        _as_int(career_src.get("proper_running_style_sashi"), 1),
                        _as_int(career_src.get("proper_running_style_oikomi"), 1),
                    ],
                    "source": "wire",
                }
            m_turns = self._parent_chara_routes.get(str(chara_id))
            if isinstance(m_turns, dict) and m_turns:
                career_out["mandatory_turns"] = dict(m_turns)
            raw_sups = career_src.get("support_card_array")
            if isinstance(raw_sups, list) and raw_sups:
                sup_pairs: list[tuple[int, int]] = []
                for idx_s, row in enumerate(raw_sups):
                    if isinstance(row, dict):
                        scid = _as_int(row.get("support_card_id"), 0)
                        pos = _as_int(row.get("position"), idx_s + 1)
                        if scid > 0:
                            sup_pairs.append((pos, scid))
                sup_pairs.sort(key=lambda item: item[0])
                if sup_pairs:
                    career_out["support_card_ids"] = [scid for _, scid in sup_pairs]
            if isinstance(raw_rh, list):
                career_out["race_history"] = wire_race_history
            if gm_preview is not None:
                career_out["gm"] = gm_preview

        return {
            "trainer_name": str(user_info.get("name") or ""),
            "tp": {
                "current": int(tp_info.get("current_tp") or 0),
                "max": int(tp_info.get("max_tp") or 100),
            },
            "clocks": item_count(items, 95),
            "career": career_out,
        }

    def format_account_summary(self, raw_data: dict[str, Any] | None) -> dict[str, Any]:
        if not isinstance(raw_data, dict):
            return {}
        data = unwrap_data(raw_data)
        user_info = data.get("user_info") if isinstance(data.get("user_info"), dict) else {}
        tp_info = data.get("tp_info") if isinstance(data.get("tp_info"), dict) else {}
        rp_info = data.get("rp_info") if isinstance(data.get("rp_info"), dict) else {}
        coin_info = data.get("coin_info") if isinstance(data.get("coin_info"), dict) else {}
        team_user = data.get("team_stadium_user") if isinstance(data.get("team_stadium_user"), dict) else {}
        circle_data = data.get("circle_data") if isinstance(data.get("circle_data"), dict) else {}
        badge_info = data.get("menu_badge_info") if isinstance(data.get("menu_badge_info"), dict) else {}
        common_def = data.get("common_define") if isinstance(data.get("common_define"), dict) else {}
        items = data.get("item_list") or data.get("user_item_array") or []
        raw_vets = data.get("trained_chara_array")
        if not isinstance(raw_vets, list):
            raw_vets = data.get("trained_chara") if isinstance(data.get("trained_chara"), list) else []
        raw_cards = data.get("card_list") if isinstance(data.get("card_list"), list) else []
        raw_supports = data.get("support_card_list") if isinstance(data.get("support_card_list"), list) else []
        carats_free = _as_int(coin_info.get("fcoin"), item_count(items, 43))
        carats_paid = _as_int(coin_info.get("coin"), 0)
        unread_presents = None
        for pk in ("present_num", "no_receive_present_num"):
            if pk in badge_info and badge_info[pk] is not None:
                unread_presents = _as_int(badge_info[pk], 0)
                break
        circle_info = circle_data.get("circle_info") if isinstance(circle_data.get("circle_info"), dict) else {}
        circle_user = circle_data.get("circle_user") if isinstance(circle_data.get("circle_user"), dict) else {}
        circle_id = _as_int(circle_info.get("circle_id") or circle_user.get("circle_id") or circle_data.get("circle_id"), 0)
        return {
            "trainer_name": str(user_info.get("name") or ""),
            "viewer_id": _as_int(user_info.get("viewer_id"), 0),
            "carats_free": carats_free,
            "carats_paid": carats_paid,
            "carats_total": carats_free + carats_paid,
            "monies": item_count(items, 59),
            "support_points": item_count(items, 110),
            "friend_points": item_count(items, 98),
            "club_points": item_count(items, 134),
            "goddess_statues": item_count(items, 115),
            "tp": {
                "current": _as_int(tp_info.get("current_tp"), 0),
                "max": _as_int(tp_info.get("max_tp"), 100),
            },
            "rp": {
                "current": _as_int(rp_info.get("current_rp"), 0),
                "max": _as_int(rp_info.get("max_rp"), 5),
            },
            "clocks": item_count(items, 95),
            "toughness_30": item_count(items, 32),
            "carrot_jelly_mini": item_count(items, 34),
            "carrot_jelly": item_count(items, 35),
            "daily_race_tickets": item_count(items, 96),
            "legend_race_tickets": item_count(items, 97),
            "daily_legend_tickets": item_count(items, 168),
            "trainee_tickets": item_count(items, 41),
            "support_tickets": item_count(items, 111),
            "parfaits": item_count(items, 116),
            "shoes": {
                "sprint": item_count(items, 1),
                "mile": item_count(items, 4),
                "medium": item_count(items, 7),
                "long": item_count(items, 10),
                "dirt": item_count(items, 13),
            },
            "counts": {
                "trainees": len(raw_cards),
                "supports": len(raw_supports),
                "veterans": len(raw_vets),
                "veterans_max": _as_int(
                    user_info.get("max_trained_chara_num")
                    or common_def.get("trained_chara_max_num")
                    or data.get("trained_chara_max_num"),
                    0,
                ),
                "club_id": circle_id,
                "club_name": str(circle_info.get("name") or ""),
                "team_class": _as_int(team_user.get("team_class"), 0),
                "team_best_point": _as_int(team_user.get("best_point"), 0),
            },
            "unread_presents": unread_presents,
        }

    def format_veterans(self, raw_data: dict[str, Any] | None) -> list[dict[str, Any]]:
        if not isinstance(raw_data, dict):
            return []
        data = unwrap_data(raw_data)
        raw_vets = data.get("trained_chara_array")
        if not isinstance(raw_vets, list):
            raw_vets = data.get("trained_chara") if isinstance(data.get("trained_chara"), list) else []
        out: list[dict[str, Any]] = []
        for tc in raw_vets:
            if not isinstance(tc, dict):
                continue
            tid = _as_int(tc.get("trained_chara_id"), 0)
            if tid <= 0:
                continue
            cid = _as_int(tc.get("card_id"), 0)
            stats = [
                _as_int(tc.get("speed"), 0),
                _as_int(tc.get("stamina"), 0),
                _as_int(tc.get("power"), 0),
                _as_int(tc.get("guts"), 0),
                _as_int(tc.get("wiz"), 0),
            ]
            out.append({
                "trained_chara_id": tid,
                "card_id": cid,
                "name": self.chara_name(cid),
                "rank_score": _as_int(tc.get("rank_score"), 0),
                "stats": stats,
                "running_style": _as_int(tc.get("running_style"), 2),
                "proper_distance": [
                    _as_int(tc.get("proper_distance_short"), 1),
                    _as_int(tc.get("proper_distance_mile"), 1),
                    _as_int(tc.get("proper_distance_middle"), 1),
                    _as_int(tc.get("proper_distance_long"), 1),
                ],
                "proper_ground": [
                    _as_int(tc.get("proper_ground_turf"), 1),
                    _as_int(tc.get("proper_ground_dirt"), 1),
                ],
                "skill_count": len(tc.get("skill_array") or []),
            })
        out.sort(key=lambda r: (r["rank_score"], r["trained_chara_id"]), reverse=True)
        return out

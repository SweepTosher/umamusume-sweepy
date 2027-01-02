from __future__ import annotations

import json
import os
import re
import threading
from pathlib import Path
from typing import Any, Collection, Mapping, Sequence

HINT_DISCOUNT = (0, 10, 20, 30, 35, 40)
BRANCH_TOKEN = re.compile(r"(distance_type|running_style)==([1-4])")
PRED_TOKEN = re.compile(r"([a-zA-Z0-9_]+)(==|!=|>=|<=|>|<)(-?\d+)")

FILTER_ROW_WIDTHS: tuple[int, ...] = (14, 4, 2, 4, 2, 4, 4, 4, 2)
FILTER_FULL_MASKS: tuple[int, ...] = tuple((1 << w) - 1 for w in FILTER_ROW_WIDTHS)

_TRACK_IDS: tuple[int, ...] = (
    10001, 10002, 10003, 10004, 10005, 10006, 10007, 10008, 10009, 10010,
    10101, 10103, 10104, 10105,
)
_FILTER_ROW_SPECS: tuple[tuple[str, int, dict[int, int]], ...] = (
    ("track_id", 0, {i: tid for i, tid in enumerate(_TRACK_IDS)}),
    ("distance_type", 1, {0: 1, 1: 2, 2: 3, 3: 4}),
    ("is_basis_distance", 2, {0: 1, 1: 0}),
    ("running_style", 3, {0: 1, 1: 2, 2: 3, 3: 4}),
    ("ground_type", 4, {0: 1, 1: 2}),
    ("weather", 6, {0: 1, 1: 2, 2: 3, 3: 4}),
    ("ground_condition", 7, {0: 1, 1: 2, 2: 3, 3: 4}),
    ("rotation", 8, {0: 1, 1: 2}),
)
_SEASON_BIT_VALS: dict[int, tuple[int, ...]] = {
    0: (1, 5),
    1: (2,),
    2: (3,),
    3: (4,),
}

APTITUDE_DEFAULTS = (
    ("proper_ground_turf", 7),
    ("proper_ground_dirt", 1),
    ("proper_distance_short", 4),
    ("proper_distance_mile", 6),
    ("proper_distance_middle", 7),
    ("proper_distance_long", 6),
    ("proper_running_style_nige", 6),
    ("proper_running_style_senko", 7),
    ("proper_running_style_sashi", 7),
    ("proper_running_style_oikomi", 4),
)
CATALOG_ENV = "SWEEPY_SKILL_CATALOG"
CATALOG_PATH = Path(__file__).resolve().parent / "data" / "skill_catalog.json"
EVO_ENV = "SWEEPY_SKILL_EVO"
EVO_PATH = Path(__file__).resolve().parent / "data" / "skill_evo.json"


def _apt_nd(rank: int) -> tuple[int, int]:
    value = max(1, min(8, int(rank)))
    if value == 1:
        return 7, 10
    if value <= 4:
        return 8, 10
    if value <= 6:
        return 9, 10
    return 11, 10


def _op_match(val: int, op: str, rhs: int) -> bool:
    if op == "==":
        return val == rhs
    if op == "!=":
        return val != rhs
    if op == ">=":
        return val >= rhs
    if op == "<=":
        return val <= rhs
    if op == ">":
        return val > rhs
    if op == "<":
        return val < rhs
    return False


def _clause_req_masks(clause: str) -> tuple[bool, tuple[int, ...]]:
    preds = PRED_TOKEN.findall(clause)
    by_key: dict[str, list[tuple[str, int]]] = {}
    for key, op, rhs_s in preds:
        by_key.setdefault(key, []).append((op, int(rhs_s)))

    req = [0] * 9
    for key, r_idx, bit_to_val in _FILTER_ROW_SPECS:
        if key not in by_key:
            continue
        mask = 0
        for bit, actual_val in bit_to_val.items():
            if all(_op_match(actual_val, op, rhs) for op, rhs in by_key[key]):
                mask |= 1 << bit
        if mask == 0:
            if key == "track_id" and any(
                op == "=="
                and rhs > 0
                and rhs not in bit_to_val.values()
                and all(_op_match(rhs, op2, rhs2) for op2, rhs2 in by_key[key])
                for op, rhs in by_key[key]
            ):
                req[0] = -1
                continue
            return False, (0,) * 9
        req[r_idx] = mask

    if "season" in by_key:
        mask = 0
        for bit, vals in _SEASON_BIT_VALS.items():
            if any(all(_op_match(val, op, rhs) for op, rhs in by_key["season"]) for val in vals):
                mask |= 1 << bit
        if mask == 0:
            return False, (0,) * 9
        req[5] = mask

    return True, tuple(req)


def _compile_filter_clauses(condition_1: Any, condition_2: Any) -> tuple[tuple[int, ...], ...]:
    clauses: list[tuple[int, ...]] = []
    seen: set[tuple[int, ...]] = set()
    any_cond = False
    for raw_cond in (condition_1 or "", condition_2 or ""):
        text = str(raw_cond or "").strip()
        if not text or text == "0":
            continue
        any_cond = True
        for chunk in text.split("@"):
            ok, req = _clause_req_masks(chunk)
            if ok and req not in seen:
                seen.add(req)
                clauses.append(req)
    if not any_cond:
        return ((0,) * 9,)
    return tuple(clauses)


def normalize_filter_masks(raw_masks: Sequence[int] | None) -> tuple[int, ...]:
    if not isinstance(raw_masks, Sequence) or isinstance(raw_masks, (str, bytes)):
        return FILTER_FULL_MASKS
    out = list(FILTER_FULL_MASKS)
    for r_idx, width in enumerate(FILTER_ROW_WIDTHS):
        if r_idx >= len(raw_masks):
            break
        val = raw_masks[r_idx]
        if isinstance(val, bool) or val is None:
            continue
        try:
            iv = int(val)
        except (TypeError, ValueError):
            continue
        full = (1 << width) - 1
        masked = iv & full
        out[r_idx] = masked if masked > 0 else full
    return tuple(out)


def is_full_filter_masks(masks: Sequence[int] | None) -> bool:
    return normalize_filter_masks(masks) == FILTER_FULL_MASKS


def _entry_matches_filter_masks(entry: Mapping[str, Any], masks: tuple[int, ...]) -> bool:
    if masks == FILTER_FULL_MASKS:
        return True
    clauses = entry.get("filter_clauses")
    if not clauses:
        return False
    for req in clauses:
        ok = True
        for r_idx in range(9):
            need = req[r_idx]
            if need < 0:
                if masks[r_idx] != FILTER_FULL_MASKS[r_idx]:
                    ok = False
                    break
            elif need != 0 and (need & masks[r_idx]) == 0:
                ok = False
                break
        if ok:
            return True
    return False


def _branches(condition_1: Any, condition_2: Any) -> tuple[tuple[int, int], ...]:
    branches: list[tuple[int, int]] = []
    for condition in (condition_1 or "", condition_2 or ""):
        text = str(condition or "").strip()
        if not text or text == "0":
            continue
        unconditional = False
        for chunk in text.split("@"):
            distance = 0
            style = 0
            has_predicate = False
            for token in chunk.split("&"):
                match = BRANCH_TOKEN.fullmatch(token.strip())
                if not match:
                    continue
                has_predicate = True
                if match.group(1) == "distance_type" and distance == 0:
                    distance = int(match.group(2))
                elif match.group(1) == "running_style" and style == 0:
                    style = int(match.group(2))
            if not has_predicate:
                unconditional = True
                break
            branches.append((distance, style))
        if unconditional:
            return ()
    return tuple(branches)


def _aptitudes(chara: Mapping[str, Any]) -> list[int]:
    return [
        int(chara[key]) if chara.get(key) is not None else default
        for key, default in APTITUDE_DEFAULTS
    ]


def _score(entry: Mapping[str, Any], apts: list[int]) -> int:
    grade = int(entry["grade_value"])
    branches = entry["branches"]
    if not branches:
        return grade
    best_n = 0
    best_d = 1
    for distance, style in branches:
        n, d = 1, 1
        if 1 <= distance <= 4:
            fn, fd = _apt_nd(apts[1 + distance])
            n *= fn
            d *= fd
        if 1 <= style <= 4:
            fn, fd = _apt_nd(apts[5 + style])
            n *= fn
            d *= fd
        if best_n == 0 or n * best_d > best_n * d:
            best_n, best_d = n, d
    if grade >= 0:
        return (2 * grade * best_n + best_d) // (2 * best_d)
    return -((2 * (-grade) * best_n + best_d) // (2 * best_d))


class SkillShop:
    def __init__(self, payload: Mapping[str, Any], evo_table: Mapping[str, Any] | None = None) -> None:
        self.skills: dict[int, dict[str, Any]] = {}
        self.groups: dict[int, list[dict[str, Any]]] = {}
        self.evo_table: Mapping[str, Any] | None = evo_table
        self._evo_meta: dict[int, dict[str, Any]] = {}
        if isinstance(evo_table, Mapping):
            raw_meta = evo_table.get("evo_meta")
            if isinstance(raw_meta, Mapping):
                for raw_sid, row in raw_meta.items():
                    if not isinstance(row, (list, tuple)) or len(row) < 1:
                        continue
                    try:
                        evo_sid = int(raw_sid)
                    except (TypeError, ValueError):
                        continue
                    cond1 = row[1] if len(row) > 1 else ""
                    cond2 = row[2] if len(row) > 2 else ""
                    self._evo_meta[evo_sid] = {
                        "skill_id": evo_sid,
                        "grade_value": int(row[0]),
                        "branches": _branches(cond1, cond2),
                        "filter_clauses": _compile_filter_clauses(cond1, cond2),
                    }
        self.innate: dict[int, set[int]] = {
            int(card_id): {int(skill_id) for skill_id in skill_ids}
            for card_id, skill_ids in (payload.get("innate") or {}).items()
        }
        self.awakening: dict[int, list[tuple[int, int]]] = {
            int(card_id): [(int(pair[0]), int(pair[1])) for pair in pairs]
            for card_id, pairs in (payload.get("awakening") or {}).items()
        }
        self.names: dict[int, str] = {}
        raw_names = payload.get("names")
        if isinstance(raw_names, Mapping):
            for sid, text in raw_names.items():
                try:
                    sid_i = int(sid)
                except (TypeError, ValueError):
                    continue
                if text:
                    self.names[sid_i] = str(text)
        rows = [row for row in (payload.get("skills") or []) if isinstance(row, (list, tuple))]
        for row in rows:
            skill_id = int(row[0])
            group_id = int(row[2])
            group_rate = int(row[3])
            cond1 = row[6] if len(row) > 6 else ""
            cond2 = row[7] if len(row) > 7 else ""
            entry = {
                "skill_id": skill_id,
                "rarity": int(row[1]),
                "group_id": group_id,
                "group_rate": group_rate,
                "grade_value": int(row[4]),
                "base_cost": int(row[5]),
                "branches": _branches(cond1, cond2),
                "filter_clauses": _compile_filter_clauses(cond1, cond2),
            }
            self.skills[skill_id] = entry
            if entry["grade_value"] > 0 and group_rate >= 1:
                self.groups.setdefault(group_id, []).append(entry)
        for entries in self.groups.values():
            entries.sort(key=lambda item: item["group_rate"])

    def _hints(
        self, chara: Mapping[str, Any]
    ) -> tuple[dict[tuple[int, int], int], dict[int, int]]:
        by_group: dict[tuple[int, int], int] = {}
        by_skill: dict[int, int] = {}
        for tip in chara.get("skill_tips_array") or []:
            if not isinstance(tip, Mapping):
                continue
            level = int(tip.get("level", tip.get("skill_level", tip.get("tips_level", 0))) or 0)
            if "group_id" in tip and "rarity" in tip:
                key = (int(tip["group_id"]), int(tip["rarity"]))
                by_group[key] = max(by_group.get(key, 0), level)
            elif "group_id" in tip:
                key = (int(tip["group_id"]), 1)
                by_group[key] = max(by_group.get(key, 0), level)
            if "skill_id" in tip:
                skill_id = int(tip["skill_id"])
                by_skill[skill_id] = max(by_skill.get(skill_id, 0), level)
        return by_group, by_skill

    def _unlocked_card_skills(self, chara: Mapping[str, Any]) -> set[int]:
        card_id = int(chara.get("card_id") or 0)
        talent_level = int(chara.get("talent_level") or 1)
        unlocked = set(self.innate.get(card_id, ()))
        for need_rank, skill_id in self.awakening.get(card_id, ()):
            if talent_level >= need_rank and skill_id > 0:
                unlocked.add(skill_id)
        return unlocked

    def _shop_context(self, chara: Mapping[str, Any]) -> tuple[
        int,
        list[int],
        dict[int, dict[str, Any]],
        dict[tuple[int, int], int],
        dict[int, int],
        bool,
        set[int],
    ]:
        budget = int(chara.get("skill_point") or 0)
        apts = _aptitudes(chara)
        owned_by_group: dict[int, dict[str, Any]] = {}
        for item in chara.get("skill_array") or []:
            if not isinstance(item, Mapping):
                continue
            entry = self.skills.get(int(item.get("skill_id") or 0))
            if entry:
                prev = owned_by_group.get(entry["group_id"])
                if prev is None or entry["group_rate"] > prev["group_rate"]:
                    owned_by_group[entry["group_id"]] = entry
        hint_group, hint_skill = self._hints(chara)
        effects = {int(value) for value in (chara.get("chara_effect_id_array") or [])}
        fast_learner = (7 in effects) or bool(chara.get("fast_learner", False))
        innate = self._unlocked_card_skills(chara)
        return budget, apts, owned_by_group, hint_group, hint_skill, fast_learner, innate

    @staticmethod
    def _solve_mckp(
        budget: int,
        options: list[list[tuple[int, int, tuple[int, ...]]]],
    ) -> tuple[list[int], int]:
        if budget <= 0 or not options:
            return [], 0
        best = [-1] * (budget + 1)
        best[0] = 0
        parents: list[dict[int, tuple[int, tuple[int, ...]]]] = []
        for group_options in options:
            nxt = list(best)
            choices: dict[int, tuple[int, tuple[int, ...]]] = {}
            for spent in range(budget + 1):
                base = best[spent]
                if base < 0:
                    continue
                for cost, value, sids in group_options:
                    total = spent + cost
                    if total <= budget and base + value > nxt[total]:
                        nxt[total] = base + value
                        choices[total] = (spent, sids)
            best = nxt
            parents.append(choices)
        best_spent = 0
        best_value = 0
        for spent in range(budget + 1):
            if best[spent] > best_value:
                best_value = best[spent]
                best_spent = spent
        if best_value <= 0:
            return [], 0
        chosen: list[int] = []
        current = best_spent
        for index in range(len(options) - 1, -1, -1):
            choice = parents[index].get(current)
            if choice is None:
                continue
            previous, sids = choice
            chosen.extend(reversed(sids))
            current = previous
        chosen.reverse()
        return chosen, best_spent

    def matches_filter(self, skill_id: int, filter_masks: Sequence[int] | None) -> bool:
        masks = normalize_filter_masks(filter_masks)
        entry = self.skills.get(int(skill_id))
        if entry is None:
            return False
        return _entry_matches_filter_masks(entry, masks)

    def _unlocked_evo_by_base(self, chara: Mapping[str, Any]) -> dict[int, list[dict[str, Any]]]:
        table = self.evo_table
        if not isinstance(table, Mapping) or not self._evo_meta:
            return {}
        upgrade_arr = chara.get("skill_upgrade_info_array") or []
        if not isinstance(upgrade_arr, Sequence) or isinstance(upgrade_arr, (str, bytes)) or not upgrade_arr:
            return {}
        desc_map = table.get("desc") or {}
        cond_to_desc = table.get("cond_to_desc") or {}
        groups_map = table.get("groups") or {}
        base_map = table.get("base_skill") or {}
        card_id = int(chara.get("card_id") or 0)
        talent_level = int(chara.get("talent_level") or 0)
        owned_skills = {
            int(s["skill_id"])
            for s in (chara.get("skill_array") or ())
            if isinstance(s, Mapping) and s.get("skill_id") is not None
        }
        prog: dict[int, tuple[int, int]] = {}
        by_desc: dict[int, list[tuple[int, int]]] = {}
        seen_dids: list[int] = []
        for entry in upgrade_arr:
            if not isinstance(entry, Mapping) or entry.get("condition_id") is None:
                continue
            cid_u = int(entry["condition_id"])
            pair = (int(entry.get("current_count") or 0), int(entry.get("total_count") or 1))
            prog[cid_u] = pair
            did_raw = cond_to_desc.get(str(cid_u))
            if did_raw is not None:
                did = int(did_raw)
                if did not in by_desc:
                    seen_dids.append(did)
                by_desc.setdefault(did, []).append(pair)
        out: dict[int, list[dict[str, Any]]] = {}
        for did in seen_dids:
            raw_desc = desc_map.get(str(did))
            if not isinstance(raw_desc, (list, tuple)) or len(raw_desc) < 3:
                continue
            desc_card_id = int(raw_desc[0])
            desc_rank = int(raw_desc[1])
            evo_sid = int(raw_desc[2])
            if card_id > 0 and desc_card_id > 0 and desc_card_id != card_id:
                continue
            if evo_sid <= 0:
                continue
            if talent_level > 0 and talent_level < desc_rank:
                continue
            if evo_sid in owned_skills:
                continue
            evo_entry = self._evo_meta.get(evo_sid)
            if evo_entry is None:
                continue
            base_sid_raw = base_map.get(f"{card_id}:{desc_rank}")
            if base_sid_raw is None or int(base_sid_raw) <= 0:
                continue
            if str(did) in groups_map:
                groups = groups_map.get(str(did))
                if isinstance(groups, Mapping) and groups:
                    valid_groups = [
                        cids
                        for cids in groups.values()
                        if isinstance(cids, Sequence) and not isinstance(cids, (str, bytes)) and cids
                    ]
                    unlocked = bool(valid_groups) and len(valid_groups) == len(groups) and all(
                        any(
                            int(cid_u) in prog
                            and prog[int(cid_u)][1] > 0
                            and prog[int(cid_u)][0] >= prog[int(cid_u)][1]
                            for cid_u in cids
                        )
                        for cids in valid_groups
                    )
                else:
                    unlocked = False
            else:
                desc_pairs = by_desc.get(did, ())
                unlocked = bool(desc_pairs) and all(total > 0 and cur >= total for cur, total in desc_pairs)
            if unlocked:
                out.setdefault(int(base_sid_raw), []).append(evo_entry)
        return out

    def optimal(
        self,
        chara: Mapping[str, Any],
        *,
        filter_masks: Sequence[int] | None = None,
        rejected_skills: Collection[int] | None = None,
    ) -> list[int]:
        budget, apts, owned_by_group, hint_group, hint_skill, fast_learner, innate = self._shop_context(chara)
        if budget <= 0:
            return []
        masks = normalize_filter_masks(filter_masks)
        rejected = {int(s) for s in (rejected_skills or ()) if not isinstance(s, bool)}
        evo_by_base = self._unlocked_evo_by_base(chara)

        def hint_level(entry: Mapping[str, Any]) -> int:
            own = hint_skill.get(int(entry["skill_id"]), 0)
            grouped = hint_group.get((int(entry["group_id"]), int(entry["rarity"])), 0)
            return min(5, max(0, max(own, grouped)))

        def tier_cost(entry: Mapping[str, Any]) -> int:
            discount = min(100, HINT_DISCOUNT[hint_level(entry)] + (10 if fast_learner else 0))
            return max(10, (int(entry["base_cost"]) * (100 - discount)) // 100)

        options: list[list[tuple[int, int, tuple[int, ...]]]] = []
        for entries in self.groups.values():
            owned = owned_by_group.get(entries[0]["group_id"])
            owned_rate = owned["group_rate"] if owned else 0
            if owned_rate < 0:
                continue
            any_hint = any(hint_level(item) > 0 for item in entries)
            any_innate = any(item["skill_id"] in innate for item in entries)
            if not any_hint and not any_innate:
                continue
            old_score = _score(owned, apts) if owned else 0
            group_options: list[tuple[int, int, tuple[int, ...]]] = []
            cumulative = 0
            chain: list[int] = []
            blocked_chain = False
            for entry in entries:
                if entry["group_rate"] <= owned_rate:
                    continue
                sid = int(entry["skill_id"])
                if sid in rejected:
                    blocked_chain = True
                if blocked_chain:
                    break
                cumulative += tier_cost(entry)
                chain.append(sid)
                if entry["rarity"] == 1:
                    legal = any_hint or any_innate
                else:
                    legal = hint_level(entry) > 0 or sid in innate
                if not legal:
                    continue
                evos = evo_by_base.get(sid)
                entry_ok = _entry_matches_filter_masks(entry, masks)
                evo_ok = [ev for ev in evos if _entry_matches_filter_masks(ev, masks)] if evos else []
                if not entry_ok and not evo_ok:
                    continue
                cand_score = _score(entry, apts) if entry_ok else 0
                for ev in evo_ok:
                    cand_score = max(cand_score, _score(ev, apts))
                net = cand_score - old_score
                if net > 0 and cumulative <= budget:
                    group_options.append((cumulative, net, tuple(chain)))
            if group_options:
                options.append(group_options)
        chosen, _ = self._solve_mckp(budget, options)
        return chosen

    def buy_whitelist_first(
        self,
        chara: Mapping[str, Any],
        skill_whitelist: Sequence[int],
        *,
        skill_priorities: Mapping[Any, Any] | None = None,
        rejected_skills: Collection[int] | None = None,
    ) -> tuple[list[int], int]:
        budget, _apts, owned_by_group, hint_group, hint_skill, fast_learner, innate = self._shop_context(chara)
        if budget <= 0 or not skill_whitelist:
            return [], 0
        ordered_raw: list[int] = []
        seen_raw: set[int] = set()
        for raw_sid in skill_whitelist:
            if isinstance(raw_sid, bool):
                continue
            try:
                sid_i = int(raw_sid)
            except (TypeError, ValueError):
                continue
            if sid_i > 0 and sid_i not in seen_raw:
                seen_raw.add(sid_i)
                ordered_raw.append(sid_i)
        if not ordered_raw:
            return [], 0
        prio_map: dict[int, int] = {}
        if isinstance(skill_priorities, Mapping):
            for raw_k, raw_v in skill_priorities.items():
                if isinstance(raw_k, bool) or isinstance(raw_v, bool) or raw_v is None:
                    continue
                try:
                    k_int = int(raw_k)
                    v_int = int(raw_v)
                except (TypeError, ValueError):
                    continue
                if v_int in (1, 2, 3):
                    prio_map[k_int] = v_int
        ranked = sorted(
            enumerate(ordered_raw),
            key=lambda pair: (prio_map.get(pair[1], 2), pair[0]),
        )
        rejected = {int(s) for s in (rejected_skills or ()) if not isinstance(s, bool)}

        def hint_level(entry: Mapping[str, Any]) -> int:
            own = hint_skill.get(int(entry["skill_id"]), 0)
            grouped = hint_group.get((int(entry["group_id"]), int(entry["rarity"])), 0)
            return min(5, max(0, max(own, grouped)))

        def tier_cost(entry: Mapping[str, Any]) -> int:
            discount = min(100, HINT_DISCOUNT[hint_level(entry)] + (10 if fast_learner else 0))
            return max(10, (int(entry["base_cost"]) * (100 - discount)) // 100)

        rem_budget = budget
        total_spent = 0
        chosen: list[int] = []
        chosen_set: set[int] = set()
        for _idx, sid in ranked:
            target = self.skills.get(sid)
            if target is None:
                continue
            gid = int(target["group_id"])
            entries = self.groups.get(gid)
            if not entries:
                continue
            owned = owned_by_group.get(gid)
            owned_rate = int(owned["group_rate"]) if owned else 0
            target_rate = int(target["group_rate"])
            if owned_rate < 0 or target_rate <= owned_rate:
                continue
            any_hint = any(hint_level(item) > 0 for item in entries)
            any_innate = any(int(item["skill_id"]) in innate for item in entries)
            if not any_hint and not any_innate:
                continue
            if int(target["rarity"]) == 1:
                legal = any_hint or any_innate
            else:
                legal = hint_level(target) > 0 or sid in innate
            if not legal:
                continue
            chain: list[int] = []
            chain_cost = 0
            blocked = False
            for entry in entries:
                e_rate = int(entry["group_rate"])
                if e_rate <= owned_rate:
                    continue
                if e_rate > target_rate:
                    break
                e_sid = int(entry["skill_id"])
                if e_sid in rejected:
                    blocked = True
                    break
                chain_cost += tier_cost(entry)
                chain.append(e_sid)
            if blocked or not chain or chain[-1] != sid or chain_cost > rem_budget:
                continue
            for c_sid in chain:
                if c_sid not in chosen_set:
                    chosen_set.add(c_sid)
                    chosen.append(c_sid)
            rem_budget -= chain_cost
            total_spent += chain_cost
            owned_by_group[gid] = target
            if rem_budget <= 0:
                break
        return chosen, total_spent

    def plan_terminal_skills(
        self,
        chara: Mapping[str, Any],
        *,
        purchase_mode: str = "auto",
        filter_masks: Sequence[int] | None = None,
        skill_whitelist: Sequence[int] | None = None,
        skill_priorities: Mapping[Any, Any] | None = None,
        skill_blacklist: Collection[int] | None = None,
        fallback_scoremax: bool = True,
        rejected_skills: Collection[int] | None = None,
    ) -> list[int]:
        mode = str(purchase_mode or "auto").strip().lower()
        if mode == "manual":
            return []
        base_rejected = {int(s) for s in (rejected_skills or ()) if not isinstance(s, bool)}
        auto_rejected = set(base_rejected)
        for s in skill_blacklist or ():
            if not isinstance(s, bool):
                try:
                    si = int(s)
                except (TypeError, ValueError):
                    continue
                if si > 0:
                    auto_rejected.add(si)
        if mode == "auto":
            if not fallback_scoremax:
                return []
            return self.optimal(
                chara,
                filter_masks=filter_masks,
                rejected_skills=auto_rejected,
            )
        if mode == "whitelist":
            wl_chosen, spent = self.buy_whitelist_first(
                chara,
                skill_whitelist or (),
                skill_priorities=skill_priorities,
                rejected_skills=base_rejected,
            )
            if not fallback_scoremax:
                return wl_chosen
            rem_budget = max(0, int(chara.get("skill_point") or 0) - spent)
            if rem_budget <= 0:
                return wl_chosen
            if not wl_chosen:
                return self.optimal(
                    chara,
                    filter_masks=filter_masks,
                    rejected_skills=auto_rejected,
                )
            rem_chara = dict(chara)
            rem_chara["skill_point"] = rem_budget
            existing = list(chara.get("skill_array") or [])
            existing.extend({"skill_id": sid, "level": 1} for sid in wl_chosen)
            rem_chara["skill_array"] = existing
            extra = self.optimal(
                rem_chara,
                filter_masks=filter_masks,
                rejected_skills=auto_rejected,
            )
            seen = set(wl_chosen)
            combined = list(wl_chosen)
            for sid in extra:
                if sid not in seen:
                    seen.add(sid)
                    combined.append(sid)
            return combined
        return []

    def skill_meta_map(self) -> dict[str, list[int]]:
        return {
            str(sid): [int(entry["base_cost"]), int(entry["grade_value"])]
            for sid, entry in self.skills.items()
        }

    def skill_name(self, skill_id: int) -> str:
        return self.names.get(int(skill_id), str(skill_id))


_cache_lock = threading.RLock()
_shop_cache: dict[tuple[str, tuple[int, int, int], str, tuple[int, int, int]], SkillShop] = {}
_evo_cache: dict[tuple[str, tuple[int, int, int]], dict[str, Any]] = {}


def _file_sig(path: Path) -> tuple[int, int, int]:
    try:
        st = path.stat()
        return (int(st.st_mtime_ns), int(st.st_size), int(getattr(st, "st_ino", 0)))
    except OSError:
        return (0, 0, 0)


def clear_skill_shop_caches() -> None:
    with _cache_lock:
        _shop_cache.clear()
        _evo_cache.clear()


def catalog_path() -> Path:
    override = (os.environ.get(CATALOG_ENV) or "").strip()
    if override:
        return Path(os.path.expanduser(override))
    from sweepy.catalog_store import resolve_catalog_file

    resolved = resolve_catalog_file("skill_catalog.json")
    return resolved if resolved.is_file() else CATALOG_PATH


def evo_path() -> Path:
    override = (os.environ.get(EVO_ENV) or "").strip()
    if override:
        return Path(os.path.expanduser(override))
    from sweepy.catalog_store import resolve_catalog_file

    resolved = resolve_catalog_file("skill_evo.json")
    return resolved if resolved.is_file() else EVO_PATH


def _resolve_shop_paths() -> tuple[Path, Path]:
    c_override = (os.environ.get(CATALOG_ENV) or "").strip()
    e_override = (os.environ.get(EVO_ENV) or "").strip()
    from sweepy.catalog_store import get_active_catalog_store

    store = get_active_catalog_store()
    overlay = store.active if store is not None else None
    if c_override:
        c_path = Path(os.path.expanduser(c_override))
    else:
        cand = overlay.files.get("skill_catalog.json") if overlay is not None else None
        c_path = cand if (cand is not None and not cand.is_symlink() and cand.is_file()) else CATALOG_PATH
    if e_override:
        e_path = Path(os.path.expanduser(e_override))
    else:
        cand = overlay.files.get("skill_evo.json") if overlay is not None else None
        e_path = cand if (cand is not None and not cand.is_symlink() and cand.is_file()) else EVO_PATH
    return c_path, e_path


def terminal_skill_shop() -> SkillShop | None:
    c_path, e_path = _resolve_shop_paths()
    c_sig = _file_sig(c_path)
    e_sig = _file_sig(e_path)
    key = (str(c_path), c_sig, str(e_path), e_sig)
    with _cache_lock:
        cached = _shop_cache.get(key)
        if cached is not None:
            return cached
    if c_sig[1] <= 0:
        return None
    shop: SkillShop | None = None
    try:
        payload = json.loads(c_path.read_text(encoding="utf-8"))
        if isinstance(payload, Mapping):
            shop = SkillShop(payload, _load_evo_table(e_path))
    except (OSError, ValueError, TypeError, KeyError, IndexError, AttributeError):
        return None
    if shop is not None:
        with _cache_lock:
            _shop_cache[key] = shop
    return shop


def _load_evo_table(path_override: Path | None = None) -> dict[str, Any] | None:
    path = path_override if path_override is not None else evo_path()
    sig = _file_sig(path)
    key = (str(path), sig)
    with _cache_lock:
        cached = _evo_cache.get(key)
        if cached is not None:
            return cached
    if sig[1] <= 0:
        return None
    table: dict[str, Any] | None = None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(payload, Mapping):
            table = dict(payload)
    except (OSError, ValueError, TypeError):
        return None
    if table is not None:
        with _cache_lock:
            _evo_cache[key] = table
    return table


def resolve_terminal_evolutions(chara: Mapping[str, Any] | None) -> list[int]:
    if not isinstance(chara, Mapping):
        return []
    upgrade_arr = chara.get("skill_upgrade_info_array") or []
    if not isinstance(upgrade_arr, Sequence) or isinstance(upgrade_arr, (str, bytes)) or not upgrade_arr:
        return []
    table = _load_evo_table()
    if not isinstance(table, Mapping):
        return []
    desc_map = table.get("desc") or {}
    cond_to_desc = table.get("cond_to_desc") or {}
    groups_map = table.get("groups") or {}
    base_map = table.get("base_skill") or {}

    owned_skills = {
        int(s["skill_id"])
        for s in (chara.get("skill_array") or ())
        if isinstance(s, Mapping) and s.get("skill_id") is not None
    }
    card_id = int(chara.get("card_id") or 0)
    talent_level = int(chara.get("talent_level") or 0)

    prog: dict[int, tuple[int, int]] = {}
    by_desc: dict[int, list[tuple[int, int]]] = {}
    seen_dids: list[int] = []
    for entry in upgrade_arr:
        if not isinstance(entry, Mapping) or entry.get("condition_id") is None:
            continue
        cid_u = int(entry["condition_id"])
        pair = (int(entry.get("current_count") or 0), int(entry.get("total_count") or 1))
        prog[cid_u] = pair
        did_raw = cond_to_desc.get(str(cid_u))
        if did_raw is not None:
            did = int(did_raw)
            if did not in by_desc:
                seen_dids.append(did)
            by_desc.setdefault(did, []).append(pair)

    evo_cands: list[int] = []
    seen_bases: set[int] = set()
    for did in seen_dids:
        raw_desc = desc_map.get(str(did))
        if not isinstance(raw_desc, (list, tuple)) or len(raw_desc) < 3:
            continue
        desc_card_id = int(raw_desc[0])
        desc_rank = int(raw_desc[1])
        evo_sid = int(raw_desc[2])
        if card_id > 0 and desc_card_id > 0 and desc_card_id != card_id:
            continue
        if evo_sid <= 0:
            continue
        if talent_level > 0 and talent_level < desc_rank:
            continue
        if evo_sid in owned_skills or evo_sid in evo_cands:
            continue
        base_sid = base_map.get(f"{card_id}:{desc_rank}")
        if base_sid is None:
            continue
        base_sid_int = int(base_sid)
        if base_sid_int <= 0 or base_sid_int not in owned_skills or base_sid_int in seen_bases:
            continue
        if str(did) in groups_map:
            groups = groups_map.get(str(did))
            if isinstance(groups, Mapping) and groups:
                valid_groups = [
                    cids
                    for cids in groups.values()
                    if isinstance(cids, Sequence) and not isinstance(cids, (str, bytes)) and cids
                ]
                unlocked = bool(valid_groups) and len(valid_groups) == len(groups) and all(
                    any(
                        int(cid_u) in prog
                        and prog[int(cid_u)][1] > 0
                        and prog[int(cid_u)][0] >= prog[int(cid_u)][1]
                        for cid_u in cids
                    )
                    for cids in valid_groups
                )
            else:
                unlocked = False
        else:
            desc_pairs = by_desc.get(did, ())
            unlocked = bool(desc_pairs) and all(total > 0 and cur >= total for cur, total in desc_pairs)
        if unlocked:
            seen_bases.add(base_sid_int)
            evo_cands.append(evo_sid)
    return evo_cands


def terminal_skill_meta() -> dict[str, list[int]]:
    shop = terminal_skill_shop()
    if shop is None:
        return {}
    return shop.skill_meta_map()


def terminal_skill_name(skill_id: int) -> str:
    shop = terminal_skill_shop()
    if shop is None:
        return str(skill_id)
    return shop.skill_name(skill_id)


def terminal_skill_bundle(
    chara: Mapping[str, Any] | None,
    *,
    purchase_mode: str = "auto",
    filter_masks: Sequence[int] | None = None,
    skill_whitelist: Sequence[int] | None = None,
    skill_priorities: Mapping[Any, Any] | None = None,
    skill_blacklist: Collection[int] | None = None,
    fallback_scoremax: bool = True,
    rejected_skills: Collection[int] | None = None,
) -> list[dict[str, int]]:
    if not isinstance(chara, Mapping):
        return []
    shop = terminal_skill_shop()
    if shop is None:
        return []
    try:
        chosen = shop.plan_terminal_skills(
            chara,
            purchase_mode=purchase_mode,
            filter_masks=filter_masks,
            skill_whitelist=skill_whitelist,
            skill_priorities=skill_priorities,
            skill_blacklist=skill_blacklist,
            fallback_scoremax=fallback_scoremax,
            rejected_skills=rejected_skills,
        )
    except (KeyError, ValueError, TypeError):
        return []
    return [{"skill_id": int(skill_id), "level": 1} for skill_id in chosen]

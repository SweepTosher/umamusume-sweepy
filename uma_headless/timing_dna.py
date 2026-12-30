from __future__ import annotations

import json
import math
import os
import random
import secrets
import threading
import time
from pathlib import Path
from typing import Iterable

HARD_CALL_FLOOR_SECONDS = 0.14
DISABLED_SCHEDULER_YIELD_SECONDS = 0.001

_BASE_DELAYS: dict[str, tuple[float, float, float]] = {
    "load_index": (0.95, 7.50, 2.35),
    "load_career": (0.55, 4.20, 1.35),
    "pre_single_mode": (1.10, 6.80, 2.15),
    "start_career": (1.20, 5.40, 2.10),
    "start_session": (0.45, 2.60, 0.95),
    "pre_signup": (0.55, 3.20, 1.05),
    "signup": (0.55, 3.20, 1.05),
    "check_event": (0.42, 2.40, 0.92),
    "check_event_choice": (1.15, 4.80, 2.25),
    "continue": (1.75, 5.50, 2.95),
    "exec_command": (1.60, 9.50, 3.10),
    "finish_career": (1.55, 5.60, 2.85),
    "factor_select": (1.40, 5.20, 2.60),
    "gain_skills": (2.80, 34.0, 7.50),
    "read_info": (0.95, 5.80, 2.10),
    "recovery_trainer_point": (0.65, 3.40, 1.25),
    "multi_item_exchange": (2.20, 9.50, 4.40),
    "multi_item_use": (1.60, 6.80, 3.10),
    "minigame_end": (14.5, 36.0, 22.5),
    "race_end": (1.20, 3.90, 2.05),
    "race_entry": (0.95, 4.20, 1.85),
    "change_running_style": (0.65, 2.60, 1.20),
    "reserve_race": (1.40, 5.40, 2.65),
    "race_out": (1.45, 5.40, 2.65),
    "race_start": (1.25, 4.80, 2.25),
    "spirit_use": (1.10, 3.80, 1.95),
    "master_square": (1.10, 4.10, 2.00),
    "live_start": (1.05, 3.60, 1.85),
    "trained_chara_load": (0.75, 2.90, 1.40),
    "present_index": (0.85, 3.40, 1.65),
    "present_receive_all": (1.10, 4.20, 2.10),
    "mission_index": (0.85, 3.40, 1.60),
    "mission_receive": (1.05, 4.00, 1.95),
    "daily_race_index": (0.95, 3.60, 1.75),
    "daily_race_skip": (1.75, 5.60, 2.95),
    "daily_race_entry": (1.10, 4.10, 2.05),
    "daily_race_reflect": (0.80, 2.70, 1.35),
    "daily_race_start": (1.55, 4.80, 2.55),
    "daily_race_replay_check": (1.75, 5.20, 2.85),
    "daily_legend_race_index": (1.00, 3.60, 1.80),
    "daily_legend_race_entry": (1.45, 4.60, 2.40),
    "daily_legend_race_reflect": (0.85, 2.60, 1.40),
    "daily_legend_race_start": (1.55, 4.60, 2.50),
    "daily_legend_race_replay_check": (1.80, 5.40, 2.95),
    "team_stadium_index": (1.10, 3.80, 1.90),
    "team_stadium_opponent_list": (1.45, 4.90, 2.55),
    "team_stadium_decide_frame_order": (1.40, 4.60, 2.40),
    "team_stadium_start": (1.70, 5.00, 2.75),
    "team_stadium_replay_check": (0.90, 3.10, 1.60),
    "team_stadium_all_race_end": (1.65, 5.10, 2.70),
    "circle_room_enter": (1.20, 4.10, 2.15),
    "circle_get_request_data": (0.80, 3.00, 1.50),
    "circle_send_item_request": (1.35, 4.50, 2.35),
    "circle_donate_multiple": (1.15, 3.90, 2.00),
    "circle_receive": (0.90, 3.00, 1.60),
}

_PATH_TO_PACING_KEY: dict[str, str] = {
    "load/index": "load_index",
    "read_info/index": "read_info",
    "pre_single_mode/index": "pre_single_mode",
    "tool/start_session": "start_session",
    "tool/pre_signup": "pre_signup",
    "tool/signup": "signup",
    "user/recovery_trainer_point": "recovery_trainer_point",
    "item/use_recovery_item": "recovery_trainer_point",
    "trained_chara/load": "trained_chara_load",
    "present/index": "present_index",
    "present/receive_all": "present_receive_all",
    "mission/index": "mission_index",
    "mission/receive": "mission_receive",
    "daily_race/index": "daily_race_index",
    "daily_race_skip/race_skip": "daily_race_skip",
    "daily_race/race_entry": "daily_race_entry",
    "daily_race/reflect_item_effect": "daily_race_reflect",
    "daily_race/race_start": "daily_race_start",
    "daily_race/resume": "daily_race_index",
    "daily_race/replay_check": "daily_race_replay_check",
    "daily_legend_race/index": "daily_legend_race_index",
    "daily_legend_race/race_entry": "daily_legend_race_entry",
    "daily_legend_race/reflect_item_effect": "daily_legend_race_reflect",
    "daily_legend_race/race_start": "daily_legend_race_start",
    "daily_legend_race/resume": "daily_legend_race_index",
    "daily_legend_race/replay_check": "daily_legend_race_replay_check",
    "team_stadium/index": "team_stadium_index",
    "team_stadium/opponent_list": "team_stadium_opponent_list",
    "team_stadium/decide_frame_order": "team_stadium_decide_frame_order",
    "team_stadium/start": "team_stadium_start",
    "team_stadium/replay_check": "team_stadium_replay_check",
    "team_stadium/all_race_end": "team_stadium_all_race_end",
    "circle/room_enter": "circle_room_enter",
    "circle_item_request/get_request_data": "circle_get_request_data",
    "circle_chat/send_item_request": "circle_send_item_request",
    "circle_item_request/donate": "circle_donate_multiple",
    "circle_item_request/receive": "circle_receive",
}

_SCENARIO_ALIASES: dict[str, str] = {
    "start": "start_career",
    "load": "load_career",
    "finish": "finish_career",
    "race_continue": "continue",
    "venus_race_entry": "race_entry",
    "venus_race_start": "race_start",
    "venus_race_end": "race_end",
    "venus_race_out": "race_out",
    "venus_race_continue": "continue",
}

_TASK_PREF_KEYS: tuple[str, ...] = (
    "daily_races",
    "daily_legend_race",
    "club",
    "team_stadium",
)


def _load_or_create_seed(seed_path: Path) -> int:
    resolved = Path(os.path.abspath(os.path.expanduser(os.fspath(seed_path))))
    if not resolved.exists():
        resolved.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        generated = secrets.randbelow(9_000_000) + 1_000_000
        raw = f"{generated}\n".encode("ascii")
        temp = resolved.parent / f".{resolved.name}.{os.getpid()}.{secrets.token_hex(6)}.tmp"
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        fd: int | None = None
        try:
            fd = os.open(temp, flags, 0o600)
            os.write(fd, raw)
            os.fsync(fd)
            os.close(fd)
            fd = None
            os.replace(temp, resolved)
            if os.name == "posix":
                os.chmod(resolved, 0o600)
        except BaseException:
            if fd is not None:
                os.close(fd)
            if temp.exists():
                temp.unlink(missing_ok=True)
            raise

    text = resolved.read_text(encoding="utf-8").strip()
    if not text or not text.isdigit():
        raise ValueError(f"Invalid .timing_dna seed in {resolved}")
    seed = int(text)
    if not (1_000_000 <= seed <= 9_999_999):
        raise ValueError(f"Timing DNA seed {seed} must be a 7-digit integer")
    return seed


class TimingDNA:
    def __init__(
        self,
        seed_path: Path | str,
        *,
        disabled: bool = False,
        turn_min: float = 2.5,
        turn_max: float = 5.0,
    ) -> None:
        self.seed_path = Path(seed_path)
        self.seed = _load_or_create_seed(self.seed_path)
        self._lock = threading.RLock()

        persona_rng = random.Random(self.seed)
        self._USER_SIGMA = persona_rng.uniform(0.18, 0.34)
        self._USER_SPEED_SHIFT = persona_rng.uniform(0.84, 1.18)
        self._USER_TAIL_TAU = persona_rng.uniform(0.16, 0.52)
        self._USER_AUTOCORR_PHI = persona_rng.uniform(0.55, 0.82)
        self._USER_FATIGUE_SLOPE = persona_rng.uniform(0.04, 0.16)
        self._USER_DISTRACTION_CHANCE = persona_rng.uniform(0.014, 0.052)
        self._USER_DISTRACTION_MIN = persona_rng.uniform(1.8, 3.8)
        self._USER_DISTRACTION_MAX = persona_rng.uniform(6.5, 13.5)
        self._USER_TAP_BIAS_X = persona_rng.uniform(-24.0, 24.0)
        self._USER_TAP_BIAS_Y = persona_rng.uniform(-12.0, 12.0)
        self._USER_TAP_SIGMA_X = persona_rng.uniform(44.0, 68.0)
        self._USER_TAP_SIGMA_Y = persona_rng.uniform(22.0, 38.0)

        self._ENDPOINT_SHIFTS: dict[str, float] = {}
        for ep in _BASE_DELAYS:
            self._ENDPOINT_SHIFTS[ep] = persona_rng.uniform(0.82, 1.22)

        self._USER_TASK_PREFS: dict[str, float] = {}
        for task in _TASK_PREF_KEYS:
            self._USER_TASK_PREFS[task] = persona_rng.uniform(-0.35, 0.35)

        self.session_seed = secrets.randbits(64)
        self._rng = random.Random(self.session_seed)
        self._session_tempo = self._rng.uniform(0.86, 1.18)
        self._session_sigma_mult = self._rng.uniform(0.85, 1.20)
        self._session_distraction_mult = self._rng.uniform(0.65, 1.55)
        self._session_tap_shift_x = self._rng.uniform(-10.0, 10.0)
        self._session_tap_shift_y = self._rng.uniform(-6.0, 6.0)
        self._session_ep_jitter: dict[str, float] = {
            ep: self._rng.uniform(0.90, 1.12) for ep in _BASE_DELAYS
        }
        self._session_actions = 0
        self._last_sample_mono = time.monotonic()

        self._run_kind = "session"
        self._run_tempo = 1.0
        self._run_tail_mult = 1.0
        self._run_phase_slope = 0.0
        self._run_actions = 0
        self._flow_z = 0.0
        self._flow_phi = self._USER_AUTOCORR_PHI
        self._cooldown_until_action = 0
        self.begin_run("session")

        self.disabled = bool(disabled)
        self.turn_min = float(turn_min)
        self.turn_max = float(turn_max)

    def begin_run(self, kind: str = "career") -> None:
        with self._lock:
            self._rng.seed(secrets.randbits(64) ^ self._rng.getrandbits(64))
            self._run_kind = str(kind or "career")
            self._run_tempo = self._rng.uniform(0.88, 1.14)
            self._run_tail_mult = self._rng.uniform(0.75, 1.35)
            self._run_phase_slope = self._rng.uniform(0.03, 0.14)
            self._run_actions = 0
            self._flow_z = self._rng.gauss(0.0, 0.55)
            self._flow_phi = max(
                0.42,
                min(0.88, self._USER_AUTOCORR_PHI + self._rng.uniform(-0.10, 0.10)),
            )
            self._cooldown_until_action = 0

    def _step_flow_locked(self) -> float:
        now = time.monotonic()
        idle_s = now - self._last_sample_mono
        self._last_sample_mono = now
        if idle_s > 25.0:
            self._flow_z *= math.exp(-idle_s / 90.0)
            self._session_actions = max(0, int(self._session_actions * 0.7))
        self._session_actions += 1
        self._run_actions += 1
        innovation_scale = math.sqrt(max(0.0, 1.0 - self._flow_phi * self._flow_phi))
        self._flow_z = self._flow_phi * self._flow_z + innovation_scale * self._rng.gauss(0.0, 1.0)
        self._flow_z = max(-2.2, min(2.2, self._flow_z))
        return self._flow_z

    def _fatigue_multiplier_locked(self) -> float:
        sess_drift = self._USER_FATIGUE_SLOPE * (1.0 - math.exp(-self._session_actions / 160.0))
        run_drift = (self._run_phase_slope * 0.5) * (1.0 - math.exp(-self._run_actions / 70.0))
        return 1.0 + sess_drift + run_drift

    def _sample_ex_lognormal_locked(
        self,
        base_min: float,
        base_max: float,
        base_mean: float,
        *,
        ep_shift: float = 1.0,
        context_scale: float = 1.0,
        allow_distraction: bool = True,
    ) -> float:
        z = self._step_flow_locked()
        fatigue = self._fatigue_multiplier_locked()
        combined_shift = (
            self._USER_SPEED_SHIFT
            * self._session_tempo
            * self._run_tempo
            * ep_shift
            * fatigue
            * max(0.35, min(2.5, context_scale))
        )
        flow_mult = math.exp(0.26 * z)
        target = max(0.06, base_mean * combined_shift * flow_mult)
        sigma = max(0.14, min(0.42, self._USER_SIGMA * self._session_sigma_mult))
        mu = math.log(target) - (sigma * sigma) / 2.0
        core = self._rng.lognormvariate(mu, sigma)

        tau = max(0.03, base_mean * combined_shift * 0.14 * self._USER_TAIL_TAU * self._run_tail_mult)
        tail = self._rng.expovariate(1.0 / tau) * 0.45
        dt = core + tail

        lo = max(0.08, base_min * min(1.05, combined_shift * 0.85))
        hi = max(lo + 0.15, base_max * max(1.0, combined_shift * 1.15))
        dt = max(lo, min(hi, dt))

        if allow_distraction and self._run_actions >= self._cooldown_until_action:
            chance = (
                self._USER_DISTRACTION_CHANCE
                * self._session_distraction_mult
                * (1.0 + 0.4 * (fatigue - 1.0))
            )
            if self._rng.random() < chance:
                lapse = self._rng.uniform(self._USER_DISTRACTION_MIN, self._USER_DISTRACTION_MAX)
                lapse *= self._rng.uniform(0.75, 1.35)
                dt += lapse
                self._cooldown_until_action = self._run_actions + self._rng.randint(4, 11)
        return dt

    @staticmethod
    def pacing_name(endpoint: str) -> str:
        clean = str(endpoint or "").strip().strip("/")
        if clean in _BASE_DELAYS:
            return clean
        if clean in _PATH_TO_PACING_KEY:
            return _PATH_TO_PACING_KEY[clean]
        prefix, sep, op = clean.rpartition("/")
        if sep and prefix in {"single_mode", "single_mode_team", "single_mode_live", "single_mode_free", "single_mode_venus"}:
            if op in _SCENARIO_ALIASES:
                return _SCENARIO_ALIASES[op]
            return op
        return clean.rsplit("/", 1)[-1]

    def sample_endpoint_delay(
        self,
        endpoint: str,
        *,
        streak: int = 0,
        item_count: int = 1,
        scale: float = 1.0,
        allow_distraction: bool = True,
        ignore_disabled: bool = False,
    ) -> float:
        if self.disabled and not ignore_disabled:
            return 0.0
        key = self.pacing_name(endpoint)
        with self._lock:
            if key not in _BASE_DELAYS:
                return self._sample_ex_lognormal_locked(
                    0.22,
                    1.45,
                    0.55,
                    ep_shift=1.0,
                    context_scale=scale,
                    allow_distraction=False,
                )
            real_min, real_max, real_avg = _BASE_DELAYS[key]
            ep_shift = self._ENDPOINT_SHIFTS.get(key, 1.0) * self._session_ep_jitter.get(key, 1.0)
            ctx = float(scale)

            if key == "gain_skills" and item_count > 0:
                n = min(16, int(item_count))
                real_min = max(2.2, 1.8 + 0.45 * n)
                real_avg = min(24.0, 3.6 + 1.35 * n)
                real_max = min(36.0, real_avg * 1.85)
            elif key == "minigame_end" and item_count > 0:
                bonus = min(6.0, 0.55 * int(item_count))
                real_avg += bonus
                real_max += bonus * 1.2

            if streak > 0:
                if key == "check_event":
                    ctx *= max(0.62, 0.88 ** min(streak, 5))
                elif key == "master_square":
                    ctx *= max(0.52, 0.62 if streak == 1 else 0.56)
                elif key in ("circle_donate_multiple", "team_stadium_replay_check"):
                    ctx *= max(0.64, 0.86 ** min(streak, 4))
                else:
                    ctx *= max(0.75, 0.90 ** min(streak, 3))

            return self._sample_ex_lognormal_locked(
                real_min,
                real_max,
                real_avg,
                ep_shift=ep_shift,
                context_scale=ctx,
                allow_distraction=allow_distraction,
            )

    def sample_turn_delay(
        self,
        *,
        turn: int = 0,
        low_energy: bool = False,
        after_failure: bool = False,
    ) -> float:
        if self.disabled:
            return 0.0
        t_min = min(self.turn_min, self.turn_max)
        t_max = max(self.turn_min, self.turn_max)
        if t_max <= 0.0:
            return 0.0
        span = max(0.15, t_max - t_min)
        with self._lock:
            phase_scale = 1.0
            if turn > 0:
                if turn <= 24:
                    phase_scale = 0.93
                elif turn in (37, 38, 39, 40, 61, 62, 63, 64):
                    phase_scale = 1.14
                elif turn >= 55:
                    phase_scale = 1.09
            if low_energy:
                phase_scale *= 1.08

            base_mean = ((t_min + t_max) / 2.0) + self._rng.uniform(-0.10, 0.10) * span
            ep_shift = self._ENDPOINT_SHIFTS.get("exec_command", 1.0) * self._session_ep_jitter.get("exec_command", 1.0)
            dt = self._sample_ex_lognormal_locked(
                max(0.25, t_min * 0.65),
                max(t_max * 2.4, t_min + 1.5),
                max(0.25, base_mean),
                ep_shift=ep_shift,
                context_scale=phase_scale,
                allow_distraction=True,
            )
            if after_failure:
                dt += self._rng.uniform(0.75, 2.25)
            return min(max(t_max * 4.5, t_max + 12.0), max(t_min * 0.45, dt))

    def sample_browse_pause(
        self,
        lo: float = 1.3,
        hi: float = 4.2,
        *,
        ignore_disabled: bool = False,
    ) -> float:
        if self.disabled and not ignore_disabled:
            return 0.0
        low = max(0.15, min(lo, hi))
        high = max(low + 0.1, max(lo, hi))
        mean = low + (high - low) * 0.42
        with self._lock:
            return self._sample_ex_lognormal_locked(
                low,
                high * 1.45,
                mean,
                ep_shift=1.0,
                context_scale=1.0,
                allow_distraction=True,
            )

    def sample_retry_delay(self, base_min: float, base_max: float) -> float:
        if self.disabled:
            return min(base_min, base_max) * 0.25
        low = max(0.05, min(base_min, base_max))
        high = max(low + 0.05, max(base_min, base_max))
        with self._lock:
            return self._rng.uniform(low, high)

    def sample_error_retry_delay(
        self,
        kind: str = "dialog",
        attempt: int = 0,
        *,
        retry_after: float | None = None,
        ignore_disabled: bool = False,
    ) -> float:
        idx = max(0, int(attempt))
        mode = str(kind or "dialog").strip().lower()
        ra = 0.0
        if retry_after is not None and not isinstance(retry_after, bool):
            try:
                seconds = float(retry_after)
                if math.isfinite(seconds):
                    ra = max(0.0, seconds)
            except (TypeError, ValueError):
                ra = 0.0
        if self.disabled and not ignore_disabled:
            if mode == "cooltime":
                base = min(1.8, 0.35 + 0.25 * min(idx, 5))
            elif mode in ("day_change", "session"):
                base = min(2.5, 0.55 * (1.5 ** min(idx, 3)))
            elif mode in ("version", "ticket"):
                base = min(1.2, 0.25 + 0.15 * min(idx, 3))
            else:
                base = min(4.0, 0.45 * (1.6 ** min(idx, 4)))
            return max(base, ra)
        with self._lock:
            if mode == "cooltime":
                mean = min(8.5, 1.15 * (1.58 ** min(idx, 5)))
                lo = max(1.02, mean * 0.78)
                hi = min(12.0, mean * 1.95)
            elif mode in ("day_change", "session"):
                mean = min(14.0, 2.95 * (1.65 ** min(idx, 3)))
                lo = max(1.85, mean * 0.68)
                hi = min(22.0, mean * 1.70)
            elif mode in ("version", "ticket"):
                mean = min(5.5, 1.35 * (1.50 ** min(idx, 2)))
                lo = max(0.85, mean * 0.68)
                hi = min(7.5, mean * 1.65)
            else:
                mean = min(18.0, 2.55 * (1.72 ** min(idx, 4)))
                lo = max(1.55, mean * 0.68)
                hi = min(30.0, mean * 1.75)
            dt = self._sample_ex_lognormal_locked(
                lo,
                hi,
                mean,
                ep_shift=1.0,
                context_scale=1.0,
                allow_distraction=False,
            )
            dt = max(lo, min(hi, dt))
            if ra > 0.0:
                dt = max(dt, ra + self._rng.uniform(0.55, 1.85))
            return dt

    def remaining_wait(self, target_seconds: float, last_call_ts: float | None, *, min_micro: float = 0.0) -> float:
        if self.disabled or target_seconds <= 0.0:
            return 0.0
        if last_call_ts is None or last_call_ts <= 0.0:
            return float(target_seconds)
        elapsed = max(0.0, time.monotonic() - float(last_call_ts))
        rem = float(target_seconds) - elapsed
        if rem > 0.0:
            return rem
        if min_micro > 0.0:
            with self._lock:
                return self._rng.uniform(min_micro * 0.65, min_micro * 1.45)
        return 0.0

    def order_tasks(self, tasks: Iterable[str], *, humanize: bool = True) -> list[str]:
        items = list(tasks)
        if not humanize or len(items) <= 1:
            return items
        with self._lock:
            scored: list[tuple[float, int, str]] = []
            for idx, task in enumerate(items):
                pref = self._USER_TASK_PREFS.get(task, 0.0)
                noise = self._rng.uniform(0.0, 1.0)
                scored.append((noise + pref * 0.35, idx, task))
            scored.sort()
            return [entry[2] for entry in scored]

    def sleep_turn(self) -> float:
        dt = self.sample_turn_delay()
        if dt > 0:
            time.sleep(dt)
        return dt

    def sleep_endpoint(self, endpoint: str) -> float:
        dt = self.sample_endpoint_delay(endpoint)
        if dt > 0:
            time.sleep(dt)
        return dt

    def enforce_floor(
        self,
        last_call_ts: float | None,
        *,
        now: float | None = None,
    ) -> float:
        if last_call_ts is None or last_call_ts <= 0:
            return 0.0
        current = time.monotonic() if now is None else float(now)
        floor_target = HARD_CALL_FLOOR_SECONDS
        if not self.disabled and now is None:
            with self._lock:
                floor_target += self._rng.uniform(0.005, 0.055)
        elapsed = current - float(last_call_ts)
        remaining = floor_target - elapsed
        if remaining > 0:
            time.sleep(remaining)
            return remaining
        return 0.0

    def sleep_range(
        self,
        min_val: float,
        max_val: float,
        mean: float | None = None,
        stddev: float | None = None,
    ) -> float:
        if self.disabled:
            time.sleep(DISABLED_SCHEDULER_YIELD_SECONDS)
            return 0.0
        with self._lock:
            if mean is not None and stddev is not None:
                dt = max(min_val, min(max_val, self._rng.gauss(mean, stddev)))
            else:
                dt = self._rng.uniform(min_val, max_val)
        if dt > 0:
            time.sleep(dt)
        return dt

    def uniform(self, min_val: float, max_val: float) -> float:
        with self._lock:
            return self._rng.uniform(min_val, max_val)

    def gauss(self, mean: float, stddev: float) -> float:
        with self._lock:
            return self._rng.gauss(mean, stddev)

    def randint(self, min_val: int, max_val: int) -> int:
        with self._lock:
            return self._rng.randint(min_val, max_val)

    def weighted_choice(self, values: tuple[int, ...], weights: tuple[int, ...]) -> int:
        with self._lock:
            return self._rng.choices(values, weights=weights, k=1)[0]

    def make_race_out_button_info(
        self,
        viewer_id: int,
        scenario_id: int,
        *,
        screen_h: int = 864,
        server_now: float | None = None,
    ) -> str:
        return make_race_out_button_info(
            viewer_id,
            scenario_id,
            dna=self,
            screen_h=screen_h,
            server_now=server_now,
        )


def make_race_out_button_info(
    viewer_id: int,
    scenario_id: int,
    dna: TimingDNA | None = None,
    *,
    screen_h: int = 864,
    server_now: float | None = None,
) -> str:
    if isinstance(viewer_id, bool) or int(viewer_id) <= 0:
        raise ValueError("viewer_id must be a positive integer")
    if isinstance(scenario_id, bool) or int(scenario_id) <= 0:
        raise ValueError("scenario_id must be a positive integer")

    rng_gauss = dna.gauss if dna is not None else random.gauss
    rng_uniform = dna.uniform if dna is not None else random.uniform

    center_x = 991.0
    center_y = 144.0
    sigma_x = 62.0
    sigma_y = 33.0
    if dna is not None:
        center_x += getattr(dna, "_USER_TAP_BIAS_X", 0.0) + getattr(dna, "_session_tap_shift_x", 0.0)
        center_y += getattr(dna, "_USER_TAP_BIAS_Y", 0.0) + getattr(dna, "_session_tap_shift_y", 0.0)
        sigma_x = getattr(dna, "_USER_TAP_SIGMA_X", 62.0)
        sigma_y = getattr(dna, "_USER_TAP_SIGMA_Y", 33.0)

    window_w = max(1, int(int(screen_h) * 9 / 16))
    scale_factor = 1080.0 / float(window_w)

    ref_x = max(844, min(1150, int(rng_gauss(center_x, sigma_x))))
    ref_y = max(55, min(255, int(rng_gauss(center_y, sigma_y))))

    physical_x = int(ref_x / scale_factor)
    physical_y = int(ref_y / scale_factor)

    click_x = int(physical_x * scale_factor * 10000)
    click_y = int(physical_y * scale_factor * 10000)

    base_now = time.time() if server_now is None else float(server_now)
    click_ts = int(base_now - rng_uniform(2.3, 5.2))

    payload = {
        "ViewerId": int(viewer_id),
        "DeviceId": 4,
        "ScenarioId": int(scenario_id),
        "ClickPosX": click_x,
        "ClickPosY": click_y,
        "ClickServerTime": click_ts,
    }
    return json.dumps(payload, separators=(",", ":"))

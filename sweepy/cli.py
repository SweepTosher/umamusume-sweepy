from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import threading
import time
import webbrowser
from typing import Any, Sequence
from urllib.request import ProxyHandler, build_opener

import sweepy.config as sweepy_config
from sweepy.brain_client import BrainClient, verify_contract
from sweepy.catalog import Catalog
from sweepy.config import (
    DEFAULT_MODEL_MODE,
    ModeSealedError,
    RuntimeConfig,
    any_ace_factory_unlocked,
    any_parent_farmer_unlocked,
    apply_turn_delay,
    build_parent_brain_options,
    is_model_unlocked,
    is_scenario_supported,
    model_label,
    normalize_cm_style,
    normalize_model_mode,
    normalize_scenario_id,
    scenario_label,
)
from sweepy.macro_runner import MacroCareerRunner
from sweepy.stripper import resolve_cm_options_for_account, unwrap_data
from sweepy.webui import SweepyWebServer


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="sweepy")
    parser.add_argument("--port", type=int, default=1616)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--api-url", type=str, default=None)
    parser.add_argument("--headless-once", action="store_true")
    parser.add_argument("--runtime-dir", type=str, default=None)
    parser.add_argument("--scenario", type=str, default=None, help="Target scenario (5/gm)")
    parser.add_argument("--mode", type=str, default=DEFAULT_MODEL_MODE, help="Model mode (scoremaxxer, parent_farmer, ace_factory)")
    parser.add_argument("--cm", type=str, default=None, help="CM preset or course for headless career")
    parser.add_argument("--cm-role", type=str, default=None, help="CM role (solo, ace, support, ace1_raw, ace2, debuffer, blocker)")
    parser.add_argument("--cm-style", type=str, default="0", help="Running style (0..5 or auto/front/pace/late/end/runaway)")
    parser.add_argument("--cm-track", type=str, default=None, help="CM track name or ID")
    parser.add_argument("--cm-distance", type=int, default=None, help="CM distance in meters")
    parser.add_argument("--cm-ground", type=str, default=None, help="CM surface (turf/dirt or 1/2)")
    parser.add_argument("--cm-ground-condition", type=str, default=None, help="Ground condition (firm/good/soft/heavy or 1..4)")
    parser.add_argument("--cm-weather", type=str, default=None, help="Weather (sunny/cloudy/rainy/snowy or 1..4)")
    parser.add_argument("--cm-season", type=str, default=None, help="Season (spring/summer/autumn/winter or 1..4)")
    parser.add_argument("--cm-course-id", type=int, default=None, help="Exact CM course_id")
    parser.add_argument("--cm-mates", type=str, default=None, help="Comma-separated trained_chara_ids or JSON path")
    parser.add_argument("--parent-preset", type=str, default=None, help="Parent Farmer race schedule preset slug")
    parser.add_argument("--parent-config", type=str, default=None, help="Path to Parent Farmer config JSON")
    return parser


def _bootstrap_cli_client(config: RuntimeConfig):
    from uma_headless import SteamTicketProvider, bootstrap_headless_auth

    token = (os.environ.get("SWEEPY_STEAM_TOKEN") or "").strip()
    provider = SteamTicketProvider(config.refresh_file, token=token or None)
    if not provider.has_refresh_token():
        provider.close()
        raise RuntimeError("No Steam token (set SWEEPY_STEAM_TOKEN or sign in via the web UI)")
    provider.ensure_lease()
    client, boot_res = bootstrap_headless_auth(config.runtime_dir, provider)
    apply_turn_delay(client, config.load_settings()["turn_delay"])
    return client, provider, boot_res


def _build_cli_cm_options(
    args: argparse.Namespace,
    settings: dict,
    raw_data: dict | None,
) -> dict | None:
    env_args = [
        getattr(args, "cm_track", None),
        getattr(args, "cm_distance", None),
        getattr(args, "cm_ground", None),
        getattr(args, "cm_ground_condition", None),
        getattr(args, "cm_weather", None),
        getattr(args, "cm_season", None),
        getattr(args, "cm_course_id", None),
    ]
    if not any([args.cm, args.cm_role is not None, args.cm_mates, *env_args]):
        if not any_ace_factory_unlocked():
            return None
        return resolve_cm_options_for_account(settings.get("cm_config"), raw_data)

    if not any_ace_factory_unlocked():
        raise ModeSealedError("Ace Factory is not available")

    cm_cfg: dict = {
        "cm_mode": True,
        "cm_course": args.cm or (settings.get("cm_config") or {}).get("cm_course") or "sagittarius",
        "cm_role": args.cm_role if args.cm_role is not None else (0 if not args.cm_mates else 1),
        "cm_style": normalize_cm_style(args.cm_style),
    }
    if getattr(args, "cm_track", None) is not None:
        cm_cfg["track"] = args.cm_track
    if getattr(args, "cm_distance", None) is not None:
        cm_cfg["distance"] = int(args.cm_distance)
    if getattr(args, "cm_ground", None) is not None:
        cm_cfg["ground"] = args.cm_ground
    if getattr(args, "cm_ground_condition", None) is not None:
        cm_cfg["ground_condition"] = args.cm_ground_condition
    if getattr(args, "cm_weather", None) is not None:
        cm_cfg["weather"] = args.cm_weather
    if getattr(args, "cm_season", None) is not None:
        cm_cfg["season"] = args.cm_season
    if getattr(args, "cm_course_id", None) is not None:
        cm_cfg["course_id"] = int(args.cm_course_id)
    mates_arg = (args.cm_mates or "").strip()
    if mates_arg:
        p = Path(mates_arg)
        if p.is_file():
            loaded = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("members"), list):
                cm_cfg["cm_mates"] = loaded["members"]
            elif isinstance(loaded, dict) and isinstance(loaded.get("mates"), list):
                cm_cfg["cm_mates"] = loaded["mates"]
            elif isinstance(loaded, list):
                cm_cfg["cm_mates"] = loaded
            else:
                cm_cfg["cm_mates"] = [loaded]
        elif mates_arg.startswith("[") or mates_arg.startswith("{"):
            parsed = json.loads(mates_arg)
            cm_cfg["cm_mates"] = [parsed] if isinstance(parsed, dict) else list(parsed)
        else:
            cm_cfg["mate_ids"] = [int(x.strip()) for x in mates_arg.split(",") if x.strip()]
    return resolve_cm_options_for_account(cm_cfg, raw_data)


def _run_headless_once_cli(config: RuntimeConfig, args: argparse.Namespace | None = None) -> int:
    settings = config.load_settings()
    if not settings["api_key"]:
        raise RuntimeError("No API key (set SWEEPY_API_KEY or add one in the web UI)")

    brain = BrainClient(settings["api_url"], settings["api_key"])
    req_scen_verify = 5
    if args is not None and getattr(args, "scenario", None):
        req_scen_verify = normalize_scenario_id(args.scenario, 5)
    try:
        for warning in verify_contract(brain.meta(), scenario_id=req_scen_verify):
            print(f"contract: {warning}", file=sys.stderr, flush=True)
    except BaseException:
        brain.close()
        raise
    try:
        client, provider, boot_res = _bootstrap_cli_client(config)
    except BaseException:
        brain.close()
        raise
    cstore = None
    try:
        raw_data = unwrap_data(boot_res)
        if "user_info" not in raw_data:
            raw_data = unwrap_data(client.login(read_info=False))
        req_scen = None
        if args is not None and getattr(args, "scenario", None):
            if not is_scenario_supported(normalize_scenario_id(args.scenario, -1)):
                raise ValueError(f"Unsupported scenario: {args.scenario}")
            req_scen = normalize_scenario_id(args.scenario)
        req_mode = normalize_model_mode(getattr(args, "mode", DEFAULT_MODEL_MODE) if args is not None else DEFAULT_MODEL_MODE, default="")
        if not req_mode:
            raise ValueError(f"Unsupported model mode: {getattr(args, 'mode', None)}")
        cm_options = _build_cli_cm_options(args, settings, raw_data or None) if args is not None else (
            resolve_cm_options_for_account(settings.get("cm_config"), raw_data or None) if any_ace_factory_unlocked() else None
        )
        if cm_options is not None:
            req_mode = "ace_factory"
        from sweepy.catalog_store import CatalogStore, set_active_catalog_store

        cstore = CatalogStore(config.runtime_dir)
        set_active_catalog_store(cstore)
        parent_options = None
        if req_mode == "parent_farmer":
            if not any_parent_farmer_unlocked():
                raise ModeSealedError("Parent Farmer is not available")
            catalog = Catalog(catalog_store=cstore)
            valid_map = catalog.valid_parent_turn_programs() or None
            parent_cfg = dict(settings.get("parent_config") or {})
            if args is not None and getattr(args, "parent_config", None):
                loaded_p = json.loads(Path(args.parent_config).read_text(encoding="utf-8"))
                if isinstance(loaded_p, dict):
                    parent_cfg.update(loaded_p)
            if args is not None and getattr(args, "parent_preset", None):
                p_slug = str(args.parent_preset).strip().lower()
                for preset in catalog.parent_metadata().get("schedule_presets") or []:
                    if str(preset.get("slug") or "").strip().lower() == p_slug:
                        parent_cfg["race_schedule"] = dict(preset.get("schedule") or {})
                        parent_cfg["schedule_preset"] = p_slug
                        break
            parent_options = build_parent_brain_options(
                parent_cfg,
                valid_turn_programs=valid_map,
            )
        if req_scen is not None and not is_model_unlocked(req_scen, req_mode):
            raise ModeSealedError(f"{model_label(req_mode)} is not available for {scenario_label(req_scen)}")
        runner = MacroCareerRunner(
            account_salt=config.account_salt(),
            runtime_dir=config.runtime_dir,
        )
        snap = runner.run_sync(
            client,
            brain,
            burn_clocks=bool(settings["burn_clocks"]),
            cm_options=cm_options,
            parent_options=parent_options,
            scenario_id=req_scen,
            mode=req_mode,
            account_data=raw_data or None,
        )
        print(json.dumps(snap, ensure_ascii=False), flush=True)
        return 0 if snap.get("finished") else 1
    finally:
        if cstore is not None:
            cstore.close()
        brain.close()
        client.close()
        provider.close()


def _open_restart_log(runtime_dir: Path) -> tuple[Path, Any]:
    log_path = runtime_dir / "sweepy_restart.log"
    try:
        if log_path.is_file() and log_path.stat().st_size > 1024 * 1024:
            log_path.unlink(missing_ok=True)
    except OSError as exc:
        print(f"sweepy: restart log rotation skipped: {exc}", file=sys.stderr)
    try:
        return log_path, open(log_path, "ab")
    except OSError:
        return log_path, None


def _handoff_restart(plan: dict[str, Any]) -> int:
    mode = str(plan.get("mode") or ("exec" if os.name != "nt" else "popen"))
    cmd = [str(part) for part in (plan.get("cmd") or [])]
    repo_root = Path(str(plan.get("repo_root") or Path(__file__).resolve().parent.parent)).resolve()
    runtime_dir = Path(str(plan.get("runtime_dir") or ".")).resolve()
    port = int(plan.get("port") or 1616)
    old_boot_id = str(plan.get("old_boot_id") or "")

    env = dict(os.environ)
    env["SWEEPY_RESTARTED"] = "1"
    env["SWEEPY_RESTART_PARENT_PID"] = str(os.getpid())
    if env.get("PYTHONSAFEPATH"):
        existing_pp = env.get("PYTHONPATH", "")
        root_str = str(repo_root)
        parts = [p for p in existing_pp.split(os.pathsep) if p]
        if root_str not in parts:
            parts.insert(0, root_str)
        env["PYTHONPATH"] = os.pathsep.join(parts)

    sys.stdout.flush()
    sys.stderr.flush()

    if mode == "helper":
        helper_path = str(plan.get("helper_path") or "")
        handoff_path = str(plan.get("handoff_path") or "")
        helper_cmd = [os.path.abspath(sys.executable), helper_path, handoff_path]
        _log_path, log_fh = _open_restart_log(runtime_dir)
        kwargs: dict[str, Any] = {
            "cwd": str(runtime_dir),
            "env": env,
            "stdin": subprocess.DEVNULL,
            "stdout": log_fh if log_fh is not None else subprocess.DEVNULL,
            "stderr": subprocess.STDOUT,
            "close_fds": True,
        }
        if os.name == "nt":
            kwargs["creationflags"] = (
                getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
                | getattr(subprocess, "CREATE_NO_WINDOW", 0)
            )
        else:
            kwargs["start_new_session"] = True
        try:
            subprocess.Popen(helper_cmd, **kwargs)
        finally:
            if log_fh is not None:
                log_fh.close()
        return 0

    if os.name != "nt":
        os.chdir(str(repo_root))
        os.execve(cmd[0], cmd, env)

    log_path, log_fh = _open_restart_log(runtime_dir)
    flags = (
        getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        | getattr(subprocess, "CREATE_NO_WINDOW", 0)
    )
    try:
        child = subprocess.Popen(
            cmd,
            cwd=str(repo_root),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=log_fh if log_fh is not None else subprocess.DEVNULL,
            stderr=subprocess.STDOUT,
            close_fds=True,
            creationflags=flags,
        )
    finally:
        if log_fh is not None:
            log_fh.close()

    health_opener = build_opener(ProxyHandler({}))
    deadline = time.monotonic() + 5.0
    health_url = f"http://127.0.0.1:{port}/api/health"
    while time.monotonic() < deadline:
        rc = child.poll()
        if rc is not None:
            print(f"Sweepy restart child exited early ({rc}); see {log_path}", file=sys.stderr, flush=True)
            return rc if rc != 0 else 1
        try:
            with health_opener.open(health_url, timeout=0.5) as resp:
                data = json.loads(resp.read(4096).decode("utf-8"))
                if isinstance(data, dict) and data.get("boot_id") and data.get("boot_id") != old_boot_id:
                    print(f"Sweepy restarted on http://127.0.0.1:{port} (pid {child.pid})", flush=True)
                    return 0
        except Exception:
            data = None
        time.sleep(0.15)
    print(
        f"Sweepy restarting in background on http://127.0.0.1:{port} (pid {child.pid}, log: {log_path})",
        flush=True,
    )
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    restarted_env = os.environ.pop("SWEEPY_RESTARTED", "")
    parent_pid_env = os.environ.pop("SWEEPY_RESTART_PARENT_PID", "")
    restarted = restarted_env.strip().lower() in ("1", "true", "yes")
    expected_parent_pid = int(parent_pid_env.strip()) if parent_pid_env.strip().isdigit() else None

    args = build_arg_parser().parse_args(argv)
    config = RuntimeConfig(Path(args.runtime_dir) if args.runtime_dir else None)
    if args.api_url:
        env_key = os.environ.get("SWEEPY_API_KEY") or None
        config.set_brain_config(args.api_url, env_key)

    if args.headless_once:
        return _run_headless_once_cli(config, args)

    server = SweepyWebServer(
        "127.0.0.1",
        int(args.port),
        config=config,
        restarted=restarted,
        expected_parent_pid=expected_parent_pid,
        auto_update_check=True,
        runtime_dir_arg=args.runtime_dir,
        api_url_arg=args.api_url,
    )
    url = server.url
    print(f"Sweepy running on {url}", flush=True)

    if not args.no_browser and not restarted:
        threading.Timer(0.25, lambda: webbrowser.open(url)).start()

    stop_once = threading.Event()
    sig_stopped = threading.Event()

    def _handle_sig(_signum: int, _frame: object) -> None:
        sig_stopped.set()
        if not stop_once.is_set():
            stop_once.set()
            threading.Thread(target=server.stop_serving, daemon=True).start()

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    try:
        server.serve_forever()
    finally:
        stop_once.set()
        server.close()

    plan = server.pending_restart
    if plan is not None and not sig_stopped.is_set():
        return _handoff_restart(plan)
    return 0


if __name__ == "__main__":
    sys.exit(main())

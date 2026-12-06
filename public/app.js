"use strict";

const state = {
    session: null,
    qrTimer: null,
    qrActive: false,
    qrPollInFlight: false,
    qrRetries: 0,
    qrInterval: 2,
    authTab: null,
    authConnecting: false,
    credTimer: null,
    credPollActive: false,
    credPollInFlight: false,
    credRetries: 0,
    credInterval: 3,
    runnerTimer: null,
    runnerPollInFlight: false,
    delayTimer: null,
    disconnected: false,
    keyMask: "",
    historySig: "",
    pendingTempt: null,
    pendingBurn: null,
    pendingCmMode: null,
    temptSeq: 0,
    burnSeq: 0,
    cmSeq: 0,
    cmCatalog: null,
    cmConfig: null,
    veterans: [],
    mateQuery: "",
    scenarios: [],
    selectedScenario: 5,
    selectedMode: "scoremaxxer",
    userPickedScenario: false,
    modeSeq: 0,
    portraitManifest: null,
    portraitMetrics: new Map(),
    portraitSlug: "",
    historyCount: 0,
    hasBanner: false,
    runBaseElapsed: 0,
    runSyncAt: 0,
    runIsActive: false,
    elapsedTimer: null,
};

const TOTAL_TURNS = 78;
const CONNECTION_LOST = "Connection lost. Reconnecting...";
const STATUS_NO_CAREER = "No active career. Start one in-game.";
const STATUS_FINISHED = "Career finished. Start a new one in-game.";
const CAREER_STATUS_MESSAGES = [STATUS_NO_CAREER, STATUS_FINISHED];
const DEFAULT_SCENARIOS = [
    {
        scenario_id: 3,
        roman: "I",
        label: "Grand Live",
        short_label: "GL",
        models: [
            { id: "scoremaxxer", index: "01", label: "Scoremaxxer", description: "Highest final rank score", unlocked: true },
            { id: "parent_farmer", index: "02", label: "Parent Farmer", description: "Sparks, affinity & white factors", unlocked: false },
            { id: "ace_factory", index: "03", label: "Ace Factory", description: "Champions Meeting specialist", unlocked: false },
        ],
    },
    {
        scenario_id: 5,
        roman: "II",
        label: "Grand Masters",
        short_label: "GM",
        models: [
            { id: "scoremaxxer", index: "01", label: "Scoremaxxer", description: "Highest final rank score", unlocked: true },
            { id: "parent_farmer", index: "02", label: "Parent Farmer", description: "Sparks, affinity & white factors", unlocked: false },
            { id: "ace_factory", index: "03", label: "Ace Factory", description: "Champions Meeting specialist", unlocked: false },
        ],
    },
];
const GODDESS_META = {
    9040: { name: "Darley Arabian", cls: "is-darley" },
    9041: { name: "Godolphin Barb", cls: "is-godolphin" },
    9042: { name: "Byerley Turk", cls: "is-byerley" },
};
const PYRAMID_ROWS = [
    [15],
    [13, 14],
    [9, 10, 11, 12],
    [1, 2, 3, 4, 5, 6, 7, 8],
];
const STEAM_TOKEN_KEY = "sweepy_steam_token";
const BRAIN_KEY_KEY = "sweepy_brain_key";
const DEVICE_STATE_KEY = "sweepy_device_state";

function readSteamToken() {
    try {
        return localStorage.getItem(STEAM_TOKEN_KEY) || "";
    } catch (_e) {
        return "";
    }
}

function saveSteamToken(token) {
    try {
        if (token) {
            localStorage.setItem(STEAM_TOKEN_KEY, token);
        } else {
            localStorage.removeItem(STEAM_TOKEN_KEY);
        }
    } catch (_e) {
    }
}

function readBrainKey() {
    try {
        return localStorage.getItem(BRAIN_KEY_KEY) || "";
    } catch (_e) {
        return "";
    }
}

function saveBrainKey(key) {
    try {
        if (key) {
            localStorage.setItem(BRAIN_KEY_KEY, key);
        } else {
            localStorage.removeItem(BRAIN_KEY_KEY);
        }
    } catch (_e) {
    }
}

function readDeviceState() {
    try {
        const raw = localStorage.getItem(DEVICE_STATE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch (_e) {
        return null;
    }
}

function saveDeviceState(device) {
    try {
        if (device && typeof device === "object") {
            localStorage.setItem(DEVICE_STATE_KEY, JSON.stringify(device));
        } else {
            localStorage.removeItem(DEVICE_STATE_KEY);
        }
    } catch (_e) {
    }
}

function adoptDeviceState(payload) {
    if (payload && payload.device_state) {
        saveDeviceState(payload.device_state);
    }
}

async function pushBrainKey(session) {
    const key = readBrainKey();
    if (!key || !session || !session.brain || session.brain.has_api_key) {
        return session;
    }
    try {
        await api("/api/config/brain", "POST", { api_key: key });
        return await refreshSession();
    } catch (error) {
        setFeedback("key-feedback", error.message, "err");
        return session;
    }
}

const MOOD_CLASSES = ["mood-awful", "mood-bad", "mood-normal", "mood-good", "mood-great"];
const MOOD_LABELS = ["AWFUL", "BAD", "NORMAL", "GOOD", "GREAT"];

function $(id) {
    return document.getElementById(id);
}

function pick(value, fallback) {
    return value !== undefined && value !== null ? value : fallback;
}

function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text !== undefined && text !== null) {
        node.textContent = String(text);
    }
    return node;
}

async function api(path, method = "GET", body = null, timeoutMs = 40000) {
    const options = { method, headers: { Accept: "application/json" }, credentials: "same-origin" };
    if (body !== null) {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timeout = null;
    if (controller) {
        timeout = setTimeout(() => controller.abort(), timeoutMs);
        options.signal = controller.signal;
    }
    let response;
    try {
        if (controller) {
            response = await fetch(path, options);
        } else {
            response = await Promise.race([
                fetch(path, options),
                new Promise((_, reject) => {
                    timeout = setTimeout(() => reject(new Error(`${path} timed out`)), timeoutMs);
                }),
            ]);
        }
    } catch (error) {
        if (error && error.name === "AbortError") {
            throw new Error(`${path} timed out`);
        }
        throw error;
    } finally {
        if (timeout !== null) {
            clearTimeout(timeout);
        }
    }
    const raw = await response.text();
    let payload = null;
    if (raw) {
        try {
            payload = JSON.parse(raw);
        } catch (error) {
            throw new Error(`Malformed JSON from ${path}: ${error.message}`);
        }
    }
    if (!response.ok) {
        const detail = payload && (payload.detail || payload.error);
        const err = new Error(detail || `${path} returned HTTP ${response.status}`);
        err.status = response.status;
        throw err;
    }
    if (payload === null) {
        throw new Error(`Empty response from ${path}`);
    }
    return payload;
}

const QR_HINT_IDLE = "Scan with Steam Mobile app";

function isAndroidBrowser() {
    return /Android/i.test(navigator.userAgent || "");
}

function defaultAuthTab(session) {
    if (!session || !session.password_auth) {
        return "qr";
    }
    return isAndroidBrowser() ? "credentials" : "qr";
}

function setStatusDots(node, label, options) {
    if (!node) {
        return;
    }
    const opts = options || {};
    const visible = opts.visible !== undefined ? Boolean(opts.visible) : true;
    const clean = label ? String(label) : "";
    node.hidden = !visible;
    node.classList.toggle("is-connecting", Boolean(opts.connecting));
    node.textContent = clean;
    if (clean && opts.animated) {
        for (let i = 0; i < 3; i += 1) {
            node.append(make("span", "dot", "."));
        }
    }
}

function setQrHint(text, options) {
    setStatusDots($("qr-hint"), text, options);
}

function setGuardStatus(text, options) {
    setStatusDots($("guard-status"), text, options);
}

function nextPollDelaySec(interval, interacted) {
    const parsed = Number(interval);
    const base = parsed > 0 ? parsed : 2;
    return interacted ? 1 : Math.min(2, Math.max(1.5, base));
}

function showAuthError(message) {
    const node = $("auth-error-msg");
    if (!node) {
        return;
    }
    node.textContent = message || "";
    node.classList.toggle("is-visible", Boolean(message));
}

function setStatus(message, tone) {
    const node = $("exec-status-line");
    if (!node) {
        return;
    }
    node.textContent = message || "";
    node.classList.toggle("error", tone === "error");
    node.classList.toggle("ok", tone === "ok");
}

function setFeedback(id, message, tone) {
    const node = $(id);
    if (!node) {
        return;
    }
    node.textContent = message || "";
    node.classList.remove("ok", "err");
    if (tone) {
        node.classList.add(tone);
    }
}

function markDisconnected() {
    if (state.disconnected) {
        return;
    }
    state.disconnected = true;
    setStatus(CONNECTION_LOST, "error");
}

function markConnected() {
    if (!state.disconnected) {
        return;
    }
    state.disconnected = false;
    const node = $("exec-status-line");
    if (node && node.textContent === CONNECTION_LOST) {
        setStatus("", "");
    }
}

function hideLoading() {
    const node = $("loading-screen");
    if (!node || node.classList.contains("hidden") || node.classList.contains("is-leaving")) {
        return;
    }
    node.classList.add("is-leaving");
    setTimeout(() => {
        node.classList.add("hidden");
    }, 320);
}

function setToggle(id, on) {
    const node = $(id);
    if (!node) {
        return;
    }
    node.dataset.on = String(on);
    node.setAttribute("aria-checked", String(on));
    if (node.classList.contains("toggle")) {
        node.classList.remove("btn-brass", "btn-quiet");
    } else {
        node.classList.toggle("btn-brass", on);
        node.classList.toggle("btn-quiet", !on);
    }
    const stateNode = node.querySelector(".toggle-state");
    if (stateNode) {
        stateNode.textContent = on ? "On" : "Off";
    }
}

function pill(label, value, tone) {
    const node = make("div", `account-pill ${tone || ""}`.trim());
    node.append(make("span", "label", label));
    node.append(make("strong", null, value));
    return node;
}

const APT_GRADES = ["~", "G", "F", "E", "D", "C", "B", "A", "S"];
const STYLE_SHORT = ["Auto", "Front", "Pace", "Late", "End", "Runaway"];
const TURN_SHORT = { 1: "Right", 2: "Left", 4: "Straight" };
const INOUT_SHORT = { 1: "Inner", 2: "Outer" };

function defaultCmConfig() {
    return {
        cm_mode: false,
        cm_preset: "sagittarius",
        cm_course: "sagittarius",
        track: "Nakayama",
        distance: 2500,
        ground: 1,
        ground_condition: 1,
        weather: 1,
        season: 4,
        course_id: 10506,
        inout: 1,
        cm_role: 0,
        cm_target: "carry",
        cm_style: 0,
        mate_ids: [null, null],
        mate_roles: ["auto", "auto"],
        mate_snapshots: [null, null],
    };
}

function getCmConfig(session) {
    const base = defaultCmConfig();
    const raw = (state.cmConfig || (session && session.cm_config)) || {};
    const merged = { ...base, ...raw };
    if (state.pendingCmMode !== null) {
        merged.cm_mode = state.pendingCmMode;
    }
    return merged;
}

function isCmSupportBlocked(session) {
    const activeSession = session || state.session;
    if (!activeSession || !activeSession.cm_enabled) {
        return false;
    }
    const cfg = getCmConfig(activeSession);
    if (!cfg.cm_mode) {
        return false;
    }
    const role = Number(cfg.cm_role);
    const needTwo = role === 2 || role === 3 || (role === 1 && String(cfg.cm_target || "carry") === "debuffer");
    if (!needTwo) {
        return false;
    }
    const ids = (cfg.mate_ids || []).filter((v) => v !== null && v !== undefined && Number(v) > 0).map(Number);
    return new Set(ids).size < 2;
}

function paintCmModeToggle(on) {
    setToggle("cm-mode-btn", Boolean(on));
}

function labelForOption(list, id, fallback) {
    const found = (list || []).find((x) => Number(x.id) === Number(id));
    return found ? found.label : fallback;
}

function renderPillGroup(containerId, items, activeId, onPick) {
    const host = $(containerId);
    if (!host) {
        return;
    }
    host.innerHTML = "";
    for (const item of items) {
        const active = String(item.id) === String(activeId);
        const btn = make("button", `btn cm-pill ${active ? "btn-brass" : "btn-quiet"}`, item.label);
        btn.type = "button";
        btn.disabled = Boolean(item.disabled);
        btn.setAttribute("aria-pressed", String(active));
        if (!btn.disabled) {
            btn.addEventListener("click", () => onPick(item.id));
        }
        host.append(btn);
    }
}

function coursesForTrackAndGround(courses, track, ground) {
    return (courses || []).filter((c) => c.track === track && Number(c.ground) === Number(ground));
}

function findMatchingPreset(presets, cfg) {
    return (presets || []).find(
        (p) =>
            p.track === cfg.track &&
            Number(p.ground) === Number(cfg.ground) &&
            Number(p.distance) === Number(cfg.distance) &&
            Number(p.ground_condition) === Number(cfg.ground_condition) &&
            Number(p.weather) === Number(cfg.weather) &&
            Number(p.season) === Number(cfg.season) &&
            (!p.course_id || !cfg.course_id || Number(p.course_id) === Number(cfg.course_id))
    );
}

function formatVeteranOption(v) {
    const st = STYLE_SHORT[Number(v.running_style || 2)] || "?";
    const s = v.stats || [0, 0, 0, 0, 0];
    return `${v.name} · ${v.rank_score} pts · ${st} (${s.join("/")})`;
}

function formatVeteranSummary(v) {
    if (!v) {
        return "None selected";
    }
    const st = STYLE_SHORT[Number(v.running_style || 2)] || "?";
    const s = v.stats || [0, 0, 0, 0, 0];
    const gr = v.proper_ground || [1, 1];
    const ds = v.proper_distance || [1, 1, 1, 1];
    const gTxt = `Turf:${APT_GRADES[gr[0]] || "?"} Dirt:${APT_GRADES[gr[1]] || "?"}`;
    const dTxt = `S:${APT_GRADES[ds[0]] || "?"} M:${APT_GRADES[ds[1]] || "?"} Md:${APT_GRADES[ds[2]] || "?"} L:${APT_GRADES[ds[3]] || "?"}`;
    return `Rank ${v.rank_score} · ${st} · Spd ${s[0]} Sta ${s[1]} Pow ${s[2]} Gut ${s[3]} Wit ${s[4]} · ${gTxt} · ${dTxt} · ${v.skill_count} skills`;
}

async function saveCmConfig(patch) {
    const prev = getCmConfig(state.session);
    const next = { ...prev, ...patch };
    const catalog = state.cmCatalog || {};
    const matched = findMatchingPreset(catalog.presets || [], next);
    if (!("cm_preset" in patch)) {
        next.cm_preset = matched ? matched.slug : "custom";
    }
    next.cm_course = {
        track: next.track,
        distance: Number(next.distance),
        ground: Number(next.ground),
        ground_condition: Number(next.ground_condition),
        weather: Number(next.weather),
        season: Number(next.season),
        course_id: next.course_id ? Number(next.course_id) : null,
        inout: Number(next.inout || 1),
    };
    state.cmConfig = next;
    if (state.session) {
        state.session.cm_config = next;
    }
    renderCmPanel(state.session);
    renderRunner((state.session || {}).runner);
    const seq = ++state.cmSeq;
    try {
        const res = await api("/api/settings/cm", "POST", next);
        if (seq !== state.cmSeq) {
            return;
        }
        state.pendingCmMode = null;
        if (res && res.cm_config) {
            state.cmConfig = res.cm_config;
            if (state.session) {
                state.session.cm_config = res.cm_config;
            }
            renderCmPanel(state.session);
            renderRunner((state.session || {}).runner);
        }
    } catch (error) {
        if (seq === state.cmSeq) {
            state.pendingCmMode = null;
            setStatus(`CM config failed: ${error.message}`, "error");
        }
    }
}

function toggleCmMode() {
    const cfg = getCmConfig(state.session);
    const next = !Boolean(cfg.cm_mode);
    state.pendingCmMode = next;
    saveCmConfig({ cm_mode: next });
}

function renderCmPanel(session) {
    const panel = $("cm-panel");
    const aceActive = Boolean(
        session &&
        session.cm_enabled &&
        state.selectedMode === "ace_factory" &&
        isSelectionUnlocked()
    );
    if (!aceActive) {
        if (panel) {
            panel.style.display = "none";
            panel.inert = true;
        }
        return;
    }
    const cfg = getCmConfig(session);
    if (!panel) {
        return;
    }
    panel.inert = false;
    panel.style.display = "";

    const catalog = state.cmCatalog || ((session || {}).cm_catalog) || {};
    const presets = catalog.presets || [];
    const courses = catalog.courses || [];
    const tracks = catalog.tracks || [cfg.track];

    const summaryPill = $("cm-summary-pill");
    if (summaryPill) {
        const surfTxt = Number(cfg.ground) === 2 ? "Dirt" : "Turf";
        const gcTxt = labelForOption(catalog.ground_conditions, cfg.ground_condition, "Firm");
        const wTxt = labelForOption(catalog.weathers, cfg.weather, "Sunny");
        const sTxt = labelForOption(catalog.seasons, cfg.season, "Winter");
        const mTxt = Number(cfg.cm_role) === 1 && String(cfg.cm_target || "carry") === "debuffer"
            ? "Ace (Debuffer)"
            : labelForOption(catalog.modes, cfg.cm_role, "Solo");
        summaryPill.textContent = `${cfg.track} ${cfg.distance}m ${surfTxt} · ${gcTxt} · ${wTxt} · ${sTxt} · ${mTxt}`;
    }

    const brain = (session && session.brain) || {};
    const brainBadge = $("cm-brain-badge");
    const brainWarn = $("cm-brain-warning");
    const hCm = brain.health && typeof brain.health.cm_mode === "boolean" ? brain.health.cm_mode : null;
    const hHasCm = brain.health && typeof brain.health.has_cm_model === "boolean" ? brain.health.has_cm_model : hCm;
    if (brainBadge) {
        if (!brain.online) {
            brainBadge.textContent = "OFFLINE";
            brainBadge.className = "runner-state is-idle";
        } else if (hCm === true) {
            brainBadge.textContent = "CM MODEL";
            brainBadge.className = "runner-state is-finished";
        } else if (hHasCm === true) {
            brainBadge.textContent = "CM + SCORE READY";
            brainBadge.className = "runner-state is-finished";
        } else {
            brainBadge.textContent = "SCOREMAXXER";
            brainBadge.className = "runner-state is-error";
        }
    }
    if (brainWarn) {
        if (brain.online && hCm === false && hHasCm !== true) {
            brainWarn.style.display = "block";
            brainWarn.textContent = "Connected brain server reports cm_mode=false (Scoremaxxer checkpoint). Restart mayano-api with MAYANO_CM_MODE=1 or MAYANO_CM_MODEL_PATH to serve the CM champion.";
        } else {
            brainWarn.style.display = "none";
            brainWarn.textContent = "";
        }
    }

    const presetSel = $("cm-preset-select");
    if (presetSel) {
        presetSel.innerHTML = "";
        for (const p of presets) {
            const opt = document.createElement("option");
            opt.value = p.slug;
            opt.textContent = p.name;
            presetSel.append(opt);
        }
        const customOpt = document.createElement("option");
        customOpt.value = "custom";
        customOpt.textContent = "Custom (uma.moe)";
        presetSel.append(customOpt);
        const matched = findMatchingPreset(presets, cfg);
        presetSel.value = matched ? matched.slug : "custom";
    }

    const trackSel = $("cm-track-select");
    if (trackSel) {
        trackSel.innerHTML = "";
        for (const tr of tracks) {
            const opt = document.createElement("option");
            opt.value = tr;
            opt.textContent = tr;
            trackSel.append(opt);
        }
        trackSel.value = tracks.includes(cfg.track) ? cfg.track : tracks[0] || cfg.track;
    }

    const turfCourses = coursesForTrackAndGround(courses, cfg.track, 1);
    const dirtCourses = coursesForTrackAndGround(courses, cfg.track, 2);
    renderPillGroup(
        "cm-surface-group",
        [
            { id: 1, label: "Turf", disabled: turfCourses.length === 0 },
            { id: 2, label: "Dirt", disabled: dirtCourses.length === 0 },
        ],
        cfg.ground,
        (newGround) => {
            const avail = coursesForTrackAndGround(courses, cfg.track, newGround);
            if (!avail.length) {
                return;
            }
            const best = avail.reduce((a, b) => (Math.abs(a.distance - cfg.distance) <= Math.abs(b.distance - cfg.distance) ? a : b));
            saveCmConfig({ ground: newGround, course_id: best.course_id, distance: best.distance, inout: best.inout });
        }
    );

    const courseSel = $("cm-course-select");
    if (courseSel) {
        courseSel.innerHTML = "";
        let avail = coursesForTrackAndGround(courses, cfg.track, cfg.ground);
        if (!avail.length) {
            avail = courses.filter((c) => c.track === cfg.track);
        }
        for (const c of avail) {
            const opt = document.createElement("option");
            opt.value = String(c.course_id);
            const tLbl = TURN_SHORT[Number(c.turn)] || "";
            const ioLbl = INOUT_SHORT[Number(c.inout)] || "";
            const metaParts = [tLbl, ioLbl].filter(Boolean).join(" · ");
            opt.textContent = `${c.distance}m${metaParts ? ` · ${metaParts}` : ""} (#${c.course_id})`;
            courseSel.append(opt);
        }
        const curMatch = avail.find((c) => Number(c.course_id) === Number(cfg.course_id)) || avail[0];
        if (curMatch) {
            courseSel.value = String(curMatch.course_id);
        }
    }

    renderPillGroup("cm-gcond-group", catalog.ground_conditions || [], cfg.ground_condition, (id) => saveCmConfig({ ground_condition: id }));
    renderPillGroup("cm-weather-group", catalog.weathers || [], cfg.weather, (id) => saveCmConfig({ weather: id }));
    renderPillGroup("cm-season-group", catalog.seasons || [], cfg.season, (id) => saveCmConfig({ season: id }));
    renderPillGroup("cm-style-group", catalog.styles || [], cfg.cm_style, (id) => saveCmConfig({ cm_style: id }));

    const roleNum = Number(cfg.cm_role || 0);
    const topMode = roleNum >= 2 ? 2 : roleNum;
    const topModes = [
        { id: 0, label: "Solo" },
        { id: 1, label: "Ace" },
        { id: 2, label: "Support" },
    ];
    renderPillGroup("cm-role-group", topModes, topMode, (id) => {
        if (Number(id) === 0) {
            saveCmConfig({ cm_role: 0, cm_target: "carry" });
        } else if (Number(id) === 1) {
            saveCmConfig({ cm_role: 1 });
        } else {
            saveCmConfig({ cm_role: roleNum === 3 ? 3 : 2 });
        }
    });

    const aceWrap = $("cm-ace-target-wrap");
    if (aceWrap) {
        aceWrap.style.display = topMode === 1 ? "" : "none";
        if (topMode === 1) {
            renderPillGroup(
                "cm-ace-target-group",
                catalog.ace_targets || [{ id: "carry", label: "Carry" }, { id: "debuffer", label: "Debuffer" }],
                String(cfg.cm_target || "carry"),
                (id) => saveCmConfig({ cm_role: 1, cm_target: String(id) }),
            );
        }
    }

    const supWrap = $("cm-support-subrole-wrap");
    if (supWrap) {
        supWrap.style.display = topMode === 2 ? "" : "none";
        if (topMode === 2) {
            renderPillGroup(
                "cm-support-subrole-group",
                catalog.support_subroles || [{ id: 2, label: "Debuffer" }, { id: 3, label: "Blocker" }],
                roleNum === 3 ? 3 : 2,
                (id) => saveCmConfig({ cm_role: Number(id) }),
            );
        }
    }

    const isAceDebuffer = roleNum === 1 && String(cfg.cm_target || "carry") === "debuffer";
    const needTwoMates = roleNum === 2 || roleNum === 3 || isAceDebuffer;

    const hint = $("cm-role-hint");
    const roleHints = {
        0: "Solo: evaluates this Uma's own individual winrate (0 teammates).",
        1: isAceDebuffer
            ? "Ace (Debuffer target): select your 2 veteran ace teammates below so the model trains around them."
            : "Ace: optional 0–2 veteran teammates (blank = auto-supplied mates).",
        2: "Support (Debuffer): evaluates full 3-Uma team winrate around your 2 selected veterans. Requires 2 distinct veterans.",
        3: "Support (Blocker): Front-runner blocker serving your 2 selected veterans. Requires 2 distinct veterans.",
    };
    if (hint) {
        hint.textContent = roleHints[roleNum] || "";
    }

    const matesArea = $("cm-mates-area");
    if (matesArea) {
        matesArea.style.display = roleNum === 0 ? "none" : "";
    }

    const vets = state.veterans || [];
    const byTid = new Map(vets.map((v) => [Number(v.trained_chara_id), v]));
    const q = (state.mateQuery || "").trim().toLowerCase();
    const filtered = q
        ? vets.filter((v) => `${v.name} ${v.rank_score} ${STYLE_SHORT[v.running_style] || ""} ${(v.stats || []).join(" ")}`.toLowerCase().includes(q))
        : vets;
    const countNode = $("cm-vet-count");
    if (countNode) {
        countNode.textContent = `${vets.length} veteran${vets.length === 1 ? "" : "s"}`;
    }

    const mateIds = Array.isArray(cfg.mate_ids) ? cfg.mate_ids : [null, null];
    const mateRoles = Array.isArray(cfg.mate_roles) ? cfg.mate_roles : ["auto", "auto"];

    for (const slot of [0, 1]) {
        const sel = $(`cm-mate-${slot}`);
        const roleSel = $(`cm-mate-role-${slot}`);
        const info = $(`cm-mate-info-${slot}`);
        const curTid = mateIds[slot] != null ? Number(mateIds[slot]) : null;
        const otherTid = mateIds[1 - slot] != null ? Number(mateIds[1 - slot]) : null;
        if (sel) {
            sel.innerHTML = "";
            const blank = document.createElement("option");
            blank.value = "";
            blank.textContent = needTwoMates ? "~ Select veteran teammate ~" : "Auto-supplied / None";
            sel.append(blank);
            const listForSlot = [...filtered];
            if (curTid && byTid.has(curTid) && !listForSlot.some((v) => Number(v.trained_chara_id) === curTid)) {
                listForSlot.unshift(byTid.get(curTid));
            }
            for (const v of listForSlot) {
                const tid = Number(v.trained_chara_id);
                const opt = document.createElement("option");
                opt.value = String(tid);
                opt.textContent = formatVeteranOption(v);
                opt.disabled = Boolean(otherTid && tid === otherTid);
                sel.append(opt);
            }
            sel.value = curTid ? String(curTid) : "";
        }
        if (roleSel) {
            roleSel.value = mateRoles[slot] || "auto";
        }
        if (info) {
            if (curTid && byTid.has(curTid)) {
                info.textContent = formatVeteranSummary(byTid.get(curTid));
            } else if (curTid) {
                info.textContent = `Saved veteran #${curTid}`;
            } else {
                info.textContent = needTwoMates ? "Required: select a veteran teammate" : "Auto-supplied by model / None";
            }
        }
    }

    const warn = $("cm-warning");
    if (warn) {
        if (isCmSupportBlocked(session)) {
            warn.style.display = "block";
            warn.textContent = isAceDebuffer
                ? "Targeting a debuffer build: select your 2 veteran ace teammates below."
                : "Support mode requires selecting 2 distinct veteran teammates before starting.";
        } else {
            warn.style.display = "none";
            warn.textContent = "";
        }
    }
}

function getScenarios(session) {
    const src = session && Array.isArray(session.scenarios) && session.scenarios.length
        ? session.scenarios
        : state.scenarios.length
            ? state.scenarios
            : DEFAULT_SCENARIOS;
    return src;
}

function getScenarioMeta(scenarioId, session) {
    const list = getScenarios(session);
    return list.find((item) => Number(pick(item.scenario_id, item.id)) === Number(scenarioId)) || list[list.length - 1];
}

function getModelMeta(scenarioId, modeId, session) {
    const scen = getScenarioMeta(scenarioId, session);
    const models = (scen && scen.models) || [];
    return models.find((m) => m.id === modeId) || models[0] || null;
}

function isSelectionUnlocked(session) {
    const model = getModelMeta(state.selectedScenario, state.selectedMode, session || state.session);
    return Boolean(model && model.unlocked === true);
}

function activeCareerInfo(session) {
    const career = ((session && session.account) || {}).career;
    if (!career || career.active !== true) {
        return null;
    }
    return career;
}

function isSupportedScenario(scenarioId, session) {
    return getScenarios(session).some((item) => Number(pick(item.scenario_id, item.id)) === Number(scenarioId));
}

function activeCareerMatchesSelection(session) {
    const career = activeCareerInfo(session);
    if (!career) {
        return false;
    }
    return Number(career.scenario_id) === Number(state.selectedScenario) && isSelectionUnlocked(session);
}

function buildLockIcon() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "lock-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");

    const shackle = document.createElementNS(ns, "path");
    shackle.setAttribute("d", "M8.2 10.6 C7.9 6.6, 9.2 4.1, 12.1 4.0 C15.0 3.9, 16.2 6.5, 15.8 10.4");
    shackle.setAttribute("stroke", "currentColor");
    shackle.setAttribute("stroke-width", "1.45");
    shackle.setAttribute("stroke-linecap", "round");
    svg.append(shackle);

    const body = document.createElementNS(ns, "path");
    body.setAttribute("d", "M5.4 10.8 C9.2 9.7, 14.8 9.8, 18.6 10.6 C19.4 13.8, 19.2 17.6, 17.8 20.4 C14.4 21.8, 9.8 21.7, 6.2 20.5 C4.8 17.6, 4.6 14.0, 5.4 10.8 Z");
    body.setAttribute("fill", "currentColor");
    body.setAttribute("fill-opacity", ".14");
    body.setAttribute("stroke", "currentColor");
    body.setAttribute("stroke-width", "1.3");
    body.setAttribute("stroke-linejoin", "round");
    svg.append(body);

    const keyhole = document.createElementNS(ns, "path");
    keyhole.setAttribute("d", "M12.0 13.4 C12.9 13.4, 13.4 14.2, 13.1 15.0 C12.9 15.5, 12.5 15.7, 12.6 16.5 C12.7 17.2, 12.6 17.9, 11.9 18.0 C11.2 17.9, 11.3 17.2, 11.4 16.5 C11.5 15.7, 11.1 15.5, 10.9 15.0 C10.6 14.2, 11.1 13.4, 12.0 13.4 Z");
    keyhole.setAttribute("fill", "currentColor");
    svg.append(keyhole);

    return svg;
}

function slugifyPortraitName(rawName) {
    const clean = String(rawName || "")
        .replace(/^\[[^\]]+\]\s*/, "")
        .replace(/\s*\([^)]+\)\s*$/, "")
        .trim();
    return clean
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

function extractPortraitVariant(rawName) {
    const match = /\(([^)]+)\)\s*$/.exec(String(rawName || "").trim());
    return match ? match[1].trim() : "";
}

function titleCaseWords(text) {
    return String(text || "")
        .toLowerCase()
        .replace(/\b([a-z])/g, (_, ch) => ch.toUpperCase());
}

function computePortraitMetrics(img) {
    const key = img.currentSrc || img.src || "";
    if (key && state.portraitMetrics.has(key)) {
        return state.portraitMetrics.get(key);
    }
    const natW = Math.max(1, img.naturalWidth || 317);
    const natH = Math.max(1, img.naturalHeight || 600);
    const fallback = {
        x0: 0,
        y0: 0,
        x1: 1,
        y1: 1,
        xCore: 0.5,
        coreW: 0.72,
        upperW: 0.9,
        natW,
        natH,
    };
    try {
        const scale = Math.min(1, 320 / natH);
        const sw = Math.max(16, Math.round(natW * scale));
        const sh = Math.max(16, Math.round(natH * scale));
        const off = document.createElement("canvas");
        off.width = sw;
        off.height = sh;
        const ctx = off.getContext("2d");
        if (!ctx) {
            return fallback;
        }
        ctx.drawImage(img, 0, 0, sw, sh);
        const data = ctx.getImageData(0, 0, sw, sh).data;
        let bx0 = sw;
        let by0 = sh;
        let bx1 = 0;
        let by1 = 0;
        for (let y = 0; y < sh; y += 1) {
            const rowBase = y * sw * 4;
            for (let x = 0; x < sw; x += 1) {
                if (data[rowBase + x * 4 + 3] > 20) {
                    if (x < bx0) { bx0 = x; }
                    if (x > bx1) { bx1 = x; }
                    if (y < by0) { by0 = y; }
                    if (y > by1) { by1 = y; }
                }
            }
        }
        if (bx1 <= bx0 || by1 <= by0) {
            return fallback;
        }
        const bw = bx1 - bx0 + 1;
        const bh = by1 - by0 + 1;
        const hy0 = Math.max(by0, Math.floor(by0 + bh * 0.05));
        const hy1 = Math.min(by1, Math.ceil(by0 + bh * 0.34));
        const uy1 = Math.min(by1, Math.ceil(by0 + bh * 0.5));
        const cols = new Array(bw).fill(0);
        let ux0 = sw;
        let ux1 = 0;
        for (let y = hy0; y <= uy1; y += 1) {
            const rowBase = y * sw * 4;
            for (let x = bx0; x <= bx1; x += 1) {
                if (data[rowBase + x * 4 + 3] > 28) {
                    if (y <= hy1) {
                        cols[x - bx0] += 1;
                    }
                    if (x < ux0) { ux0 = x; }
                    if (x > ux1) { ux1 = x; }
                }
            }
        }
        const win = Math.max(1, Math.round(bw * 0.46));
        let cur = 0;
        for (let i = 0; i < win; i += 1) {
            cur += cols[i];
        }
        let bestSum = cur;
        let bestStart = 0;
        for (let i = 1; i <= bw - win; i += 1) {
            cur += cols[i + win - 1] - cols[i - 1];
            if (cur > bestSum) {
                bestSum = cur;
                bestStart = i;
            }
        }
        let wSum = 0;
        let xMoment = 0;
        for (let k = 0; k < win; k += 1) {
            const w = cols[bestStart + k];
            wSum += w;
            xMoment += (bx0 + bestStart + k) * w;
        }
        const xCorePx = wSum > 0 ? xMoment / wSum : (bx0 + bx1) * 0.5;
        const out = {
            x0: bx0 / sw,
            y0: by0 / sh,
            x1: (bx1 + 1) / sw,
            y1: (by1 + 1) / sh,
            xCore: xCorePx / sw,
            coreW: Math.max(0.32, win / sw),
            upperW: Math.max(0.32, (ux1 - ux0 + 1) / sw),
            natW,
            natH,
        };
        if (key) {
            state.portraitMetrics.set(key, out);
        }
        return out;
    } catch (_e) {
        return fallback;
    }
}

function targetShowcaseRem() {
    if (window.innerWidth <= 960) {
        return 13.8;
    }
    const rows = Math.max(0, Number(state.historyCount || 0));
    const bannerDrop = state.hasBanner ? 2.1 : 0;
    const base = rows === 0 ? 17.8 : Math.max(14.4, 17.5 - Math.min(rows, 5) * 0.65);
    return Math.max(13.6, base - bannerDrop);
}

function fitPortraitToStage() {
    const showcase = $("folio-showcase");
    const stage = $("trainee-art-stage");
    const vp = $("trainee-art-viewport");
    const img = $("career-art-img");
    if (!showcase || !stage || !vp || !img) {
        return;
    }

    const desktop = window.innerWidth > 960;
    const hRem = targetShowcaseRem();
    if (desktop) {
        showcase.style.setProperty("--showcase-h", `${hRem.toFixed(2)}rem`);
    } else {
        showcase.style.removeProperty("--showcase-h");
        showcase.style.removeProperty("--folio-col");
    }

    if (img.hidden || !img.complete || img.naturalWidth < 2 || img.naturalHeight < 2) {
        vp.classList.remove("is-vignetted");
        return;
    }

    const m = computePortraitMetrics(img);
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    const bwPx = Math.max(1, (m.x1 - m.x0) * natW);
    const bhPx = Math.max(1, (m.y1 - m.y0) * natH);
    const upperPx = Math.max(1, m.upperW * natW);
    const corePx = Math.max(1, m.coreW * natW);
    const figAspect = bhPx / bwPx;

    const displayFrac = figAspect <= 1.45
        ? 0.94
        : Math.max(0.46, Math.min(0.84, 1.30 - 0.25 * figAspect));

    if (desktop) {
        const subRatio = upperPx / Math.max(bhPx * displayFrac, 1);
        const colRem = Math.max(10.8, Math.min(16.6, hRem * subRatio * 1.06 + 1.05));
        showcase.style.setProperty("--folio-col", `${colRem.toFixed(2)}rem`);
    }

    const rect = vp.getBoundingClientRect();
    const vw = rect.width;
    const vh = rect.height;
    if (vw < 8 || vh < 8) {
        return;
    }

    const scaleFull = Math.min(vw / bwPx, vh / bhPx);
    const scaleFillH = vh / Math.max(bhPx * displayFrac, 1);
    const scaleFillW = (vw * 0.95) / Math.max(upperPx, bwPx * 0.65);
    const maxSafeCore = (vw * 1.08) / corePx;
    const scale = Math.max(scaleFull, Math.min(Math.max(scaleFillH, scaleFillW * 0.96), maxSafeCore));

    const drawW = natW * scale;
    const drawH = natH * scale;
    const opH = (m.y1 - m.y0) * drawH;
    const opW = (m.x1 - m.x0) * drawW;

    let left;
    let top;
    if (opH <= vh + 5) {
        top = vh - m.y1 * drawH - 1;
        left = vw * 0.5 - ((m.x0 + m.x1) * 0.5) * drawW;
        vp.classList.remove("is-vignetted");
    } else {
        top = Math.round(vh * 0.03) - m.y0 * drawH;
        left = vw * 0.5 - m.xCore * drawW;
        if (opW <= vw) {
            left = vw * 0.5 - ((m.x0 + m.x1) * 0.5) * drawW;
        }
        vp.classList.add("is-vignetted");
    }

    img.style.width = `${((drawW / vw) * 100).toFixed(3)}%`;
    img.style.height = `${((drawH / vh) * 100).toFixed(3)}%`;
    img.style.left = `${((left / vw) * 100).toFixed(3)}%`;
    img.style.top = `${((top / vh) * 100).toFixed(3)}%`;
}

function monogramForName(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) {
        return "改三";
    }
    if (parts.length === 1) {
        return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

function setFolioText(id, value) {
    const node = $(id);
    if (node) {
        node.textContent = String(pick(value, ""));
    }
}

function formatElapsedSec(totalSec) {
    const secs = Math.max(0, Math.floor(Number(totalSec) || 0));
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const rem = secs % 60;
    const pad2 = (n) => (n < 10 ? `0${n}` : `${n}`);
    if (hrs > 0) {
        return `${hrs}:${pad2(mins)}:${pad2(rem)}`;
    }
    return `${pad2(mins)}:${pad2(rem)}`;
}

function paintElapsedClock() {
    const runner = (state.session && state.session.runner) || {};
    let secs = Number(pick(state.runBaseElapsed, runner.elapsed_sec));
    if (!Number.isFinite(secs) || secs < 0) {
        secs = 0;
    }
    if (state.runIsActive && state.runSyncAt > 0) {
        secs += Math.max(0, (Date.now() - state.runSyncAt) * 0.001);
    }
    const activeOrRan = state.runIsActive || secs > 0 || runner.finished === true || runner.stopped === true;
    setFolioText("folio-elapsed-val", activeOrRan ? formatElapsedSec(secs) : "~");
}

function syncElapsedClock(runner) {
    const running = Boolean(runner && runner.running === true);
    state.runIsActive = running;
    state.runBaseElapsed = Math.max(0, Number(pick(runner && runner.elapsed_sec, 0)));
    state.runSyncAt = Date.now();
    paintElapsedClock();
    if (running && !state.elapsedTimer) {
        state.elapsedTimer = setInterval(paintElapsedClock, 1000);
    } else if (!running && state.elapsedTimer) {
        clearInterval(state.elapsedTimer);
        state.elapsedTimer = null;
    }
    const failNode = $("folio-failed-val");
    if (failNode) {
        const failed = Math.max(0, Math.floor(Number(pick(runner && runner.trainings_failed, 0))));
        failNode.textContent = String(failed);
        failNode.classList.toggle("is-warn", failed > 0);
    }
}

function syncScenarioArt(scenarioId) {
    const viewScen = Number(pick(scenarioId, state.selectedScenario)) || 5;
    const session = state.session || {};
    const runner = session.runner || {};
    const account = session.account || {};
    const career = activeCareerInfo(session);
    const scenMeta = getScenarioMeta(viewScen, session);
    const modMeta = getModelMeta(viewScen, state.selectedMode, session);
    const scenLabel = scenMeta ? scenMeta.label : (viewScen === 3 ? "Grand Live" : "Grand Masters");

    const careerInView = Boolean(
        career &&
        (Number(career.scenario_id) === viewScen ||
            (runner.running === true && Number(runner.scenario_id) === viewScen))
    );

    const standbyName = viewScen === 3 ? "Light Hello" : "Darley Arabian";
    const standbyRole = career ? "Inactive Chapter" : "Awaiting Career";

    const rawSubject = careerInView ? (career.name || standbyName) : standbyName;
    const slug = slugifyPortraitName(rawSubject);
    const portraits = state.portraitManifest || {};
    const entry = slug ? (portraits[slug] || null) : null;

    let displayName;
    if (entry && entry.name) {
        displayName = entry.name;
    } else if (rawSubject === String(rawSubject).toUpperCase()) {
        displayName = titleCaseWords(rawSubject);
    } else {
        displayName = String(rawSubject);
    }

    const variant = careerInView ? extractPortraitVariant(career.name) : "";
    const runnerTurn = Number(pick(runner.turn, 0));
    const turn = careerInView ? Math.max(runnerTurn, Number(career.turn || 0)) : 0;

    setFolioText("folio-kicker", "Active Trainee");
    setFolioText("folio-chara-name", displayName);
    if (careerInView) {
        const prefix = variant ? `${variant} · ` : "";
        setFolioText("folio-chara-sub", `${prefix}${scenLabel} · Turn ${turn} / ${TOTAL_TURNS}`);
    } else {
        setFolioText("folio-chara-sub", `${scenLabel} · ${standbyRole}`);
    }

    setFolioText("folio-trainer-val", (account && account.trainer_name) || "~");
    setFolioText("folio-model-val", (modMeta && modMeta.label) || "Scoremaxxer");
    syncElapsedClock(runner);

    const img = $("career-art-img");
    const monogram = $("career-art-monogram");
    if (!img) {
        return;
    }

    const resolvedSrc = entry && entry.file ? entry.file : (slug && !state.portraitManifest ? `/chara/${slug}.png` : "");
    if (!resolvedSrc) {
        state.portraitSlug = "";
        img.hidden = true;
        img.removeAttribute("src");
        if (monogram) {
            monogram.textContent = monogramForName(displayName);
            monogram.hidden = false;
        }
        fitPortraitToStage();
        return;
    }

    if (monogram) {
        monogram.hidden = true;
    }
    img.alt = displayName;
    if (img.dataset.slug !== slug || img.getAttribute("src") !== resolvedSrc) {
        img.dataset.slug = slug;
        state.portraitSlug = slug;
        img.hidden = false;
        img.src = resolvedSrc;
    } else {
        img.hidden = false;
    }
    if (img.complete && img.naturalWidth > 1) {
        fitPortraitToStage();
    }
}

function renderGrimoireNav(session) {
    const scenarios = getScenarios(session);
    state.scenarios = scenarios;
    const running = Boolean(session && session.runner && session.runner.running === true);

    const chapHost = $("scenario-tabs");
    if (chapHost) {
        chapHost.innerHTML = "";
        const ordered = [...scenarios].sort((a, b) => Number(pick(b.scenario_id, b.id)) - Number(pick(a.scenario_id, a.id)));
        for (const scen of ordered) {
            const sid = Number(pick(scen.scenario_id, scen.id));
            const active = sid === Number(state.selectedScenario);
            const btn = make("button", `chapter-tab ${active ? "is-active" : ""}`.trim());
            btn.type = "button";
            btn.setAttribute("role", "tab");
            btn.setAttribute("aria-selected", String(active));
            btn.dataset.scenarioId = String(sid);
            btn.disabled = running && !active;
            btn.append(make("span", "chapter-roman", scen.roman || (sid === 5 ? "II" : "I")));
            btn.append(make("span", "chapter-title", scen.label || `Scenario ${sid}`));
            if (!btn.disabled) {
                btn.addEventListener("click", () => selectScenario(sid));
            }
            chapHost.append(btn);
        }
    }

    const currentScen = getScenarioMeta(state.selectedScenario, session);
    const models = (currentScen && currentScen.models) || [];
    const folioHost = $("model-tabs");
    if (folioHost) {
        folioHost.innerHTML = "";
        for (const model of models) {
            const unlocked = model.unlocked === true;
            const active = unlocked && model.id === state.selectedMode;
            const classes = ["folio-tab"];
            if (active) {
                classes.push("is-active");
            }
            if (!unlocked) {
                classes.push("is-sealed");
            }
            const btn = make("button", classes.join(" "));
            btn.type = "button";
            btn.setAttribute("role", "tab");
            btn.setAttribute("aria-selected", String(active));
            btn.dataset.modeId = model.id;
            btn.append(make("span", "folio-name", model.label || model.id));

            if (!unlocked) {
                btn.disabled = true;
                btn.setAttribute("aria-disabled", "true");
                btn.tabIndex = -1;
                btn.title = "Coming soon";
                btn.append(buildLockIcon());
            } else {
                btn.disabled = running && !active;
                if (!btn.disabled) {
                    btn.addEventListener("click", () => selectModel(model.id));
                }
            }
            folioHost.append(btn);
        }
    }
    syncScenarioArt(state.selectedScenario);
}

async function persistModeSelection(scenarioId, modeId) {
    const seq = ++state.modeSeq;
    try {
        const res = await api("/api/settings/mode", "POST", {
            scenario_id: Number(scenarioId),
            mode: String(modeId),
        });
        if (seq !== state.modeSeq) {
            return;
        }
        if (res && res.selection && state.session) {
            state.session.selection = res.selection;
        }
    } catch (error) {
        if (seq === state.modeSeq) {
            setStatus(`Mode selection failed: ${error.message}`, "error");
        }
    }
}

function selectScenario(scenarioId) {
    if (state.session && state.session.runner && state.session.runner.running === true) {
        return;
    }
    const sid = Number(scenarioId);
    if (!isSupportedScenario(sid, state.session)) {
        return;
    }
    state.userPickedScenario = true;
    state.selectedScenario = sid;
    const mod = getModelMeta(sid, state.selectedMode, state.session);
    if (!mod || mod.unlocked !== true) {
        state.selectedMode = "scoremaxxer";
    }
    renderGrimoireNav(state.session);
    renderCmPanel(state.session);
    renderRunner((state.session || {}).runner);
    updateCareerStatusLine(state.session);
    persistModeSelection(state.selectedScenario, state.selectedMode);
}

function selectModel(modeId) {
    if (state.session && state.session.runner && state.session.runner.running === true) {
        return;
    }
    const mod = getModelMeta(state.selectedScenario, modeId, state.session);
    if (!mod || mod.unlocked !== true) {
        return;
    }
    state.selectedMode = mod.id;
    renderGrimoireNav(state.session);
    renderCmPanel(state.session);
    renderRunner((state.session || {}).runner);
    persistModeSelection(state.selectedScenario, state.selectedMode);
}

function updateCareerStatusLine(session) {
    if (!session || !session.logged_in) {
        return;
    }
    const career = activeCareerInfo(session);
    const runner = session.runner || {};
    if (!career) {
        if (runner.finished === true) {
            setStatus(STATUS_FINISHED, "ok");
        } else {
            setStatus(STATUS_NO_CAREER, "");
        }
        return;
    }
    const activeScen = Number(career.scenario_id || 0);
    if (!isSupportedScenario(activeScen, session)) {
        setStatus(`Career scenario ${activeScen} is not supported.`, "error");
        return;
    }
    if (activeScen !== Number(state.selectedScenario)) {
        const meta = getScenarioMeta(activeScen, session);
        const chapName = meta ? `${meta.roman} · ${meta.label}` : `Scenario ${activeScen}`;
        setStatus(`Active career is in ${chapName} — switch to that chapter to resume.`, "error");
        return;
    }
    const statusNode = $("exec-status-line");
    const statusText = statusNode ? statusNode.textContent || "" : "";
    if (
        CAREER_STATUS_MESSAGES.includes(statusText) ||
        statusText.startsWith("Career scenario ") ||
        statusText.startsWith("Active career is in ")
    ) {
        setStatus("", "");
    }
}

function showKeyMask() {
    const input = $("key-input");
    if (!input || !state.keyMask) {
        return;
    }
    input.value = state.keyMask;
    input.type = "text";
    input.dataset.masked = "1";
}

function clearKeyMask() {
    const input = $("key-input");
    if (!input || input.dataset.masked !== "1") {
        return;
    }
    input.value = "";
    input.type = "password";
    delete input.dataset.masked;
}

function renderKeyStatus(session) {
    const brain = (session && session.brain) || {};
    const online = Boolean(brain.online);
    const hasKey = Boolean(brain.has_api_key);
    const link = $("key-link");
    if (link && brain.api_url) {
        const host = String(brain.api_url).replace(/^https?:\/\//, "");
        link.href = brain.api_url;
        link.title = `Open ${host} to ${hasKey ? "manage" : "generate"} your API key`;
    }
    const badge = $("key-status-badge");
    if (badge) {
        badge.textContent = !hasKey ? "NO KEY" : online ? "ONLINE" : "OFFLINE";
        badge.className = `runner-state ${hasKey && online ? "is-running" : "is-idle"}`;
    }
    const feedback = $("key-feedback");
    const staleUnreachable = Boolean(feedback && feedback.textContent.trim() === "Unreachable.");
    if (hasKey && !online) {
        setFeedback("key-feedback", "Unreachable.", "err");
    } else if (!hasKey || staleUnreachable) {
        setFeedback("key-feedback", "", "");
    }
    state.keyMask = hasKey ? String(brain.api_key_masked || "") : "";
    const input = $("key-input");
    if (input && (input.dataset.masked === "1" || !input.value)) {
        clearKeyMask();
        showKeyMask();
    }
}

function renderCareer(session) {
    const career = (session.account || {}).career || {};
    const nameNode = $("career-name");
    if (nameNode) {
        const fallbackName = career.scenario_label ? `${career.scenario_label} CAREER` : "ACTIVE CAREER";
        nameNode.textContent = career.active ? String(career.name || fallbackName).toUpperCase() : "NO ACTIVE CAREER";
        nameNode.classList.toggle("is-placeholder", career.active !== true);
    }
}

function renderAccountStrip(session) {
    const strip = $("account-strip");
    if (!strip) {
        return;
    }
    strip.innerHTML = "";
    if (!session.logged_in) {
        strip.style.display = "none";
        return;
    }
    strip.style.display = "flex";
    const account = session.account || {};
    const tp = account.tp || {};
    strip.append(pill("TP", `${pick(tp.current, 0)} / ${pick(tp.max, 0)}`, "pill-tp"));
    strip.append(pill("CLOCKS", `${pick(account.clocks, 0)}`, "pill-clk"));
}

function downloadJsonFile(payload, filename) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename || "umadump.json";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportFinalTurn() {
    const btn = $("final-turn-export-btn");
    if (!btn) {
        return;
    }
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = "EXPORTING…";
    try {
        const payload = await api("/api/career/final-turn-export");
        if (window.SweepyAndroid && typeof window.SweepyAndroid.saveJson === "function") {
            window.SweepyAndroid.saveJson(payload.filename || "umadump.json", JSON.stringify(payload.json, null, 2));
        } else if (/Android/i.test(navigator.userAgent)) {
            const anchor = document.createElement("a");
            anchor.href = "/api/career/final-turn-export?download=1";
            anchor.download = payload.filename || "umadump.json";
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
        } else {
            downloadJsonFile(payload.json, payload.filename);
        }
        btn.textContent = "SAVED";
        setTimeout(() => {
            btn.textContent = label;
            btn.disabled = false;
        }, 1500);
    } catch (error) {
        setStatus(`Export failed: ${error.message}`, "error");
        btn.textContent = label;
        btn.disabled = false;
    }
}

function bindFinalTurnExport() {
    const btn = $("final-turn-export-btn");
    if (!btn || btn.dataset.bound === "1") {
        return;
    }
    btn.dataset.bound = "1";
    btn.addEventListener("click", exportFinalTurn);
}

function renderRunner(runner) {
    const exportBtn = $("final-turn-export-btn");
    if (!runner) {
        if (exportBtn) {
            exportBtn.style.display = "none";
        }
        return;
    }
    bindFinalTurnExport();
    if (exportBtn) {
        exportBtn.style.display = runner.final_turn_export_ready === true ? "" : "none";
    }
    const badge = $("hud-runner-badge");
    if (badge) {
        const status = String(runner.status || "idle").toUpperCase();
        badge.textContent = status;
        badge.classList.toggle("is-running", runner.running === true);
        badge.classList.toggle("is-finished", runner.finished === true);
        badge.classList.toggle("is-error", status === "ERROR");
    }
    const clocks = $("hud-clocks-used");
    if (clocks) {
        clocks.textContent = String(pick(runner.clocks_used, 0));
    }
    const career = activeCareerInfo(state.session);
    const runnerTurn = Number(pick(runner.turn, 0));
    const idleCareerTurn =
        runnerTurn === 0 && career && Number(career.scenario_id) === Number(state.selectedScenario)
            ? Number(career.turn || 0)
            : 0;
    const hasData = runnerTurn > 0;
    const shown = (value) => (hasData ? String(value) : "~");
    const turn = $("hud-turn-val");
    if (turn) {
        const displayTurn = runnerTurn > 0 ? runnerTurn : idleCareerTurn;
        turn.textContent = displayTurn > 0 ? `${displayTurn} / ${TOTAL_TURNS}` : `~ / ${TOTAL_TURNS}`;
    }
    const stats = runner.stats || {};
    const hpText = $("hud-hp-text");
    if (hpText) {
        hpText.textContent = hasData ? `${pick(stats.hp, 0)} / ${pick(stats.max_hp, 100)}` : "~ / ~";
    }
    const hpFill = $("hud-hp-fill");
    if (hpFill) {
        const max = Number(pick(stats.max_hp, 100)) || 100;
        const pct = Math.max(0, Math.min(100, (Number(pick(stats.hp, 0)) / max) * 100));
        hpFill.style.width = hasData ? `${pct}%` : "0%";
    }
    const moodBadge = $("hud-mood-badge");
    if (moodBadge) {
        for (const cls of MOOD_CLASSES) {
            moodBadge.classList.remove(cls);
        }
        if (hasData) {
            const mood = Math.max(1, Math.min(5, Number(pick(stats.mood, 3))));
            moodBadge.textContent = MOOD_LABELS[mood - 1];
            moodBadge.classList.add(MOOD_CLASSES[mood - 1]);
        } else {
            moodBadge.textContent = "~";
        }
    }
    const lastAction = $("hud-last-action");
    if (lastAction) {
        lastAction.textContent = runner.last_action || "WAITING";
    }
    const mapping = { spd: "speed", sta: "stamina", pwr: "power", gut: "guts", wit: "wit", sp: "sp", fans: "fans" };
    for (const [key, field] of Object.entries(mapping)) {
        const node = $(`stat-val-${key}`);
        if (node) {
            node.textContent = shown(pick(stats[field], 0));
        }
    }
    const tokens = runner.tokens || {};
    for (const key of ["da", "pa", "vo", "vi", "me"]) {
        const node = $(`tok-val-${key}`);
        if (node) {
            node.textContent = shown(pick(tokens[key], 0));
        }
    }
    renderOverview(runner, state.session);
    syncScenarioArt(state.selectedScenario);
    renderHistory(runner.history || []);
    renderResult(runner.result);
    renderError(runner.error);
    const runBtn = $("run-career-btn");
    const stopBtn = $("stop-career-btn");
    if (runBtn) {
        runBtn.disabled =
            runner.running === true ||
            !state.session ||
            !state.session.logged_in ||
            !activeCareerMatchesSelection(state.session) ||
            isCmSupportBlocked(state.session);
    }
    if (stopBtn) {
        stopBtn.disabled = runner.running !== true;
    }
}

function spiritGoddessClass(slot) {
    if (!slot || typeof slot !== "object") {
        return "";
    }
    const eff = Number(slot.effect_group_id || 0);
    const sid = Number(slot.spirit_id || 0);
    const check = (val) => {
        if (val === 9040 || val === 1 || (val >= 100 && val < 200) || (val >= 1000 && val < 2000)) {
            return "is-darley";
        }
        if (val === 9041 || val === 2 || (val >= 200 && val < 300) || (val >= 2000 && val < 3000)) {
            return "is-godolphin";
        }
        if (val === 9042 || val === 3 || (val >= 300 && val < 400) || (val >= 3000 && val < 4000)) {
            return "is-byerley";
        }
        return "";
    };
    return check(eff) || check(sid) || (sid > 0 ? ["is-darley", "is-godolphin", "is-byerley"][(sid - 1) % 3] : "");
}

const CRYSTAL_SILHOUETTES = [
    "M14.2 3.2 C17.6 7.4, 21.6 10.6, 24.4 14.2 C21.0 17.8, 17.2 21.4, 13.8 24.8 C10.0 21.2, 6.4 17.6, 3.6 13.8 C6.8 10.4, 10.6 6.8, 14.2 3.2 Z",
    "M13.8 3.0 C17.4 6.8, 21.4 10.4, 24.6 13.6 C21.2 17.6, 17.4 21.2, 14.2 25.0 C10.4 21.4, 6.6 17.8, 3.4 14.2 C6.8 10.6, 10.4 6.6, 13.8 3.0 Z",
    "M14.4 3.4 C17.8 7.0, 21.2 10.8, 24.5 14.4 C20.8 18.0, 17.2 21.2, 13.6 24.6 C10.0 21.0, 6.4 17.4, 3.5 13.6 C6.9 10.2, 10.8 6.8, 14.4 3.4 Z",
    "M13.6 3.2 C17.2 7.2, 21.4 10.2, 24.4 13.8 C21.0 17.4, 17.6 21.6, 14.2 24.8 C10.6 21.4, 6.6 17.6, 3.6 14.0 C7.0 10.4, 10.2 6.8, 13.6 3.2 Z",
];

const CRYSTAL_PALETTES = {
    "": { fill: "#110C0F", edge: "#6E5A4C", edgeAlpha: ".72", facet: "#D4AE6A", facetAlpha: ".22", glint: "#F4ECE8", glintAlpha: ".14" },
    "is-darley": { fill: "#C4363A", edge: "#D4AE6A", edgeAlpha: ".90", facet: "#6E1A1D", facetAlpha: ".46", glint: "#F4ECE8", glintAlpha: ".56" },
    "is-godolphin": { fill: "#4B86BA", edge: "#F4ECE8", edgeAlpha: ".88", facet: "#183654", facetAlpha: ".46", glint: "#F4ECE8", glintAlpha: ".60" },
    "is-byerley": { fill: "#D4AE6A", edge: "#F4ECE8", edgeAlpha: ".92", facet: "#6E5220", facetAlpha: ".42", glint: "#F4ECE8", glintAlpha: ".64" },
};

function buildHandCrystalSvg(slotNum, isApex, gCls) {
    const ns = "http://www.w3.org/2000/svg";
    const pal = CRYSTAL_PALETTES[gCls || ""] || CRYSTAL_PALETTES[""];
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", isApex ? "gm-crystal-svg is-apex" : "gm-crystal-svg");
    svg.setAttribute("viewBox", isApex ? "0 0 42 42" : "0 0 28 28");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");

    if (isApex) {
        const aureole = document.createElementNS(ns, "path");
        aureole.setAttribute("d", "M21.2 2.4 C26.4 9.2, 32.8 15.4, 39.6 20.8 C32.6 26.2, 26.4 32.4, 20.8 39.6 C15.4 32.6, 9.2 26.4, 2.4 21.2 C9.4 15.6, 15.6 9.4, 21.2 2.4 Z");
        aureole.setAttribute("stroke", "#D4AE6A");
        aureole.setAttribute("stroke-opacity", gCls ? ".74" : ".44");
        aureole.setAttribute("stroke-width", "1.15");
        aureole.setAttribute("stroke-linecap", "round");
        svg.append(aureole);

        const aureoleInner = document.createElementNS(ns, "path");
        aureoleInner.setAttribute("d", "M21.0 6.2 C25.0 11.4, 30.2 16.6, 35.8 21.0 C30.4 25.2, 25.2 30.4, 21.0 35.8 C16.8 30.4, 11.6 25.2, 6.2 21.0 C11.8 16.6, 16.8 11.4, 21.0 6.2 Z");
        aureoleInner.setAttribute("stroke", "#F4ECE8");
        aureoleInner.setAttribute("stroke-opacity", gCls ? ".36" : ".18");
        aureoleInner.setAttribute("stroke-width", ".85");
        svg.append(aureoleInner);

        const rays = document.createElementNS(ns, "path");
        rays.setAttribute("d", "M21 0.6 C21.2 1.8, 21.2 2.6, 21 3.8 M21 38.2 C21.2 39.4, 21.2 40.2, 21 41.4 M0.6 21 C1.8 21.2, 2.6 21.2, 3.8 21 M38.2 21 C39.4 21.2, 40.2 21.2, 41.4 21");
        rays.setAttribute("stroke", "#D4AE6A");
        rays.setAttribute("stroke-opacity", gCls ? ".62" : ".32");
        rays.setAttribute("stroke-width", "1.05");
        rays.setAttribute("stroke-linecap", "round");
        svg.append(rays);

        const stone = document.createElementNS(ns, "path");
        stone.setAttribute("d", "M21.2 9.4 C24.6 13.8, 28.4 17.4, 32.6 21.0 C28.2 24.6, 24.4 28.4, 20.8 32.6 C17.4 28.2, 13.6 24.4, 9.4 20.8 C13.8 17.4, 17.4 13.6, 21.2 9.4 Z");
        stone.setAttribute("fill", pal.fill);
        stone.setAttribute("stroke", pal.edge);
        stone.setAttribute("stroke-opacity", pal.edgeAlpha);
        stone.setAttribute("stroke-width", "1.3");
        svg.append(stone);

        const rib = document.createElementNS(ns, "path");
        rib.setAttribute("d", "M21.1 11.4 C20.6 17.2, 21.2 23.6, 20.8 30.2 M11.6 20.9 C17.6 20.4, 24.2 21.0, 30.2 21.0");
        rib.setAttribute("stroke", pal.facet);
        rib.setAttribute("stroke-opacity", pal.facetAlpha);
        rib.setAttribute("stroke-width", ".9");
        rib.setAttribute("stroke-linecap", "round");
        svg.append(rib);

        const glint = document.createElementNS(ns, "path");
        glint.setAttribute("d", "M19.8 13.6 C17.8 15.8, 15.6 17.8, 13.6 19.6 C16.0 18.6, 18.2 16.8, 19.8 13.6 Z");
        glint.setAttribute("fill", pal.glint);
        glint.setAttribute("fill-opacity", pal.glintAlpha);
        svg.append(glint);

        return svg;
    }

    const bodyPath = CRYSTAL_SILHOUETTES[Math.abs(Number(slotNum || 0)) % CRYSTAL_SILHOUETTES.length];
    const body = document.createElementNS(ns, "path");
    body.setAttribute("d", bodyPath);
    body.setAttribute("fill", pal.fill);
    body.setAttribute("stroke", pal.edge);
    body.setAttribute("stroke-opacity", pal.edgeAlpha);
    body.setAttribute("stroke-width", gCls ? "1.35" : "1.1");
    body.setAttribute("stroke-linejoin", "round");
    svg.append(body);

    const crease = document.createElementNS(ns, "path");
    crease.setAttribute("d", "M14.1 6.4 C13.5 11.2, 14.4 16.4, 13.8 21.6 M6.8 14.0 C11.4 13.4, 16.8 14.4, 21.2 13.8");
    crease.setAttribute("stroke", pal.facet);
    crease.setAttribute("stroke-opacity", pal.facetAlpha);
    crease.setAttribute("stroke-width", ".85");
    crease.setAttribute("stroke-linecap", "round");
    svg.append(crease);

    const glint = document.createElementNS(ns, "path");
    glint.setAttribute("d", "M13.2 7.2 C11.4 9.4, 9.4 11.4, 7.6 13.0 C10.0 12.0, 11.8 10.2, 13.2 7.2 Z");
    glint.setAttribute("fill", pal.glint);
    glint.setAttribute("fill-opacity", pal.glintAlpha);
    svg.append(glint);

    return svg;
}

function renderGrandMastersOverview(gmData) {
    const gm = gmData || {};
    const levels = Array.isArray(gm.venus_levels) ? gm.venus_levels : [0, 0, 0];
    for (let i = 0; i < 3; i += 1) {
        const lvl = Math.max(0, Math.min(5, Number(levels[i] || 0)));
        const fill = $(`gm-fill-${i}`);
        if (fill) {
            fill.style.width = `${(lvl / 5) * 100}%`;
        }
        const lvlNode = $(`gm-lvl-${i}`);
        if (lvlNode) {
            lvlNode.textContent = `Lv ${lvl}`;
        }
    }

    const activeG = Number(gm.active_goddess || 0);
    const gMeta = GODDESS_META[activeG];
    const wisdomBadge = $("gm-wisdom-badge");
    if (wisdomBadge) {
        wisdomBadge.className = `gm-wisdom-badge ${gMeta ? gMeta.cls : ""}`.trim();
        wisdomBadge.innerHTML = "";
        if (gMeta) {
            const swatch = make("span", `gm-wisdom-swatch ${gMeta.cls}`);
            swatch.setAttribute("aria-hidden", "true");
            swatch.append(buildHandCrystalSvg(activeG, false, gMeta.cls));
            wisdomBadge.append(swatch, document.createTextNode(gMeta.name));
        } else {
            wisdomBadge.textContent = "None";
        }
    }

    const racesNode = $("gm-races-val");
    if (racesNode) {
        racesNode.textContent = `${Number(gm.gm_race_wins || 0)} / ${Number(gm.gm_race_total || 0)}`;
    }

    const pyHost = $("gm-pyramid-grid");
    if (pyHost) {
        pyHost.className = "gm-pyramid";
        pyHost.innerHTML = "";

        const byNum = new Map();
        for (const item of gm.pyramid || []) {
            if (item && item.num) {
                byNum.set(Number(item.num), item);
            }
        }
        PYRAMID_ROWS.forEach((rowNums, rowIdx) => {
            const tier = make("div", `gm-tier gm-tier-${rowIdx}`);
            const len = rowNums.length;
            rowNums.forEach((num, idx) => {
                const slot = byNum.get(num);
                const gCls = spiritGoddessClass(slot);
                const classes = ["gm-tile"];
                if (num === 15) {
                    classes.push("is-apex");
                }
                if (gCls) {
                    classes.push(gCls);
                }
                const tile = make("span", classes.join(" "));
                tile.dataset.slotNum = String(num);
                if (rowIdx >= 2 && len > 1) {
                    const norm = ((idx / (len - 1)) * 2) - 1;
                    const archRem = (1 - norm * norm) * (rowIdx === 3 ? 0.24 : 0.12);
                    tile.style.transform = `translateY(${archRem.toFixed(3)}rem)`;
                }
                tile.append(buildHandCrystalSvg(num, num === 15, gCls));
                tier.append(tile);
            });
            pyHost.append(tier);
        });
    }
}

function renderOverview(runner, session) {
    const viewScen = runner && runner.running === true
        ? Number(runner.scenario_id || state.selectedScenario)
        : Number(state.selectedScenario);
    const glBody = $("gl-overview-body");
    const gmBody = $("gm-overview-body");
    const titleNode = $("gl-title");
    if (glBody) {
        glBody.hidden = viewScen !== 3;
    }
    if (gmBody) {
        gmBody.hidden = viewScen !== 5;
    }
    if (titleNode) {
        titleNode.textContent = viewScen === 5 ? "Grand Masters" : "Grand Live";
    }

    const career = activeCareerInfo(session);
    const runnerTurn = Number((runner && runner.turn) || 0);
    const fallbackTurn = career && Number(career.scenario_id) === viewScen ? Number(career.turn || 0) : 0;
    const turn = Math.max(0, Math.min(TOTAL_TURNS, runnerTurn > 0 ? runnerTurn : fallbackTurn));

    if (viewScen === 3) {
        const tokens = (runner && runner.tokens) || {};
        const keys = ["da", "pa", "vo", "vi", "me"];
        const values = keys.map((key) => Number(pick(tokens[key], 0)));
        const scale = Math.max(1, ...values);
        for (const [i, key] of keys.entries()) {
            const fill = $(`tok-fill-${key}`);
            if (!fill) {
                continue;
            }
            fill.style.width = `${Math.min(100, (values[i] / scale) * 100)}%`;
        }
    } else {
        const useRunnerGm = runner && Number(runner.scenario_id) === 5 && runnerTurn > 0 && runner.gm;
        const gmData = useRunnerGm
            ? runner.gm
            : (career && Number(career.scenario_id) === 5 && career.gm)
                ? career.gm
                : null;
        renderGrandMastersOverview(gmData);
    }

    const turnText = $("gl-turn");
    if (turnText) {
        turnText.textContent = `${turn} / ${TOTAL_TURNS}`;
    }
    const turnFill = $("gl-turn-fill");
    if (turnFill) {
        turnFill.style.width = `${(turn / TOTAL_TURNS) * 100}%`;
    }
}

function renderHistory(history) {
    const body = $("turn-log-tbody");
    const wrap = $("turn-log-wrap");
    if (!body) {
        return;
    }
    state.historyCount = Array.isArray(history) ? history.length : 0;
    if (wrap) {
        wrap.classList.toggle("is-empty", state.historyCount === 0);
    }
    fitPortraitToStage();
    const signature = history.map((entry) => `${entry.turn}|${entry.kind}|${entry.action}`).join("\n");
    if (signature === state.historySig) {
        return;
    }
    state.historySig = signature;
    const pinned = !wrap || wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 40;
    body.innerHTML = "";
    if (!history.length) {
        const row = make("tr", "log-empty-row");
        const cell = make("td", null, "No turns recorded yet.");
        cell.colSpan = 3;
        row.append(cell);
        body.append(row);
        return;
    }
    const lessonLabels = new Map([
        ["Song", "Song learned"],
        ["Lesson", "Lesson completed"],
    ]);
    for (const entry of history) {
        const row = document.createElement("tr");
        row.append(make("td", "col-turn", pick(entry.turn, "")));
        row.append(make("td", "col-kind", pick(entry.kind, "")));
        const action = pick(lessonLabels.get(entry.kind), pick(entry.action, ""));
        row.append(make("td", "col-action", action));
        body.append(row);
    }
    if (wrap && pinned) {
        wrap.scrollTop = wrap.scrollHeight;
    }
}

function updateBannerPresence() {
    const rb = $("hud-result-banner");
    const eb = $("hud-error-banner");
    state.hasBanner = Boolean(
        (rb && rb.style.display !== "none" && rb.textContent) ||
        (eb && eb.style.display !== "none" && eb.textContent)
    );
    fitPortraitToStage();
}

function renderResult(result) {
    const banner = $("hud-result-banner");
    if (!banner) {
        return;
    }
    if (!result) {
        banner.style.display = "none";
        banner.textContent = "";
        updateBannerPresence();
        return;
    }
    banner.style.display = "flex";
    if (result.reason === "career_complete") {
        banner.textContent = `FINISHED · CAREER COMPLETE · TURN ${pick(result.turn, "?")}`;
    } else if (result.rank != null || result.rank_score != null) {
        banner.textContent = `FINISHED · SCORE ${pick(result.rank_score, "?")} · RANK ${pick(result.rank, "?")}`;
    } else {
        banner.textContent = `FINISHED · ${String(result.reason || "DONE").toUpperCase()}`;
    }
    updateBannerPresence();
}

function renderError(message) {
    const banner = $("hud-error-banner");
    if (!banner) {
        return;
    }
    if (!message) {
        banner.style.display = "none";
        banner.textContent = "";
        updateBannerPresence();
        return;
    }
    banner.style.display = "block";
    banner.textContent = message;
    updateBannerPresence();
}

async function startQr() {
    clearTimeout(state.qrTimer);
    setQrHint(QR_HINT_IDLE);
    const box = $("qr-svg-box");
    if (box) {
        box.innerHTML = "";
        box.append(make("div", "qr-placeholder", "Requesting code..."));
    }
    showAuthError("");
    try {
        const response = await api("/api/auth/qr/start", "POST", {});
        if (box) {
            box.innerHTML = "";
            box.insertAdjacentHTML("afterbegin", response.qr_svg);
        }
        setQrHint(QR_HINT_IDLE);
        state.qrActive = true;
        state.qrRetries = 0;
        state.qrInterval = nextPollDelaySec(response.interval, false);
        scheduleQrPoll(state.qrInterval);
    } catch (error) {
        state.qrActive = false;
        state.qrRetries += 1;
        setQrHint(QR_HINT_IDLE);
        showAuthError(error.message);
        if (state.qrRetries <= 3) {
            clearTimeout(state.qrTimer);
            state.qrTimer = setTimeout(startQr, 1500 * state.qrRetries);
        }
    }
}

function scheduleQrPoll(seconds) {
    clearTimeout(state.qrTimer);
    state.qrTimer = setTimeout(pollQr, Math.max(1, seconds) * 1000);
}

function setAuthConnecting(active, label) {
    state.authConnecting = Boolean(active);
    const ids = [
        "auth-tab-credentials",
        "auth-tab-qr",
        "qr-refresh-btn",
        "guard-reset-btn",
        "cred-login-btn",
        "guard-verify-btn",
    ];
    for (const id of ids) {
        const el = $(id);
        if (el) {
            el.disabled = state.authConnecting;
        }
    }
    if (state.authConnecting) {
        showAuthError("");
        const text = label || "Connecting to Umamusume";
        const qrPanel = $("qr-panel");
        const guardPanel = $("guard-panel");
        if (qrPanel && !qrPanel.hidden) {
            setQrHint(text, { animated: true, connecting: true });
        } else if (guardPanel && !guardPanel.hidden) {
            const promptNode = $("guard-prompt");
            const codeField = $("guard-code-field");
            const verifyBtn = $("guard-verify-btn");
            if (promptNode) {
                promptNode.textContent = "Steam approved.";
            }
            if (codeField) {
                codeField.hidden = true;
            }
            if (verifyBtn) {
                verifyBtn.hidden = true;
            }
            setGuardStatus(text, { animated: true, connecting: true, visible: true });
        } else {
            const loginBtn = $("cred-login-btn");
            if (loginBtn) {
                loginBtn.textContent = "CONNECTING…";
            }
        }
    } else {
        const qrPanel = $("qr-panel");
        if (qrPanel && !qrPanel.hidden) {
            setQrHint(QR_HINT_IDLE);
        }
        setGuardStatus("", { visible: false });
        const loginBtn = $("cred-login-btn");
        if (loginBtn) {
            loginBtn.textContent = "SIGN IN";
        }
        const verifyBtn = $("guard-verify-btn");
        if (verifyBtn) {
            verifyBtn.textContent = "VERIFY";
        }
    }
}

async function finalizeApprovedLogin(response) {
    state.qrActive = false;
    state.credPollActive = false;
    clearTimeout(state.qrTimer);
    clearTimeout(state.credTimer);
    setAuthConnecting(true, "Connecting to Umamusume");
    try {
        let finalRes = response;
        if (response.status === "steam_approved") {
            finalRes = await api("/api/auth/finalize", "POST", {}, 60000);
        }
        await completeSteamApproval(finalRes);
    } catch (error) {
        const credPanel = $("credentials-panel");
        if (credPanel && !credPanel.hidden) {
            resetCredentialsUi();
        } else {
            setAuthConnecting(false);
        }
        showAuthError(error.message);
    }
}

async function completeSteamApproval(response) {
    state.qrActive = false;
    state.credPollActive = false;
    clearTimeout(state.qrTimer);
    clearTimeout(state.credTimer);
    const passInput = $("steam-pass-input");
    if (passInput) {
        passInput.value = "";
    }
    const guardInput = $("steam-guard-input");
    if (guardInput) {
        guardInput.value = "";
    }
    saveSteamToken(response.refresh_token || "");
    adoptDeviceState(response);
    try {
        await refreshSession();
    } finally {
        setAuthConnecting(false);
    }
}

function setAuthTab(tab, triggerQr) {
    if (state.authConnecting) {
        return;
    }
    const hasPwd = Boolean(state.session && state.session.password_auth);
    const chosen = hasPwd && tab === "credentials" ? "credentials" : "qr";
    state.authTab = chosen;
    const tabs = $("auth-mode-tabs");
    const credPanel = $("credentials-panel");
    const qrPanel = $("qr-panel");
    const credBtn = $("auth-tab-credentials");
    const qrBtn = $("auth-tab-qr");
    if (tabs) {
        tabs.hidden = !hasPwd;
    }
    if (credPanel) {
        credPanel.hidden = chosen !== "credentials";
    }
    if (qrPanel) {
        qrPanel.hidden = chosen !== "qr";
    }
    if (credBtn && qrBtn) {
        const credOn = chosen === "credentials";
        credBtn.classList.toggle("btn-brass", credOn);
        credBtn.classList.toggle("btn-quiet", !credOn);
        credBtn.setAttribute("aria-pressed", String(credOn));
        qrBtn.classList.toggle("btn-brass", !credOn);
        qrBtn.classList.toggle("btn-quiet", credOn);
        qrBtn.setAttribute("aria-pressed", String(!credOn));
    }
    showAuthError("");
    if (chosen === "credentials") {
        state.qrActive = false;
        clearTimeout(state.qrTimer);
    } else if (triggerQr && !state.qrActive) {
        startQr();
    }
}

function resetCredentialsUi() {
    state.credPollActive = false;
    state.authConnecting = false;
    clearTimeout(state.credTimer);
    setAuthConnecting(false);
    const credForm = $("credentials-form");
    const guardPanel = $("guard-panel");
    const guardInput = $("steam-guard-input");
    const guardBtn = $("guard-verify-btn");
    const loginBtn = $("cred-login-btn");
    if (credForm) {
        credForm.hidden = false;
    }
    if (guardPanel) {
        guardPanel.hidden = true;
    }
    if (guardInput) {
        guardInput.value = "";
    }
    setGuardStatus("", { visible: false });
    if (guardBtn) {
        guardBtn.disabled = false;
        guardBtn.textContent = "VERIFY";
    }
    if (loginBtn) {
        loginBtn.disabled = false;
        loginBtn.textContent = "SIGN IN";
    }
    showAuthError("");
}

function renderGuardChallenge(res) {
    const types = Array.isArray(res.guard_types) ? res.guard_types : [];
    const hint = res.hint ? String(res.hint) : "";
    const credForm = $("credentials-form");
    const guardPanel = $("guard-panel");
    const codeField = $("guard-code-field");
    const verifyBtn = $("guard-verify-btn");
    const promptNode = $("guard-prompt");
    if (credForm) {
        credForm.hidden = true;
    }
    if (guardPanel) {
        guardPanel.hidden = false;
    }

    const allowsPush = types.includes("device_confirm") || types.includes("email_confirm");
    const needsCode = !allowsPush && (types.includes("email_code") || types.includes("device_code") || types.length === 0);
    if (codeField) {
        codeField.hidden = !needsCode;
    }
    if (verifyBtn) {
        verifyBtn.hidden = !needsCode;
    }

    let text = "Approve this sign-in using the Steam Mobile app.";
    if (types.includes("device_confirm")) {
        text = "Approve this sign-in using the Steam Mobile app.";
    } else if (types.includes("email_confirm")) {
        text = "Click the confirmation link sent to your Steam email.";
    } else if (types.includes("email_code")) {
        text = hint
            ? `Enter the Steam Guard code sent to ${hint}.`
            : "Enter the Steam Guard code sent to your email.";
    } else if (needsCode) {
        text = "Enter your 5-character Steam Guard code.";
    }
    if (promptNode) {
        promptNode.textContent = text;
    }

    if (allowsPush) {
        setGuardStatus("Waiting for approval", { animated: true, visible: true });
        state.credPollActive = true;
        state.credRetries = 0;
        state.credInterval = nextPollDelaySec(res.interval, false);
        scheduleCredPoll(state.credInterval);
    } else {
        setGuardStatus("", { visible: false });
        state.credPollActive = false;
        clearTimeout(state.credTimer);
    }
    if (needsCode) {
        const input = $("steam-guard-input");
        if (input) {
            input.focus();
        }
    }
}

function scheduleCredPoll(seconds) {
    clearTimeout(state.credTimer);
    state.credTimer = setTimeout(pollCredentials, Math.max(1, seconds) * 1000);
}

async function pollCredentials() {
    if (!state.credPollActive || state.credPollInFlight) {
        return;
    }
    state.credPollInFlight = true;
    try {
        const res = await api("/api/auth/credentials/poll", "POST", { defer_login: true }, 30000);
        if (res.status === "steam_approved" || res.status === "approved" || res.logged_in === true) {
            await finalizeApprovedLogin(res);
            return;
        }
        if (String(res.status || "").toLowerCase() === "expired") {
            resetCredentialsUi();
            showAuthError("Sign-in session expired — enter your credentials again.");
            return;
        }
        if (res.had_remote_interaction === true) {
            setGuardStatus("Confirming sign-in", { animated: true, visible: true });
        }
        state.credInterval = nextPollDelaySec(res.interval, res.had_remote_interaction === true);
        state.credRetries = 0;
        scheduleCredPoll(state.credInterval);
    } catch (error) {
        state.credRetries += 1;
        showAuthError(error.message);
        if (error.status === 400 || state.credRetries > 3) {
            state.credPollActive = false;
            return;
        }
        scheduleCredPoll(Math.max(3, state.credInterval * state.credRetries));
    } finally {
        state.credPollInFlight = false;
    }
}

async function submitCredentialsLogin(event) {
    if (event) {
        event.preventDefault();
    }
    const userInput = $("steam-user-input");
    const passInput = $("steam-pass-input");
    const btn = $("cred-login-btn");
    const username = userInput ? userInput.value.trim() : "";
    const password = passInput ? passInput.value : "";
    if (!username || !password) {
        showAuthError("Enter both your Steam username and password.");
        return;
    }
    showAuthError("");
    if (btn) {
        btn.disabled = true;
        btn.textContent = "SIGNING IN…";
    }
    try {
        const res = await api("/api/auth/credentials/start", "POST", { username, password, defer_login: true }, 45000);
        if (res.status === "steam_approved" || res.status === "approved" || res.logged_in === true) {
            await finalizeApprovedLogin(res);
            return;
        }
        if (passInput) {
            passInput.value = "";
        }
        renderGuardChallenge(res);
    } catch (error) {
        showAuthError(error.message);
    } finally {
        if (btn && !state.authConnecting) {
            btn.disabled = false;
            btn.textContent = "SIGN IN";
        }
    }
}

async function submitGuardCode(event) {
    if (event) {
        event.preventDefault();
    }
    const input = $("steam-guard-input");
    const btn = $("guard-verify-btn");
    const code = input ? input.value.trim() : "";
    if (!code) {
        showAuthError("Enter your Steam Guard code.");
        return;
    }
    showAuthError("");
    if (btn) {
        btn.disabled = true;
        btn.textContent = "VERIFYING…";
    }
    try {
        const res = await api("/api/auth/credentials/code", "POST", { code, defer_login: true }, 45000);
        if (res.status === "steam_approved" || res.status === "approved" || res.logged_in === true) {
            await finalizeApprovedLogin(res);
            return;
        }
        setGuardStatus("Verifying with Steam", { animated: true, connecting: true, visible: true });
        state.credPollActive = true;
        state.credRetries = 0;
        scheduleCredPoll(1);
    } catch (error) {
        showAuthError(error.message);
    } finally {
        if (btn && !state.authConnecting) {
            btn.disabled = false;
            btn.textContent = "VERIFY";
        }
    }
}

async function pollQr() {
    if (!state.qrActive || state.qrPollInFlight) {
        return;
    }
    state.qrPollInFlight = true;
    try {
        const response = await api("/api/auth/qr/poll", "POST", { defer_login: true }, 120000);
        if (response.status === "steam_approved" || response.status === "approved" || response.logged_in === true) {
            await finalizeApprovedLogin(response);
            return;
        }
        const qrState = String(response.status || "pending").toLowerCase();
        if (qrState === "expired" || qrState === "refused") {
            state.qrActive = false;
            clearTimeout(state.qrTimer);
            state.qrTimer = setTimeout(startQr, 1200);
            return;
        }
        if (response.qr_svg) {
            const box = $("qr-svg-box");
            if (box) {
                box.innerHTML = "";
                box.insertAdjacentHTML("afterbegin", response.qr_svg);
            }
            setQrHint(`Code refreshed · ${QR_HINT_IDLE}`);
        } else if (response.had_remote_interaction === true) {
            setQrHint("Waiting for Steam approval", { animated: true });
        } else {
            setQrHint(QR_HINT_IDLE);
        }
        state.qrInterval = nextPollDelaySec(response.interval, response.had_remote_interaction === true);
        state.qrRetries = 0;
        scheduleQrPoll(state.qrInterval);
    } catch (error) {
        state.qrRetries += 1;
        if (state.qrRetries > 3) {
            state.qrActive = false;
            showAuthError(error.message);
            return;
        }
        showAuthError(error.message);
        scheduleQrPoll(state.qrInterval * state.qrRetries);
    } finally {
        state.qrPollInFlight = false;
    }
}

async function logout() {
    state.qrActive = false;
    state.qrPollInFlight = false;
    state.credPollActive = false;
    state.credPollInFlight = false;
    clearTimeout(state.qrTimer);
    clearTimeout(state.credTimer);
    const passInput = $("steam-pass-input");
    if (passInput) {
        passInput.value = "";
    }
    resetCredentialsUi();
    saveSteamToken("");
    saveBrainKey("");
    saveDeviceState(null);
    state.userPickedScenario = false;
    try {
        state.authTab = "";
        await api("/api/logout", "POST", {});
        const session = await refreshSession();
        if (!session.logged_in) {
            const nextTab = defaultAuthTab(session);
            setAuthTab(nextTab, nextTab === "qr");
        }
    } catch (error) {
        showAuthError(error.message);
    }
}

async function saveKey() {
    const key = $("key-input").value.trim();
    if (!key || key === state.keyMask) {
        return;
    }
    setFeedback("key-feedback", "Saving...", "");
    try {
        await api("/api/config/brain", "POST", { api_key: key });
        saveBrainKey(key);
        delete $("key-input").dataset.masked;
        $("key-input").value = "";
        $("key-input").type = "password";
        setFeedback("key-feedback", "", "");
        await refreshSession();
    } catch (error) {
        setFeedback("key-feedback", error.message, "err");
    }
}

async function startCareer() {
    if (!state.session) {
        return;
    }
    if (!activeCareerMatchesSelection(state.session)) {
        return;
    }
    try {
        const payload = {
            scenario_id: Number(state.selectedScenario),
            mode: String(state.selectedMode),
            burn_clocks: Boolean(state.session.burn_clocks),
        };
        if (state.session.cm_enabled && state.selectedMode === "ace_factory") {
            payload.cm_config = getCmConfig(state.session);
        }
        const response = await api("/api/career/run", "POST", payload);
        if (state.session) {
            state.session.runner = response.runner;
        }
        renderGrimoireNav(state.session);
        renderRunner(response.runner);
        startRunnerPolling();
    } catch (error) {
        setStatus(`Run failed: ${error.message}`, "error");
        refreshSession().catch(() => markDisconnected());
    }
}

async function stopCareer() {
    try {
        const response = await api("/api/career/runner/stop", "POST", {});
        if (state.session) {
            state.session.runner = response.runner;
        }
        renderRunner(response.runner);
    } catch (error) {
        setStatus(`Stop failed: ${error.message}`, "error");
    }
}

function paintDelay(delay) {
    const config = delay || {};
    const min = $("turn-delay-min");
    const max = $("turn-delay-max");
    if (!min || !max) {
        return;
    }
    min.value = Number(pick(config.restore_min, pick(config.min, 1.6))).toFixed(1);
    max.value = Number(pick(config.restore_max, pick(config.max, 3.7))).toFixed(1);
    min.disabled = Boolean(config.disabled);
    max.disabled = Boolean(config.disabled);
}

async function setTurnDelay() {
    const current = (state.session && state.session.turn_delay) || {};
    if (current.disabled) {
        return;
    }
    const min = Number($("turn-delay-min").value);
    const max = Number($("turn-delay-max").value);
    try {
        const saved = await api("/api/settings/turn-delay", "POST", { min, max, disabled: false });
        if (state.session) {
            state.session.turn_delay = saved.turn_delay || saved;
        }
        paintDelay(state.session && state.session.turn_delay);
    } catch (error) {
        setStatus(`Delay update failed: ${error.message}`, "error");
    }
}

function paintTemptFate(on) {
    $("tempt-fate-btn").dataset.enabled = String(on);
    setToggle("tempt-fate-btn", on);
}

function paintBurnClocks(on) {
    setToggle("burn-clocks-btn", on);
}

async function toggleTemptFate(event) {
    const button = $("tempt-fate-btn");
    if (event && event.detail > 0 && typeof button.blur === "function") {
        button.blur();
    }
    const next = button.dataset.enabled !== "true";
    const delay = (state.session && state.session.turn_delay) || {};
    const body = next
        ? { min: 0, max: 0, disabled: true }
        : {
            min: Number(pick(delay.restore_min, 1.6)),
            max: Number(pick(delay.restore_max, 3.7)),
            disabled: false,
        };
    const seq = ++state.temptSeq;
    state.pendingTempt = next;
    paintTemptFate(next);
    try {
        const saved = await api("/api/settings/turn-delay", "POST", body);
        if (seq !== state.temptSeq) {
            return;
        }
        state.pendingTempt = null;
        const delayCfg = saved.turn_delay || saved;
        if (state.session) {
            state.session.turn_delay = delayCfg;
        }
        paintTemptFate(Boolean(delayCfg.disabled));
        paintDelay(delayCfg);
    } catch (error) {
        if (seq === state.temptSeq) {
            state.pendingTempt = null;
            paintTemptFate(!next);
            setStatus(`Tempt fate: ${error.message}`, "error");
        }
    }
}

async function toggleBurnClocks(event) {
    if (!state.session) {
        return;
    }
    const button = $("burn-clocks-btn");
    if (button && event && event.detail > 0 && typeof button.blur === "function") {
        button.blur();
    }
    const next = !state.session.burn_clocks;
    const seq = ++state.burnSeq;
    state.session.burn_clocks = next;
    state.pendingBurn = next;
    paintBurnClocks(next);
    try {
        const response = await api("/api/career/runner/burn_clocks", "POST", { burn_clocks: next });
        if (seq === state.burnSeq) {
            state.pendingBurn = null;
            state.session.burn_clocks = Boolean(response.burn_clocks);
            paintBurnClocks(Boolean(response.burn_clocks));
        }
    } catch (error) {
        if (seq === state.burnSeq) {
            state.pendingBurn = null;
            state.session.burn_clocks = !next;
            paintBurnClocks(!next);
            setStatus(`Burn clocks failed: ${error.message}`, "error");
        }
    }
}


function applySession(session) {
    state.session = session;
    state.cmCatalog = session.cm_catalog || state.cmCatalog;
    state.veterans = Array.isArray(session.veterans) ? session.veterans : [];
    if (session.cm_config && state.pendingCmMode === null) {
        state.cmConfig = session.cm_config;
    }
    if (state.pendingTempt !== null && session.turn_delay) {
        session.turn_delay.disabled = state.pendingTempt;
    }
    if (state.pendingBurn !== null) {
        session.burn_clocks = state.pendingBurn;
    }
    const keySeed = (session.brain || {}).api_key_seed || "";
    if (keySeed && !readBrainKey()) {
        saveBrainKey(keySeed);
    }
    adoptDeviceState(session);
    const logged = Boolean(session.logged_in);
    document.body.classList.toggle("pre-login", !logged);
    const loginView = $("login-view");
    const dashView = $("dashboard-view");
    if (loginView) {
        loginView.style.display = logged ? "none" : "flex";
    }
    if (dashView) {
        dashView.classList.toggle("active", logged);
    }
    renderKeyStatus(session);
    if (logged) {
        state.scenarios = getScenarios(session);
        const career = activeCareerInfo(session);
        const runner = session.runner || {};
        if (runner.running === true && isSupportedScenario(runner.scenario_id, session)) {
            state.selectedScenario = Number(runner.scenario_id);
            state.selectedMode = String(runner.mode || "scoremaxxer");
        } else if (!state.userPickedScenario) {
            if (career && isSupportedScenario(career.scenario_id, session)) {
                state.selectedScenario = Number(career.scenario_id);
            } else {
                const defaultScen = Number(session.default_scenario || 5);
                state.selectedScenario = isSupportedScenario(defaultScen, session) ? defaultScen : 5;
            }
            const selMode = String((session.selection && session.selection.mode) || "scoremaxxer");
            const modMeta = getModelMeta(state.selectedScenario, selMode, session);
            state.selectedMode = modMeta && modMeta.unlocked === true ? modMeta.id : "scoremaxxer";
        }
        const delay = session.turn_delay || {};
        if (state.pendingTempt === null) {
            paintDelay(delay);
            paintTemptFate(Boolean(delay.disabled));
        }
        if (state.pendingBurn === null) {
            paintBurnClocks(Boolean(session.burn_clocks));
        }
        renderGrimoireNav(session);
        renderAccountStrip(session);
        renderCareer(session);
        renderCmPanel(session);
        renderRunner(session.runner);
        updateCareerStatusLine(session);
    } else {
        const defaultTab = state.authTab || defaultAuthTab(session);
        setAuthTab(defaultTab, false);
        renderAccountStrip(session);
    }
}

async function refreshSession(fresh) {
    let session;
    try {
        session = await api(fresh ? "/api/session?fresh=1" : "/api/session");
    } catch (error) {
        markDisconnected();
        throw error;
    }
    applySession(session);
    markConnected();
    return session;
}

function startRunnerPolling() {
    if (state.runnerTimer) {
        return;
    }
    state.runnerTimer = setInterval(async () => {
        if (state.runnerPollInFlight) {
            return;
        }
        const runner = state.session && state.session.runner;
        if (!state.session || !state.session.logged_in || !runner || runner.running !== true) {
            return;
        }
        state.runnerPollInFlight = true;
        try {
            const response = await api("/api/career/runner");
            markConnected();
            renderRunner(response.runner);
            if (response.runner && response.runner.running !== true) {
                await refreshSession(true);
                return;
            }
            if (state.session) {
                state.session.runner = response.runner;
                state.session.account = response.account || state.session.account;
                renderAccountStrip(state.session);
                renderCareer(state.session);
            }
        } catch (_e) {
            markDisconnected();
        } finally {
            state.runnerPollInFlight = false;
        }
    }, 1200);
}

function bindStatic() {
    $("logout-btn").addEventListener("click", logout);
    $("qr-refresh-btn").addEventListener("click", startQr);
    $("auth-tab-credentials").addEventListener("click", () => setAuthTab("credentials", false));
    $("auth-tab-qr").addEventListener("click", () => setAuthTab("qr", true));
    $("credentials-form").addEventListener("submit", submitCredentialsLogin);
    $("guard-panel").addEventListener("submit", submitGuardCode);
    $("guard-reset-btn").addEventListener("click", resetCredentialsUi);
    $("key-save-btn").addEventListener("click", saveKey);
    $("key-input").addEventListener("focus", clearKeyMask);
    $("key-input").addEventListener("blur", () => {
        if (!$("key-input").value) {
            showKeyMask();
        }
    });
    $("key-input").addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            saveKey();
        }
    });
    $("run-career-btn").addEventListener("click", startCareer);
    $("stop-career-btn").addEventListener("click", stopCareer);
    $("turn-delay-min").addEventListener("change", () => {
        clearTimeout(state.delayTimer);
        state.delayTimer = setTimeout(setTurnDelay, 400);
    });
    $("turn-delay-max").addEventListener("change", () => {
        clearTimeout(state.delayTimer);
        state.delayTimer = setTimeout(setTurnDelay, 400);
    });
    const suppressPointerFocus = (event) => {
        if (!event || event.button === 0) {
            const active = document.activeElement;
            if (active && active !== document.body && typeof active.blur === "function") {
                active.blur();
            }
            event.preventDefault();
        }
    };
    $("tempt-fate-btn").addEventListener("mousedown", suppressPointerFocus);
    $("burn-clocks-btn").addEventListener("mousedown", suppressPointerFocus);
    $("tempt-fate-btn").addEventListener("click", toggleTemptFate);
    $("burn-clocks-btn").addEventListener("click", toggleBurnClocks);
    if ($("cm-mode-btn")) {
        $("cm-mode-btn").addEventListener("click", toggleCmMode);
    }

    $("cm-preset-select").addEventListener("change", (event) => {
        const slug = event.target.value;
        const presets = ((state.cmCatalog || {}).presets) || [];
        const found = presets.find((p) => p.slug === slug);
        if (found) {
            saveCmConfig({
                cm_preset: found.slug,
                track: found.track,
                distance: found.distance,
                ground: found.ground,
                ground_condition: found.ground_condition,
                weather: found.weather,
                season: found.season,
                course_id: found.course_id,
                inout: found.inout || 1,
            });
        } else {
            saveCmConfig({ cm_preset: "custom" });
        }
    });

    $("cm-track-select").addEventListener("change", (event) => {
        const track = event.target.value;
        const courses = ((state.cmCatalog || {}).courses) || [];
        const cfg = getCmConfig(state.session);
        let avail = coursesForTrackAndGround(courses, track, cfg.ground);
        let nextGround = cfg.ground;
        if (!avail.length) {
            avail = courses.filter((c) => c.track === track);
            nextGround = avail.length ? Number(avail[0].ground) : 1;
        }
        const best = avail.length
            ? avail.reduce((a, b) => (Math.abs(a.distance - cfg.distance) <= Math.abs(b.distance - cfg.distance) ? a : b))
            : null;
        if (best) {
            saveCmConfig({ track, ground: nextGround, course_id: best.course_id, distance: best.distance, inout: best.inout });
        }
    });

    $("cm-course-select").addEventListener("change", (event) => {
        const cid = Number(event.target.value);
        const courses = ((state.cmCatalog || {}).courses) || [];
        const found = courses.find((c) => Number(c.course_id) === cid);
        if (found) {
            saveCmConfig({ course_id: found.course_id, distance: found.distance, ground: found.ground, inout: found.inout });
        }
    });

    $("cm-mate-search").addEventListener("input", (event) => {
        state.mateQuery = event.target.value || "";
        renderCmPanel(state.session);
    });

    for (const slot of [0, 1]) {
        $(`cm-mate-${slot}`).addEventListener("change", (event) => {
            const cfg = getCmConfig(state.session);
            const nextIds = [...(cfg.mate_ids || [null, null])];
            nextIds[slot] = event.target.value ? Number(event.target.value) : null;
            saveCmConfig({ mate_ids: nextIds });
        });
        $(`cm-mate-role-${slot}`).addEventListener("change", (event) => {
            const cfg = getCmConfig(state.session);
            const nextRoles = [...(cfg.mate_roles || ["auto", "auto"])];
            nextRoles[slot] = event.target.value || "auto";
            saveCmConfig({ mate_roles: nextRoles });
        });
        $(`cm-mate-clear-${slot}`).addEventListener("click", () => {
            const cfg = getCmConfig(state.session);
            const nextIds = [...(cfg.mate_ids || [null, null])];
            nextIds[slot] = null;
            saveCmConfig({ mate_ids: nextIds });
        });
    }

    const img = $("career-art-img");
    if (img) {
        img.addEventListener("load", fitPortraitToStage);
        img.addEventListener("error", () => {
            img.hidden = true;
            const mono = $("career-art-monogram");
            const title = $("folio-chara-name");
            if (mono) {
                mono.textContent = monogramForName(title ? title.textContent : "");
                mono.hidden = false;
            }
        });
    }
    const artVp = $("trainee-art-viewport");
    if (artVp && typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => fitPortraitToStage());
        ro.observe(artVp);
    } else {
        window.addEventListener("resize", fitPortraitToStage, { passive: true });
    }
}

async function loadPortraitManifest() {
    try {
        const res = await fetch("/data/portrait_manifest.json", { cache: "no-store" });
        if (!res.ok) {
            return;
        }
        const data = await res.json();
        if (data && data.portraits && typeof data.portraits === "object") {
            state.portraitManifest = data.portraits;
            if (state.session && state.session.logged_in) {
                syncScenarioArt(state.selectedScenario);
            }
        }
    } catch (_e) {
    }
}

async function init() {
    const startedAt = Date.now();
    bindStatic();
    loadPortraitManifest();
    try {
        let session = await refreshSession(true);
        if (!session.logged_in) {
            try {
                const restored = await api("/api/auth/restore", "POST", {
                    refresh_token: readSteamToken(),
                    api_key: readBrainKey(),
                    device: readDeviceState(),
                });
                adoptDeviceState(restored);
                session = await refreshSession();
            } catch (error) {
                showAuthError(error.message);
            }
        }
        session = await pushBrainKey(session);
        if (!session.logged_in) {
            const nextTab = defaultAuthTab(session);
            setAuthTab(nextTab, nextTab === "qr");
        }
        startRunnerPolling();
    } catch (error) {
        markDisconnected();
        showAuthError(`Session load failed: ${error.message}`);
    } finally {
        const remaining = 2500 - (Date.now() - startedAt);
        if (remaining > 0) {
            await new Promise((resolve) => setTimeout(resolve, remaining));
        }
        hideLoading();
    }
}

document.addEventListener("DOMContentLoaded", init);

document.addEventListener("visibilitychange", () => {
    if (document.hidden || state.authConnecting) {
        return;
    }
    if (state.credPollActive && !state.credPollInFlight) {
        clearTimeout(state.credTimer);
        pollCredentials();
        return;
    }
    if (state.qrActive && !state.qrPollInFlight) {
        clearTimeout(state.qrTimer);
        pollQr();
        return;
    }
    if (state.session && state.session.logged_in) {
        refreshSession().catch(() => markDisconnected());
    }
});

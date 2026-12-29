"use strict";

const state = {
    session: null,
    qrTimer: null,
    qrActive: false,
    qrPollInFlight: false,
    qrRetries: 0,
    qrInterval: 2,
    qrStartInFlight: false,
    authTab: null,
    authConnecting: false,
    authSeq: 0,
    credStartInFlight: false,
    guardCodeInFlight: false,
    credTimer: null,
    credPollActive: false,
    credPollInFlight: false,
    credRetries: 0,
    credInterval: 3,
    runnerTimer: null,
    runnerPollInFlight: false,
    careerRefreshing: false,
    careerStarting: false,
    careerStopping: false,
    settingWrites: new Map(),
    disconnected: false,
    keyMask: "",
    keyEditorOpen: false,
    keyPromptDismissed: false,
    keyFocusPending: false,
    savingKey: false,
    recheckingKey: false,
    loggingOut: false,
    historySig: null,
    pendingTempt: null,
    pendingBurn: null,
    pendingCmMode: null,
    temptSeq: 0,
    burnSeq: 0,
    cmSeq: 0,
    cmCatalog: null,
    cmConfig: null,
    parentSeq: 0,
    parentPendingSaves: 0,
    parentSaveError: "",
    parentCatalog: null,
    parentConfig: null,
    parentFolio: "schedule",
    parentYearView: "classic",
    parentMinApt: 7,
    parentAptOverride: null,
    parentAptOverrideCard: "",
    parentAutoNote: "",
    parentCalSearch: "",
    parentModalTurn: null,
    parentModalGrade: 0,
    parentModalCompatOnly: false,
    parentModalSig: "",
    parentEventsCatalog: null,
    parentEventsLoading: false,
    parentDeckSkillsOpen: false,
    parentEvTab: "deck",
    parentEvSkillOnly: true,
    parentSkillSearch: "",
    parentSkillActiveIdx: -1,
    parentShop: null,
    parentShopLoading: false,
    parentShopPrevFilter: null,
    parentRarity: 0,
    parentEffect: 0,
    parentSkillFocused: false,
    parentEvSearch: "",
    parentEvLimit: 24,
    parentEvRenderSig: "",
    veterans: [],
    mateQuery: "",
    scenarios: [],
    selectedScenario: 5,
    selectedMode: "scoremaxxer",
    selectedTab: "scenario",
    utilitiesFolio: "ledger",
    utilRefreshFlashTimer: null,
    pickerAnchor: null,
    dailies: null,
    dailiesConfig: null,
    dailiesSave: null,
    dailiesTimer: null,
    dailiesPollInFlight: false,
    dailiesPending: false,
    userPickedScenario: false,
    modeSeq: 0,
    portraitManifest: null,
    portraitMetrics: new Map(),
    cardNames: null,
    cardBaseNames: null,
    runBaseElapsed: 0,
    runSyncAt: 0,
    runIsActive: false,
    elapsedTimer: null,
    sessionEpoch: 0,
    sessionReqSeq: 0,
    sessionInFlight: null,
    lastFreshRefreshAt: 0,
    retryNotBeforeAt: 0,
};

const TOTAL_TURNS = 78;
const CONNECTION_LOST = "Connection lost. Reconnecting...";
const STATUS_NO_CAREER = "Start a career in-game, then refresh.";
const STATUS_FINISHED = "Start a new career in-game to run again.";
const STATUS_FINISHED_ACTIVE = "Buy skills and finish in-game.";
const STATUS_REFRESH_FAILED = "Couldn’t refresh career.";
const CAREER_STATUS_MESSAGES = [STATUS_NO_CAREER, STATUS_FINISHED, STATUS_FINISHED_ACTIVE, STATUS_REFRESH_FAILED];
const SCENARIO_LABELS = {
    1: "URA Finale",
    2: "Unity Cup",
    3: "Grand Live",
    4: "Trackblazer",
    5: "Grand Masters",
};
const DEFAULT_SCENARIOS = [
    {
        scenario_id: 5,
        label: "Grand Masters",
        short_label: "GM",
        models: [
            { id: "scoremaxxer", label: "Scoremaxxer", unlocked: true },
            { id: "parent_farmer", label: "Parent Farmer", unlocked: true },
            { id: "ace_factory", label: "Ace Factory", unlocked: false },
        ],
    },
];
const GODDESS_META = {
    9040: { name: "Darley Arabian", cls: "is-darley" },
    9041: { name: "Godolphin Barb", cls: "is-godolphin" },
    9042: { name: "Byerley Turk", cls: "is-byerley" },
};
const GODDESS_CLASS_LABEL = {
    "is-darley": "Darley Arabian",
    "is-godolphin": "Godolphin Barb",
    "is-byerley": "Byerley Turk",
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

function bumpSessionEpoch() {
    state.sessionEpoch += 1;
    state.sessionInFlight = null;
}

async function pushBrainKey(session) {
    const key = readBrainKey();
    if (!key || !session || !session.brain || session.brain.has_api_key) {
        return session;
    }
    try {
        await api("/api/config/brain", "POST", { api_key: key });
        bumpSessionEpoch();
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

function sanitizeText(text) {
    return String(text || "")
        .replace(/\s*[\u2013\u2014]\s*/g, " - ")
        .replace(/\s{2,}/g, " ")
        .replace(/^\s*-\s+|\s+-\s*$/g, "")
        .trim();
}

function resolveScenarioLabel(scenarioId, career, session) {
    const sid = Number(scenarioId || 0);
    if (career && Number(career.scenario_id) === sid && career.scenario_label) {
        return sanitizeText(career.scenario_label);
    }
    const list = getScenarios(session);
    const matched = list.find((item) => Number(pick(item.scenario_id, item.id)) === sid);
    if (matched && matched.label) {
        return sanitizeText(matched.label);
    }
    if (SCENARIO_LABELS[sid]) {
        return SCENARIO_LABELS[sid];
    }
    return `Scenario ${sid}`;
}

const inlineConfirmControls = new Map();

function disarmInlineConfirm(btn) {
    if (!btn) return;
    const ctrl = inlineConfirmControls.get(btn);
    if (!ctrl) return;
    if (ctrl.timer) {
        clearTimeout(ctrl.timer);
        ctrl.timer = null;
    }
    ctrl.armed = false;
    delete btn.dataset.armed;
    btn.classList.remove("is-armed");
    if (btn.textContent !== ctrl.idleLabel) {
        btn.textContent = ctrl.idleLabel;
    }
}

function bindInlineConfirm(btn, idleLabel, armedLabel, timeoutMs, onConfirm) {
    if (!btn) return;
    const ctrl = { idleLabel, armedLabel, timeoutMs, armed: false, timer: null };
    inlineConfirmControls.set(btn, ctrl);
    btn.addEventListener("click", () => {
        if (btn.disabled) return;
        if (!ctrl.armed) {
            ctrl.armed = true;
            btn.dataset.armed = "1";
            btn.classList.add("is-armed");
            btn.textContent = armedLabel;
            ctrl.timer = setTimeout(() => disarmInlineConfirm(btn), timeoutMs);
            return;
        }
        disarmInlineConfirm(btn);
        onConfirm();
    });
    btn.addEventListener("blur", () => {
        if (ctrl.armed) disarmInlineConfirm(btn);
    });
    btn.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && ctrl.armed) {
            event.preventDefault();
            disarmInlineConfirm(btn);
        }
    });
}

function bindTablistKeys(host) {
    if (!host || host.dataset.tablistBound === "1") return;
    host.dataset.tablistBound = "1";
    host.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const tabs = Array.from(host.querySelectorAll('[role="tab"]')).filter((t) => !t.disabled && !t.hidden);
        if (tabs.length < 2) return;
        const cur = tabs.indexOf(document.activeElement);
        if (cur === -1) return;
        event.preventDefault();
        let nextIdx = cur;
        if (event.key === "ArrowRight") nextIdx = (cur + 1) % tabs.length;
        else if (event.key === "ArrowLeft") nextIdx = (cur - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") nextIdx = 0;
        else if (event.key === "End") nextIdx = tabs.length - 1;
        const nextTab = tabs[nextIdx];
        if (nextTab) {
            nextTab.focus();
            nextTab.click();
        }
    });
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

function setStatus(message, tone, kind) {
    const node = $("exec-status-line");
    if (!node) {
        return;
    }
    node.textContent = message || "";
    node.classList.toggle("error", tone === "error");
    node.classList.toggle("ok", tone === "ok");
    if (kind !== undefined) {
        node.dataset.statusKind = kind || "";
    } else if (!message) {
        node.dataset.statusKind = "";
    } else if (tone === "ok") {
        node.dataset.statusKind = "ok";
    } else {
        node.dataset.statusKind = "";
    }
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
    setStatus(CONNECTION_LOST, "error", "disconnected");
}

function markConnected() {
    if (!state.disconnected) {
        return;
    }
    state.disconnected = false;
    const node = $("exec-status-line");
    if (node && (node.textContent === CONNECTION_LOST || node.dataset.statusKind === "disconnected")) {
        setStatus("", "", "");
    }
}

function hideLoading() {
    const appShell = $("app");
    const releaseShell = () => {
        if (appShell) appShell.inert = false;
        if (state.keyFocusPending) {
            state.keyFocusPending = false;
            const editor = $("keybar-editor") || $("key-popover");
            const inp = $("key-input");
            if (editor && !editor.hidden && inp) {
                inp.focus({ preventScroll: true });
            }
        }
    };
    const node = $("loading-screen");
    if (!node) {
        releaseShell();
        return;
    }
    if (node.hidden || node.classList.contains("hidden") || node.classList.contains("is-leaving")) {
        releaseShell();
        return;
    }
    const reduced = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (reduced) {
        node.classList.add("hidden");
        node.setAttribute("aria-hidden", "true");
        node.hidden = true;
        releaseShell();
        return;
    }
    node.classList.add("is-leaving");
    setTimeout(() => {
        node.classList.add("hidden");
        node.setAttribute("aria-hidden", "true");
        releaseShell();
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            node.removeEventListener("transitionend", onEnd);
            node.hidden = true;
        };
        const onEnd = (event) => {
            if (event.target === node && event.propertyName === "opacity") {
                finish();
            }
        };
        node.addEventListener("transitionend", onEnd);
        setTimeout(finish, 420);
    }, 220);
}

function setToggle(id, on) {
    const node = $(id);
    if (!node) {
        return;
    }
    node.dataset.on = String(on);
    node.setAttribute("aria-checked", String(on));
    if (node.classList.contains("toggle") || node.classList.contains("toggle-line")) {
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
    if (!activeSession || !activeSession.cm_enabled || state.selectedMode !== "ace_factory") {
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
    host._onPick = onPick;
    const keys = items.map((item) => String(item.id));
    const existing = Array.from(host.children);
    const sameKeys = existing.length === keys.length && existing.every((el, idx) => el.dataset.pillId === keys[idx]);
    if (!sameKeys) {
        host.innerHTML = "";
        for (const item of items) {
            const btn = make("button", "btn cm-pill btn-quiet", item.label);
            btn.type = "button";
            btn.dataset.pillId = String(item.id);
            btn.addEventListener("click", () => {
                if (!btn.disabled && typeof host._onPick === "function") {
                    host._onPick(item.id);
                }
            });
            host.append(btn);
        }
    }
    Array.from(host.children).forEach((btn, idx) => {
        const item = items[idx];
        if (!item) return;
        const active = String(item.id) === String(activeId);
        btn.textContent = String(item.label);
        btn.className = `btn cm-pill ${active ? "btn-brass" : "btn-quiet"}`;
        btn.disabled = Boolean(item.disabled);
        btn.setAttribute("aria-pressed", String(active));
        btn.title = item.title ? String(item.title) : "";
    });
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
    return `${sanitizeText(v.name)} · ${fmtNum(v.rank_score)} pts · ${st} (${s.join("/")})`;
}

function renderTeammate(info, veteran, cfg) {
    const cleanName = sanitizeText(veteran.name);
    const portrait = state.portraitManifest?.[slugifyPortraitName(cleanName)];
    info.replaceChildren();
    if (portrait) {
        const frame = make("div", "mate-portrait");
        const image = make("img", "");
        image.alt = "";
        image.addEventListener("load", () => fitPortraitBox(frame, image));
        image.src = portrait.file;
        frame.append(image);
        info.append(frame);
        if (image.complete && image.naturalWidth) requestAnimationFrame(() => fitPortraitBox(frame, image));
    }
    const stats = make("div", "mate-stats");
    ["Speed", "Stamina", "Power", "Guts", "Wit"].forEach((label, i) => {
        const item = make("span", "", label);
        item.append(make("strong", "", fmtNum(veteran.stats?.[i])));
        stats.append(item);
    });
    const grades = [...(veteran.proper_ground || [1, 1]), ...(veteran.proper_distance || [1, 1, 1, 1])];
    const hasCourse = Boolean(cfg);
    const surfIdx = hasCourse ? (Number(cfg.ground) === 2 ? 1 : 0) : -1;
    const dist = hasCourse ? Number(cfg.distance || 0) : 0;
    const distIdx = hasCourse ? (dist <= 1400 ? 2 : (dist <= 1800 ? 3 : (dist <= 2400 ? 4 : 5))) : -1;
    const aptitudes = make("div", "mate-aptitudes");
    ["Turf", "Dirt", "Sprint", "Mile", "Medium", "Long"].forEach((label, i) => {
        const item = make("span", "", label + " ");
        let cls = "";
        if (hasCourse) {
            if (i === surfIdx || i === distIdx) {
                cls = grades[i] >= 7 ? "is-fit" : "is-mismatch";
            }
        } else if (grades[i] >= 7) {
            cls = "is-fit";
        }
        item.append(make("b", cls, APT_GRADES[grades[i]] || "?"));
        aptitudes.append(item);
    });
    const identity = make("div", "mate-identity");
    identity.append(make("strong", "", cleanName), make("span", "",
        [fmtNum(veteran.rank_score) + " pts", STYLE_SHORT[veteran.running_style || 2], veteran.skill_count + " skills"].filter(Boolean).join(" · ")));
    info.append(identity, stats, aptitudes);
}

function saveSetting(path, value) {
    const post = () => api(path, "POST", value);
    const previous = state.settingWrites.get(path);
    const request = previous ? previous.then(post, post) : post();
    state.settingWrites.set(path, request);
    const complete = () => {
        if (state.settingWrites.get(path) === request) state.settingWrites.delete(path);
    };
    request.then(complete, complete);
    return request;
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
        const res = await saveSetting("/api/settings/cm", next);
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

const PARENT_ROW_WIDTHS = [14, 4, 2, 4, 2, 4, 4, 4, 2];
const PARENT_FULL_MASKS = PARENT_ROW_WIDTHS.map((w) => (1 << w) - 1);
const PARENT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PARENT_YEARS = [
    { key: "junior", year: 1, title: "Junior", fullTitle: "Junior Year", startTurn: 14, endTurn: 24 },
    { key: "classic", year: 2, title: "Classic", fullTitle: "Classic Year", startTurn: 25, endTurn: 48 },
    { key: "senior", year: 3, title: "Senior", fullTitle: "Senior Year", startTurn: 49, endTurn: 72 },
];
function normalizeTrackLabel(name) {
    const str = String(name || "");
    if (str === "OI" || str === "oi") {
        return "Oi";
    }
    return str;
}

function buildParentGradeBadge(grade, gradeLabel) {
    const label = String(gradeLabel || "OP");
    const gNum = Number(grade || 400);
    const gCls = gNum === 100 ? "is-g1" : (gNum === 200 ? "is-g2" : (gNum === 300 ? "is-g3" : ""));
    return make("span", `parent-grade-seal ${gCls}`.trim(), label);
}

function parentAptTone(apt) {
    const v = Number(apt || 1);
    if (v >= 8) return "is-s";
    if (v >= 7) return "is-a";
    if (v >= 6) return "is-b";
    if (v >= 5) return "is-c";
    return "is-low";
}

function parentTurnLabel(turn) {
    const t = Number(turn || 1);
    const inYear = (t - 1) % 24;
    const m = PARENT_MONTHS[Math.floor(inYear / 2)] || "Jan";
    const half = inYear % 2 === 0 ? "Early" : "Late";
    return `${m} ${half}`;
}

function parentFullTurnLabel(turn) {
    const t = Number(turn || 1);
    const yName = t <= 24 ? "Junior" : (t <= 48 ? "Classic" : "Senior");
    return `${yName} ${parentTurnLabel(t)}`;
}

function defaultParentConfig() {
    return {
        filter_masks: [...PARENT_FULL_MASKS],
        race_schedule: {},
        schedule_preset: "none",
        filter_preset: "all",
        purchase_mode: "auto",
        skill_whitelist: [],
        extra_skills: 0,
        running_style: 0,
        target_skills: [],
        event_locks: {},
    };
}

function getParentConfig(session) {
    const raw = (state.parentConfig || (session && session.parent_config)) || {};
    const masks = [...PARENT_FULL_MASKS];
    if (Array.isArray(raw.filter_masks)) {
        for (let i = 0; i < PARENT_ROW_WIDTHS.length; i += 1) {
            const full = PARENT_FULL_MASKS[i];
            const val = Number(raw.filter_masks[i]);
            if (Number.isFinite(val)) {
                const masked = (val | 0) & full;
                masks[i] = masked > 0 ? masked : full;
            }
        }
    }
    const sched = {};
    if (raw.race_schedule && typeof raw.race_schedule === "object") {
        for (const [k, v] of Object.entries(raw.race_schedule)) {
            const t = Number(k);
            const pid = Number(v);
            if (Number.isInteger(t) && t >= 13 && t <= 72 && Number.isInteger(pid) && pid > 0) {
                sched[String(t)] = pid;
            }
        }
    }
    const targetSkills = [];
    const seenTs = new Set();
    if (Array.isArray(raw.target_skills)) {
        for (const item of raw.target_skills) {
            const sid = Number(item);
            if (Number.isInteger(sid) && sid > 0 && !seenTs.has(sid)) {
                seenTs.add(sid);
                targetSkills.push(sid);
                if (targetSkills.length >= 64) break;
            }
        }
    }
    const eventLocks = {};
    if (raw.event_locks && typeof raw.event_locks === "object") {
        const parsedLocks = {};
        for (const [k, v] of Object.entries(raw.event_locks)) {
            const ci = Number(v);
            if (/^\d+(:\d+)?$/.test(String(k)) && Number.isInteger(ci) && ci >= 0 && ci <= 4) {
                parsedLocks[String(k)] = ci;
            }
        }
        for (const k of Object.keys(parsedLocks).sort().slice(0, 256)) {
            eventLocks[k] = parsedLocks[k];
        }
    }
    return {
        filter_masks: masks,
        race_schedule: sched,
        schedule_preset: Object.keys(sched).length ? "custom" : "none",
        filter_preset: masks.every((m, idx) => Number(m) === PARENT_FULL_MASKS[idx]) ? "all" : "custom",
        purchase_mode: ["whitelist", "manual"].includes(raw.purchase_mode) ? raw.purchase_mode : "auto",
        skill_whitelist: Array.isArray(raw.skill_whitelist) ? [...new Set(raw.skill_whitelist.filter(id => Number.isInteger(id) && id > 0))] : [],
        extra_skills: Number.isInteger(raw.extra_skills) && raw.extra_skills >= 0 && raw.extra_skills <= 99 ? raw.extra_skills : 0,
        running_style: [1, 2, 3, 4].includes(raw.running_style) ? raw.running_style : 0,
        target_skills: targetSkills,
        event_locks: eventLocks,
    };
}

function getLiveWireAptitudes(session) {
    const career = session && session.account && session.account.career;
    if (career && career.aptitudes && Array.isArray(career.aptitudes.ground) && Array.isArray(career.aptitudes.distance)) {
        return {
            ground: career.aptitudes.ground.slice(0, 2).map((x) => Number(x || 1)),
            distance: career.aptitudes.distance.slice(0, 4).map((x) => Number(x || 1)),
            style: Array.isArray(career.aptitudes.style)
                ? career.aptitudes.style.slice(0, 4).map((x) => Number(x || 1))
                : [1, 7, 7, 1],
            name: String(career.name || ""),
            source: "wire",
        };
    }
    const rApts = career?.active && session.runner?.aptitudes;
    if (rApts && Array.isArray(rApts.ground) && Array.isArray(rApts.distance)) {
        return {
            ground: rApts.ground.slice(0, 2).map((x) => Number(x || 1)),
            distance: rApts.distance.slice(0, 4).map((x) => Number(x || 1)),
            style: Array.isArray(rApts.style)
                ? rApts.style.slice(0, 4).map((x) => Number(x || 1))
                : [1, 7, 7, 1],
            name: String((career && career.name) || ""),
            source: "wire",
        };
    }
    return null;
}

function getEffectiveParentAptitudes(session) {
    const wire = getLiveWireAptitudes(session);
    const career = session && session.account && session.account.career;
    const cardKey = career && career.active === true ? String(career.card_id || career.name || "") : "";
    if (state.parentAptOverride && cardKey && state.parentAptOverrideCard && state.parentAptOverrideCard !== cardKey) {
        state.parentAptOverride = null;
        state.parentAptOverrideCard = "";
    }
    if (state.parentAptOverride) {
        return {
            ground: [...state.parentAptOverride.ground],
            distance: [...state.parentAptOverride.distance],
            style: wire ? [...wire.style] : [1, 7, 7, 1],
            name: wire ? wire.name : "",
            source: "override",
            hasWire: Boolean(wire),
        };
    }
    if (wire) {
        return { ...wire, hasWire: true };
    }
    return {
        ground: [7, 1],
        distance: [1, 7, 7, 7],
        style: [1, 7, 7, 1],
        name: "",
        source: "manual",
        hasWire: false,
    };
}

function getParentMandatoryTurns(session, catalog) {
    const career = session && session.account && session.account.career;
    if (!career || career.active !== true) {
        return {};
    }
    if (career.mandatory_turns && typeof career.mandatory_turns === "object" && Object.keys(career.mandatory_turns).length > 0) {
        return career.mandatory_turns;
    }
    const charaId = career.chara_id || (Number(career.card_id || 0) >= 100000 ? Math.floor(Number(career.card_id) / 100) : 0);
    if (charaId && catalog && catalog.chara_routes && catalog.chara_routes[String(charaId)]) {
        return catalog.chara_routes[String(charaId)];
    }
    return {};
}

function parentRaceMatchesQuery(race, q) {
    if (!q || !race) {
        return false;
    }
    const surf = Number(race.ground) === 2 ? "dirt" : "turf";
    const hay = `${race.name || ""} ${race.track || ""} ${race.distance || ""}m ${surf} ${race.grade_label || ""}`.toLowerCase();
    return hay.includes(q);
}

function getParentRaceHistoryByProgram(session) {
    const out = new Map();
    const career = session && session.account && session.account.career;
    const runner = session?.runner;
    const live = runner?.running && runner.turn > 0 && Array.isArray(runner.race_history);
    const rh = live ? runner.race_history : Array.isArray(career?.race_history)
        ? career.race_history : (runner?.race_history || []);
    for (const row of rh) {
        if (row && Number(row.turn) > 0 && Number(row.program_id) > 0) {
            out.set(`${Number(row.turn)}:${Number(row.program_id)}`, row);
        }
    }
    return out;
}

function raceAptGrades(race, apts) {
    const gIdx = Number(race.ground) === 2 ? 1 : 0;
    const dIdx = Math.max(0, Math.min(3, Number(race.dist_cat || 0)));
    const gApt = Number((apts.ground || [7, 1])[gIdx] || 1);
    const dApt = Number((apts.distance || [1, 7, 7, 7])[dIdx] || 1);
    return { gApt, dApt, min: Math.min(gApt, dApt), sum: gApt + dApt };
}

function buildParentTurnMap(catalog) {
    const byTurn = new Map();
    const turns = (catalog && Array.isArray(catalog.turns)) ? catalog.turns : [];
    for (const row of turns) {
        byTurn.set(Number(row.turn), row);
    }
    return byTurn;
}

function buildParentRaceLookup(catalog) {
    const byTurnPid = new Map();
    const turns = (catalog && Array.isArray(catalog.turns)) ? catalog.turns : [];
    for (const row of turns) {
        const t = Number(row.turn);
        for (const r of row.races || []) {
            byTurnPid.set(`${t}:${Number(r.program_id)}`, { ...r, turn: t, turn_label: row.label });
        }
    }
    return byTurnPid;
}

function autoSelectParentRaces(maxGrade) {
    const session = state.session;
    const catalog = state.parentCatalog || (session && session.parent_catalog) || {};
    const byTurn = buildParentTurnMap(catalog);
    const apts = getEffectiveParentAptitudes(session);
    const minApt = Number(state.parentMinApt || 7);
    const mandatoryTurns = getParentMandatoryTurns(session, catalog);
    const career = activeCareerInfo(session);
    const firstTurn = Math.max(14, Number(career?.turn || 0));
    if (session?.runner?.running || firstTurn > 72) return;
    const raced = new Set(career ? [...getParentRaceHistoryByProgram(session).values()].map(row => Number(row.turn)) : []);

    const bestForTurn = (t) => {
        const tRow = byTurn.get(t);
        if (!tRow || !Array.isArray(tRow.races)) {
            return null;
        }
        const compat = tRow.races.filter((r) => {
            if (Number(r.grade) > maxGrade) {
                return false;
            }
            const sc = raceAptGrades(r, apts);
            return sc.gApt >= minApt && sc.dApt >= minApt;
        });
        if (!compat.length) {
            return null;
        }
        compat.sort((a, b) => {
            if (Number(a.grade) !== Number(b.grade)) {
                return Number(a.grade) - Number(b.grade);
            }
            const sa = raceAptGrades(a, apts);
            const sb = raceAptGrades(b, apts);
            if (sa.min !== sb.min) {
                return sb.min - sa.min;
            }
            if (sa.sum !== sb.sum) {
                return sb.sum - sa.sum;
            }
            return Number(b.fans_1st || 0) - Number(a.fans_1st || 0);
        });
        return compat[0];
    };

    const weightForRace = (t, r) => {
        const g = Number(r.grade || 400);
        const base = g === 100 ? 10000 : (g === 200 ? 2000 : 500);
        const sc = raceAptGrades(r, apts);
        const isSummer = (t >= 37 && t <= 40) || (t >= 61 && t <= 64);
        const summerPen = isSummer && g >= 300 ? 120 : 0;
        const fansBonus = Math.min(300, Math.floor(Number(r.fans_1st || 0) / 100));
        return base + sc.min * 20 + sc.sum * 5 + fansBonus - summerPen;
    };

    const NEG = -1e12;
    const streak = raced.has(firstTurn - 1) ? (raced.has(firstTurn - 2) ? 2 : 1) : 0;
    let dp = [NEG, NEG, NEG];
    dp[streak] = 0;
    const trace = new Map();
    const cands = new Map();

    for (let t = firstTurn; t <= 72; t += 1) {
        const isMand = Boolean(mandatoryTurns[String(t)]) || raced.has(t);
        const cand = isMand ? null : bestForTurn(t);
        cands.set(t, cand);
        const ndp = [NEG, NEG, NEG];
        const step = [null, null, null];
        if (isMand) {
            for (const prevS of [0, 1]) {
                if (dp[prevS] > NEG / 2) {
                    const ns = prevS + 1;
                    if (dp[prevS] > ndp[ns]) {
                        ndp[ns] = dp[prevS];
                        step[ns] = { prev: prevS, take: false };
                    }
                }
            }
            if (Math.max(ndp[0], ndp[1], ndp[2]) <= NEG / 2) {
                let bestPrev = 0;
                for (const s of [1, 2]) {
                    if (dp[s] > dp[bestPrev]) bestPrev = s;
                }
                ndp[2] = dp[bestPrev];
                step[2] = { prev: bestPrev, take: false };
            }
        } else {
            let bestSkip = 0;
            for (const s of [1, 2]) {
                if (dp[s] > dp[bestSkip]) bestSkip = s;
            }
            ndp[0] = dp[bestSkip];
            step[0] = { prev: bestSkip, take: false };
            if (cand) {
                const w = weightForRace(t, cand);
                for (const prevS of [0, 1]) {
                    if (dp[prevS] > NEG / 2) {
                        const ns = prevS + 1;
                        const val = dp[prevS] + w;
                        if (val > ndp[ns]) {
                            ndp[ns] = val;
                            step[ns] = { prev: prevS, take: true };
                        }
                    }
                }
            }
        }
        dp = ndp;
        trace.set(t, step);
    }

    let bestEnd = 0;
    for (const s of [1, 2]) {
        if (dp[s] > dp[bestEnd]) bestEnd = s;
    }
    const nextSched = {};
    let curS = bestEnd;
    for (let t = 72; t >= firstTurn; t -= 1) {
        const info = trace.get(t)[curS];
        if (!info) {
            break;
        }
        if (info.take) {
            const c = cands.get(t);
            if (c) {
                nextSched[String(t)] = Number(c.program_id);
            }
        }
        curS = info.prev;
    }
    const count = Object.keys(nextSched).length;
    state.parentAutoNote = count === 0 ? "No matching races for current aptitudes" : "";
    saveParentConfig({ race_schedule: nextSched, schedule_preset: count ? "custom" : "none" });
}

function summarizeParentConfig(cfg) {
    const nSched = Object.keys(cfg.race_schedule || {}).length;
    const nSkills = (cfg.target_skills || []).length;
    const nLocks = Object.keys(cfg.event_locks || {}).length;
    const base = nSched === 0 ? "" : `${nSched} race${nSched === 1 ? "" : "s"}`;
    const totalEv = nSkills + nLocks;
    if (totalEv === 0) {
        return base;
    }
    return [base, `${totalEv} lock${totalEv === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
}

async function saveParentConfig(patch) {
    const prev = getParentConfig(state.session);
    const next = {
        ...prev,
        ...patch,
        filter_masks: patch.filter_masks ? [...patch.filter_masks] : [...prev.filter_masks],
        race_schedule: patch.race_schedule ? { ...patch.race_schedule } : { ...prev.race_schedule },
        target_skills: patch.target_skills ? [...patch.target_skills] : [...(prev.target_skills || [])],
        event_locks: patch.event_locks ? { ...patch.event_locks } : { ...(prev.event_locks || {}) },
    };
    next.schedule_preset = Object.keys(next.race_schedule || {}).length ? "custom" : "none";
    next.filter_preset = next.filter_masks.every((m, idx) => Number(m) === PARENT_FULL_MASKS[idx]) ? "all" : "custom";
    state.parentSaveError = "";
    state.parentConfig = next;
    state.parentEvRenderSig = "";
    if (state.session) {
        state.session.parent_config = next;
    }
    renderParentPanel(state.session);
    renderRunner((state.session || {}).runner);
    const seq = ++state.parentSeq;
    state.parentPendingSaves += 1;
    try {
        const res = await saveSetting("/api/settings/parent", next);
        if (seq !== state.parentSeq) {
            return;
        }
        state.parentSaveError = "";
        if (res && res.parent_config) {
            state.parentConfig = res.parent_config;
            if (state.session) {
                state.session.parent_config = res.parent_config;
            }
            renderParentPanel(state.session);
            renderRunner((state.session || {}).runner);
        }
    } catch (error) {
        if (seq === state.parentSeq) {
            state.parentConfig = prev;
            if (state.session) {
                state.session.parent_config = prev;
            }
            state.parentSaveError = `Save failed: ${error.message}`;
            state.parentEvRenderSig = "";
            renderParentPanel(state.session);
            renderRunner((state.session || {}).runner);
        }
    } finally {
        state.parentPendingSaves = Math.max(0, state.parentPendingSaves - 1);
    }
}

function setParentModalBackgroundInert(active) {
    const lock = Boolean(active);
    const topbar = document.querySelector(".topbar");
    const cover = document.querySelector("#dashboard-view > .book-cover");
    const parentPanel = $("parent-panel");
    const cmPanel = $("cm-panel");
    const utilPanel = $("utilities-panel");
    if (topbar) topbar.inert = lock;
    if (lock) {
        if (cover) cover.inert = true;
        if (parentPanel) parentPanel.inert = true;
        if (cmPanel) cmPanel.inert = true;
        if (utilPanel) utilPanel.inert = true;
    } else {
        if (cover) cover.inert = state.selectedTab === "utilities";
        if (parentPanel) parentPanel.inert = parentPanel.style.display === "none";
        if (cmPanel) cmPanel.inert = cmPanel.style.display === "none";
        if (utilPanel) utilPanel.inert = state.selectedTab !== "utilities";
    }
}

function focusParentCalendarTurn(turn) {
    if (!turn) return;
    const target = document.querySelector(`#parent-calendar-grid [data-turn="${turn}"]`);
    if (target) target.focus({ preventScroll: true });
}

function openParentTurnModal(turn) {
    state.parentModalTurn = Number(turn);
    state.parentModalGrade = 0;
    state.parentModalSig = "";
    renderParentTurnModal(state.session);
    const modal = $("parent-turn-modal");
    if (modal && !modal.hidden) {
        setParentModalBackgroundInert(true);
        const closeBtn = $("parent-modal-close-btn");
        if (closeBtn) closeBtn.focus({ preventScroll: true });
    }
}

function closeParentTurnModal(restoreFocus) {
    const turn = state.parentModalTurn;
    const shouldFocus = restoreFocus !== false;
    state.parentModalTurn = null;
    state.parentModalSig = "";
    const modal = $("parent-turn-modal");
    if (modal) modal.hidden = true;
    setParentModalBackgroundInert(false);
    if (shouldFocus && turn) {
        focusParentCalendarTurn(turn);
    }
    return turn;
}

function renderParentTurnModal(session) {
    const backdrop = $("parent-turn-modal");
    if (!backdrop) {
        return;
    }
    const turn = state.parentModalTurn;
    if (!turn) {
        backdrop.hidden = true;
        return;
    }
    const catalog = state.parentCatalog || (session && session.parent_catalog) || {};
    const byTurn = buildParentTurnMap(catalog);
    const tRow = byTurn.get(Number(turn));
    if (!tRow) {
        backdrop.hidden = true;
        setParentModalBackgroundInert(false);
        return;
    }
    backdrop.hidden = false;

    const cfg = getParentConfig(session);
    const sched = cfg.race_schedule || {};
    const tKey = String(turn);
    const schedPid = Number(sched[tKey] || 0);
    const apts = getEffectiveParentAptitudes(session);
    const minApt = Number(state.parentMinApt || 7);
    const bannerSet = new Set(Array.isArray(catalog.banner_race_ids) ? catalog.banner_race_ids : []);
    const running = Boolean(session && session.runner && session.runner.running === true);
    const rawSearch = String(state.parentCalSearch || "").trim();
    const q = rawSearch.toLowerCase();
    const allTurnRaces = Array.isArray(tRow.races) ? tRow.races : [];

    const turnTag = $("parent-modal-turn-tag");
    if (turnTag) {
        turnTag.textContent = `T${turn}`;
    }
    const titleEl = $("parent-modal-title");
    if (titleEl) {
        titleEl.textContent = tRow.label || parentFullTurnLabel(turn);
    }
    const runTag = $("parent-modal-run-tag");
    if (runTag) {
        runTag.hidden = !running;
    }
    const searchNote = $("parent-modal-search-note");
    if (searchNote) {
        searchNote.hidden = !q;
        searchNote.textContent = q ? `Matching "${rawSearch}"` : "";
    }
    const clearBtn = $("parent-modal-clear-btn");
    if (clearBtn) {
        clearBtn.hidden = schedPid <= 0;
        clearBtn.disabled = running;
    }

    const gradeBuckets = { 0: allTurnRaces.length, 100: 0, 200: 0, 300: 0, 400: 0 };
    for (const r of allTurnRaces) {
        const g = Number(r.grade || 400);
        if (g >= 400) gradeBuckets[400] += 1;
        else if (gradeBuckets[g] !== undefined) gradeBuckets[g] += 1;
    }
    if (state.parentModalGrade !== 0 && !gradeBuckets[state.parentModalGrade]) {
        state.parentModalGrade = 0;
    }

    const gradeItems = [
        { id: 0, label: "All" },
        { id: 100, label: "G1" },
        { id: 200, label: "G2" },
        { id: 300, label: "G3" },
        { id: 400, label: "OP" },
    ];
    const gradeHost = $("parent-modal-grade-pills");
    if (gradeHost) {
        if (!gradeHost.childElementCount) {
            for (const gi of gradeItems) {
                const btn = make("button", "ink-opt", gi.label);
                btn.type = "button";
                btn.dataset.grade = String(gi.id);
                btn.addEventListener("click", () => {
                    if (btn.disabled) return;
                    state.parentModalGrade = gi.id;
                    renderParentTurnModal(state.session);
                });
                gradeHost.append(btn);
            }
        }
        Array.from(gradeHost.children).forEach((btn, idx) => {
            const gi = gradeItems[idx];
            if (!gi) return;
            const active = Number(state.parentModalGrade) === gi.id;
            const empty = gi.id !== 0 && !gradeBuckets[gi.id];
            btn.disabled = empty;
            btn.classList.toggle("is-selected", active);
            btn.setAttribute("aria-pressed", String(active));
        });
    }

    const compatLabel = $("parent-modal-compat-label");
    if (compatLabel) {
        compatLabel.textContent = `Compatible (${APT_GRADES[minApt] || "A"}+)`;
    }
    const compatBtn = $("parent-modal-compat-btn");
    if (compatBtn) {
        setToggle("parent-modal-compat-btn", state.parentModalCompatOnly);
    }

    const listHost = $("parent-modal-list");
    if (!listHost) {
        return;
    }

    const races = allTurnRaces.filter((r) => {
        if (state.parentModalGrade !== 0) {
            if (state.parentModalGrade === 400) {
                if (Number(r.grade) < 400) {
                    return false;
                }
            } else if (Number(r.grade) !== state.parentModalGrade) {
                return false;
            }
        }
        if (state.parentModalCompatOnly) {
            const sc = raceAptGrades(r, apts);
            if (sc.min < minApt) {
                return false;
            }
        }
        return true;
    });
    races.sort((a, b) => {
        if (q) {
            const qa = parentRaceMatchesQuery(a, q) ? 1 : 0;
            const qb = parentRaceMatchesQuery(b, q) ? 1 : 0;
            if (qa !== qb) {
                return qb - qa;
            }
        }
        const sa = raceAptGrades(a, apts);
        const sb = raceAptGrades(b, apts);
        const ca = sa.min >= minApt ? 1 : 0;
        const cb = sb.min >= minApt ? 1 : 0;
        if (ca !== cb) {
            return cb - ca;
        }
        if (Number(a.grade) !== Number(b.grade)) {
            return Number(a.grade) - Number(b.grade);
        }
        return Number(b.fans_1st || 0) - Number(a.fans_1st || 0);
    });

    const modalSig = JSON.stringify([
        turn,
        schedPid,
        state.parentModalGrade,
        state.parentModalCompatOnly,
        q,
        minApt,
        running,
        apts.ground,
        apts.distance,
        races.map((r) => r.program_id),
    ]);
    if (modalSig === state.parentModalSig) {
        return;
    }
    state.parentModalSig = modalSig;

    const prevScroll = listHost.scrollTop;
    listHost.innerHTML = "";

    const schedRace = schedPid > 0 ? allTurnRaces.find((r) => Number(r.program_id) === schedPid) : null;
    const schedHiddenByFilter = Boolean(schedRace && !races.some((r) => Number(r.program_id) === schedPid));
    if (schedHiddenByFilter) {
        listHost.append(make("div", "parent-modal-hidden-note", `Scheduled: ${sanitizeText(schedRace.name)} (hidden by filter)`));
    }

    if (races.length === 0) {
        const emptyBox = make("div", "parent-pick-empty");
        emptyBox.append(make("span", "", "No matching races"));
        if (state.parentModalGrade !== 0 || state.parentModalCompatOnly) {
            const resetFiltersBtn = make("button", "text-btn", "Reset filters");
            resetFiltersBtn.type = "button";
            resetFiltersBtn.addEventListener("click", () => {
                state.parentModalGrade = 0;
                state.parentModalCompatOnly = false;
                state.parentModalSig = "";
                renderParentTurnModal(state.session);
            });
            emptyBox.append(" ", resetFiltersBtn);
        }
        listHost.append(emptyBox);
        return;
    }

    const colHead = make("div", "parent-modal-col-head", "Surf / Dist");
    colHead.setAttribute("aria-hidden", "true");
    listHost.append(colHead);

    for (const r of races) {
        const pid = Number(r.program_id);
        const rid = Number(r.race_id);
        const selected = pid === schedPid;
        const sc = raceAptGrades(r, apts);
        const incompat = sc.min < minApt;
        const qHit = Boolean(q && parentRaceMatchesQuery(r, q));
        const raceName = sanitizeText(r.name);

        const card = make("button", `parent-pick-card${selected ? " is-selected" : ""}${incompat ? " is-incompat" : ""}${qHit ? " is-search-hit" : ""}`);
        card.type = "button";
        card.disabled = running;
        card.setAttribute("aria-pressed", String(selected));

        const thumb = make("div", "parent-pick-thumb");
        if (bannerSet.size === 0 || bannerSet.has(rid)) {
            const img = document.createElement("img");
            img.src = `/assets/parent/races/${rid}.webp`;
            img.alt = "";
            img.width = 220;
            img.height = 110;
            img.decoding = "async";
            thumb.append(img);
        } else {
            thumb.append(make("span", "parent-banner-fallback", raceName));
        }
        card.append(thumb);

        const body = make("div", "parent-pick-body");
        const top = make("div", "parent-pick-top");
        top.append(buildParentGradeBadge(r.grade, r.grade_label));
        top.append(make("span", "parent-pick-name", raceName));
        body.append(top);

        const surfTxt = Number(r.ground) === 2 ? "Dirt" : "Turf";
        const meta = make("div", "parent-pick-meta", `${surfTxt} ${r.distance}m · ${normalizeTrackLabel(r.track)} · +${Number(r.fans_1st || 0).toLocaleString()} fans`);
        body.append(meta);
        card.append(body);

        const gGrade = APT_GRADES[sc.gApt] || "?";
        const dGrade = APT_GRADES[sc.dApt] || "?";
        const aptBox = make("div", `parent-pick-apt${incompat ? " is-warn" : ""}`);
        aptBox.title = `Surface ${gGrade} / Distance ${dGrade}`;
        aptBox.append(
            make("span", sc.gApt >= minApt ? "apt-ok" : "apt-bad", gGrade),
            make("span", "apt-sep", " / "),
            make("span", sc.dApt >= minApt ? "apt-ok" : "apt-bad", dGrade)
        );
        card.append(aptBox);

        card.addEventListener("click", () => {
            if (running) {
                return;
            }
            const nextSched = { ...sched };
            if (selected) {
                delete nextSched[tKey];
            } else {
                nextSched[tKey] = pid;
            }
            state.parentAutoNote = "";
            closeParentTurnModal(false);
            saveParentConfig({ race_schedule: nextSched });
            focusParentCalendarTurn(turn);
        });
        listHost.append(card);
    }
    listHost.scrollTop = prevScroll;
}

async function loadParentShop() {
    if (state.parentShopLoading || state.parentShop) return;
    state.parentShopLoading = true;
    try {
        const res = await fetch("/data/parent_skills.json");
        if (!res.ok) throw new Error("Skill catalog unavailable");
        const data = await res.json();
        if (!Array.isArray(data) || !data.length) throw new Error("Empty skill catalog");
        const skills = new Map(data.map(([id, rawName, rarity, icon, lower, effects]) => {
            const name = sanitizeText(rawName);
            return [id, { id, name, rarity, icon, lower, effects, key: name.toLowerCase() }];
        }));
        for (const skill of skills.values()) {
            const base = skills.get(skill.lower);
            if (base) base.upgrade = skill;
        }
        state.parentShop = skills;
    } catch (error) {
        state.parentShop = new Map();
        setStatus(error.message, "error", "shop_error");
    } finally {
        state.parentShopLoading = false;
        if (state.parentFolio === "events") state.parentEvRenderSig = "";
        renderParentPanel(state.session);
    }
}

function parentSkillIcon(icon) {
    const img = make("img");
    img.src = "/assets/parent/icons/skill_" + icon + ".webp";
    img.alt = "";
    img.width = img.height = 28;
    img.loading = "lazy";
    img.decoding = "async";
    return img;
}

function parentSkillRow(skill, picked, query, showIncludes) {
    const row = make("button", skill.rarity === 2 ? "is-gold" : "");
    row.type = "button";
    row.dataset.skill = String(skill.id);
    const text = make("span");
    if (query) {
        const at = skill.key.indexOf(query);
        const end = at + query.length;
        text.append(skill.name.slice(0, at), make("mark", "", skill.name.slice(at, end)), skill.name.slice(end));
    } else {
        text.textContent = skill.name;
    }
    if (picked) row.setAttribute("aria-label", "Remove " + skill.name);
    if (picked || query || showIncludes) {
        const required = [];
        for (let prev = state.parentShop && state.parentShop.get(skill.lower); prev; prev = state.parentShop.get(prev.lower)) {
            required.unshift(prev.name);
        }
        if (required.length) text.append(make("small", "", "Includes " + required.join(", ")));
    }
    if (skill.icon) row.append(parentSkillIcon(skill.icon));
    row.append(text);
    return row;
}

function parentCatalogRows(query) {
    const rows = document.createDocumentFragment();
    const effect = state.parentEffect;
    const matches = (skill) =>
        (!state.parentRarity || skill.rarity === state.parentRarity) &&
        (!effect || (effect === 32 ? !(skill.effects & 31) : skill.effects & effect));
    const paired = !query && !state.parentRarity;
    const list = $("parent-shop-list");
    list.classList.toggle("has-families", paired);
    if (!paired) {
        const showInc = state.parentRarity === 2;
        for (const skill of state.parentShop.values()) {
            if (matches(skill) && skill.key.includes(query)) rows.append(parentSkillRow(skill, false, query, showInc));
        }
    } else {
        for (const root of state.parentShop.values()) {
            if (root.lower) continue;
            const family = make("div", "parent-skill-family");
            for (let skill = root; skill; skill = skill.upgrade) {
                if (!matches(skill)) continue;
                if (skill.rarity === 1 && skill.lower && family.childElementCount) {
                    const level = make("button", "parent-double", "◎");
                    level.type = "button";
                    level.dataset.skill = String(skill.id);
                    level.title = skill.name;
                    level.setAttribute("aria-label", skill.name);
                    family.append(level);
                } else {
                    const isFirstInFamily = family.childElementCount === 0;
                    if (!isFirstInFamily) {
                        const link = make("span", "parent-upgrade");
                        link.setAttribute("aria-hidden", "true");
                        family.append(link);
                    }
                    const soloNeedsInc = isFirstInFamily && Boolean(skill.lower);
                    family.append(parentSkillRow(skill, false, "", soloNeedsInc));
                }
            }
            if (family.childElementCount) rows.append(family);
        }
    }
    if (!rows.childElementCount) {
        const emptyWrap = make("div", "empty");
        emptyWrap.append(make("span", "", "No matching skills"));
        const resetBtn = make("button", "text-btn", "Reset filters");
        resetBtn.type = "button";
        resetBtn.addEventListener("click", () => {
            const search = $("parent-shop-search");
            if (search) search.value = "";
            state.parentRarity = 0;
            state.parentEffect = 0;
            renderParentShop(getParentConfig(state.session), Boolean(state.session?.runner?.running));
        });
        emptyWrap.append(" ", resetBtn);
        rows.append(emptyWrap);
    }
    return rows;
}

function renderParentShop(cfg, running) {
    const selected = new Set(cfg.skill_whitelist);
    const list = $("parent-shop-list");
    const picks = $("parent-picked-list");
    const view = $("parent-show-selected");
    const input = $("parent-extra");
    if (document.activeElement !== input) input.value = String(cfg.extra_skills);
    input.disabled = running;
    for (const button of $("parent-extra-line").querySelectorAll("[data-step]")) {
        button.disabled = running || (button.dataset.step === "-1" ? cfg.extra_skills === 0 : cfg.extra_skills === 99);
    }
    const query = $("parent-shop-search").value.trim().toLowerCase();
    $("parent-search-reset").hidden = !$("parent-shop-search").value;
    for (const button of $("parent-rarity").children) {
        button.setAttribute("aria-pressed", String(state.parentRarity === Number(button.dataset.rarity)));
    }
    for (const button of $("parent-types").children) {
        button.setAttribute("aria-pressed", String(state.parentEffect === Number(button.dataset.effect)));
    }
    $("parent-selected-count").textContent = selected.size;
    $("parent-selected-label").textContent = selected.size ? selected.size + " selected" : "No skills selected";
    const clearShopBtn = $("parent-shop-clear");
    clearShopBtn.hidden = !selected.size || running;
    if (clearShopBtn.hidden) disarmInlineConfirm(clearShopBtn);
    if (!selected.size) view.setAttribute("aria-expanded", "false");
    view.disabled = !selected.size;
    if (!state.parentShop) {
        list.replaceChildren(make("span", "empty", "Loading skills…"));
        loadParentShop();
        return;
    }
    if (!state.parentShop.size) {
        const retry = make("button", "text-btn", "Reload skill list");
        retry.type = "button";
        retry.onclick = () => { state.parentShop = null; loadParentShop(); };
        list.replaceChildren(retry);
        return;
    }
    const reSig = state.parentRarity + ":" + state.parentEffect;
    if (state.parentShopPrevFilter !== null && state.parentShopPrevFilter !== reSig) {
        delete list.dataset.queryScroll;
    }
    state.parentShopPrevFilter = reSig;
    const filter = JSON.stringify([query, state.parentRarity, state.parentEffect]);
    if (list.dataset.filter !== filter) {
        if (query && !list.dataset.queryScroll) list.dataset.queryScroll = String(list.scrollTop);
        list.replaceChildren(parentCatalogRows(query));
        list.scrollTop = query ? 0 : Number(list.dataset.queryScroll || 0);
        if (!query) delete list.dataset.queryScroll;
        list.dataset.filter = filter;
        delete list.dataset.selection;
    }
    const coveredSet = new Set();
    for (const id of selected) {
        const sk = state.parentShop.get(id);
        for (let prev = sk && state.parentShop.get(sk.lower); prev; prev = state.parentShop.get(prev.lower)) {
            coveredSet.add(prev.id);
        }
    }
    const selection = JSON.stringify([cfg.skill_whitelist, running]);
    if (list.dataset.selection !== selection) {
        for (const row of list.querySelectorAll("[data-skill]")) {
            const id = Number(row.dataset.skill);
            const isPicked = selected.has(id);
            const pressed = String(isPicked);
            if (row.getAttribute("aria-pressed") !== pressed) row.setAttribute("aria-pressed", pressed);
            const covered = coveredSet.has(id) && !isPicked ? "true" : "false";
            if (row.dataset.covered !== covered) row.dataset.covered = covered;
            if (row.disabled !== running) row.disabled = running;
        }
        list.dataset.selection = selection;
    }
    if (picks.dataset.selection !== selection) {
        const preview = $("parent-preview");
        const focused = picks.contains(document.activeElement) ? Array.from(picks.children).indexOf(document.activeElement) : -1;
        const top = picks.scrollTop;
        preview.replaceChildren();
        let previewCount = 0;
        const rows = document.createDocumentFragment();
        for (const id of selected) {
            const skill = state.parentShop.get(id) || { id, name: "Skill " + id };
            const row = parentSkillRow(skill, true, "", false);
            row.disabled = running;
            rows.append(row);
            if (skill.icon && previewCount < 3) {
                preview.append(parentSkillIcon(skill.icon));
                previewCount += 1;
            }
        }
        if (!selected.size) rows.append(make("span", "empty", "No skills selected"));
        picks.replaceChildren(rows);
        picks.scrollTop = top;
        picks.dataset.selection = selection;
        if (focused !== -1) {
            const nextPicked = picks.children[Math.min(focused, selected.size - 1)];
            if (nextPicked && nextPicked.matches && nextPicked.matches("[data-skill]")) {
                nextPicked.focus({ preventScroll: true });
            } else if (!window.matchMedia || !window.matchMedia("(pointer: coarse)").matches) {
                const searchInput = $("parent-shop-search");
                if (searchInput) searchInput.focus({ preventScroll: true });
            }
        }
    }
}

function renderParentPreferences(session, cfg, running, narrowedRows) {
    function choices(id, key, names, values, grades) {
        const host = $(id);
        if (!host) return;
        if (!host.childElementCount) {
            names.forEach((name, index) => {
                const value = values ? values[index] : index;
                const button = make("button", "");
                button.type = "button";
                button.setAttribute("role", "radio");
                button.dataset.radioIdx = String(index);
                button.append(make("span", "parent-opt-label", name));
                if (key === "running_style" && index > 0) {
                    const gradeEl = make("span", "parent-apt-grade");
                    gradeEl.hidden = true;
                    button.append(gradeEl);
                }
                button.addEventListener("click", () => {
                    if (!button.disabled && button.getAttribute("aria-checked") !== "true") {
                        saveParentConfig({ [key]: value });
                    }
                });
                host.append(button);
            });
            if (host.dataset.radioBound !== "1") {
                host.dataset.radioBound = "1";
                host.addEventListener("keydown", (event) => {
                    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) return;
                    const radios = Array.from(host.querySelectorAll('[role="radio"]'));
                    const cur = radios.indexOf(document.activeElement);
                    if (cur === -1 || !radios.length) return;
                    event.preventDefault();
                    let nextIdx = cur;
                    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIdx = (cur + 1) % radios.length;
                    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIdx = (cur - 1 + radios.length) % radios.length;
                    else if (event.key === "Home") nextIdx = 0;
                    else if (event.key === "End") nextIdx = radios.length - 1;
                    const target = radios[nextIdx];
                    if (target) {
                        target.focus();
                        if (!target.disabled && target.getAttribute("aria-checked") !== "true") {
                            const val = values ? values[nextIdx] : nextIdx;
                            saveParentConfig({ [key]: val });
                        }
                    }
                });
            }
        }
        Array.from(host.children).forEach((button, index) => {
            const name = names[index];
            const selected = cfg[key] === (values ? values[index] : index);
            button.disabled = running;
            button.setAttribute("aria-checked", String(selected));
            button.tabIndex = selected ? 0 : -1;
            if (key === "running_style") {
                button.title = running ? "Stop active run to change running style" : "";
            } else {
                button.title = running ? "Stop active run to change skill purchases" : "";
            }
            const grade = button.querySelector(".parent-apt-grade");
            if (grade) {
                const rank = Number(grades && grades[index - 1]);
                const validRank = Number.isInteger(rank) && rank >= 1 && rank <= 8 ? rank : 0;
                if (validRank > 0) {
                    grade.textContent = APT_GRADES[validRank];
                    grade.className = "parent-apt-grade " + parentAptTone(validRank);
                    grade.hidden = false;
                    button.setAttribute("aria-label", name + ", aptitude " + APT_GRADES[validRank]);
                } else {
                    grade.textContent = "";
                    grade.className = "parent-apt-grade";
                    grade.hidden = true;
                    button.removeAttribute("aria-label");
                }
            }
        });
    }
    const wire = getLiveWireAptitudes(session);
    const grades = wire && wire.style ? wire.style : null;
    choices("parent-running-style", "running_style", STYLE_SHORT.slice(0, 5), null, grades);
    choices("parent-purchases", "purchase_mode", ["Auto", "Whitelist", "Manual"], ["auto", "whitelist", "manual"]);
    $("parent-folio-filters").dataset.purchase = cfg.purchase_mode;
    $("parent-conditions-head").hidden = $("parent-filter-rows").hidden = cfg.purchase_mode !== "auto";
    $("parent-whitelist").hidden = $("parent-extra-line").hidden = cfg.purchase_mode !== "whitelist";
    $("parent-manual-note").hidden = cfg.purchase_mode !== "manual";
    const manualSaved = $("parent-manual-saved");
    if (manualSaved) {
        if (cfg.purchase_mode === "manual") {
            const parts = [];
            if (narrowedRows > 0) {
                parts.push(narrowedRows + " Auto " + (narrowedRows === 1 ? "condition" : "conditions"));
            }
            const wlCount = (cfg.skill_whitelist || []).length;
            if (wlCount > 0) {
                parts.push(wlCount + " Whitelist " + (wlCount === 1 ? "skill" : "skills"));
            }
            if (parts.length) {
                manualSaved.textContent = "Saved: " + parts.join(", ");
                manualSaved.hidden = false;
            } else {
                manualSaved.textContent = "";
                manualSaved.hidden = true;
            }
        } else {
            manualSaved.hidden = true;
        }
    }
    if (cfg.purchase_mode === "whitelist" && state.parentFolio === "filters") renderParentShop(cfg, running);
}

function bindParentShop() {
    const refresh = () => renderParentShop(getParentConfig(state.session), Boolean(state.session?.runner?.running));
    const search = $("parent-shop-search");
    search.addEventListener("input", refresh);
    $("parent-search-reset").addEventListener("click", () => {
        search.value = "";
        search.focus();
        refresh();
    });
    for (const button of $("parent-rarity").children) {
        button.addEventListener("click", () => {
            state.parentRarity = Number(button.dataset.rarity);
            refresh();
        });
    }
    for (const button of $("parent-types").children) {
        button.addEventListener("click", () => {
            state.parentEffect = Number(button.dataset.effect);
            refresh();
        });
    }
    const view = $("parent-show-selected");
    view.addEventListener("click", () => {
        view.setAttribute("aria-expanded", String(view.getAttribute("aria-expanded") !== "true"));
    });
    $("parent-whitelist").addEventListener("click", (event) => {
        const row = event.target.closest("[data-skill]");
        if (!row || row.disabled || state.session?.runner?.running) return;
        const selected = new Set(getParentConfig(state.session).skill_whitelist);
        const id = Number(row.dataset.skill);
        if (!selected.delete(id)) selected.add(id);
        saveParentConfig({ skill_whitelist: [...selected] });
    });
    bindInlineConfirm($("parent-shop-clear"), "Clear all", "Confirm clear?", 3500, () => {
        saveParentConfig({ skill_whitelist: [] });
    });
    const input = $("parent-extra");
    const update = (n) => {
        const extra = Math.max(0, Math.min(99, Math.trunc(n || 0)));
        input.value = String(extra);
        if (extra !== getParentConfig(state.session).extra_skills) saveParentConfig({ extra_skills: extra });
    };
    input.addEventListener("change", () => update(input.valueAsNumber));
    input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") input.blur();
    });
    input.addEventListener("wheel", (event) => {
        if (document.activeElement === input) event.preventDefault();
    }, { passive: false });
    for (const button of $("parent-extra-line").querySelectorAll("[data-step]")) {
        button.addEventListener("click", () => update(Number(input.value) + Number(button.dataset.step)));
    }
}

function renderParentPanel(session) {
    const panel = $("parent-panel");
    const parentActive = Boolean(
        state.selectedTab !== "utilities" &&
        session &&
        session.parent_enabled &&
        state.selectedMode === "parent_farmer" &&
        isSelectionUnlocked()
    );
    if (!parentActive) {
        if (panel) {
            panel.style.display = "none";
            panel.inert = true;
        }
        closeParentTurnModal(false);
        return;
    }
    if (!panel) {
        return;
    }
    panel.inert = Boolean(state.parentModalTurn);
    panel.style.display = "";

    const cfg = getParentConfig(session);
    const catalog = state.parentCatalog || (session && session.parent_catalog) || {};
    const filterRows = Array.isArray(catalog.filter_rows) ? catalog.filter_rows : [];
    const bannerSet = new Set(Array.isArray(catalog.banner_race_ids) ? catalog.banner_race_ids : []);
    const running = Boolean(session && session.runner && session.runner.running === true);
    const apts = getEffectiveParentAptitudes(session);
    const minApt = Number(state.parentMinApt || 7);
    const mandatoryTurns = getParentMandatoryTurns(session, catalog);
    const career = activeCareerInfo(session);
    const raceHistory = career ? getParentRaceHistoryByProgram(session) : new Map();
    const careerActive = Boolean(career && career.active === true);
    const curTurn = careerActive ? Number(career.turn || 0) : 0;

    const lockNote = $("parent-run-lock-note");
    if (lockNote) {
        lockNote.hidden = !running;
    }

    const summaryPill = $("parent-summary-pill");
    if (summaryPill) {
        summaryPill.textContent = summarizeParentConfig(cfg);
    }

    const brain = (session && session.brain) || {};
    const brainWarn = $("parent-brain-warning");
    const h = brain.health || {};
    const hasParentModel = Boolean(
        h.gm_parent ||
        h.has_gm_parent ||
        (h.gm && (h.gm.parent_ready || h.gm.parent_model))
    );
    if (brainWarn) {
        if (brain.online && !hasParentModel) {
            brainWarn.style.display = "block";
            brainWarn.textContent = "Parent Farmer is unavailable on this server.";
        } else if (state.parentSaveError) {
            brainWarn.style.display = "block";
            brainWarn.textContent = state.parentSaveError;
        } else {
            brainWarn.style.display = "none";
            brainWarn.textContent = "";
        }
    }

    const sched = cfg.race_schedule || {};
    const schedKeys = Object.keys(sched).sort((a, b) => Number(a) - Number(b));
    const lookup = buildParentRaceLookup(catalog);
    const byTurn = buildParentTurnMap(catalog);

    let nG1 = 0;
    let nG2 = 0;
    let nG3 = 0;
    let nOP = 0;
    const raceTurnsSet = new Set(careerActive ? [...raceHistory.values()].map(row => Number(row.turn)) : []);
    for (const tk of schedKeys) {
        const tNum = Number(tk);
        if (tNum >= curTurn) raceTurnsSet.add(tNum);
        const info = lookup.get(`${tk}:${Number(sched[tk])}`);
        const g = info ? Number(info.grade) : 400;
        if (g === 100) nG1 += 1;
        else if (g === 200) nG2 += 1;
        else if (g === 300) nG3 += 1;
        else nOP += 1;
    }
    for (const mtk of Object.keys(mandatoryTurns)) {
        if (Number(mtk) >= curTurn) raceTurnsSet.add(Number(mtk));
    }
    const streakTurns = new Set();
    for (let t = 14; t <= 72; t += 1) {
        if (raceTurnsSet.has(t) && raceTurnsSet.has(t - 1) && raceTurnsSet.has(t - 2)) {
            streakTurns.add(t);
            streakTurns.add(t - 1);
            streakTurns.add(t - 2);
        }
    }

    const schedStats = $("parent-sched-stats");
    if (schedStats) {
        const hasStreak = streakTurns.size > 0;
        if (hasStreak) {
            const streakYears = PARENT_YEARS
                .filter((yr) => {
                    for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
                        if (streakTurns.has(t)) return true;
                    }
                    return false;
                })
                .map((yr) => yr.title);
            schedStats.textContent = streakYears.length
                ? `STREAK · 3+ consecutive (${streakYears.join(", ")})`
                : "STREAK · 3+ consecutive races";
            schedStats.classList.add("is-warn");
        } else if (state.parentAutoNote) {
            schedStats.textContent = state.parentAutoNote;
            schedStats.classList.add("is-warn");
        } else {
            schedStats.textContent = "";
            schedStats.classList.remove("is-warn");
        }
    }

    const aptBar = $("parent-apt-bar");
    if (aptBar) {
        const wireApts = getLiveWireAptitudes(session);
        const cardKey = careerActive ? String(career.card_id || career.name || "") : "";
        const chipDefs = [
            { key: "ground-0", label: "Turf", kind: "ground", idx: 0, val: apts.ground[0] },
            { key: "ground-1", label: "Dirt", kind: "ground", idx: 1, val: apts.ground[1] },
            { key: "distance-0", label: "Spr", kind: "distance", idx: 0, val: apts.distance[0] },
            { key: "distance-1", label: "Mile", kind: "distance", idx: 1, val: apts.distance[1] },
            { key: "distance-2", label: "Med", kind: "distance", idx: 2, val: apts.distance[2] },
            { key: "distance-3", label: "Long", kind: "distance", idx: 3, val: apts.distance[3] },
        ];
        if (aptBar.dataset.built !== "1") {
            aptBar.innerHTML = "";
            aptBar.dataset.built = "1";
            aptBar.append(make("span", "label parent-apt-label", "Aptitudes"));
            chipDefs.forEach((def, defIdx) => {
                if (defIdx === 2) {
                    aptBar.append(make("span", "parent-apt-sep", "·"));
                }
                const chip = make("button", "parent-apt-chip");
                chip.type = "button";
                chip.dataset.aptKey = def.key;
                chip.title = "Cycle aptitude";
                chip.append(make("span", "", def.label));
                chip.append(make("span", "parent-apt-grade", "~"));
                chip.addEventListener("click", () => {
                    const cur = getEffectiveParentAptitudes(state.session);
                    const liveCareer = activeCareerInfo(state.session);
                    const liveCardKey = liveCareer && liveCareer.active === true ? String(liveCareer.card_id || liveCareer.name || "") : "";
                    const nextGround = [...cur.ground];
                    const nextDist = [...cur.distance];
                    const arr = def.kind === "ground" ? nextGround : nextDist;
                    arr[def.idx] = arr[def.idx] <= 1 ? 8 : arr[def.idx] - 1;
                    state.parentAptOverride = { ground: nextGround, distance: nextDist };
                    state.parentAptOverrideCard = liveCardKey;
                    state.parentAutoNote = "";
                    renderParentPanel(state.session);
                });
                aptBar.append(chip);
            });
            const rst = make("button", "text-btn btn-sm", "Reset");
            rst.type = "button";
            rst.dataset.aptReset = "1";
            rst.hidden = true;
            rst.addEventListener("click", () => {
                state.parentAptOverride = null;
                state.parentAptOverrideCard = "";
                state.parentAutoNote = "";
                renderParentPanel(state.session);
                const firstChip = aptBar.querySelector('[data-apt-key="ground-0"]');
                if (firstChip) firstChip.focus({ preventScroll: true });
            });
            aptBar.append(rst);
        }
        for (const def of chipDefs) {
            const chip = aptBar.querySelector(`[data-apt-key="${def.key}"]`);
            if (!chip) continue;
            const baseArr = wireApts ? (def.kind === "ground" ? wireApts.ground : wireApts.distance) : null;
            const isOver = Boolean(apts.source === "override" && baseArr && baseArr[def.idx] !== def.val);
            const gLabel = APT_GRADES[def.val] || "~";
            chip.classList.toggle("is-override", isOver);
            chip.setAttribute("aria-label", `${def.label} aptitude ${gLabel}, tap to cycle`);
            const gSpan = chip.querySelector(".parent-apt-grade");
            if (gSpan) {
                gSpan.textContent = gLabel;
                gSpan.className = `parent-apt-grade ${parentAptTone(def.val)}`.trim();
            }
        }
        const rstBtn = aptBar.querySelector('[data-apt-reset="1"]');
        if (rstBtn) {
            rstBtn.hidden = !(apts.source === "override" && apts.hasWire);
        }
        if (cardKey && state.parentAptOverride && !state.parentAptOverrideCard) {
            state.parentAptOverrideCard = cardKey;
        }
    }

    const minAptHost = $("parent-min-apt-group");
    if (minAptHost) {
        const minItems = [
            { id: 7, label: "A+" },
            { id: 6, label: "B+" },
            { id: 5, label: "C+" },
        ];
        if (!minAptHost.childElementCount) {
            for (const item of minItems) {
                const btn = make("button", "ink-opt", item.label);
                btn.type = "button";
                btn.dataset.minApt = String(item.id);
                btn.addEventListener("click", () => {
                    state.parentMinApt = item.id;
                    state.parentAutoNote = "";
                    renderParentPanel(state.session);
                });
                minAptHost.append(btn);
            }
        }
        Array.from(minAptHost.children).forEach((btn, idx) => {
            const item = minItems[idx];
            if (!item) return;
            const active = minApt === item.id;
            btn.classList.toggle("is-selected", active);
            btn.setAttribute("aria-pressed", String(active));
        });
    }

    for (const id of ["parent-auto-g1-btn", "parent-auto-g2-btn", "parent-auto-g3-btn"]) {
        const b = $(id);
        if (b) {
            b.disabled = running || curTurn > 72;
        }
    }
    const clearBtn = $("parent-sched-clear-btn");
    if (clearBtn) {
        clearBtn.disabled = running || schedKeys.length === 0;
        if (clearBtn.disabled) disarmInlineConfirm(clearBtn);
    }

    const q = String(state.parentCalSearch || "").trim().toLowerCase();
    const yearHits = new Map();
    if (q) {
        for (const yr of PARENT_YEARS) {
            let hits = 0;
            for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
                const tRow = byTurn.get(t);
                const goalInfo = mandatoryTurns[String(t)] || null;
                const turnMatched = goalInfo
                    ? parentRaceMatchesQuery(goalInfo, q)
                    : Boolean(tRow && Array.isArray(tRow.races) && tRow.races.some((r) => parentRaceMatchesQuery(r, q)));
                if (turnMatched) {
                    hits += 1;
                }
            }
            yearHits.set(yr.key, hits);
        }
    }

    let plannedCount = 0;
    for (const yr of PARENT_YEARS) {
        for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
            const tKey = String(t);
            const schedPid = Number(sched[tKey] || 0);
            const schedInfo = schedPid > 0 ? lookup.get(`${tKey}:${schedPid}`) : null;
            const goalInfo = mandatoryTurns[tKey] || null;
            const activeRace = goalInfo || schedInfo;
            if (!activeRace) continue;
            if (q && !parentRaceMatchesQuery(activeRace, q)) continue;
            plannedCount += 1;
        }
    }

    const yearTabsHost = $("parent-year-tabs");
    if (yearTabsHost) {
        const viewItems = [
            { key: "planned", label: "Planned", count: plannedCount, isSearch: Boolean(q) },
            ...PARENT_YEARS.map((yr) => {
                if (q) {
                    return { key: yr.key, label: yr.title, count: yearHits.get(yr.key) || 0, isSearch: true };
                }
                let yc = 0;
                for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
                    if (sched[String(t)] && !mandatoryTurns[String(t)]) yc += 1;
                }
                return { key: yr.key, label: yr.title, count: yc, isSearch: false };
            }),
        ];
        if (!yearTabsHost.childElementCount) {
            for (const vi of viewItems) {
                const tab = make("button", "folio-tab");
                tab.type = "button";
                tab.dataset.yearTab = vi.key;
                tab.setAttribute("role", "tab");
                tab.append(make("span", "folio-name", vi.label));
                const numSpan = make("span", "parent-tab-num", "");
                numSpan.hidden = true;
                tab.append(numSpan);
                tab.addEventListener("click", () => {
                    state.parentYearView = vi.key;
                    renderParentPanel(state.session);
                });
                yearTabsHost.append(tab);
            }
            bindTablistKeys(yearTabsHost);
        }
        Array.from(yearTabsHost.children).forEach((tab, idx) => {
            const vi = viewItems[idx];
            if (!vi) return;
            const active = state.parentYearView === vi.key;
            tab.classList.toggle("is-active", active);
            tab.setAttribute("aria-selected", String(active));
            tab.tabIndex = active ? 0 : -1;
            const numSpan = tab.querySelector(".parent-tab-num");
            if (numSpan) {
                numSpan.hidden = vi.count <= 0;
                numSpan.textContent = vi.count > 0 ? String(vi.count) : "";
                numSpan.classList.toggle("is-search", Boolean(vi.isSearch));
            }
        });
    }

    const calHost = $("parent-calendar-grid");
    if (calHost) {
        let calFocusSel = "";
        const activeCal = document.activeElement;
        if (activeCal && calHost.contains(activeCal)) {
            if (activeCal.dataset.turn) calFocusSel = `[data-turn="${activeCal.dataset.turn}"]`;
            else if (activeCal.dataset.rmTurn) calFocusSel = `[data-rm-turn="${activeCal.dataset.rmTurn}"]`;
        }
        calHost.innerHTML = "";

        if (state.parentYearView === "planned") {
            let renderedAny = false;
            for (const yr of PARENT_YEARS) {
                const items = [];
                for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
                    const tKey = String(t);
                    const schedPid = Number(sched[tKey] || 0);
                    const schedInfo = schedPid > 0 ? lookup.get(`${tKey}:${schedPid}`) : null;
                    const goalInfo = mandatoryTurns[tKey] || null;
                    const activeRace = goalInfo || schedInfo;
                    if (!activeRace) continue;
                    if (q && !parentRaceMatchesQuery(activeRace, q)) {
                        continue;
                    }
                    const histRow = raceHistory.get(`${t}:${activeRace.program_id}`) || null;
                    items.push({ turn: t, tKey, schedInfo, goalInfo, activeRace, histRow });
                }
                if (items.length === 0) continue;
                renderedAny = true;

                const group = make("div", "parent-plan-group");
                group.append(make("span", "parent-plan-year", yr.fullTitle));
                const grid = make("div", "parent-plan-grid");

                for (const it of items) {
                    const r = it.activeRace;
                    const rid = Number(r.race_id);
                    const sc = raceAptGrades(r, apts);
                    const isGoal = Boolean(it.goalInfo);
                    const isWarn = sc.min < minApt;
                    const isStreak = streakTurns.has(it.turn) && !isGoal;
                    const raceName = sanitizeText(r.name);

                    const wrap = make("div", "parent-plan-wrap");
                    const card = make("button", `parent-plan-card${isGoal ? " is-goal" : ""}${isStreak ? " is-streak" : ""}`);
                    card.type = "button";
                    card.disabled = isGoal;
                    card.dataset.turn = String(it.turn);

                    const frame = make("div", "parent-banner-frame");
                    if (bannerSet.size === 0 || bannerSet.has(rid)) {
                        const img = document.createElement("img");
                        img.src = `/assets/parent/races/${rid}.webp`;
                        img.alt = "";
                        img.width = 220;
                        img.height = 110;
                        img.loading = "lazy";
                        img.decoding = "async";
                        frame.append(img);
                    } else {
                        frame.append(make("span", "parent-banner-fallback", r.grade_label || "RACE"));
                    }
                    card.append(frame);

                    const info = make("div", "parent-plan-info");
                    info.append(make("span", "parent-plan-name", raceName));
                    const surfTxt = Number(r.ground) === 2 ? "Dirt" : "Turf";
                    info.append(make("span", "parent-plan-sub", `${parentTurnLabel(it.turn)} · ${r.distance}m ${surfTxt}`));

                    const meta = make("div", "parent-plan-meta");
                    meta.append(buildParentGradeBadge(r.grade, r.grade_label));
                    meta.append(make("span", isWarn ? "is-warn" : "", `${APT_GRADES[sc.gApt] || "?"}/${APT_GRADES[sc.dApt] || "?"}`));
                    if (isGoal) {
                        meta.append(make("span", "parent-goal-pill", it.histRow && Number(it.histRow.result_rank) === 1 ? "Won · Goal" : "Goal"));
                    } else if (it.histRow) {
                        meta.append(make("span", "parent-goal-pill", Number(it.histRow.result_rank) === 1 ? "Won" : `#${it.histRow.result_rank}`));
                    }
                    if (isStreak) {
                        meta.append(make("span", "parent-streak-pill", "STREAK"));
                    }
                    info.append(meta);
                    card.append(info);

                    if (!isGoal) {
                        card.addEventListener("click", () => openParentTurnModal(it.turn));
                        const rm = make("button", "parent-card-rm", "×");
                        rm.type = "button";
                        rm.title = `Remove ${raceName}`;
                        rm.setAttribute("aria-label", `Remove ${raceName}`);
                        rm.dataset.rmTurn = String(it.turn);
                        rm.disabled = running;
                        rm.addEventListener("click", (ev) => {
                            ev.stopPropagation();
                            if (running) return;
                            const nextSched = { ...sched };
                            delete nextSched[it.tKey];
                            state.parentAutoNote = "";
                            saveParentConfig({ race_schedule: nextSched });
                        });
                        wrap.append(card, rm);
                    } else {
                        wrap.append(card);
                    }
                    grid.append(wrap);
                }
                group.append(grid);
                calHost.append(group);
            }
            if (!renderedAny) {
                calHost.append(make("div", "parent-empty-state", q ? "No matching races." : "No races scheduled."));
            }
        } else {
            const yr = PARENT_YEARS.find((y) => y.key === state.parentYearView) || PARENT_YEARS[1];
            if (q && (yearHits.get(yr.key) || 0) === 0) {
                const otherHits = PARENT_YEARS
                    .filter((other) => other.key !== yr.key && (yearHits.get(other.key) || 0) > 0)
                    .map((other) => `${other.title} (${yearHits.get(other.key)})`);
                const note = otherHits.length
                    ? `None in ${yr.title}. Matches in ${otherHits.join(", ")}.`
                    : "No matching races.";
                calHost.append(make("div", "parent-search-note", note));
            }
            const grid = make("div", "parent-year-slots");
            for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
                const tKey = String(t);
                const tRow = byTurn.get(t);
                const turnRaces = tRow && Array.isArray(tRow.races) ? tRow.races : [];
                const hasVolRaces = turnRaces.length > 0;
                const goalInfo = mandatoryTurns[tKey] || null;
                const schedPid = Number(sched[tKey] || 0);
                const schedInfo = schedPid > 0 ? lookup.get(`${tKey}:${schedPid}`) : null;
                const activeRace = goalInfo || schedInfo;
                const isGoal = Boolean(goalInfo);
                const histRow = raceHistory.get(`${t}:${activeRace ? activeRace.program_id : 0}`) || null;
                const isPast = t < curTurn;
                const isCur = curTurn > 0 && curTurn <= 72 && t === curTurn;
                if (!hasVolRaces && !goalInfo && !schedInfo) {
                    continue;
                }

                const searchMatches = (q && !isGoal)
                    ? turnRaces
                        .filter((r) => parentRaceMatchesQuery(r, q))
                        .sort((a, b) => Number(a.grade) - Number(b.grade) || Number(b.fans_1st || 0) - Number(a.fans_1st || 0))
                    : [];
                const goalSearchHit = Boolean(q && isGoal && parentRaceMatchesQuery(goalInfo, q));
                const isSearchHit = Boolean(q && (isGoal ? goalSearchHit : searchMatches.length > 0));
                const isSearchMiss = Boolean(q && !isSearchHit);
                const isStreak = streakTurns.has(t) && !isGoal && Boolean(schedInfo);

                const cell = make("div", `parent-turn-cell${activeRace ? " has-race" : ""}${isCur ? " is-current" : ""}${isSearchMiss ? " is-search-miss" : ""}`);
                const btn = make(
                    "button",
                    `parent-turn-btn${isPast ? " is-past" : ""}${isCur ? " is-current" : ""}${!isGoal && schedInfo ? " has-race" : ""}${isGoal ? " is-goal" : ""}${isStreak ? " is-streak" : ""}${isSearchHit ? " is-search-hit" : ""}`
                );
                btn.type = "button";
                btn.disabled = isGoal;
                btn.dataset.turn = String(t);

                cell.classList.add(t % 2 ? "early" : "late");
                cell.style.setProperty("--month", Math.ceil(t / 2) - Math.ceil(yr.startTurn / 2) + 1);
                let rmBtn = null;
                const foot = make("span", "parent-turn-foot");
                const [month, half] = parentTurnLabel(t).split(" ");
                const date = make("span", "parent-turn-date");
                date.append(make("b", "", month), make("span", "", half));
                btn.append(date);

                if (activeRace) {
                    const rid = Number(activeRace.race_id);
                    const sc = raceAptGrades(activeRace, apts);
                    const surfTxt = Number(activeRace.ground) === 2 ? "Dirt" : "Turf";
                    const raceName = sanitizeText(activeRace.name);
                    btn.title = `T${t} ${parentFullTurnLabel(t)} · ${raceName} (${activeRace.grade_label} ${activeRace.distance}m ${surfTxt})`;

                    const booking = make("span", "parent-entry");
                    booking.append(make("strong", "parent-available-name", raceName),
                        make("span", "parent-available-info", `${activeRace.grade_label} · ${surfTxt} ${activeRace.distance}m`));
                    btn.append(booking);
                    if (bannerSet.size === 0 || bannerSet.has(rid)) {
                        const img = document.createElement("img");
                        img.src = `/assets/parent/races/${rid}.webp`;
                        img.alt = "";
                        img.width = 220;
                        img.height = 110;
                        img.loading = "lazy";
                        img.decoding = "async";
                        btn.append(img);
                    }
                    if (isGoal) {
                        const tagText = histRow
                            ? (Number(histRow.result_rank) === 1 ? "WON" : `#${histRow.result_rank}`)
                            : "GOAL";
                        foot.append(make("span", "parent-turn-tag is-goal", tagText));
                    } else {
                        if (histRow) {
                            const resTxt = Number(histRow.result_rank) === 1 ? "WON" : `#${histRow.result_rank}`;
                            foot.append(make("span", "parent-turn-tag is-goal", resTxt));
                        }
                        foot.append(make("span", `parent-turn-tag${sc.min < minApt ? " is-warn" : ""}`, `${APT_GRADES[sc.gApt] || "?"}/${APT_GRADES[sc.dApt] || "?"}`));
                        if (isStreak) {
                            foot.append(make("span", "parent-streak-pill", "STREAK"));
                        }
                    }

                    if (!isGoal) {
                        btn.addEventListener("click", () => openParentTurnModal(t));
                        rmBtn = make("button", "parent-turn-rm", "×");
                        rmBtn.type = "button";
                        rmBtn.title = `Remove ${raceName}`;
                        rmBtn.setAttribute("aria-label", `Remove ${raceName}`);
                        rmBtn.dataset.rmTurn = String(t);
                        rmBtn.disabled = running;
                        rmBtn.addEventListener("click", (ev) => {
                            ev.stopPropagation();
                            if (running) return;
                            const nextSched = { ...sched };
                            delete nextSched[tKey];
                            state.parentAutoNote = "";
                            saveParentConfig({ race_schedule: nextSched });
                        });
                    }
                } else {
                    const compatRaces = turnRaces.filter((r) => raceAptGrades(r, apts).min >= minApt);
                    compatRaces.sort((a, b) => Number(a.grade) - Number(b.grade) || Number(b.fans_1st || 0) - Number(a.fans_1st || 0));
                    const bestCompat = compatRaces[0] || null;
                    btn.title = bestCompat
                        ? `T${t} ${parentFullTurnLabel(t)} · ${bestCompat.grade_label} ${sanitizeText(bestCompat.name)} (${compatRaces.length} matching)`
                        : `T${t} ${parentFullTurnLabel(t)} · Add race`;
                    const choices = isSearchHit ? searchMatches : compatRaces;
                    const first = choices[0];
                    if (first) {
                        const surface = Number(first.ground) === 2 ? "Dirt" : "Turf";
                        const more = choices.length > 1 ? ` · +${choices.length - 1}` : "";
                        const entry = make("span", "parent-entry");
                        entry.append(make("span", "parent-available-name", sanitizeText(first.name)),
                            make("span", "parent-available-info", `${surface} ${first.distance}m${more}`));
                        btn.append(entry);
                    } else {
                        btn.append(make("span", "parent-turn-plus", "Add"));
                    }
                    btn.addEventListener("click", () => openParentTurnModal(t));
                    if (isCur) {
                        foot.append(make("span", "parent-turn-tag is-now", "NOW"));
                    }
                    if (first) {
                        const grade = Number(first.grade || 400);
                        if (grade <= 300) {
                            foot.append(make("span", "parent-turn-avail is-g" + grade / 100, first.grade_label));
                        } else {
                            foot.append(make("span", "parent-turn-avail is-op", first.grade_label || "OP"));
                        }
                    }
                }
                btn.append(foot);
                cell.append(btn);
                if (rmBtn) {
                    cell.append(rmBtn);
                }
                grid.append(cell);
            }
            calHost.append(grid);
        }
        if (calFocusSel && !state.parentModalTurn) {
            const restored = calHost.querySelector(calFocusSel)
                || (calFocusSel.includes("data-rm-turn") ? calHost.querySelector(calFocusSel.replace("data-rm-turn", "data-turn")) : null);
            if (restored && !restored.disabled) {
                restored.focus({ preventScroll: true });
            }
        }
    }

    const rowByIdx = new Map();
    for (const row of filterRows) {
        rowByIdx.set(Number(row.row), row);
    }
    let narrowedRows = 0;
    for (let i = 0; i < PARENT_ROW_WIDTHS.length; i += 1) {
        const mask = Number(cfg.filter_masks[i] || PARENT_FULL_MASKS[i]);
        if (mask !== PARENT_FULL_MASKS[i]) {
            narrowedRows += 1;
        }
    }

    const condCount = $("parent-conditions-count");
    if (condCount) {
        condCount.textContent = narrowedRows > 0 ? String(narrowedRows) : "";
    }
    const resetBtn = $("parent-filter-reset-btn");
    if (resetBtn) {
        resetBtn.disabled = running || narrowedRows === 0;
    }
    const matchUmaBtn = $("parent-filter-match-uma-btn");
    if (matchUmaBtn) {
        matchUmaBtn.disabled = running || apts.source === "manual";
        const aptLbl = APT_GRADES[minApt] || "A";
        const matchTitle = apts.source === "manual"
            ? "Start a career or set aptitudes to match trainee"
            : `Match ${aptLbl}+ trainee aptitudes${apts.source === "override" ? " (override)" : ""}`;
        matchUmaBtn.title = matchTitle;
        matchUmaBtn.setAttribute("aria-label", matchTitle);
    }

    const rowsHost = $("parent-filter-rows");
    if (rowsHost) {
        const orderedIndices = [4, 1, 3, 5, 6, 7, 8, 2, 0];
        if (!filterRows.length) {
            if (rowsHost.dataset.catalogSig !== "__empty__") {
                rowsHost.dataset.catalogSig = "__empty__";
                rowsHost.innerHTML = "";
                const emptyBox = make("div", "parent-empty-state");
                emptyBox.append(make("span", "", "Skill conditions unavailable."));
                const reloadBtn = make("button", "text-btn", "Reload");
                reloadBtn.type = "button";
                reloadBtn.addEventListener("click", () => {
                    refreshSession(false).catch(() => {});
                });
                emptyBox.append(" ", reloadBtn);
                rowsHost.append(emptyBox);
            }
        } else {
            const catSig = orderedIndices.map((rIdx) => {
                const r = rowByIdx.get(rIdx);
                if (!r) return "";
                return `${rIdx}:${(r.options || []).map((o) => o.bit).join(",")}`;
            }).join("|");
            if (rowsHost.dataset.catalogSig !== catSig) {
                rowsHost.dataset.catalogSig = catSig;
                rowsHost.innerHTML = "";
                for (const rIdx of orderedIndices) {
                    const row = rowByIdx.get(rIdx);
                    if (!row) {
                        continue;
                    }
                    const width = Number(row.width || PARENT_ROW_WIDTHS[rIdx] || 1);
                    const full = (1 << width) - 1;
                    const opts = Array.isArray(row.options) ? row.options : [];

                    const rowEl = make("div", `parent-filter-row${rIdx === 0 ? " is-wide" : ""}`);
                    rowEl.dataset.row = String(rIdx);
                    const lbl = make("span", "label", row.label || row.key);
                    lbl.id = `parent-filter-lbl-${rIdx}`;
                    rowEl.append(lbl);

                    const optsEl = make("div", "parent-filter-opts");
                    optsEl.setAttribute("role", "group");
                    optsEl.setAttribute("aria-labelledby", lbl.id);

                    const anyBtn = make("button", "ink-opt is-any", "Any");
                    anyBtn.type = "button";
                    anyBtn.dataset.bit = "any";
                    anyBtn.addEventListener("click", () => {
                        const liveRunning = Boolean(state.session && state.session.runner && state.session.runner.running === true);
                        const liveCfg = getParentConfig(state.session);
                        const liveMask = Number(liveCfg.filter_masks[rIdx] || full);
                        if (liveRunning || liveMask === full) {
                            return;
                        }
                        const nextMasks = [...liveCfg.filter_masks];
                        nextMasks[rIdx] = full;
                        saveParentConfig({ filter_masks: nextMasks });
                    });
                    optsEl.append(anyBtn);

                    for (const opt of opts) {
                        const bitNum = Number(opt.bit);
                        const bit = 1 << bitNum;
                        const rawLabel = sanitizeText(opt.label || "");
                        const optLabel = (rIdx === 0 || row.key === "track") ? normalizeTrackLabel(rawLabel) : rawLabel;
                        const isAnyOpt = opt.value === "" || optLabel === "Any";
                        const btn = make("button", `ink-opt${isAnyOpt ? " is-any" : ""}`, optLabel);
                        btn.type = "button";
                        btn.dataset.bit = String(bitNum);
                        btn.addEventListener("click", () => {
                            const liveRunning = Boolean(state.session && state.session.runner && state.session.runner.running === true);
                            if (liveRunning) {
                                return;
                            }
                            const liveCfg = getParentConfig(state.session);
                            const liveMask = Number(liveCfg.filter_masks[rIdx] || full);
                            const liveAll = liveMask === full;
                            const liveOn = !liveAll && (liveMask & bit) !== 0;
                            const nextMasks = [...liveCfg.filter_masks];
                            let nm;
                            if (liveAll) {
                                nm = bit;
                            } else if (liveOn) {
                                nm = liveMask & ~bit;
                                if (nm === 0) {
                                    nm = full;
                                }
                            } else {
                                nm = liveMask | bit;
                                if (nm === full) {
                                    nm = full;
                                }
                            }
                            nextMasks[rIdx] = nm;
                            saveParentConfig({ filter_masks: nextMasks });
                        });
                        optsEl.append(btn);
                    }

                    rowEl.append(optsEl);
                    rowsHost.append(rowEl);
                }
            }
            for (const rIdx of orderedIndices) {
                const row = rowByIdx.get(rIdx);
                const rowEl = rowsHost.querySelector(`[data-row="${rIdx}"]`);
                if (!row || !rowEl) continue;
                const width = Number(row.width || PARENT_ROW_WIDTHS[rIdx] || 1);
                const full = (1 << width) - 1;
                const curMask = Number(cfg.filter_masks[rIdx] || full);
                const isAll = curMask === full;
                rowEl.classList.toggle("is-narrowed", !isAll);
                for (const btn of rowEl.querySelectorAll(".ink-opt")) {
                    const bitAttr = btn.dataset.bit;
                    if (bitAttr === "any") {
                        btn.classList.toggle("is-selected", isAll);
                        btn.setAttribute("aria-pressed", String(isAll));
                        btn.disabled = running;
                    } else {
                        const bit = 1 << Number(bitAttr);
                        const on = !isAll && (curMask & bit) !== 0;
                        btn.classList.toggle("is-selected", on);
                        btn.setAttribute("aria-pressed", String(on));
                        btn.disabled = running;
                    }
                }
            }
        }
    }

    renderParentPreferences(session, cfg, running, narrowedRows);
    const folioTabsHost = $("parent-folio-tabs");
    const nEvActive = (cfg.target_skills || []).length + Object.keys(cfg.event_locks || {}).length;
    if (folioTabsHost) {
        const skillsMeta = cfg.purchase_mode === "auto"
            ? (narrowedRows ? String(narrowedRows) : "")
            : cfg.purchase_mode === "whitelist"
                ? (cfg.skill_whitelist.length ? String(cfg.skill_whitelist.length) : "")
                : (cfg.purchase_mode === "manual" ? "Manual" : "");
        const folios = [
            {
                id: "schedule",
                panelId: "parent-folio-schedule",
                label: "Race Schedule",
                meta: schedKeys.length > 0 ? String(schedKeys.length) : "",
            },
            {
                id: "filters",
                panelId: "parent-folio-filters",
                label: "Skills",
                meta: skillsMeta,
            },
            {
                id: "events",
                panelId: "parent-events-block",
                label: "Event Choices",
                meta: nEvActive > 0 ? String(nEvActive) : "",
            },
        ];
        if (!folioTabsHost.childElementCount) {
            for (const f of folios) {
                const tab = make("button", "parent-folio-tab");
                tab.type = "button";
                tab.id = `parent-tab-${f.id}`;
                tab.dataset.folio = f.id;
                tab.setAttribute("role", "tab");
                tab.setAttribute("aria-controls", f.panelId);
                tab.append(make("span", "parent-folio-label", f.label));
                const metaSpan = make("span", "parent-folio-meta", "");
                metaSpan.hidden = true;
                tab.append(metaSpan);
                tab.addEventListener("click", () => {
                    if (state.parentFolio === f.id) return;
                    closeParentSkillSuggest(false);
                    state.parentFolio = f.id;
                    state.parentEvRenderSig = "";
                    renderParentPanel(state.session);
                });
                folioTabsHost.append(tab);
            }
            bindTablistKeys(folioTabsHost);
        }
        Array.from(folioTabsHost.children).forEach((tab, idx) => {
            const f = folios[idx];
            if (!f) return;
            const isAct = state.parentFolio === f.id;
            tab.classList.toggle("is-active", isAct);
            tab.setAttribute("aria-selected", String(isAct));
            tab.tabIndex = isAct ? 0 : -1;
            const metaSpan = tab.querySelector(".parent-folio-meta");
            if (metaSpan) {
                metaSpan.hidden = !f.meta;
                metaSpan.textContent = f.meta;
            }
        });
    }

    const fSched = $("parent-folio-schedule");
    const fFilt = $("parent-folio-filters");
    const fEv = $("parent-events-block");
    if (fSched) fSched.hidden = state.parentFolio !== "schedule";
    if (fFilt) fFilt.hidden = state.parentFolio !== "filters";
    if (fEv) fEv.hidden = state.parentFolio !== "events";

    if (state.parentModalTurn) {
        renderParentTurnModal(session);
    }

    if (state.parentFolio === "events") {
        renderParentEventsBlock(session, cfg, running);
    } else if (nEvActive > 0 && !state.parentEventsCatalog) {
        ensureParentEventsCatalog();
    }
}

async function ensureParentEventsCatalog() {
    if (state.parentEventsCatalog || state.parentEventsLoading) {
        return;
    }
    state.parentEventsLoading = true;
    try {
        const res = await fetch("/data/parent_events.json", { cache: "no-store" });
        if (res.ok) {
            const data = await res.json();
            if (data && typeof data === "object" && data.events) {
                state.parentEventsCatalog = data;
                state.parentEvRenderSig = "";
                if (state.session) {
                    renderParentPanel(state.session);
                }
            }
        }
    } catch (_e) {
    } finally {
        state.parentEventsLoading = false;
    }
}

function parentEventSkillMatches(skillsMap, targetSid, grantedSid) {
    const ts = Number(targetSid || 0);
    const gs = Number(grantedSid || 0);
    if (ts <= 0 || gs <= 0) return false;
    if (ts === gs) return true;
    const tm = skillsMap[String(ts)];
    if (!tm || Number(tm.r || 1) !== 1 || Number(tm.g || 0) <= 0) return false;
    const gm = skillsMap[String(gs)];
    if (!gm) return false;
    return Number(gm.g || 0) === Number(tm.g || 0) && Number(gm.r || 1) === 2;
}

function cmpScoreTuple(a, b) {
    for (let i = 0; i < a.length; i += 1) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
}

function resolveParentEventLockClient(evCatalog, ev, evKey, targetSkills, eventLocks) {
    if (!ev || !Array.isArray(ev.ch) || ev.ch.length < 2) {
        return null;
    }
    const baseKey = String(ev.sid || evKey);
    if (eventLocks && typeof eventLocks === "object") {
        const pinned = Object.prototype.hasOwnProperty.call(eventLocks, evKey)
            ? Number(eventLocks[evKey])
            : (Object.prototype.hasOwnProperty.call(eventLocks, baseKey) ? Number(eventLocks[baseKey]) : -1);
        if (Number.isInteger(pinned) && pinned >= 0 && pinned < ev.ch.length) {
            return { idx: pinned, tier: "event", label: `Choice ${pinned + 1}` };
        }
    }
    const skillsMap = (evCatalog && evCatalog.skills) || {};
    if (!Array.isArray(targetSkills) || !targetSkills.length) {
        return null;
    }
    const choices = ev.ch;
    const downList = Array.isArray(ev.down) ? ev.down : [];
    const hasAnyCe = choices.some((c) => c && Number(c.ce || 0) > 0);
    const isPalUnlock = Boolean(ev.pal_unlock);
    let candidates = choices.map((_c, idx) => idx);
    let topLabel = "";

    for (const rawTs of targetSkills) {
        const tSid = Number(rawTs || 0);
        const tMeta = skillsMap[String(tSid)];
        if (!tMeta) continue;
        const tName = String(tMeta.n || `Skill ${tSid}`);
        const tGid = Number(tMeta.g || 0);
        const tRar = Number(tMeta.r || 1);

        const downMatches = hasAnyCe && downList.some((d) => Array.isArray(d) && d.length >= 1 && parentEventSkillMatches(skillsMap, tSid, d[0]));
        const scored = [];
        for (const ci of candidates) {
            const ch = choices[ci];
            if (!ch) continue;
            const ce = Number(ch.ce || 0);
            const negPen = Number(ch.neg || 0) > 0 ? -1 : 0;
            const skRows = Array.isArray(ch.sk) ? ch.sk : [];
            const fgRows = Array.isArray(ch.fg) ? ch.fg : [];
            const matchedRows = [];
            for (const row of skRows) {
                if (!Array.isArray(row) || row.length < 3) continue;
                const gsid = Number(row[0] || 0);
                if (!parentEventSkillMatches(skillsMap, tSid, gsid)) continue;
                const guar = Number(row[1] || 0) > 0 ? 1 : 0;
                const lv = Number(row[2] || 0);
                const gRar = Number((skillsMap[String(gsid)] || {}).r || 1);
                matchedRows.push([guar, gRar === 2 ? 1 : 0, lv]);
            }
            const fgHit = tRar === 1 && tGid > 0 && fgRows.some((g) => Number(g) === tGid);
            if (matchedRows.length || fgHit) {
                if (isPalUnlock && downMatches && ce === 2) continue;
                const bestGuar = (fgHit || matchedRows.some((r) => r[0] === 1)) ? 1 : 0;
                const tierRows = matchedRows.some((r) => r[0] === bestGuar)
                    ? matchedRows.filter((r) => r[0] === bestGuar)
                    : matchedRows;
                const bestGold = tierRows.reduce((m, r) => Math.max(m, r[1]), 0);
                const bestLv = tierRows.reduce((m, r) => Math.max(m, r[2]), 0);
                scored.push([ci, [2, bestGuar, bestGold, bestLv, negPen]]);
            } else if (downMatches) {
                const survTier = 2 - ce;
                if (survTier > 0) {
                    scored.push([ci, [1, survTier, 0, 0, negPen]]);
                }
            }
        }
        if (!scored.length) continue;
        let topRank = scored[0][1];
        for (const [, sc] of scored) {
            if (cmpScoreTuple(sc, topRank) > 0) topRank = sc;
        }
        const winners = scored.filter(([, sc]) => cmpScoreTuple(sc, topRank) === 0).map(([ci]) => ci);
        if (winners.length < candidates.length) {
            candidates = winners;
            if (!topLabel) {
                topLabel = `${tName}${topRank[0] === 1 ? " (chain)" : ""}`;
            }
            if (candidates.length === 1) break;
        }
    }
    if (!candidates.length || candidates.length >= choices.length) {
        return null;
    }
    if (candidates.length === 1) {
        return { idx: candidates[0], allowed: candidates, tier: "skill", label: topLabel || "Target skill" };
    }
    return { idx: -1, allowed: candidates, tier: "skill", label: `${topLabel || "Target"} · Safe` };
}

function getActiveDeckInfo(session) {
    const career = session && session.account && session.account.career;
    const runner = career?.active && session.runner;
    const cardId = String((career && career.card_id) || (runner && runner.card_id) || "");
    const rawSups = (career && Array.isArray(career.support_card_ids) && career.support_card_ids.length)
        ? career.support_card_ids
        : ((runner && Array.isArray(runner.support_card_ids)) ? runner.support_card_ids : []);
    const supportIds = rawSups.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0);
    return { cardId, supportIds };
}

function collectDeckEventRecords(evCatalog, deck) {
    const out = [];
    const seen = new Set();
    const lookupEv = (k) => (evCatalog.overrides && evCatalog.overrides[k]) || (evCatalog.events && evCatalog.events[k]) || null;

    for (const scid of deck.supportIds) {
        const sup = evCatalog.supports && evCatalog.supports[String(scid)];
        if (!sup || !Array.isArray(sup.ev)) continue;
        for (const evKey of sup.ev) {
            const ev = lookupEv(evKey);
            if (!ev || seen.has(evKey)) continue;
            seen.add(evKey);
            const stepTag = ev.sec === "chain" && ev.step > 0 ? ` · Chain ${ev.step}` : (ev.sec === "date" && ev.step > 0 ? ` · Date ${ev.step}` : "");
            out.push({ key: evKey, ev, ownerLabel: `${sanitizeText(sup.n)}${stepTag}`, group: "deck" });
        }
    }
    if (deck.cardId) {
        const tr = evCatalog.trainees && evCatalog.trainees[deck.cardId];
        if (tr && Array.isArray(tr.ev)) {
            for (const evKey of tr.ev) {
                const ev = lookupEv(evKey);
                if (!ev || seen.has(evKey)) continue;
                seen.add(evKey);
                out.push({ key: evKey, ev, ownerLabel: sanitizeText(tr.n), group: "deck" });
            }
        }
    }
    const leg = evCatalog.events && evCatalog.events["400005105"];
    if (leg && !seen.has("400005105")) {
        out.push({ key: "400005105", ev: leg, ownerLabel: "Grand Masters · T78", group: "scenario" });
    }
    return out;
}

function eventHasPositiveSkill(ev) {
    if (!ev || !Array.isArray(ev.ch)) return false;
    if (ev.ch.some((c) => c && Array.isArray(c.sk) && c.sk.length > 0)) return true;
    if (Array.isArray(ev.down) && ev.down.length > 0) return true;
    return false;
}

function ownerLabelForEvent(evCatalog, evKey, ev, deck) {
    if (!ev) return "";
    if (ev.kind === "scenario") return "Grand Masters · T78";
    const stepTag = ev.sec === "chain" && ev.step > 0 ? ` · Chain ${ev.step}` : (ev.sec === "date" && ev.step > 0 ? ` · Date ${ev.step}` : "");
    if (evKey.includes(":")) {
        const oid = evKey.split(":")[1];
        const o = (evCatalog.supports && evCatalog.supports[oid]) || (evCatalog.trainees && evCatalog.trainees[oid]);
        if (o && o.n) return `${sanitizeText(o.n)}${stepTag}`;
    }
    const owners = Array.isArray(ev.owners) ? ev.owners : [];
    if (owners.length) {
        const deckSet = new Set([
            ...((deck && Array.isArray(deck.supportIds)) ? deck.supportIds.map(String) : []),
            ...(deck && deck.cardId ? [String(deck.cardId)] : []),
        ]);
        const preferredId = owners.map(String).find((id) => deckSet.has(id)) || String(owners[0]);
        const o = ev.kind === "support"
            ? (evCatalog.supports && evCatalog.supports[preferredId])
            : (evCatalog.trainees && evCatalog.trainees[preferredId]);
        if (o && o.n) {
            const extra = owners.length > 1 && !deckSet.has(preferredId) ? ` (+${owners.length - 1})` : "";
            return `${sanitizeText(o.n)}${extra}${stepTag}`;
        }
    }
    return ev.kind === "support" ? "Support" : "Trainee";
}

function positionParentSkillSuggest() {
    const suggestHost = $("parent-skill-suggest");
    const input = $("parent-skill-search");
    if (!suggestHost || !input || suggestHost.hidden) return;
    const rect = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewTop = vv ? vv.offsetTop : 0;
    const viewLeft = vv ? vv.offsetLeft : 0;
    const viewW = vv ? vv.width : window.innerWidth;
    const viewH = vv ? vv.height : window.innerHeight;
    const topbar = document.querySelector(".topbar");
    const tbRect = topbar ? topbar.getBoundingClientRect() : null;
    const topbarBottom = tbRect && tbRect.height > 0 && tbRect.bottom > 0 ? tbRect.bottom : 0;
    const safeTop = Math.max(viewTop + 8, topbarBottom + 4);
    let safeBottom = viewTop + viewH - 8;
    const dock = document.querySelector("#dashboard-book .stage-cmd-row");
    if (dock) {
        const dockStyle = window.getComputedStyle(dock);
        if (dockStyle && dockStyle.position === "fixed") {
            const dRect = dock.getBoundingClientRect();
            if (dRect.height > 0 && dRect.top > safeTop && dRect.top < safeBottom) {
                safeBottom = dRect.top - 6;
            }
        }
    }
    if (rect.bottom <= topbarBottom || rect.top >= safeBottom || (rect.width === 0 && rect.height === 0)) {
        closeParentSkillSuggest(false);
        return;
    }
    const maxW = Math.max(180, viewW - 16);
    const width = Math.min(maxW, Math.max(Math.ceil(rect.width), Math.min(384, maxW)));
    const left = Math.max(viewLeft + 8, Math.min(rect.left, viewLeft + viewW - width - 8));
    const spaceBelow = Math.max(0, safeBottom - rect.bottom - 6);
    const spaceAbove = Math.max(0, rect.top - safeTop - 6);
    const flipUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxH = Math.max(96, Math.min(232, flipUp ? spaceAbove : spaceBelow));
    suggestHost.style.position = "fixed";
    suggestHost.style.zIndex = "35";
    suggestHost.style.left = Math.round(left) + "px";
    suggestHost.style.width = Math.round(width) + "px";
    suggestHost.style.maxHeight = Math.floor(maxH) + "px";
    if (flipUp) {
        const h = Math.min(suggestHost.scrollHeight || maxH, maxH);
        suggestHost.style.top = Math.max(safeTop, Math.round(rect.top - h - 4)) + "px";
        suggestHost.style.bottom = "auto";
    } else {
        suggestHost.style.top = Math.round(rect.bottom + 4) + "px";
        suggestHost.style.bottom = "auto";
    }
}

function syncParentSkillSuggestActive() {
    const suggestHost = $("parent-skill-suggest");
    const input = $("parent-skill-search");
    if (!suggestHost || !input) return;
    const opts = Array.from(suggestHost.querySelectorAll('[role="option"]'));
    if (!opts.length || suggestHost.hidden) {
        state.parentSkillActiveIdx = -1;
        input.removeAttribute("aria-activedescendant");
        return;
    }
    if (state.parentSkillActiveIdx >= opts.length) {
        state.parentSkillActiveIdx = opts.length - 1;
    }
    opts.forEach((btn, i) => {
        const active = i === state.parentSkillActiveIdx;
        btn.classList.toggle("is-kbd-active", active);
        btn.setAttribute("aria-selected", String(active));
    });
    if (state.parentSkillActiveIdx >= 0 && opts[state.parentSkillActiveIdx]) {
        const activeBtn = opts[state.parentSkillActiveIdx];
        input.setAttribute("aria-activedescendant", activeBtn.id);
        activeBtn.scrollIntoView({ block: "nearest" });
    } else {
        input.removeAttribute("aria-activedescendant");
    }
}

function closeParentSkillSuggest(keepFocus) {
    const suggestHost = $("parent-skill-suggest");
    const input = $("parent-skill-search");
    state.parentSkillFocused = false;
    state.parentSkillActiveIdx = -1;
    if (suggestHost) {
        suggestHost.hidden = true;
    }
    if (input) {
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
        if (keepFocus) {
            input.focus({ preventScroll: true });
        }
    }
}

function renderParentEventsBlock(session, cfg, running) {
    const block = $("parent-events-block");
    if (!block) return;
    if (!state.parentEventsCatalog) {
        ensureParentEventsCatalog();
        const list = $("parent-event-list");
        if (list && !list.childElementCount) {
            list.innerHTML = "";
            list.append(make("div", "parent-pick-empty", "Loading events…"));
        }
        return;
    }

    if (!state.parentShop) loadParentShop();
    const evCatalog = state.parentEventsCatalog;
    const skillsMap = evCatalog.skills || {};
    const targetSkills = cfg.target_skills || [];
    const eventLocks = cfg.event_locks || {};
    const deck = getActiveDeckInfo(session);
    const hasDeck = deck.supportIds.length > 0 || Boolean(deck.cardId);

    const sig = JSON.stringify({
        ts: targetSkills,
        el: eventLocks,
        deck,
        tab: state.parentEvTab,
        so: state.parentEvSkillOnly,
        sq: state.parentSkillSearch,
        sf: state.parentSkillFocused,
        eq: state.parentEvSearch,
        dkOpen: state.parentDeckSkillsOpen,
        lim: state.parentEvLimit,
        running,
    });
    if (sig === state.parentEvRenderSig) {
        return;
    }
    state.parentEvRenderSig = sig;

    let evFocusKey = "";
    const activeEv = document.activeElement;
    if (activeEv && block.contains(activeEv)) {
        if (activeEv.dataset.tsAct) evFocusKey = `ts:${activeEv.dataset.tsAct}`;
        else if (activeEv.dataset.deckSid) evFocusKey = `deck:${activeEv.dataset.deckSid}`;
        else if (activeEv.dataset.evAct) evFocusKey = `ev:${activeEv.dataset.evAct}`;
    }

    const nSkills = targetSkills.length;
    const nLocks = Object.keys(eventLocks).length;
    const statsEl = $("parent-ev-stats");
    if (statsEl) {
        const bits = [];
        if (nSkills > 0) bits.push(`${nSkills} skill${nSkills === 1 ? "" : "s"}`);
        if (nLocks > 0) bits.push(`${nLocks} pinned`);
        statsEl.textContent = bits.join(" · ");
    }
    const clearBtn = $("parent-ev-clear-btn");
    const hasAnyEvConfig = nSkills > 0 || nLocks > 0;
    const evHead = (clearBtn && clearBtn.closest(".parent-block-head")) || block.querySelector(":scope > .parent-block-head");
    if (clearBtn) {
        clearBtn.disabled = running || !hasAnyEvConfig;
        clearBtn.hidden = !hasAnyEvConfig;
        if (clearBtn.hidden || clearBtn.disabled) disarmInlineConfirm(clearBtn);
    }
    if (evHead) {
        evHead.hidden = !hasAnyEvConfig;
        evHead.classList.toggle("is-empty", !hasAnyEvConfig);
    }

    const deckRecords = collectDeckEventRecords(evCatalog, deck);
    const scopedKeys = new Map();
    for (const rec of deckRecords) {
        if (rec.ev.kind !== "support" || rec.key.includes(":")) continue;
        const owner = deck.supportIds.find(id => (rec.ev.owners || []).includes(Number(id)));
        const scoped = `${rec.key}:${owner}`;
        if (owner && Object.prototype.hasOwnProperty.call(eventLocks, scoped)) {
            scopedKeys.set(rec.key, scoped);
            rec.key = scoped;
        }
    }
    const deckSkillIds = new Set();
    for (const rec of deckRecords) {
        for (const ch of rec.ev.ch || []) {
            for (const row of ch.sk || []) {
                if (Array.isArray(row) && row[0]) deckSkillIds.add(Number(row[0]));
            }
        }
        for (const d of rec.ev.down || []) {
            if (Array.isArray(d) && d[0]) deckSkillIds.add(Number(d[0]));
        }
    }

    const suggestHost = $("parent-skill-suggest");
    const skillInput = $("parent-skill-search");
    const sq = String(state.parentSkillSearch || "").trim().toLowerCase();
    if (suggestHost) {
        suggestHost.innerHTML = "";
        if (state.parentSkillFocused) {
            const targetSet = new Set(targetSkills);
            const matches = [];
            for (const [sidStr, meta] of Object.entries(skillsMap)) {
                const sid = Number(sidStr);
                if (targetSet.has(sid)) continue;
                const nm = sanitizeText(meta.n || "");
                if (sq && !nm.toLowerCase().includes(sq)) continue;
                const inDeck = deckSkillIds.has(sid) ? 1 : 0;
                matches.push({ sid, nm, r: Number(meta.r || 1), inDeck });
            }
            matches.sort((a, b) => (b.inDeck - a.inDeck) || (b.r - a.r) || a.nm.localeCompare(b.nm));
            const top = matches.slice(0, sq ? 18 : 10);
            if (top.length) {
                suggestHost.hidden = false;
                top.forEach((m, optIdx) => {
                    const btn = make("button", `parent-ev-skill-btn${m.r === 2 ? " is-gold" : ""}`);
                    btn.type = "button";
                    btn.id = `parent-skill-opt-${optIdx}`;
                    btn.setAttribute("role", "option");
                    btn.setAttribute("aria-selected", "false");
                    btn.disabled = running;
                    const icon = state.parentShop?.get(m.sid)?.icon;
                    if (icon) btn.append(parentSkillIcon(icon));
                    btn.append(make("span", "", m.nm));
                    if (m.inDeck) {
                        btn.append(make("span", "parent-ev-tag", "Deck"));
                    }
                    btn.addEventListener("mousedown", (e) => e.preventDefault());
                    btn.addEventListener("click", () => {
                        if (running) return;
                        state.parentSkillSearch = "";
                        state.parentSkillFocused = false;
                        state.parentSkillActiveIdx = -1;
                        if (skillInput) {
                            skillInput.value = "";
                            skillInput.setAttribute("aria-expanded", "false");
                            skillInput.removeAttribute("aria-activedescendant");
                            skillInput.blur();
                        }
                        saveParentConfig({ target_skills: [...targetSkills, m.sid] });
                    });
                    suggestHost.append(btn);
                });
                state.parentSkillActiveIdx = -1;
                if (skillInput) skillInput.setAttribute("aria-expanded", "true");
                positionParentSkillSuggest();
                syncParentSkillSuggestActive();
            } else if (sq) {
                suggestHost.hidden = false;
                suggestHost.append(make("div", "parent-pick-empty", "No matching skills"));
                state.parentSkillActiveIdx = -1;
                if (skillInput) {
                    skillInput.setAttribute("aria-expanded", "true");
                    skillInput.removeAttribute("aria-activedescendant");
                }
                positionParentSkillSuggest();
            } else {
                suggestHost.hidden = true;
                state.parentSkillActiveIdx = -1;
                if (skillInput) {
                    skillInput.setAttribute("aria-expanded", "false");
                    skillInput.removeAttribute("aria-activedescendant");
                }
            }
        } else {
            suggestHost.hidden = true;
            state.parentSkillActiveIdx = -1;
            if (skillInput) {
                skillInput.setAttribute("aria-expanded", "false");
                skillInput.removeAttribute("aria-activedescendant");
            }
        }
    }

    const tsHost = $("parent-target-skills-list");
    if (tsHost) {
        const tsEmpty = targetSkills.length === 0;
        tsHost.innerHTML = "";
        tsHost.hidden = tsEmpty;
        tsHost.classList.toggle("is-empty", tsEmpty);
        if (tsHost.parentElement) {
            tsHost.parentElement.classList.toggle("is-empty", tsEmpty);
        }
        for (let idx = 0; idx < targetSkills.length; idx += 1) {
            const sid = targetSkills[idx];
            const meta = skillsMap[String(sid)] || { n: `Skill ${sid}`, r: 1 };
            const skillName = sanitizeText(meta.n || `Skill ${sid}`);
            const chip = make("div", `parent-skill-chip${Number(meta.r || 1) === 2 ? " is-gold" : ""}`);
            chip.append(make("span", "parent-skill-rank", String(idx + 1)));
            const icon = state.parentShop?.get(sid)?.icon;
            if (icon) chip.append(parentSkillIcon(icon));
            chip.append(make("span", "parent-skill-name", skillName));
            if (targetSkills.length > 1) {
                const upBtn = make("button", "parent-chip-act", "↑");
                upBtn.type = "button";
                upBtn.dataset.tsAct = `${sid}:up`;
                upBtn.disabled = running || idx === 0;
                upBtn.setAttribute("aria-label", `Move ${skillName} up`);
                upBtn.addEventListener("click", () => {
                    if (running || idx === 0) return;
                    const next = [...targetSkills];
                    [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                    saveParentConfig({ target_skills: next });
                });
                const dnBtn = make("button", "parent-chip-act", "↓");
                dnBtn.type = "button";
                dnBtn.dataset.tsAct = `${sid}:dn`;
                dnBtn.disabled = running || idx === targetSkills.length - 1;
                dnBtn.setAttribute("aria-label", `Move ${skillName} down`);
                dnBtn.addEventListener("click", () => {
                    if (running || idx === targetSkills.length - 1) return;
                    const next = [...targetSkills];
                    [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                    saveParentConfig({ target_skills: next });
                });
                chip.append(upBtn, dnBtn);
            }
            const rmBtn = make("button", "parent-chip-act is-rm", "×");
            rmBtn.type = "button";
            rmBtn.dataset.tsAct = `${sid}:rm`;
            rmBtn.disabled = running;
            rmBtn.setAttribute("aria-label", `Remove ${skillName}`);
            rmBtn.addEventListener("click", () => {
                if (running) return;
                saveParentConfig({ target_skills: targetSkills.filter((x) => x !== sid) });
            });
            chip.append(rmBtn);
            tsHost.append(chip);
        }
    }

    const deckToggleWrap = $("parent-deck-skills-toggle-wrap");
    const deckToggleBtn = $("parent-deck-skills-toggle");
    const deckSkillsWrap = $("parent-deck-skills-wrap");
    const deckSkillsList = $("parent-deck-skills-list");
    if (deckSkillsWrap && deckSkillsList) {
        deckSkillsList.innerHTML = "";
        const targetSet = new Set(targetSkills);
        const availDeckSkills = [...deckSkillIds]
            .filter((sid) => !targetSet.has(sid) && skillsMap[String(sid)])
            .map((sid) => ({ sid, n: sanitizeText(skillsMap[String(sid)].n || ""), r: Number(skillsMap[String(sid)].r || 1) }))
            .sort((a, b) => (b.r - a.r) || a.n.localeCompare(b.n));
        if (hasDeck && availDeckSkills.length) {
            if (deckToggleWrap) deckToggleWrap.hidden = false;
            if (deckToggleBtn) {
                deckToggleBtn.textContent = state.parentDeckSkillsOpen
                    ? `Hide deck (${availDeckSkills.length})`
                    : `From deck (${availDeckSkills.length})`;
                deckToggleBtn.setAttribute("aria-expanded", String(state.parentDeckSkillsOpen));
            }
            deckSkillsWrap.hidden = !state.parentDeckSkillsOpen;
            if (state.parentDeckSkillsOpen) {
                for (const item of availDeckSkills) {
                    const btn = make("button", `parent-ev-skill-btn${item.r === 2 ? " is-gold" : ""}`);
                    btn.dataset.deckSid = String(item.sid);
                    const icon = state.parentShop?.get(item.sid)?.icon;
                    if (icon) btn.append(parentSkillIcon(icon));
                    btn.append(make("span", "", item.n.replace(/ ([○◎])/g, "\u00a0$1")));
                    btn.type = "button";
                    btn.disabled = running;
                    btn.addEventListener("click", () => {
                        if (running) return;
                        saveParentConfig({ target_skills: [...targetSkills, item.sid] });
                    });
                    deckSkillsList.append(btn);
                }
            }
        } else {
            if (deckToggleWrap) deckToggleWrap.hidden = true;
            deckSkillsWrap.hidden = true;
        }
    }

    const activeTab = (!hasDeck && state.parentEvTab === "deck" && !state.parentEvSearch)
        ? (nLocks > 0 || nSkills > 0 ? "locked" : "all")
        : state.parentEvTab;

    const allEventsLookup = (k) => {
        if (evCatalog.overrides?.[k]) return evCatalog.overrides[k];
        const [sid, owner] = k.split(":");
        const ev = evCatalog.events?.[sid];
        if (owner && !ev?.owners?.includes(Number(owner))) return null;
        return ev;
    };
    const ovSids = new Set(Object.keys(evCatalog.overrides || {}).map((k) => k.split(":")[0]));

    const deckKeySet = new Set(deckRecords.map((r) => r.key));
    const lockedRecords = [];
    const seenLocked = new Set();
    for (const evKey of Object.keys(eventLocks)) {
        const ev = allEventsLookup(evKey);
        if (!ev || seenLocked.has(evKey)) continue;
        seenLocked.add(evKey);
        lockedRecords.push({
            key: evKey,
            ev,
            ownerLabel: ownerLabelForEvent(evCatalog, evKey, ev, deck),
            prio: deckKeySet.has(evKey) ? 0 : 1,
        });
    }
    if (targetSkills.length) {
        for (const rec of deckRecords) {
            if (seenLocked.has(rec.key)) continue;
            const res = resolveParentEventLockClient(evCatalog, rec.ev, rec.key, targetSkills, eventLocks);
            if (res && res.tier === "skill") {
                seenLocked.add(rec.key);
                lockedRecords.push({ key: rec.key, ev: rec.ev, ownerLabel: rec.ownerLabel, prio: 2 });
            }
        }
        const scanPool = [];
        for (const [k, ev] of Object.entries(evCatalog.overrides || {})) scanPool.push([k, ev]);
        for (const [k, ev] of Object.entries(evCatalog.events || {})) {
            if (ovSids.has(k)) continue;
            scanPool.push([scopedKeys.get(k) || k, ev]);
        }
        for (const [evKey, ev] of scanPool) {
            if (seenLocked.has(evKey)) continue;
            const res = resolveParentEventLockClient(evCatalog, ev, evKey, targetSkills, eventLocks);
            if (res && res.tier === "skill") {
                seenLocked.add(evKey);
                lockedRecords.push({
                    key: evKey,
                    ev,
                    ownerLabel: ownerLabelForEvent(evCatalog, evKey, ev, deck),
                    prio: 3,
                });
            }
        }
    }
    lockedRecords.sort((a, b) => a.prio - b.prio);

    const deckVisibleCount = deckRecords.filter((rec) => {
        const isPinned = Object.prototype.hasOwnProperty.call(eventLocks, rec.key) ||
            Object.prototype.hasOwnProperty.call(eventLocks, String(rec.ev.sid));
        return !state.parentEvSkillOnly || isPinned || eventHasPositiveSkill(rec.ev);
    }).length;

    const tabsHost = $("parent-ev-tabs");
    if (tabsHost) {
        const tabs = [
            { id: "deck", label: "Deck", count: hasDeck ? deckVisibleCount : 0 },
            { id: "locked", label: "Active", count: lockedRecords.length },
            { id: "all", label: "All", count: 0 },
        ];
        if (!tabsHost.childElementCount) {
            for (const t of tabs) {
                const btn = make("button", "folio-tab");
                btn.type = "button";
                btn.dataset.evTab = t.id;
                btn.setAttribute("role", "tab");
                btn.append(make("span", "folio-name", t.label));
                const numSpan = make("span", "parent-tab-num", "");
                numSpan.hidden = true;
                btn.append(numSpan);
                btn.addEventListener("click", () => {
                    state.parentEvTab = t.id;
                    state.parentEvLimit = 24;
                    renderParentPanel(state.session);
                });
                tabsHost.append(btn);
            }
            bindTablistKeys(tabsHost);
        }
        Array.from(tabsHost.children).forEach((btn, idx) => {
            const t = tabs[idx];
            if (!t) return;
            const isAct = activeTab === t.id;
            btn.classList.toggle("is-active", isAct);
            btn.setAttribute("aria-selected", String(isAct));
            btn.tabIndex = isAct ? 0 : -1;
            const numSpan = btn.querySelector(".parent-tab-num");
            if (numSpan) {
                numSpan.hidden = t.count <= 0;
                numSpan.textContent = t.count > 0 ? String(t.count) : "";
            }
        });
    }

    if ($("parent-ev-skill-only-btn")) {
        setToggle("parent-ev-skill-only-btn", Boolean(state.parentEvSkillOnly));
    }

    const eq = String(state.parentEvSearch || "").trim().toLowerCase();
    let rows = [];
    if (activeTab === "deck") {
        rows = deckRecords;
    } else if (activeTab === "locked") {
        rows = lockedRecords;
    } else {
        const pool = [];
        for (const [k, ev] of Object.entries(evCatalog.overrides || {})) {
            pool.push({ key: k, ev, ownerLabel: ownerLabelForEvent(evCatalog, k, ev, deck) });
        }
        for (const [k, ev] of Object.entries(evCatalog.events || {})) {
            if (ovSids.has(k)) continue;
            const key = scopedKeys.get(k) || k;
            pool.push({ key, ev, ownerLabel: ownerLabelForEvent(evCatalog, key, ev, deck) });
        }
        rows = pool;
    }

    const filtered = rows.filter((rec) => {
        const ev = rec.ev;
        const isPinned = Object.prototype.hasOwnProperty.call(eventLocks, rec.key) ||
            Object.prototype.hasOwnProperty.call(eventLocks, String(ev.sid));
        if (state.parentEvSkillOnly && activeTab !== "locked" && !isPinned && !eventHasPositiveSkill(ev)) {
            return false;
        }
        if (eq) {
            const hay = `${sanitizeText(ev.title || "")} ${rec.ownerLabel || ""} ${(ev.ch || []).map((c) => sanitizeText(c.s || "")).join(" ")}`.toLowerCase();
            if (!hay.includes(eq)) return false;
        }
        return true;
    });

    const limit = eq ? Math.max(40, state.parentEvLimit) : state.parentEvLimit;
    const listHost = $("parent-event-list");
    if (listHost) {
        const prevEvScroll = listHost.scrollTop;
        listHost.innerHTML = "";
        if (!filtered.length) {
            const emptyMsg = activeTab === "deck" && !hasDeck
                ? "No active career deck."
                : (activeTab === "locked" ? "No active locks." : "No matching events.");
            listHost.append(make("div", "parent-pick-empty", emptyMsg));
        } else {
            const visible = filtered.slice(0, limit);
            for (const rec of visible) {
                const ev = rec.ev;
                const resolved = resolveParentEventLockClient(evCatalog, ev, rec.key, targetSkills, eventLocks);
                const hasExactPin = Object.prototype.hasOwnProperty.call(eventLocks, rec.key);
                const hasBasePin = !hasExactPin && Object.prototype.hasOwnProperty.call(eventLocks, String(ev.sid));
                const hasManual = hasExactPin || hasBasePin;
                const manualIdx = hasExactPin
                    ? Number(eventLocks[rec.key])
                    : (hasBasePin ? Number(eventLocks[String(ev.sid)]) : -1);

                const rowEl = make("div", `parent-ev-row${hasManual ? " is-pinned is-override" : (resolved ? " is-auto" : "")}`);
                const headEl = make("div", "parent-ev-row-head");
                const titlesEl = make("div", "parent-ev-titles");
                titlesEl.append(make("span", "parent-ev-owner", sanitizeText(rec.ownerLabel)));
                titlesEl.append(make("span", "parent-ev-title", sanitizeText(ev.title || `Event ${ev.sid}`)));
                headEl.append(titlesEl);
                if (!hasManual && resolved && resolved.tier === "skill") {
                    headEl.append(make("span", "parent-ev-badge is-auto", sanitizeText(resolved.label)));
                }
                rowEl.append(headEl);

                const choicesEl = make("div", "parent-ev-choices");
                const botBtn = make("button", `parent-ev-ch-btn parent-ev-bot-btn${!hasManual && !resolved ? " is-active" : ""}`, "Bot");
                botBtn.type = "button";
                botBtn.dataset.evAct = `${rec.key}:bot`;
                botBtn.disabled = running || !hasManual;
                botBtn.title = hasManual
                    ? "Use bot"
                    : (resolved ? "Set by target skill" : "Auto");
                botBtn.addEventListener("click", () => {
                    if (running || !hasManual) return;
                    const nextLocks = { ...eventLocks };
                    if (hasExactPin) delete nextLocks[rec.key];
                    else if (hasBasePin) delete nextLocks[String(ev.sid)];
                    saveParentConfig({ event_locks: nextLocks });
                });
                choicesEl.append(botBtn);

                for (let ci = 0; ci < (ev.ch || []).length; ci += 1) {
                    const ch = ev.ch[ci];
                    const isPinCh = hasManual && manualIdx === ci;
                    const isAutoCh = !hasManual && resolved && (
                        resolved.idx === ci || (Array.isArray(resolved.allowed) && resolved.allowed.includes(ci))
                    );
                    const cls = `parent-ev-ch-btn${isPinCh ? " is-pinned is-override" : (isAutoCh ? " is-auto-pick" : "")}`;
                    const chBtn = make("button", cls);
                    chBtn.type = "button";
                    chBtn.dataset.evAct = `${rec.key}:${ci}`;
                    chBtn.disabled = running;
                    chBtn.title = isPinCh ? "Unpin" : `Pin choice ${ci + 1}`;
                    chBtn.setAttribute("aria-pressed", String(isPinCh));
                    chBtn.append(make("span", "parent-ev-ch-num", String(ci + 1)));
                    chBtn.append(make("span", "parent-ev-ch-text", sanitizeText(ch.s || `Choice ${ci + 1}`)));
                    chBtn.addEventListener("click", () => {
                        if (running) return;
                        const nextLocks = { ...eventLocks };
                        if (isPinCh) {
                            if (hasExactPin) delete nextLocks[rec.key];
                            else if (hasBasePin) delete nextLocks[String(ev.sid)];
                        } else {
                            nextLocks[rec.key] = ci;
                        }
                        saveParentConfig({ event_locks: nextLocks });
                    });
                    choicesEl.append(chBtn);
                }
                rowEl.append(choicesEl);
                listHost.append(rowEl);
            }
            if (filtered.length > visible.length) {
                const foot = make("div", "parent-ev-more-row");
                foot.append(make("span", "parent-ev-count-note", `Showing ${visible.length} of ${filtered.length}`));
                const moreBtn = make("button", "ink-action-btn", "Show more");
                moreBtn.type = "button";
                moreBtn.addEventListener("click", () => {
                    state.parentEvLimit += 36;
                    renderParentPanel(state.session);
                });
                foot.append(moreBtn);
                listHost.append(foot);
            }
        }
        listHost.scrollTop = prevEvScroll;
    }

    if (evFocusKey) {
        let targetEl = null;
        if (evFocusKey.startsWith("ts:")) {
            const actVal = evFocusKey.slice(3);
            targetEl = block.querySelector(`[data-ts-act="${actVal}"]`);
            if (!targetEl || targetEl.disabled) {
                const [sidPart] = actVal.split(":");
                targetEl = block.querySelector(`[data-ts-act="${sidPart}:dn"]:not(:disabled)`)
                    || block.querySelector(`[data-ts-act="${sidPart}:up"]:not(:disabled)`)
                    || block.querySelector(`[data-ts-act="${sidPart}:rm"]:not(:disabled)`)
                    || block.querySelector('[data-ts-act$=":rm"]:not(:disabled)')
                    || (!window.matchMedia || !window.matchMedia("(pointer: coarse)").matches ? $("parent-skill-search") : null);
            }
        } else if (evFocusKey.startsWith("deck:")) {
            const dVal = evFocusKey.slice(5);
            targetEl = block.querySelector(`[data-deck-sid="${dVal}"]`) || block.querySelector("[data-deck-sid]") || $("parent-deck-skills-toggle");
        } else if (evFocusKey.startsWith("ev:")) {
            const eVal = evFocusKey.slice(3);
            const escaped = eVal.replace(/"/g, '\\"');
            targetEl = block.querySelector(`[data-ev-act="${escaped}"]`);
            if (!targetEl || targetEl.disabled) {
                const prefix = eVal.slice(0, eVal.lastIndexOf(":"));
                const escPrefix = prefix.replace(/"/g, '\\"');
                targetEl = block.querySelector(`[data-ev-act="${escPrefix}:0"]:not(:disabled)`);
            }
        }
        if (targetEl && !targetEl.disabled) {
            targetEl.focus({ preventScroll: true });
        }
    }
}

function renderCmPanel(session) {
    const panel = $("cm-panel");
    const aceActive = Boolean(
        state.selectedTab !== "utilities" &&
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
        summaryPill.textContent = `${normalizeTrackLabel(cfg.track)} ${cfg.distance}m ${surfTxt} · ${gcTxt} · ${wTxt} · ${sTxt} · ${mTxt}`;
    }

    const brain = (session && session.brain) || {};
    const brainWarn = $("cm-brain-warning");
    const hCm = brain.health && typeof brain.health.cm_mode === "boolean" ? brain.health.cm_mode : null;
    const hHasCm = brain.health && typeof brain.health.has_cm_model === "boolean" ? brain.health.has_cm_model : hCm;
    if (brainWarn) {
        if (brain.online && hCm === false && hHasCm !== true) {
            brainWarn.style.display = "block";
            brainWarn.textContent = "Champions Meeting is unavailable on this server.";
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
        customOpt.textContent = "Custom";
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
            opt.textContent = normalizeTrackLabel(tr);
            trackSel.append(opt);
        }
        trackSel.value = tracks.includes(cfg.track) ? cfg.track : tracks[0] || cfg.track;
    }

    const turfCourses = coursesForTrackAndGround(courses, cfg.track, 1);
    const dirtCourses = coursesForTrackAndGround(courses, cfg.track, 2);
    const trackDisp = normalizeTrackLabel(cfg.track);
    renderPillGroup(
        "cm-surface-group",
        [
            { id: 1, label: "Turf", disabled: turfCourses.length === 0, title: turfCourses.length === 0 ? `No Turf courses at ${trackDisp}` : "" },
            { id: 2, label: "Dirt", disabled: dirtCourses.length === 0, title: dirtCourses.length === 0 ? `No Dirt courses at ${trackDisp}` : "" },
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
    if (hint) {
        hint.textContent = roleNum === 1 && !needTwoMates ? "Teammates optional" : "";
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
        countNode.textContent = q ? `${filtered.length} of ${vets.length}` : `${vets.length} veteran${vets.length === 1 ? "" : "s"}`;
    }

    const mateIds = Array.isArray(cfg.mate_ids) ? cfg.mate_ids : [null, null];
    const mateRoles = Array.isArray(cfg.mate_roles) ? cfg.mate_roles : ["auto", "auto"];

    for (const slot of [0, 1]) {
        const sel = $(`cm-mate-${slot}`);
        const roleSel = $(`cm-mate-role-${slot}`);
        const clearSlotBtn = $(`cm-mate-clear-${slot}`);
        const info = $(`cm-mate-info-${slot}`);
        const curTid = mateIds[slot] != null ? Number(mateIds[slot]) : null;
        const otherTid = mateIds[1 - slot] != null ? Number(mateIds[1 - slot]) : null;
        if (sel) {
            sel.innerHTML = "";
            const blank = document.createElement("option");
            blank.value = "";
            blank.textContent = needTwoMates ? "Select veteran" : "Auto";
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
            syncCustomSelect(sel);
        }
        if (roleSel) {
            roleSel.value = mateRoles[slot] || "auto";
            roleSel.disabled = !curTid;
            syncCustomSelect(roleSel);
        }
        if (clearSlotBtn) {
            clearSlotBtn.disabled = !curTid;
        }
        if (info) {
            if (curTid && byTid.has(curTid)) {
                renderTeammate(info, byTid.get(curTid), cfg);
            } else if (curTid) {
                info.textContent = `Saved veteran #${curTid}`;
            } else {
                info.textContent = "";
            }
        }
    }
    syncCustomSelect(presetSel);
    syncCustomSelect(trackSel);
    syncCustomSelect(courseSel);

    const warn = $("cm-warning");
    if (warn) {
        if (isCmSupportBlocked(session)) {
            warn.style.display = "block";
            warn.textContent = isAceDebuffer
                ? "Choose two different aces for this debuffer."
                : "Choose two different teammates for this support.";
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

function activeScenarioId(session) {
    const runner = session?.runner;
    if (runner?.running && isSupportedScenario(runner.scenario_id, session)) {
        return Number(runner.scenario_id);
    }
    const id = Number(activeCareerInfo(session)?.scenario_id);
    return isSupportedScenario(id, session) ? id : null;
}

function activeCareerMatchesSelection(session) {
    const career = activeCareerInfo(session);
    if (!career) {
        return false;
    }
    return Number(career.scenario_id) === Number(state.selectedScenario) && isSelectionUnlocked(session) &&
        !isRunnerFinishedInView(session, state.selectedScenario);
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

function computePortraitMetrics(img) {
    const natW = Math.max(1, img.naturalWidth || 317);
    const natH = Math.max(1, img.naturalHeight || 600);
    const rawKey = img.currentSrc || img.src || "";
    const key = rawKey ? `${rawKey}|${natW}x${natH}` : "";
    if (key && state.portraitMetrics.has(key)) {
        return state.portraitMetrics.get(key);
    }
    const fallback = {
        x0: 0,
        y0: 0,
        x1: 1,
        y1: 1,
        xCore: 0.5,
        yHeadTop: 0.04,
        yFace: 0.17,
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
        const faceBandHalf = Math.max(2, Math.round(bw * 0.22));
        const fx0 = Math.max(bx0, Math.round(xCorePx - faceBandHalf));
        const fx1 = Math.min(bx1, Math.round(xCorePx + faceBandHalf));
        const headScanEnd = Math.min(by1, Math.ceil(by0 + bh * 0.42));
        const rowOcc = [];
        let maxRowOcc = 0;
        for (let y = by0; y <= headScanEnd; y += 1) {
            const rowBase = y * sw * 4;
            let cnt = 0;
            for (let x = fx0; x <= fx1; x += 1) {
                if (data[rowBase + x * 4 + 3] > 28) cnt += 1;
            }
            rowOcc.push({ y, cnt });
            if (cnt > maxRowOcc) maxRowOcc = cnt;
        }
        const denseThresh = Math.max(2, Math.round(maxRowOcc * 0.52));
        let yHeadTopPx = by0;
        for (let i = 0; i < rowOcc.length; i += 1) {
            if (rowOcc[i].cnt >= denseThresh) {
                yHeadTopPx = rowOcc[i].y;
                break;
            }
        }
        const faceEndPx = Math.min(headScanEnd, Math.round(yHeadTopPx + bh * 0.22));
        let fyWeight = 0;
        let fyMoment = 0;
        for (let i = 0; i < rowOcc.length; i += 1) {
            const r = rowOcc[i];
            if (r.y >= yHeadTopPx && r.y <= faceEndPx && r.cnt > 0) {
                fyWeight += r.cnt;
                fyMoment += r.y * r.cnt;
            }
        }
        const yFacePx = fyWeight > 0 ? fyMoment / fyWeight : (yHeadTopPx + bh * 0.11);
        const out = {
            x0: bx0 / sw,
            y0: by0 / sh,
            x1: (bx1 + 1) / sw,
            y1: (by1 + 1) / sh,
            xCore: xCorePx / sw,
            yHeadTop: yHeadTopPx / sh,
            yFace: yFacePx / sh,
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

function fitPortraitBox(frame, img) {
    if (!frame || !img || img.hidden || !img.complete || !img.naturalWidth || !frame.clientWidth || !frame.clientHeight) return;
    const m = computePortraitMetrics(img);
    const width = frame.clientWidth;
    const height = frame.clientHeight;
    const yTopRef = m.yHeadTop !== undefined ? m.yHeadTop : m.y0;
    const yFaceRef = m.yFace !== undefined ? m.yFace : (yTopRef + (m.y1 - yTopRef) * 0.15);
    const headSpan = Math.max(0.24, (m.y1 - yTopRef) * 0.30);
    const scale = Math.min(width / (m.natW * Math.max(0.42, m.coreW * 0.92)), height / (m.natH * headSpan));
    const w = m.natW * scale;
    const h = m.natH * scale;
    const x = width / 2 - m.xCore * w;
    const padTop = Math.max(3, Math.round(height * 0.05));
    const maxTop = padTop - m.y0 * h;
    const faceCenteredTop = height * 0.45 - yFaceRef * h;
    const minTop = padTop - yTopRef * h - Math.round(height * 0.04);
    const top = Math.min(maxTop, Math.max(minTop, faceCenteredTop));
    img.style.width = w + "px";
    img.style.height = h + "px";
    img.style.left = x + "px";
    img.style.top = top + "px";
}

function fitPortraitToStage() {
    fitPortraitBox($("folio-showcase"), $("career-art-img"));
    document.querySelectorAll(".mate-portrait").forEach((frame) => {
        fitPortraitBox(frame, frame.querySelector("img"));
    });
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
    setFolioText("folio-elapsed-val", activeOrRan ? formatElapsedSec(secs) : "-");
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

function isRunnerFinishedInView(session, viewScen) {
    const runner = (session && session.runner) || {};
    if (runner.finished !== true || runner.running === true) {
        return false;
    }
    const scen = Number(pick(viewScen, state.selectedScenario)) || 5;
    const runnerScen = Number(runner.scenario_id || 0);
    if (runnerScen !== 0 && runnerScen !== scen) {
        return false;
    }
    const career = activeCareerInfo(session);
    if (career && Number(career.scenario_id || 0) === scen) {
        if (career.single_mode_chara_id && runner.single_mode_chara_id &&
            String(career.single_mode_chara_id) !== String(runner.single_mode_chara_id)) return false;
        const cCid = String(career.card_id || "");
        const rCid = String(runner.card_id || "");
        if (cCid && rCid && cCid !== rCid) {
            return false;
        }
    }
    return true;
}

function syncScenarioArt(scenarioId) {
    const viewScen = Number(pick(scenarioId, state.selectedScenario)) || 5;
    const session = state.session || {};
    const runner = session.runner || {};
    const account = session.account || {};
    const career = activeCareerInfo(session);
    const scenMeta = getScenarioMeta(viewScen, session);
    const scenLabel = scenMeta ? scenMeta.label : "Grand Masters";

    const careerInView = Boolean(
        career &&
        (Number(career.scenario_id) === viewScen ||
            (runner.running === true && Number(runner.scenario_id) === viewScen))
    );

    const finishedInView = isRunnerFinishedInView(session, viewScen);
    const unsupported = Boolean(career && !isSupportedScenario(Number(career.scenario_id || 0), session));
    const summary = $("race-summary");
    const races = careerInView || finishedInView ? [...getParentRaceHistoryByProgram(session).values()] : [];
    const wins = races.filter((race) => Number(race.result_rank) === 1).length;
    const scheduled = careerInView && runner.parent_active ? Number(runner.parent_scheduled_count || 0) : 0;
    if (summary) {
        summary.hidden = !careerInView && !races.length;
        summary.replaceChildren();
        if (!summary.hidden) {
            summary.append(make("em", "meta-k", "Races"));
            const valParts = [`${wins}W/${races.length}`];
            if (scheduled) valParts.push(`${scheduled} scheduled`);
            summary.append(make("strong", "", valParts.join(" · ")));
        }
    }

    const completedCard = finishedInView ? Number(runner.card_id) : 0;
    if (completedCard && !careerInView && !state.cardNames) {
        state.cardNames = {};
        state.cardBaseNames = {};
        api("/data/lineage.json").then((data) => {
            state.cardNames = data.names || {};
            state.cardBaseNames = data.base || {};
            if (state.session?.logged_in) syncScenarioArt(state.selectedScenario);
        }).catch(() => {});
    }
    const subject = careerInView
        ? career.name
        : completedCard
        ? state.cardNames?.[completedCard] || state.cardBaseNames?.[Math.floor(completedCard / 100)]
        : "";
    const slug = slugifyPortraitName(subject);
    const entry = state.portraitManifest?.[slug];
    const displayName = sanitizeText(String(subject || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\([^)]+\)\s*$/, ""));
    const rawVariant = extractPortraitVariant(subject) || String(subject || "").match(/^\[([^\]]+)\]/)?.[1];
    const variant = rawVariant ? sanitizeText(rawVariant) : "";
    const blockLabel = unsupported ? resolveScenarioLabel(career.scenario_id, career, session) : "";
    const name = $("career-name");
    name.textContent = displayName || (finishedInView ? "Career complete" : (unsupported ? blockLabel : (career ? scenLabel : "No active career")));
    name.classList.toggle("is-placeholder", !careerInView && !finishedInView && !unsupported);
    name.classList.toggle("long-name", /\S{13}/.test(name.textContent));
    const planner = $("open-planner");
    const planning = state.selectedMode === "parent_farmer" && session.parent_enabled;
    const cm = state.selectedMode === "ace_factory" && session.cm_enabled;
    planner.hidden = !(planning || cm) || !isSelectionUnlocked();
    updatePlannerShortcut();
    const runnerTurn = Number(pick(runner.turn, 0));
    const turn = careerInView ? Math.max(runnerTurn, Number(career.turn || 0)) : 0;

    if (finishedInView) {
        setFolioText("folio-kicker", displayName ? "Career complete" : "");
        const sub = $("folio-chara-sub");
        if (sub) {
            sub.replaceChildren();
            const result = runner.result || {};
            let added = false;
            if (result.rank_score != null) {
                const scoreItem = make("span", "fin-metric");
                scoreItem.append(make("span", "meta-k", "SCORE"), " ", make("strong", "fin-score", fmtNum(result.rank_score)));
                sub.append(scoreItem);
                added = true;
            }
            if (result.rank != null) {
                if (added) sub.append(make("span", "fin-sep", " · "));
                const rankItem = make("span", "fin-metric");
                rankItem.append(make("span", "meta-k", "RANK"), " ", make("strong", "fin-rank", String(result.rank)));
                sub.append(rankItem);
                added = true;
            }
            if (!added && variant) {
                sub.textContent = variant;
            }
        }
    } else if (careerInView) {
        const dateTag = turn > 72 ? "Finals" : (turn > 0 ? parentFullTurnLabel(turn) : "");
        setFolioText("folio-kicker", dateTag);
        const apt = career.aptitudes || runner.aptitudes;
        const grades = apt ? [...(apt.ground || [0, 0]), ...(apt.distance || [0, 0, 0, 0]), ...(apt.style || [])]
            .map((grade, i) => grade >= 7 ? `${["Turf", "Dirt", "Sprint", "Mile", "Med", "Long", "Front", "Pace", "Late", "End"][i]} ${APT_GRADES[grade]}` : "")
            .filter(Boolean) : [];
        const sub = $("folio-chara-sub");
        sub.replaceChildren();
        if (variant) sub.append(make("span", "career-variant", variant));
        for (const grade of grades) {
            const [label, rank] = grade.split(" ");
            const item = make("span", "career-grade", label + " ");
            item.append(make("b", rank === "S" ? "is-s" : "", rank));
            sub.append(item);
        }
        if (!sub.childNodes.length) sub.textContent = "";
    } else if (unsupported) {
        const uTurn = Number(career.turn || 0);
        setFolioText("folio-kicker", uTurn > 0 ? `Unsupported · Turn ${uTurn}` : "Unsupported scenario");
        setFolioText("folio-chara-sub", "");
    } else {
        setFolioText("folio-kicker", "");
        setFolioText("folio-chara-sub", "");
    }

    setFolioText("folio-trainer-val", (account && account.trainer_name) || "-");
    syncElapsedClock(runner);
    syncStandbySwitchButton(session);

    const img = $("career-art-img");
    const book = $("dashboard-book");
    const showResult = finishedInView && (runner.turn > 0 || completedCard > 0);
    const src = entry?.file;
    book.dataset.standby = careerInView || showResult ? "0" : "1";
    book.dataset.finished = finishedInView ? "1" : "0";
    if (unsupported) {
        book.dataset.unsupported = "1";
    } else {
        delete book.dataset.unsupported;
    }
    book.dataset.hasTrainee = src && (careerInView || showResult) ? "1" : "0";
    if (!src) {
        img.hidden = true;
        img.removeAttribute("src");
    } else if (img.getAttribute("src") !== src) {
        img.hidden = false;
        img.src = src;
    } else if (img.hidden) {
        book.dataset.hasTrainee = "0";
    }
    if (finishedInView && book.dataset.pane === "controls") selectCareerPage("overview");
    fitPortraitToStage();
}

function renderGrimoireNav(session) {
    const scenarios = getScenarios(session);
    state.scenarios = scenarios;
    const running = Boolean(session && session.runner && session.runner.running === true);

    const activeScenario = activeScenarioId(session);
    const chapHost = $("scenario-tabs");
    if (chapHost) {
        const ordered = [...scenarios].sort((a, b) => Number(pick(b.scenario_id, b.id)) - Number(pick(a.scenario_id, a.id)));
        const tabSpecs = ordered.map((scen) => {
            const sid = Number(pick(scen.scenario_id, scen.id));
            return {
                key: `scen:${sid}`,
                kind: "scenario",
                sid,
                label: scen.label || `Scenario ${sid}`,
                active: state.selectedTab !== "utilities" && sid === Number(state.selectedScenario),
                disabled: activeScenario !== null && sid !== activeScenario,
            };
        });
        tabSpecs.push({
            key: "utilities",
            kind: "utilities",
            sid: 0,
            label: "Utilities",
            active: state.selectedTab === "utilities",
            disabled: false,
        });
        const existingTabs = Array.from(chapHost.children);
        const sameTabs = existingTabs.length === tabSpecs.length && existingTabs.every((el, idx) => el.dataset.tabKey === tabSpecs[idx].key);
        if (!sameTabs) {
            chapHost.innerHTML = "";
            for (const spec of tabSpecs) {
                const btn = make("button", "chapter-tab");
                btn.type = "button";
                btn.setAttribute("role", "tab");
                btn.dataset.tabKey = spec.key;
                if (spec.kind === "utilities") {
                    btn.id = "utilities-tab-btn";
                    btn.dataset.view = "utilities";
                    btn.addEventListener("click", () => selectUtilitiesTab());
                } else {
                    btn.dataset.scenarioId = String(spec.sid);
                    btn.addEventListener("click", () => {
                        if (!btn.disabled) selectScenario(spec.sid);
                    });
                }
                btn.append(make("span", "chapter-title", spec.label));
                chapHost.append(btn);
            }
            bindTablistKeys(chapHost);
        }
        Array.from(chapHost.children).forEach((btn, idx) => {
            const spec = tabSpecs[idx];
            if (!spec) return;
            btn.classList.toggle("is-active", spec.active);
            btn.setAttribute("aria-selected", String(spec.active));
            btn.tabIndex = spec.active ? 0 : -1;
            btn.disabled = spec.disabled;
            btn.title = spec.disabled ? "Locked to active career" : "";
            const titleEl = btn.querySelector(".chapter-title");
            if (titleEl && titleEl.textContent !== spec.label) {
                titleEl.textContent = spec.label;
            }
        });
    }

    const currentScen = getScenarioMeta(state.selectedScenario, session);
    const models = (currentScen && currentScen.models) || [];
    const folioHost = $("model-tabs");
    if (folioHost) {
        const existingModels = Array.from(folioHost.children);
        const sameModels = existingModels.length === models.length && existingModels.every((el, idx) => el.dataset.modeId === String(models[idx].id));
        if (!sameModels) {
            folioHost.innerHTML = "";
            for (const model of models) {
                const btn = make("button", "folio-tab");
                btn.type = "button";
                btn.setAttribute("role", "tab");
                btn.dataset.modeId = model.id;
                btn.append(make("span", "folio-name", model.label || model.id));
                const tag = make("span", "sealed-tag", "Soon");
                tag.hidden = model.unlocked === true;
                btn.append(tag);
                btn.addEventListener("click", () => {
                    if (!btn.disabled) selectModel(model.id);
                });
                folioHost.append(btn);
            }
            bindTablistKeys(folioHost);
        }
        Array.from(folioHost.children).forEach((btn, idx) => {
            const model = models[idx];
            if (!model) return;
            const unlocked = model.unlocked === true;
            const active = unlocked && model.id === state.selectedMode;
            btn.classList.toggle("is-active", active);
            btn.classList.toggle("is-sealed", !unlocked);
            btn.setAttribute("aria-selected", String(active));
            const nameEl = btn.querySelector(".folio-name");
            const lbl = model.label || model.id;
            if (nameEl && nameEl.textContent !== lbl) nameEl.textContent = lbl;
            const tag = btn.querySelector(".sealed-tag");
            if (tag) tag.hidden = unlocked;
            if (!unlocked) {
                btn.disabled = true;
                btn.setAttribute("aria-disabled", "true");
                btn.tabIndex = -1;
                btn.title = "Coming soon";
            } else {
                btn.removeAttribute("aria-disabled");
                btn.disabled = running && !active;
                btn.tabIndex = active ? 0 : -1;
                btn.title = running && !active ? "Locked while running" : "";
            }
        });
    }
    syncScenarioArt(state.selectedScenario);
}

async function persistModeSelection(scenarioId, modeId) {
    const seq = ++state.modeSeq;
    try {
        const res = await saveSetting("/api/settings/mode", {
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

function selectUtilitiesTab() {
    if (state.keyEditorOpen) closeKeyPopover(false);
    closeParentSkillSuggest(false);
    state.selectedTab = "utilities";
    renderGrimoireNav(state.session);
    applyTopViewVisibility(state.session);
    renderUtilitiesPanel(state.session);
    if (!state.session?.runner?.running) fetchUtilitiesDailiesStatus();
    if (window.SweepyArt && typeof window.SweepyArt.triggerFlare === "function") {
        window.SweepyArt.triggerFlare(0.5, 0.14);
    }
}

function applyTopViewVisibility(session) {
    const isUtil = state.selectedTab === "utilities";
    if (document.body) {
        const logged = Boolean(session && session.logged_in);
        if (!logged) {
            document.body.dataset.view = "login";
        } else if (isUtil) {
            document.body.dataset.view = "utilities";
        } else {
            document.body.dataset.view = "gm";
        }
        document.body.dataset.mode = String(state.selectedMode || "scoremaxxer");
    }
    const cover = document.querySelector("#dashboard-view > .book-cover");
    const utilPanel = $("utilities-panel");
    const modalOpen = Boolean(state.parentModalTurn);
    if (cover) {
        cover.style.display = isUtil ? "none" : "";
        cover.inert = isUtil || modalOpen;
    }
    if (utilPanel) {
        utilPanel.inert = !isUtil || modalOpen;
        utilPanel.style.display = isUtil ? "" : "none";
    }
    if (isUtil) {
        const cmPanel = $("cm-panel");
        const parentPanel = $("parent-panel");
        if (cmPanel) {
            cmPanel.style.display = "none";
            cmPanel.inert = true;
        }
        if (parentPanel) {
            parentPanel.style.display = "none";
            parentPanel.inert = true;
        }
    }
}

function selectScenario(scenarioId) {
    const sid = Number(scenarioId);
    const running = Boolean(state.session && state.session.runner && state.session.runner.running === true);
    const activeScenario = activeScenarioId(state.session);
    if (activeScenario !== null && sid !== activeScenario) {
        return;
    }
    if (!isSupportedScenario(sid, state.session)) {
        return;
    }
    if (state.keyEditorOpen) closeKeyPopover(false);
    state.selectedTab = "scenario";
    state.userPickedScenario = true;
    state.selectedScenario = sid;
    const mod = getModelMeta(sid, state.selectedMode, state.session);
    if (!mod || mod.unlocked !== true) {
        state.selectedMode = "scoremaxxer";
    }
    applyTopViewVisibility(state.session);
    renderGrimoireNav(state.session);
    renderCmPanel(state.session);
    renderParentPanel(state.session);
    renderRunner((state.session || {}).runner);
    updateCareerStatusLine(state.session);
    if (!running) {
        persistModeSelection(state.selectedScenario, state.selectedMode);
    }
    if (window.SweepyArt && typeof window.SweepyArt.triggerFlare === "function") {
        window.SweepyArt.triggerFlare(0.5, 0.14);
    }
}

function selectModel(modeId) {
    if (state.careerStarting || state.session?.runner?.running) {
        return;
    }
    const mod = getModelMeta(state.selectedScenario, modeId, state.session);
    if (!mod || mod.unlocked !== true) {
        return;
    }
    if (state.keyEditorOpen) closeKeyPopover(false);
    closeParentSkillSuggest(false);
    state.userPickedScenario = true;
    state.selectedMode = mod.id;
    if (document.body) {
        document.body.dataset.mode = String(state.selectedMode || "scoremaxxer");
    }
    renderGrimoireNav(state.session);
    renderCmPanel(state.session);
    renderParentPanel(state.session);
    renderRunner((state.session || {}).runner);
    persistModeSelection(state.selectedScenario, state.selectedMode);
}

function syncStandbySwitchButton(session) {
    const btn = $("standby-switch-btn");
    if (!btn) {
        return;
    }
    if (btn.dataset.bound !== "1") {
        btn.dataset.bound = "1";
        btn.addEventListener("click", () => {
            const target = Number(btn.dataset.targetScenario || 0);
            if (target === 5) {
                selectScenario(target);
            }
        });
    }
    const logged = Boolean(session && session.logged_in);
    const career = logged ? activeCareerInfo(session) : null;
    const runner = (session && session.runner) || {};
    const viewScen = Number(state.selectedScenario || 5);
    const careerInView = Boolean(
        career &&
        (Number(career.scenario_id) === viewScen ||
            (runner.running === true && Number(runner.scenario_id) === viewScen))
    );
    const activeScen = career ? Number(career.scenario_id || 0) : 0;
    const canSwitch = Boolean(
        logged &&
        !careerInView &&
        career &&
        activeScen === 5 &&
        activeScen !== viewScen &&
        isSupportedScenario(activeScen, session)
    );
    if (canSwitch) {
        btn.textContent = "Switch to Grand Masters";
        btn.dataset.targetScenario = String(activeScen);
        btn.disabled = activeScen !== activeScenarioId(session);
        btn.hidden = false;
    } else {
        btn.hidden = true;
        delete btn.dataset.targetScenario;
    }
}

function updateCareerStatusLine(session) {
    syncStandbySwitchButton(session);
    if (!session || !session.logged_in) {
        return;
    }
    const career = activeCareerInfo(session);
    const viewScen = Number(state.selectedScenario || 5);
    const finishedInView = isRunnerFinishedInView(session, viewScen);
    const brain = (session && session.brain) || {};
    const hasKey = Boolean(brain.has_api_key);
    const online = Boolean(brain.online);
    const errBanner = $("hud-error-banner");
    const hasErrBanner = Boolean(errBanner && errBanner.style.display !== "none" && errBanner.textContent.trim());
    if (!career) {
        if (finishedInView) {
            setStatus(STATUS_FINISHED, "", "finished");
        } else if (!hasKey) {
            setStatus("Add an API key to run.", "", "nokey");
        } else if (!online) {
            setStatus("Brain unreachable.", "error", "offline");
        } else {
            setStatus(STATUS_NO_CAREER, "", "nocareer");
        }
        return;
    }
    const activeScen = Number(career.scenario_id || 0);
    if (!isSupportedScenario(activeScen, session)) {
        const traineeClean = sanitizeText(String(career.name || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\([^)]+\)\s*$/, ""));
        const msg = traineeClean
            ? `${traineeClean} is active in-game. Finish or retire this run, start Grand Masters, then refresh.`
            : "Finish or retire this run, start Grand Masters, then refresh.";
        setStatus(msg, "error", "unsupported");
        return;
    }
    if (activeScen !== viewScen) {
        const chapName = resolveScenarioLabel(activeScen, career, session);
        setStatus(`Active career is in ${chapName}.`, "error", "wrong_scenario");
        return;
    }
    if (finishedInView) {
        setStatus(STATUS_FINISHED_ACTIVE, "", "finished");
        return;
    }
    if (!hasKey && !hasErrBanner) {
        setStatus("Add an API key to run.", "", "nokey");
        return;
    }
    if (hasKey && !online && !hasErrBanner) {
        setStatus("Brain unreachable.", "error", "offline");
        return;
    }
    const statusNode = $("exec-status-line");
    const kind = statusNode ? String(statusNode.dataset.statusKind || "") : "";
    const statusText = statusNode ? statusNode.textContent || "" : "";
    if (
        hasErrBanner ||
        ["unsupported", "wrong_scenario", "refresh_error", "offline", "nokey", "nocareer", "finished", "run_error", "stop_error", "delay_error"].includes(kind) ||
        CAREER_STATUS_MESSAGES.includes(statusText) ||
        statusText.startsWith("Run failed:") ||
        statusText.startsWith("Stop failed:") ||
        statusText.startsWith("Career complete") ||
        statusText.startsWith("Career scenario ") ||
        statusText.startsWith("Active career is in ")
    ) {
        setStatus("", "", "");
    }
}

function syncKeySaveBtn() {
    const input = $("key-input");
    const saveBtn = $("key-save-btn");
    if (!saveBtn) return;
    saveBtn.disabled = state.savingKey || !input || !input.value.trim();
}

function closeKeyPopover(restoreFocus) {
    const editor = $("keybar-editor") || $("key-popover");
    const wasOpen = Boolean(editor && !editor.hidden);
    state.keyEditorOpen = false;
    state.keyPromptDismissed = true;
    renderKeyStatus(state.session);
    if (restoreFocus && wasOpen) {
        const badge = $("key-status-badge");
        if (badge) badge.focus({ preventScroll: true });
    }
    return wasOpen;
}

function renderKeyStatus(session) {
    const logged = Boolean(session && session.logged_in);
    const brain = (session && session.brain) || {};
    const online = Boolean(brain.online);
    const hasKey = Boolean(brain.has_api_key);
    const link = $("key-link");
    if (link && brain.api_url) {
        const host = String(brain.api_url).replace(/^https?:\/\//, "");
        link.href = brain.api_url;
        link.title = `${hasKey ? "Manage" : "Get"} key on ${host}`;
    }
    const showEditor = logged && (state.keyEditorOpen || (!hasKey && !state.keyPromptDismissed));
    const editor = $("keybar-editor") || $("key-popover");
    const wasOpen = Boolean(editor && !editor.hidden);
    if (editor) {
        editor.hidden = !showEditor;
    }
    if (!showEditor) {
        state.keyFocusPending = false;
    } else if (!wasOpen) {
        const appShell = $("app");
        if (appShell && appShell.inert) {
            state.keyFocusPending = true;
        } else {
            const inp = $("key-input");
            if (inp) inp.focus({ preventScroll: true });
        }
    }
    const isOpen = editor ? !editor.hidden : showEditor;
    const badge = $("key-status-badge");
    if (badge) {
        const compactPhone = Boolean(window.innerWidth <= 420);
        badge.textContent = !hasKey ? "NO KEY" : online ? "API KEY" : (compactPhone ? "OFFLINE" : "KEY OFFLINE");
        badge.className = `status-mark status-trigger ${hasKey && online ? "is-running" : (hasKey ? "is-offline" : "is-idle")}`;
        badge.title = !hasKey ? "Add API key" : (online ? "API key · Online" : "API key · Offline");
        badge.setAttribute("aria-expanded", String(isOpen));
    }
    const feedback = $("key-feedback");
    const staleUnreachable = Boolean(feedback && feedback.textContent.trim() === "Unreachable.");
    if (hasKey && !online) {
        if (!state.recheckingKey && !state.savingKey) {
            setFeedback("key-feedback", "Unreachable.", "err");
        }
    } else if (!hasKey || staleUnreachable) {
        if (!state.savingKey) {
            setFeedback("key-feedback", "", "");
        }
    }
    state.keyMask = hasKey ? String(brain.api_key_masked || "") : "";
    const maskMeta = $("key-mask-meta");
    if (maskMeta) {
        maskMeta.textContent = hasKey && state.keyMask ? `· ${state.keyMask}` : "";
        maskMeta.hidden = !(hasKey && state.keyMask);
    }
    const recheckBtn = $("key-recheck-btn");
    if (recheckBtn) {
        recheckBtn.hidden = !(hasKey && !online);
        recheckBtn.disabled = state.recheckingKey || state.savingKey;
    }
    syncKeySaveBtn();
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
    strip.append(pill("TP", `${pick(tp.current, 0)}/${pick(tp.max, 0)}`, "pill-tp"));
    strip.append(pill("CLOCKS", `${pick(account.clocks, 0)}`, "pill-clk"));
}

function renderRunner(runner) {
    document.body.dataset.running = runner?.running ? "1" : "0";
    if (!runner) return;
    const viewScen = Number(state.selectedScenario || 5);
    const finishedInView = isRunnerFinishedInView(state.session, viewScen);
    const career = activeCareerInfo(state.session);
    const unsupported = Boolean(career && !isSupportedScenario(Number(career.scenario_id || 0), state.session));
    const badge = $("hud-runner-badge");
    if (badge) {
        const rawStatus = String(runner.status || "idle").toUpperCase();
        const status = rawStatus === "FINISHED" && !finishedInView ? "IDLE" : rawStatus;
        const blocked = !runner.running && status === "IDLE" && unsupported;
        badge.textContent = blocked ? "BLOCKED" : status;
        badge.classList.toggle("is-running", runner.running === true);
        badge.classList.toggle("is-finished", finishedInView);
        badge.classList.toggle("is-error", status === "ERROR" || blocked);
    }
    const clocks = $("hud-clocks-used");
    if (clocks) {
        clocks.textContent = String(pick(runner.clocks_used, 0));
    }
    const runnerTurn = Number(pick(runner.turn, 0));
    const careerMatchesView = Boolean(career && Number(career.scenario_id) === viewScen);
    const runnerMatchesView = Boolean(
        (runner.running === true && Number(runner.scenario_id || viewScen) === viewScen) ||
        (Number(runner.scenario_id || 0) === viewScen && runnerTurn > 0) ||
        (careerMatchesView && runnerTurn > 0)
    );
    const idleCareerTurn =
        runnerTurn === 0 && careerMatchesView
            ? Number(career.turn || 0)
            : 0;
    const hasData = runnerMatchesView && runnerTurn > 0;
    const shown = (value) => (hasData ? String(value) : "-");
    const turn = $("hud-turn-val");
    if (turn) {
        const displayTurn = runnerMatchesView ? (runnerTurn > 0 ? runnerTurn : idleCareerTurn) : (careerMatchesView ? idleCareerTurn : 0);
        turn.innerHTML = "";
        const curSpan = displayTurn > 0
            ? make("span", "turn-cur", String(displayTurn))
            : make("span", "turn-cur is-standby", "-");
        const sepSpan = make("span", "turn-sep", "/");
        const maxSpan = make("span", "turn-max", String(TOTAL_TURNS));
        turn.append(curSpan, sepSpan, maxSpan);
    }
    const currentStats = !runner.running && careerMatchesView && Number(career.turn) >= runnerTurn
        ? career.stats : null;
    const stats = { ...(hasData ? runner.stats : null), ...currentStats };
    const hpText = $("hud-hp-text");
    if (hpText) {
        hpText.textContent = stats.hp != null ? `${pick(stats.hp, 0)} / ${pick(stats.max_hp, 100)}` : "- / -";
    }
    const hpFill = $("hud-hp-fill");
    if (hpFill) {
        const max = Number(pick(stats.max_hp, 100)) || 100;
        const pct = Math.max(0, Math.min(100, (Number(pick(stats.hp, 0)) / max) * 100));
        hpFill.style.width = stats.hp != null ? `${pct}%` : "0%";
        hpFill.classList.toggle("is-low", stats.hp != null && pct < 35);
    }
    const moodBadge = $("hud-mood-badge");
    if (moodBadge) {
        for (const cls of MOOD_CLASSES) {
            moodBadge.classList.remove(cls);
        }
        if (stats.mood != null) {
            const mood = Math.max(1, Math.min(5, Number(pick(stats.mood, 3))));
            moodBadge.textContent = MOOD_LABELS[mood - 1];
            moodBadge.classList.add(MOOD_CLASSES[mood - 1]);
        } else {
            moodBadge.textContent = "-";
        }
    }
    const lastAction = $("hud-last-action");
    if (lastAction) {
        const rawAct = hasData ? sanitizeText(runner.last_action || "") : "";
        const statusPrefixed = /^(ERROR|FINISHED|STOPPED|FAILED|IDLE|WAITING|RUNNING)\b/i.test(rawAct);
        const hist = Array.isArray(runner.history) ? runner.history : [];
        const latest = hist.length ? (hist[0].turn > hist[hist.length - 1].turn ? hist[0] : hist[hist.length - 1]) : null;
        const latestAct = latest ? sanitizeText(latest.action || "") : "";
        const latestDet = latest ? sanitizeText(latest.detail || "") : "";
        const latestTurnPfx = latest && latest.turn != null ? `Turn ${latest.turn}` : "";
        const repeated = Boolean(latest && (
            rawAct === latestAct ||
            rawAct === [latestAct, latestDet].filter(Boolean).join(" · ") ||
            (latestTurnPfx && rawAct.startsWith(latestTurnPfx) && (!latestAct || rawAct.includes(latestAct)))
        ));
        const redundant = !runner.running || Boolean(runner.error) || finishedInView || !rawAct || statusPrefixed || repeated;
        lastAction.textContent = redundant ? "" : rawAct;
        lastAction.hidden = redundant;
    }
    const mapping = { spd: "speed", sta: "stamina", pwr: "power", gut: "guts", wit: "wit", sp: "sp", fans: "fans" };
    for (const [key, field] of Object.entries(mapping)) {
        const node = $(`stat-val-${key}`);
        if (node) {
            const rawVal = stats[field];
            if (rawVal == null) {
                node.textContent = "-";
            } else if (key === "fans" || key === "sp") {
                const num = Number(rawVal);
                node.textContent = Number.isFinite(num) ? num.toLocaleString("en-US") : String(rawVal);
            } else {
                node.textContent = String(rawVal);
            }
        }
        const barNode = $(`stat-bar-${key}`);
        if (barNode) {
            const num = Math.max(0, Number(stats[field]) || 0);
            const pct = Math.min(100, (num / 1600) * 100);
            barNode.style.setProperty("--stat-pct", `${pct.toFixed(1)}%`);
            barNode.classList.toggle("is-tier1", num >= 800 && num < 1200);
            barNode.classList.toggle("is-tier2", num >= 1200);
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
    renderHistory(runnerMatchesView ? (runner.history || []) : []);
    renderResult(runnerMatchesView && !finishedInView ? runner.result : null);
    renderError(runnerMatchesView || careerMatchesView ? runner.error : null);
    updateCareerControls();
}

function updateCareerControls() {
    const running = Boolean(state.session?.runner?.running);
    const busy = state.careerRefreshing || state.careerStarting || state.careerStopping || state.dailiesPending || state.dailies?.running;
    const hasKey = Boolean(state.session && state.session.brain && state.session.brain.has_api_key);
    const dailyRun = $("util-dailies-run-selected-btn");
    if (dailyRun) dailyRun.disabled = Boolean(busy || running || !state.session?.logged_in);
    const refreshBtn = $("refresh-career-btn");
    if (refreshBtn) {
        refreshBtn.disabled = Boolean(busy || running || !state.session?.logged_in);
        refreshBtn.textContent = state.careerRefreshing ? "Refreshing…" : "Refresh";
        refreshBtn.title = running ? "Disabled while running" : "";
    }
    const utilRefreshBtn = $("util-account-refresh-btn");
    if (utilRefreshBtn) {
        const utilDisabled = Boolean(busy || running || !state.session?.logged_in);
        utilRefreshBtn.disabled = utilDisabled;
        utilRefreshBtn.title = running ? "Paused during career run" : (utilRefreshBtn.dataset.refreshedTitle || "");
    }
    if (typeof veteranDesk !== "undefined" && veteranDesk.syncRunLock) {
        veteranDesk.syncRunLock();
    }
    const runBtn = $("run-career-btn");
    const stopBtn = $("stop-career-btn");
    if (runBtn) {
        runBtn.disabled =
            running || busy ||
            !state.session ||
            !state.session.logged_in ||
            !hasKey ||
            !activeCareerMatchesSelection(state.session) ||
            isCmSupportBlocked(state.session);
    }
    if (stopBtn) {
        stopBtn.disabled = !running || state.careerStopping;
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

function renderGrandMastersOverview(gmData) {
    const gm = gmData || {};
    const activeG = Number(gm.active_goddess || 0);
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
            lvlNode.closest(".gm-point").classList.toggle("has-wisdom", activeG === 9040 + i);
        }
    }

    const gMeta = GODDESS_META[activeG];
    const wisdomBadge = $("gm-wisdom-badge");
    if (wisdomBadge) {
        wisdomBadge.className = `gm-wisdom-badge ${gMeta ? gMeta.cls : ""}`.trim();
        wisdomBadge.textContent = gMeta ? gMeta.name : "None";
    }

    const racesNode = $("gm-races-val");
    if (racesNode) {
        racesNode.textContent = `${Number(gm.gm_race_wins || 0)} / ${Number(gm.gm_race_total || 0)}`;
    }

    const pyHost = $("gm-pyramid-grid");
    if (pyHost) {
        if (pyHost.dataset.built !== "1") {
            pyHost.className = "gm-pyramid";
            pyHost.innerHTML = "";
            PYRAMID_ROWS.forEach((rowNums, rowIdx) => {
                const tier = make("div", `gm-tier gm-tier-${rowIdx}`);
                rowNums.forEach((num) => {
                    const tile = make("span", num === 15 ? "gm-tile is-apex" : "gm-tile");
                    tile.dataset.slotNum = String(num);
                    tier.append(tile);
                });
                pyHost.append(tier);
            });
            pyHost.dataset.built = "1";
        }
        const byNum = new Map();
        for (const item of gm.pyramid || []) {
            if (item && item.num) {
                byNum.set(Number(item.num), item);
            }
        }
        let fragments = 0;
        for (const tile of pyHost.querySelectorAll(".gm-tile")) {
            const num = Number(tile.dataset.slotNum || 0);
            const slot = byNum.get(num);
            const gCls = spiritGoddessClass(slot);
            if (gCls) fragments += 1;
            const cls = ["gm-tile", num === 15 ? "is-apex" : "", gCls].filter(Boolean).join(" ");
            if (tile.className !== cls) tile.className = cls;
            const gKey = gCls ? gCls.slice(3) : "";
            if (gKey) {
                if (tile.dataset.goddess !== gKey) tile.dataset.goddess = gKey;
            } else if (tile.dataset.goddess) {
                delete tile.dataset.goddess;
            }
            const goddessName = GODDESS_CLASS_LABEL[gCls] || "Empty";
            const slotLabel = num === 15
                ? `Apex fragment (${goddessName})`
                : `Fragment ${num} (${goddessName})`;
            if (tile.title !== slotLabel) {
                tile.title = slotLabel;
                tile.setAttribute("aria-label", slotLabel);
            }
        }
        const fragCount = $("fragment-count");
        if (fragCount) fragCount.textContent = `${fragments} / 15`;
    }
}

function renderOverview(runner, session) {
    const viewScen = 5;
    const gmBody = $("gm-overview-body");
    const titleNode = $("gl-title");
    if (gmBody) {
        gmBody.hidden = false;
    }
    if (titleNode) {
        titleNode.textContent = "Grand Masters";
    }

    const career = activeCareerInfo(session);
    const runnerScen = Number((runner && runner.scenario_id) || 0);
    const matchesOverviewScen = runnerScen === viewScen || (career && Number(career.scenario_id) === viewScen);
    const runnerTurn = matchesOverviewScen ? Number((runner && runner.turn) || 0) : 0;
    const fallbackTurn = career && Number(career.scenario_id) === viewScen ? Number(career.turn || 0) : 0;
    const turn = Math.max(0, Math.min(TOTAL_TURNS, runnerTurn > 0 ? runnerTurn : fallbackTurn));

    const useRunnerGm = runner && Number(runner.scenario_id) === 5 && runnerTurn > 0 && runner.gm && (runner.running || !career?.gm);
    const gmData = useRunnerGm
        ? runner.gm
        : (career && Number(career.scenario_id) === 5 && career.gm)
            ? career.gm
            : null;
    renderGrandMastersOverview(gmData);

    const turnText = $("gl-turn");
    if (turnText) {
        turnText.textContent = `${turn} / ${TOTAL_TURNS}`;
    }
    const turnFill = $("gl-turn-fill");
    if (turnFill) {
        turnFill.style.width = `${(turn / TOTAL_TURNS) * 100}%`;
    }
}

function syncTurnLogFade() {
    const wrap = $("turn-log-wrap");
    if (!wrap) return;
    const hasMore = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight > 2;
    wrap.classList.toggle("has-more-below", hasMore);
}

function renderHistory(history) {
    const body = $("turn-log-tbody");
    const wrap = $("turn-log-wrap");
    if (!body) {
        return;
    }
    if (wrap) {
        wrap.classList.toggle("is-empty", !history.length);
    }
    const signature = history.map((entry) => `${entry.turn}|${entry.kind}|${entry.action}|${pick(entry.detail, "")}`).join("\n");
    if (signature === state.historySig) {
        syncTurnLogFade();
        return;
    }
    state.historySig = signature;
    const pinned = !wrap || wrap.scrollTop < 16;
    const previousHeight = wrap ? wrap.scrollHeight : 0;
    body.innerHTML = "";
    if (!history.length) {
        const row = make("tr", "log-empty-row");
        const cell = make("td", null, "No turns recorded");
        cell.colSpan = 3;
        row.append(cell);
        body.append(row);
        syncTurnLogFade();
        return;
    }
    const entries = history[0].turn > history[history.length - 1].turn ? history : [...history].reverse();
    for (const entry of entries) {
        const row = document.createElement("tr");
        const kindStr = sanitizeText(pick(entry.kind, ""));
        if (kindStr) {
            row.dataset.kind = kindStr.toLowerCase();
        }
        row.append(make("td", "col-turn", pick(entry.turn, "")));
        row.append(make("td", "col-kind", kindStr));
        const action = sanitizeText(pick(entry.action, ""));
        const detail = sanitizeText(pick(entry.detail, ""));
        const actionCell = make("td", "col-action", action);
        if (detail && detail !== "Turn " + entry.turn && detail !== "career_complete") {
            actionCell.title = detail;
            if (!action || !action.includes(detail)) {
                actionCell.append(make("span", "log-detail", detail));
            }
        }
        row.append(actionCell);
        body.append(row);
    }
    if (wrap && !pinned) {
        wrap.scrollTop += wrap.scrollHeight - previousHeight;
    }
    syncTurnLogFade();
    requestAnimationFrame(syncTurnLogFade);
}

function renderResult(result) {
    const banner = $("hud-result-banner");
    if (!banner) {
        return;
    }
    if (!result) {
        banner.style.display = "none";
        banner.textContent = "";
        return;
    }
    banner.style.display = "flex";
    if (result.rank != null || result.rank_score != null) {
        const parts = [];
        if (result.rank_score != null) {
            const scoreNum = Number(result.rank_score);
            const scoreStr = Number.isFinite(scoreNum) ? scoreNum.toLocaleString("en-US") : String(result.rank_score);
            parts.push(`Score ${scoreStr}`);
        }
        if (result.rank != null) {
            parts.push(`Rank ${result.rank}`);
        }
        banner.textContent = parts.join(" · ");
    } else if (result.reason === "career_complete") {
        const turn = Number(pick(result.turn, 0));
        banner.textContent = turn > 0 ? `Career complete on turn ${turn}.` : "Career complete.";
    } else {
        const reason = String(result.reason || "Complete").replace(/_/g, " ").trim();
        banner.textContent = reason ? `${reason[0].toUpperCase()}${reason.slice(1)}.` : "Career complete.";
    }
}

function renderError(message) {
    const banner = $("hud-error-banner");
    if (!banner) {
        return;
    }
    if (!message) {
        banner.style.display = "none";
        banner.textContent = "";
        return;
    }
    banner.style.display = "block";
    banner.textContent = sanitizeText(message);
    const st = $("exec-status-line");
    if (st && st.classList.contains("error") && st.dataset.statusKind !== "unsupported") {
        setStatus("", "", "");
    }
}

function setCredentialsInvalid(userInvalid, passInvalid) {
    const pairs = [
        [$("steam-user-input"), Boolean(userInvalid)],
        [$("steam-pass-input"), Boolean(passInvalid)],
    ];
    for (const [node, bad] of pairs) {
        if (!node) continue;
        if (bad) {
            node.setAttribute("aria-invalid", "true");
            node.setAttribute("aria-describedby", "auth-error-msg");
        } else {
            node.removeAttribute("aria-invalid");
            node.removeAttribute("aria-describedby");
        }
    }
}

function setGuardInvalid(bad) {
    const input = $("steam-guard-input");
    if (!input) return;
    if (bad) {
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", "auth-error-msg");
    } else {
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
    }
}

function syncLoginKeyboardState() {
    const book = $("login-book");
    if (!book) return;
    const isPreLogin = document.body && document.body.classList.contains("pre-login");
    const vv = window.visualViewport;
    if (!isPreLogin || !vv || window.innerWidth > 599) {
        book.classList.remove("is-kb-open");
        return;
    }
    const active = document.activeElement;
    const focused = Boolean(active && book.contains(active) && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"));
    const kbOpen = Boolean(focused && (vv.height < window.innerHeight * 0.72 || vv.height <= 460));
    book.classList.toggle("is-kb-open", kbOpen);
}

async function startQr(manual) {
    if (state.authConnecting) {
        return;
    }
    if (manual) {
        state.qrRetries = 0;
    }
    const seq = ++state.authSeq;
    clearTimeout(state.qrTimer);
    state.qrStartInFlight = true;
    const refreshBtn = $("qr-refresh-btn");
    if (refreshBtn) {
        refreshBtn.disabled = true;
    }
    setQrHint(QR_HINT_IDLE);
    const box = $("qr-svg-box");
    if (box) {
        box.replaceChildren(make("div", "qr-placeholder", "Loading QR…"));
    }
    showAuthError("");
    try {
        const response = await api("/api/auth/qr/start", "POST", {});
        if (seq !== state.authSeq) {
            return;
        }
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
        if (seq !== state.authSeq) {
            return;
        }
        state.qrActive = false;
        state.qrRetries += 1;
        showAuthError(error.message);
        if (state.qrRetries <= 3) {
            if (box) {
                box.replaceChildren(make("div", "qr-placeholder", "Retrying QR…"));
            }
            setQrHint("Retrying QR", { animated: true });
            clearTimeout(state.qrTimer);
            state.qrTimer = setTimeout(() => {
                if (seq === state.authSeq) {
                    startQr(false);
                }
            }, 1500 * state.qrRetries);
        } else {
            if (box) {
                box.replaceChildren(make("div", "qr-placeholder", "QR unavailable"));
            }
            setQrHint("QR unavailable");
        }
    } finally {
        if (seq === state.authSeq) {
            state.qrStartInFlight = false;
            if (refreshBtn && !state.authConnecting) {
                refreshBtn.disabled = false;
            }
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
        "steam-user-input",
        "steam-pass-input",
        "steam-guard-input",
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
                loginBtn.textContent = "Connecting…";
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
            loginBtn.textContent = "Sign in";
        }
        const verifyBtn = $("guard-verify-btn");
        if (verifyBtn) {
            verifyBtn.textContent = "Verify";
        }
    }
}

async function finalizeApprovedLogin(response, seq) {
    if (seq !== undefined && seq !== state.authSeq) {
        return;
    }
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
    setCredentialsInvalid(false, false);
    setGuardInvalid(false);
    saveSteamToken(response.refresh_token || "");
    adoptDeviceState(response);
    bumpSessionEpoch();
    try {
        if (response && response.logged_in && response.account && response.brain) {
            applySession(response);
            markConnected();
            state.lastFreshRefreshAt = Date.now();
        } else {
            await refreshSession();
            state.lastFreshRefreshAt = Date.now();
        }
    } finally {
        setAuthConnecting(false);
    }
}

function setAuthTab(tab, triggerQr) {
    if (state.authConnecting || state.credStartInFlight) {
        return;
    }
    const hasPwd = Boolean(state.session && state.session.password_auth);
    const chosen = hasPwd && tab === "credentials" ? "credentials" : "qr";
    const changed = state.authTab !== chosen;
    state.authTab = chosen;
    if (chosen === "qr") {
        const guardPanel = $("guard-panel");
        if (state.credPollActive || state.guardCodeInFlight || (guardPanel && !guardPanel.hidden)) {
            resetCredentialsUi();
        }
    } else if (changed || state.qrActive || state.qrStartInFlight) {
        state.authSeq += 1;
        state.qrActive = false;
        state.qrStartInFlight = false;
        clearTimeout(state.qrTimer);
        const rf = $("qr-refresh-btn");
        if (rf && !state.authConnecting) {
            rf.disabled = false;
        }
    }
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
        credBtn.classList.toggle("is-active", credOn);
        credBtn.classList.remove("btn-brass", "btn-quiet");
        credBtn.setAttribute("aria-pressed", String(credOn));
        qrBtn.classList.toggle("is-active", !credOn);
        qrBtn.classList.remove("btn-brass", "btn-quiet");
        qrBtn.setAttribute("aria-pressed", String(!credOn));
    }
    showAuthError("");
    setCredentialsInvalid(false, false);
    setGuardInvalid(false);
    if (chosen === "qr" && triggerQr && !state.qrActive && !state.qrStartInFlight) {
        startQr(false);
    }
    syncLoginKeyboardState();
}

function resetCredentialsUi() {
    state.authSeq += 1;
    state.credPollActive = false;
    state.credStartInFlight = false;
    state.guardCodeInFlight = false;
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
        credForm.removeAttribute("aria-busy");
    }
    if (guardPanel) {
        guardPanel.hidden = true;
        guardPanel.removeAttribute("aria-busy");
    }
    if (guardInput) {
        guardInput.value = "";
        guardInput.disabled = false;
    }
    setCredentialsInvalid(false, false);
    setGuardInvalid(false);
    setGuardStatus("", { visible: false });
    if (guardBtn) {
        guardBtn.disabled = false;
        guardBtn.textContent = "Verify";
    }
    if (loginBtn) {
        loginBtn.disabled = false;
        loginBtn.textContent = "Sign in";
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
    const guardInput = $("steam-guard-input");
    if (credForm) {
        credForm.hidden = true;
    }
    if (guardPanel) {
        guardPanel.hidden = false;
    }
    if (guardInput) {
        guardInput.disabled = false;
    }
    if (verifyBtn) {
        verifyBtn.disabled = false;
        verifyBtn.textContent = "Verify";
    }
    setGuardInvalid(false);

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
        text = "Open the confirmation link in your email.";
    } else if (types.includes("email_code")) {
        text = hint
            ? `Enter the code sent to ${hint}.`
            : "Enter the code sent to your email.";
    } else if (needsCode) {
        text = "Enter the code from Steam Mobile.";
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
    if (needsCode && guardInput) {
        guardInput.focus();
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
    const seq = state.authSeq;
    state.credPollInFlight = true;
    try {
        const res = await api("/api/auth/credentials/poll", "POST", { defer_login: true }, 30000);
        if (seq !== state.authSeq) {
            return;
        }
        if (res.status === "steam_approved" || res.status === "approved" || res.logged_in === true) {
            await finalizeApprovedLogin(res, seq);
            return;
        }
        if (String(res.status || "").toLowerCase() === "expired") {
            resetCredentialsUi();
            showAuthError("Session expired. Sign in again.");
            return;
        }
        if (res.had_remote_interaction === true) {
            setGuardStatus("Confirming sign-in", { animated: true, visible: true });
        }
        state.credInterval = nextPollDelaySec(res.interval, res.had_remote_interaction === true);
        state.credRetries = 0;
        scheduleCredPoll(state.credInterval);
    } catch (error) {
        if (seq !== state.authSeq) {
            return;
        }
        state.credRetries += 1;
        showAuthError(error.message);
        if (error.status === 400 || state.credRetries > 3) {
            state.credPollActive = false;
            const guardBtn = $("guard-verify-btn");
            const guardInput = $("steam-guard-input");
            if (guardBtn && !state.authConnecting) {
                guardBtn.disabled = false;
                guardBtn.textContent = "Verify";
            }
            if (guardInput && !state.authConnecting) {
                guardInput.disabled = false;
            }
            setGuardStatus("", { visible: false });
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
    if (state.credStartInFlight || state.authConnecting) {
        return;
    }
    const credForm = $("credentials-form");
    const userInput = $("steam-user-input");
    const passInput = $("steam-pass-input");
    const btn = $("cred-login-btn");
    const credTab = $("auth-tab-credentials");
    const qrTab = $("auth-tab-qr");
    const username = userInput ? userInput.value.trim() : "";
    const password = passInput ? passInput.value : "";
    if (!username || !password) {
        showAuthError("Enter username and password.");
        setCredentialsInvalid(!username, !password);
        if (!username && userInput) {
            userInput.focus();
        } else if (!password && passInput) {
            passInput.focus();
        }
        return;
    }
    showAuthError("");
    setCredentialsInvalid(false, false);
    const seq = ++state.authSeq;
    state.credStartInFlight = true;
    if (credForm) {
        credForm.setAttribute("aria-busy", "true");
    }
    for (const el of [credTab, qrTab, userInput, passInput, btn]) {
        if (el) el.disabled = true;
    }
    if (btn) {
        btn.textContent = "Signing in…";
    }
    try {
        const res = await api("/api/auth/credentials/start", "POST", { username, password, defer_login: true }, 45000);
        if (seq !== state.authSeq) {
            return;
        }
        if (res.status === "steam_approved" || res.status === "approved" || res.logged_in === true) {
            await finalizeApprovedLogin(res, seq);
            return;
        }
        if (passInput) {
            passInput.value = "";
        }
        renderGuardChallenge(res);
    } catch (error) {
        if (seq !== state.authSeq) {
            return;
        }
        showAuthError(error.message);
        setCredentialsInvalid(true, true);
    } finally {
        state.credStartInFlight = false;
        if (credForm) {
            credForm.removeAttribute("aria-busy");
        }
        if (!state.authConnecting) {
            for (const el of [credTab, qrTab, userInput, passInput, btn]) {
                if (el) el.disabled = false;
            }
            if (btn) {
                btn.textContent = "Sign in";
            }
        }
    }
}

async function submitGuardCode(event) {
    if (event) {
        event.preventDefault();
    }
    if (state.guardCodeInFlight || state.authConnecting || state.credPollActive) {
        return;
    }
    const guardForm = $("guard-panel");
    const input = $("steam-guard-input");
    const btn = $("guard-verify-btn");
    const code = input ? input.value.trim().toUpperCase() : "";
    if (input && code) {
        input.value = code;
    }
    if (!code) {
        showAuthError("Enter the code.");
        setGuardInvalid(true);
        if (input) input.focus();
        return;
    }
    showAuthError("");
    setGuardInvalid(false);
    const seq = ++state.authSeq;
    state.guardCodeInFlight = true;
    if (guardForm) {
        guardForm.setAttribute("aria-busy", "true");
    }
    if (input) {
        input.disabled = true;
    }
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Verifying…";
    }
    try {
        const res = await api("/api/auth/credentials/code", "POST", { code, defer_login: true }, 45000);
        if (seq !== state.authSeq) {
            return;
        }
        if (res.status === "steam_approved" || res.status === "approved" || res.logged_in === true) {
            await finalizeApprovedLogin(res, seq);
            return;
        }
        setGuardStatus("Verifying with Steam", { animated: true, connecting: true, visible: true });
        state.credPollActive = true;
        state.credRetries = 0;
        scheduleCredPoll(1);
    } catch (error) {
        if (seq !== state.authSeq) {
            return;
        }
        showAuthError(error.message);
        setGuardInvalid(true);
    } finally {
        state.guardCodeInFlight = false;
        if (guardForm) {
            guardForm.removeAttribute("aria-busy");
        }
        if (seq === state.authSeq && !state.authConnecting && !state.credPollActive) {
            if (btn) {
                btn.disabled = false;
                btn.textContent = "Verify";
            }
            if (input) {
                input.disabled = false;
            }
        }
    }
}

async function pollQr() {
    if (!state.qrActive || state.qrPollInFlight) {
        return;
    }
    const seq = state.authSeq;
    state.qrPollInFlight = true;
    try {
        const response = await api("/api/auth/qr/poll", "POST", { defer_login: true }, 120000);
        if (seq !== state.authSeq) {
            return;
        }
        if (response.status === "steam_approved" || response.status === "approved" || response.logged_in === true) {
            await finalizeApprovedLogin(response, seq);
            return;
        }
        const qrState = String(response.status || "pending").toLowerCase();
        if (qrState === "expired" || qrState === "refused") {
            state.qrActive = false;
            clearTimeout(state.qrTimer);
            state.qrTimer = setTimeout(() => {
                if (seq === state.authSeq) {
                    startQr(false);
                }
            }, 1200);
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
        if (seq !== state.authSeq) {
            return;
        }
        state.qrRetries += 1;
        if (state.qrRetries > 3) {
            state.qrActive = false;
            showAuthError(error.message);
            setQrHint("QR unavailable");
            return;
        }
        showAuthError(error.message);
        scheduleQrPoll(state.qrInterval * state.qrRetries);
    } finally {
        state.qrPollInFlight = false;
    }
}

async function logout() {
    if (state.loggingOut) {
        return;
    }
    state.loggingOut = true;
    const logoutBtn = $("logout-btn");
    disarmInlineConfirm(logoutBtn);
    if (logoutBtn) {
        logoutBtn.disabled = true;
        logoutBtn.textContent = "Logging out…";
    }
    state.authSeq += 1;
    state.qrActive = false;
    state.qrPollInFlight = false;
    state.qrStartInFlight = false;
    state.credPollActive = false;
    state.credPollInFlight = false;
    clearTimeout(state.qrTimer);
    clearTimeout(state.credTimer);
    const passInput = $("steam-pass-input");
    if (passInput) {
        passInput.value = "";
    }
    resetCredentialsUi();
    try {
        await api("/api/logout", "POST", {});
        bumpSessionEpoch();
        saveSteamToken("");
        saveBrainKey("");
        saveDeviceState(null);
        state.keyEditorOpen = false;
        state.keyPromptDismissed = false;
        state.parentSaveError = "";
        state.lastFreshRefreshAt = 0;
        state.retryNotBeforeAt = 0;
        state.userPickedScenario = false;
        state.authTab = "";
        applySession({ logged_in: false, password_auth: state.session?.password_auth });
        const session = await refreshSession();
        if (!session.logged_in) {
            const nextTab = defaultAuthTab(session);
            setAuthTab(nextTab, nextTab === "qr");
        }
    } catch (error) {
        if (state.session && state.session.logged_in) {
            setStatus(`Logout failed: ${error.message}`, "error", "logout_error");
        } else {
            showAuthError(error.message);
        }
    } finally {
        state.loggingOut = false;
        if (logoutBtn) {
            logoutBtn.disabled = false;
            logoutBtn.textContent = "Log out";
        }
    }
}

async function saveKey() {
    if (state.savingKey) {
        return;
    }
    const input = $("key-input");
    const saveBtn = $("key-save-btn");
    const recheckBtn = $("key-recheck-btn");
    const key = input ? input.value.trim() : "";
    if (!key) {
        return;
    }
    state.savingKey = true;
    if (input) input.disabled = true;
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving…";
    }
    if (recheckBtn) recheckBtn.disabled = true;
    setFeedback("key-feedback", "Saving…", "");
    try {
        await api("/api/config/brain", "POST", { api_key: key });
        bumpSessionEpoch();
        saveBrainKey(key);
        if (input) {
            input.value = "";
            input.type = "password";
        }
        setFeedback("key-feedback", "Saved.", "ok");
        state.keyEditorOpen = false;
        state.keyPromptDismissed = true;
        await refreshSession();
    } catch (error) {
        setFeedback("key-feedback", error.message, "err");
    } finally {
        state.savingKey = false;
        if (input) input.disabled = false;
        if (saveBtn) saveBtn.textContent = "Save";
        renderKeyStatus(state.session);
    }
}

async function recheckKeyStatus() {
    if (state.recheckingKey || state.savingKey) {
        return;
    }
    const recheckBtn = $("key-recheck-btn");
    state.recheckingKey = true;
    if (recheckBtn) {
        recheckBtn.disabled = true;
        recheckBtn.textContent = "Checking…";
    }
    setFeedback("key-feedback", "Checking connection…", "");
    try {
        await refreshSession(true);
    } catch (error) {
        setFeedback("key-feedback", (error && error.message) || "Unreachable.", "err");
    } finally {
        state.recheckingKey = false;
        if (recheckBtn) recheckBtn.textContent = "Recheck";
        renderKeyStatus(state.session);
    }
}

async function refreshCareer() {
    if (!state.session?.logged_in) {
        return { ok: false, skipped: "logged_out" };
    }
    if (state.careerRefreshing || state.careerStarting || state.careerStopping || state.dailiesPending) {
        return { ok: false, skipped: "busy" };
    }
    if (state.session.runner?.running || state.session.dailies?.running) {
        return { ok: false, skipped: "running" };
    }
    state.careerRefreshing = true;
    updateCareerControls();
    try {
        const session = await refreshSession(true);
        if (!session?.logged_in) {
            return { ok: false, skipped: "logged_out" };
        }
        if (session.runner?.running || session.dailies?.running) {
            return { ok: false, skipped: "running" };
        }
        if (session.account_refreshed === false) {
            const errMsg = session.refresh_error ? String(session.refresh_error) : STATUS_REFRESH_FAILED;
            setStatus(errMsg, "error", "refresh_error");
            return { ok: false, error: errMsg };
        }
        return { ok: true };
    } catch (error) {
        const errMsg = (error && error.message) || STATUS_REFRESH_FAILED;
        setStatus(STATUS_REFRESH_FAILED, "error", "refresh_error");
        return { ok: false, error: errMsg };
    } finally {
        state.careerRefreshing = false;
        updateCareerControls();
    }
}

async function startCareer() {
    if (state.careerStarting || state.careerStopping || state.careerRefreshing || state.dailiesPending || state.dailies?.running ||
        state.session?.runner?.running || !activeCareerMatchesSelection(state.session)) {
        return;
    }
    state.careerStarting = true;
    updateCareerControls();
    if (window.SweepyArt && typeof window.SweepyArt.triggerFlare === "function") {
        window.SweepyArt.triggerFlare(0.24, 0.34);
    }
    try {
        if (state.settingWrites.size) await Promise.all(state.settingWrites.values());
        if (!state.session?.logged_in || state.session.runner?.running || state.dailies?.running ||
            !activeCareerMatchesSelection(state.session) || isCmSupportBlocked(state.session)) return;
        const payload = {
            scenario_id: Number(state.selectedScenario),
            mode: String(state.selectedMode),
            burn_clocks: Boolean(state.session.burn_clocks),
        };
        if (state.session.cm_enabled && state.selectedMode === "ace_factory") {
            payload.cm_config = getCmConfig(state.session);
        }
        if (state.session.parent_enabled && state.selectedMode === "parent_farmer") {
            payload.parent_config = getParentConfig(state.session);
        }
        const response = await api("/api/career/run", "POST", payload);
        if (!state.session?.logged_in) return;
        bumpSessionEpoch();
        applySession({ ...state.session, account: response.account || state.session.account, runner: response.runner });
        if (response.runner.running) {
            startRunnerPolling();
        } else {
            state.careerStarting = false;
            await refreshCareer();
        }
    } catch (error) {
        bumpSessionEpoch();
        await refreshSession(false).catch(() => markDisconnected());
        setStatus(`Run failed: ${error.message}`, "error", "run_error");
    } finally {
        state.careerStarting = false;
        updateCareerControls();
    }
}

async function stopCareer() {
    if (!state.session?.runner?.running || state.careerStopping) return;
    state.careerStopping = true;
    updateCareerControls();
    try {
        const response = await api("/api/career/runner/stop", "POST", {});
        if (!state.session?.logged_in) return;
        bumpSessionEpoch();
        applySession({ ...state.session, account: response.account || state.session.account, runner: response.runner });
        if (!response.runner.running) {
            state.careerStopping = false;
            await refreshCareer();
        }
    } catch (error) {
        setStatus(`Stop failed: ${error.message}`, "error", "stop_error");
    } finally {
        state.careerStopping = false;
        updateCareerControls();
    }
}

function paintDelay(delay, forceValues) {
    const config = delay || {};
    const min = $("turn-delay-min");
    const max = $("turn-delay-max");
    if (!min || !max) {
        return;
    }
    if (forceValues || document.activeElement !== min) {
        min.value = Number(pick(config.restore_min, pick(config.min, 1.6))).toFixed(1);
    }
    if (forceValues || document.activeElement !== max) {
        max.value = Number(pick(config.restore_max, pick(config.max, 3.7))).toFixed(1);
    }
    const isDisabled = Boolean(config.disabled);
    min.disabled = isDisabled;
    max.disabled = isDisabled;
    const ctrl = min.closest(".delay-ctrl");
    if (ctrl) {
        ctrl.classList.toggle("is-inactive", isDisabled);
    }
}

function setTurnDelay() {
    const delay = state.session?.turn_delay || {};
    if (delay.disabled) return;
    const min = $("turn-delay-min").valueAsNumber;
    const max = $("turn-delay-max").valueAsNumber;
    if (![min, max].every((value) => Number.isFinite(value) && value >= 0 && value <= 60)) {
        setStatus("Delay must be 0 to 60s.", "error", "delay_error");
        paintDelay(delay, true);
        return;
    }
    const st = $("exec-status-line");
    if (st && st.dataset.statusKind === "delay_error") {
        setStatus("", "", "");
    }
    return saveTurnDelay({ min, max: Math.max(min, max), disabled: false });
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
    return saveTurnDelay({ disabled: button.dataset.enabled !== "true" });
}

async function saveTurnDelay(body) {
    const seq = ++state.temptSeq;
    state.pendingTempt = body.disabled;
    paintTemptFate(body.disabled);
    try {
        const saved = await saveSetting("/api/settings/turn-delay", body);
        if (seq !== state.temptSeq) return;
        const delay = saved.turn_delay || saved;
        if (state.session) state.session.turn_delay = delay;
        paintTemptFate(Boolean(delay.disabled));
        paintDelay(delay);
    } catch (error) {
        if (seq === state.temptSeq) {
            const delay = state.session?.turn_delay || {};
            paintTemptFate(Boolean(delay.disabled));
            paintDelay(delay);
            setStatus(`Delay update failed: ${error.message}`, "error");
        }
    } finally {
        if (seq === state.temptSeq) state.pendingTempt = null;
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
        const response = await saveSetting("/api/career/runner/burn_clocks", { burn_clocks: next });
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
            setStatus(`Clock setting failed: ${error.message}`, "error");
        }
    }
}


function applySession(session) {
    const oldCareer = activeCareerInfo(state.session);
    const newCareer = activeCareerInfo(session);
    if (!session.logged_in || oldCareer?.single_mode_chara_id !== newCareer?.single_mode_chara_id) {
        selectCareerPage("overview");
        state.parentAptOverride = null;
        state.parentAptOverrideCard = "";
        state.parentAutoNote = "";
        state.parentSaveError = "";
        state.parentEvRenderSig = "";
        closeParentTurnModal(false);
        closeParentSkillSuggest(false);
    }
    state.session = session;
    const retryAfterSec = Number(session.retry_after_seconds || 0);
    state.retryNotBeforeAt = retryAfterSec > 0 ? Date.now() + retryAfterSec * 1000 : 0;
    state.cmCatalog = session.cm_catalog || state.cmCatalog;
    state.parentCatalog = session.parent_catalog || state.parentCatalog;
    state.veterans = Array.isArray(session.veterans) ? session.veterans : [];
    if (session.cm_config && state.pendingCmMode === null) {
        state.cmConfig = session.cm_config;
    }
    if (session.parent_config && state.parentPendingSaves === 0) {
        state.parentConfig = session.parent_config;
    }
    if (state.pendingTempt !== null && session.turn_delay) {
        session.turn_delay.disabled = state.pendingTempt;
    }
    if (state.pendingBurn !== null) {
        session.burn_clocks = state.pendingBurn;
    }
    if (session.dailies_config && !state.dailiesSave) {
        state.dailiesConfig = session.dailies_config;
    }
    state.dailies = session.dailies || null;
    if (!state.dailies?.running) stopDailiesPolling();
    const keySeed = (session.brain || {}).api_key_seed || "";
    const keyRotated = Boolean((session.brain || {}).api_key_rotated);
    if (keySeed && (!readBrainKey() || keyRotated)) {
        saveBrainKey(keySeed);
    }
    adoptDeviceState(session);
    const logged = Boolean(session.logged_in);
    document.body.classList.toggle("pre-login", !logged);
    if (logged) {
        const loginBook = $("login-book");
        if (loginBook) loginBook.classList.remove("is-kb-open");
    }
    if (!logged) {
        veteranDesk.clear();
        document.body.dataset.view = "login";
    } else if (state.selectedTab === "utilities") {
        document.body.dataset.view = "utilities";
    } else {
        document.body.dataset.view = "gm";
    }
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
        const activeScenario = activeScenarioId(session);
        const runner = session.runner || {};
        if (runner.running && activeScenario !== null) {
            state.selectedScenario = activeScenario;
            state.selectedMode = String(runner.mode || "scoremaxxer");
        } else if (!state.userPickedScenario || (activeScenario !== null && activeScenario !== state.selectedScenario)) {
            const defaultScen = Number(session.default_scenario || 5);
            state.selectedScenario = activeScenario || (isSupportedScenario(defaultScen, session) ? defaultScen : 5);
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
        applyTopViewVisibility(session);
        renderAccountStrip(session);
        renderCmPanel(session);
        renderParentPanel(session);
        renderUtilitiesPanel(session);
        renderRunner(session.runner);
        updateCareerStatusLine(session);
        if (state.dailies && state.dailies.running) {
            ensureDailiesPolling();
        }
    } else {
        document.body.dataset.running = "0";
        syncElapsedClock(null);
        stopDailiesPolling();
        state.selectedTab = "scenario";
        syncStandbySwitchButton(session);
        applyTopViewVisibility(session);
        const defaultTab = state.authTab || defaultAuthTab(session);
        setAuthTab(defaultTab, false);
        renderAccountStrip(session);
    }
}

async function refreshSession(fresh) {
    const wantFresh = Boolean(fresh);
    const epoch = state.sessionEpoch;
    const existing = state.sessionInFlight;
    if (existing && existing.epoch === epoch && (!wantFresh || existing.fresh)) {
        return existing.promise;
    }
    const seq = ++state.sessionReqSeq;
    const previous = state.session;
    const dailiesRunning = Boolean(previous?.dailies?.running);
    const promise = (async () => {
        let session;
        try {
            session = await api(wantFresh ? "/api/session?fresh=1" : "/api/session");
        } catch (error) {
            if (epoch === state.sessionEpoch && seq === state.sessionReqSeq) {
                markDisconnected();
            }
            throw error;
        }
        if (epoch !== state.sessionEpoch || seq !== state.sessionReqSeq) {
            return state.session;
        }
        if (previous !== state.session || dailiesRunning !== Boolean(state.dailies?.running)) {
            return state.session;
        }
        applySession(session);
        markConnected();
        if (wantFresh && session && session.account_refreshed !== false) {
            state.lastFreshRefreshAt = Date.now();
        }
        return session;
    })();
    const entry = { epoch, fresh: wantFresh, promise };
    state.sessionInFlight = entry;
    try {
        return await promise;
    } finally {
        if (state.sessionInFlight === entry) {
            state.sessionInFlight = null;
        }
    }
}

function startRunnerPolling() {
    if (state.runnerTimer) {
        return;
    }
    state.runnerTimer = setInterval(async () => {
        if (state.runnerPollInFlight || state.careerStopping) {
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
            if (state.careerStopping || !state.session?.logged_in || state.session.runner !== runner || !response.runner) return;
            state.session.runner = response.runner;
            state.session.account = response.account || state.session.account;
            const activeScenario = activeScenarioId(state.session);
            if (!response.runner.running || (activeScenario !== null && activeScenario !== state.selectedScenario)) {
                bumpSessionEpoch();
                applySession(state.session);
                if (!response.runner.running) {
                    if (response.runner.status === "error") {
                        await refreshSession(false).catch(() => markDisconnected());
                    } else {
                        await refreshCareer();
                    }
                }
                return;
            }
            renderRunner(response.runner);
            renderAccountStrip(state.session);
            if (state.selectedMode === "parent_farmer" &&
                (runner.turn !== response.runner.turn ||
                 runner.race_history?.length !== response.runner.race_history?.length ||
                 runner.support_card_ids?.length !== response.runner.support_card_ids?.length)) {
                renderParentPanel(state.session);
            }
        } catch (_e) {
            markDisconnected();
        } finally {
            state.runnerPollInFlight = false;
        }
    }, 1200);
}

function selectCareerPage(page) {
    $("dashboard-book").dataset.pane = page;
    for (const btn of document.querySelectorAll(".career-pages button")) {
        btn.setAttribute("aria-pressed", String(btn.dataset.page === page));
    }
}

function dismissSweepyPanel() {
    const picker = $("daily-picker");
    if (picker && picker.open) {
        const anchor = state.pickerAnchor;
        picker.close();
        if (anchor && typeof anchor.focus === "function") {
            anchor.focus({ preventScroll: true });
        }
        return true;
    }
    const suggest = $("parent-skill-suggest");
    if (suggest && !suggest.hidden) {
        closeParentSkillSuggest(true);
        return true;
    }
    if (state.parentModalTurn) {
        closeParentTurnModal(true);
        return true;
    }
    if (typeof veteranDesk !== "undefined" && veteranDesk && typeof veteranDesk.dismiss === "function" && veteranDesk.dismiss()) {
        return true;
    }
    const keyEditor = $("keybar-editor") || $("key-popover");
    if (state.keyEditorOpen || (keyEditor && !keyEditor.hidden)) {
        closeKeyPopover(true);
        return true;
    }
    const parentPanel = $("parent-panel");
    const parentVisible = Boolean(parentPanel && !parentPanel.inert && parentPanel.style.display !== "none");
    if (parentVisible) {
        const showSelected = $("parent-show-selected");
        if (
            state.parentFolio === "filters" &&
            showSelected &&
            showSelected.offsetParent !== null &&
            showSelected.getAttribute("aria-expanded") === "true" &&
            !showSelected.disabled
        ) {
            showSelected.setAttribute("aria-expanded", "false");
            showSelected.focus({ preventScroll: true });
            return true;
        }
        if (state.parentFolio === "events" && state.parentDeckSkillsOpen) {
            state.parentDeckSkillsOpen = false;
            state.parentEvRenderSig = "";
            renderParentPanel(state.session);
            const deckBtn = $("parent-deck-skills-toggle");
            if (deckBtn) deckBtn.focus({ preventScroll: true });
            return true;
        }
    }
    const credPanel = $("credentials-panel");
    const guardPanel = $("guard-panel");
    if (
        !state.authConnecting &&
        !state.guardCodeInFlight &&
        document.body &&
        document.body.classList.contains("pre-login") &&
        credPanel && !credPanel.hidden &&
        guardPanel && !guardPanel.hidden
    ) {
        resetCredentialsUi();
        const userInput = $("steam-user-input");
        if (userInput) userInput.focus({ preventScroll: true });
        return true;
    }
    return false;
}
window.dismissSweepyPanel = dismissSweepyPanel;

function updatePlannerShortcut() {
    const button = $("open-planner");
    button.textContent = button.hasAttribute("data-back") ? "↑ Career"
        : state.selectedMode === "parent_farmer" ? "Planner ↓" : "Setup ↓";
}

function bindStatic() {
    for (const page of document.querySelectorAll(".career-pages button")) {
        page.addEventListener("click", () => selectCareerPage(page.dataset.page));
    }
    const planner = $("open-planner");
    const scrollBehavior = () => (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
    const backToCareer = () => {
        window.scrollTo({ top: 0, behavior: scrollBehavior() });
        planner.focus({ preventScroll: true });
    };
    new IntersectionObserver(([entry]) => {
        planner.toggleAttribute("data-back", !entry.isIntersecting);
        updatePlannerShortcut();
    }, { rootMargin: "-128px 0px 0px" }).observe($("dashboard-book"));
    planner.addEventListener("click", () => {
        if (planner.hasAttribute("data-back")) return backToCareer();
        const key = state.selectedMode === "parent_farmer" ? "parent" : "cm";
        $(key + "-panel").scrollIntoView({ behavior: scrollBehavior(), block: "start" });
        $(key + "-title").focus({ preventScroll: true });
    });
    for (const back of document.querySelectorAll(".back-career")) {
        back.addEventListener("click", backToCareer);
    }
    bindInlineConfirm($("logout-btn"), "Log out", "Confirm?", 3000, logout);
    $("qr-refresh-btn").addEventListener("click", () => startQr(true));
    $("auth-tab-credentials").addEventListener("click", () => setAuthTab("credentials", false));
    $("auth-tab-qr").addEventListener("click", () => setAuthTab("qr", true));
    $("credentials-form").addEventListener("submit", submitCredentialsLogin);
    $("guard-panel").addEventListener("submit", submitGuardCode);
    $("guard-reset-btn").addEventListener("click", resetCredentialsUi);
    for (const id of ["steam-user-input", "steam-pass-input"]) {
        const el = $(id);
        if (el) {
            el.addEventListener("input", () => {
                showAuthError("");
                setCredentialsInvalid(false, false);
            });
        }
    }
    const guardCodeInput = $("steam-guard-input");
    if (guardCodeInput) {
        guardCodeInput.addEventListener("input", () => {
            showAuthError("");
            setGuardInvalid(false);
        });
    }
    const loginBook = $("login-book");
    if (loginBook) {
        loginBook.addEventListener("focusin", syncLoginKeyboardState);
        loginBook.addEventListener("focusout", () => setTimeout(syncLoginKeyboardState, 0));
    }
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", syncLoginKeyboardState, { passive: true });
        window.visualViewport.addEventListener("scroll", syncLoginKeyboardState, { passive: true });
    }
    window.addEventListener("resize", syncLoginKeyboardState, { passive: true });

    $("key-save-btn").addEventListener("click", saveKey);
    const keyCloseBtn = $("key-close-btn");
    if (keyCloseBtn) {
        keyCloseBtn.addEventListener("click", () => closeKeyPopover(true));
    }
    const keyRecheckBtn = $("key-recheck-btn");
    if (keyRecheckBtn) {
        keyRecheckBtn.addEventListener("click", recheckKeyStatus);
    }
    const keyInput = $("key-input");
    if (keyInput) {
        keyInput.addEventListener("input", () => {
            syncKeySaveBtn();
            const fb = $("key-feedback");
            if (fb && fb.classList.contains("err") && fb.textContent.trim() !== "Unreachable.") {
                setFeedback("key-feedback", "", "");
            }
        });
        keyInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                saveKey();
            }
        });
    }
    $("refresh-career-btn").addEventListener("click", () => {
        refreshCareer();
    });
    $("run-career-btn").addEventListener("click", startCareer);
    $("stop-career-btn").addEventListener("click", stopCareer);
    $("turn-delay-min").addEventListener("change", setTurnDelay);
    $("turn-delay-max").addEventListener("change", setTurnDelay);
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
    const toggleKeyPopover = () => {
        const editor = $("keybar-editor") || $("key-popover");
        const currentlyOpen = Boolean(editor && !editor.hidden);
        if (currentlyOpen) {
            closeKeyPopover(false);
            return;
        }
        state.keyEditorOpen = true;
        renderKeyStatus(state.session);
        const inp = $("key-input");
        if (inp) inp.focus();
    };
    const keyStatusBadge = $("key-status-badge");
    if (keyStatusBadge) {
        if (!keyStatusBadge.hasAttribute("aria-expanded")) {
            keyStatusBadge.setAttribute("aria-expanded", "false");
        }
        keyStatusBadge.addEventListener("click", toggleKeyPopover);
    }
    syncStandbySwitchButton(state.session);
    document.addEventListener("click", (event) => {
        const editor = $("keybar-editor") || $("key-popover");
        if (!editor || editor.hidden) {
            return;
        }
        const target = event.target;
        if (
            !editor.contains(target) &&
            (!keyStatusBadge || !keyStatusBadge.contains(target))
        ) {
            closeKeyPopover(false);
        }
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !event.defaultPrevented && dismissSweepyPanel()) event.preventDefault();
    });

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
            const nextRoles = [...(cfg.mate_roles || ["auto", "auto"])];
            nextIds[slot] = null;
            nextRoles[slot] = "auto";
            saveCmConfig({ mate_ids: nextIds, mate_roles: nextRoles });
        });
    }

    for (const [btnId, maxGrade] of [
        ["parent-auto-g1-btn", 100],
        ["parent-auto-g2-btn", 200],
        ["parent-auto-g3-btn", 300],
    ]) {
        const autoBtn = $(btnId);
        if (autoBtn) {
            autoBtn.addEventListener("click", () => autoSelectParentRaces(maxGrade));
        }
    }
    bindInlineConfirm($("parent-sched-clear-btn"), "Clear schedule", "Confirm clear?", 3000, () => {
        state.parentAutoNote = "";
        saveParentConfig({ race_schedule: {}, schedule_preset: "none" });
    });
    bindParentShop();
    const parentResetBtn = $("parent-filter-reset-btn");
    if (parentResetBtn) {
        parentResetBtn.addEventListener("click", () => {
            saveParentConfig({ filter_masks: [...PARENT_FULL_MASKS], filter_preset: "all" });
        });
    }
    const parentMatchBtn = $("parent-filter-match-uma-btn");
    if (parentMatchBtn) {
        parentMatchBtn.addEventListener("click", () => {
            const cfg = getParentConfig(state.session);
            const apts = getEffectiveParentAptitudes(state.session);
            if (apts.source === "manual") return;
            const minApt = Number(state.parentMinApt || 7);
            const nextMasks = [...cfg.filter_masks];
            let gMask = 0;
            for (let i = 0; i < 2; i += 1) {
                if ((apts.ground[i] || 1) >= minApt) gMask |= (1 << i);
            }
            let dMask = 0;
            for (let i = 0; i < 4; i += 1) {
                if ((apts.distance[i] || 1) >= minApt) dMask |= (1 << i);
            }
            if (gMask > 0) nextMasks[4] = gMask;
            if (dMask > 0) nextMasks[1] = dMask;
            if (apts.hasWire) {
                let sMask = 0;
                for (let i = 0; i < 4; i += 1) {
                    if ((apts.style[i] || 1) >= minApt) sMask |= (1 << i);
                }
                if (sMask > 0) nextMasks[3] = sMask;
            }
            if (nextMasks.every((m, idx) => Number(m) === Number(cfg.filter_masks[idx]))) {
                return;
            }
            saveParentConfig({ filter_masks: nextMasks });
        });
    }
    const parentSearch = $("parent-race-search");
    if (parentSearch) {
        parentSearch.addEventListener("input", (event) => {
            state.parentCalSearch = event.target.value || "";
            renderParentPanel(state.session);
        });
    }
    const parentSkillSearch = $("parent-skill-search");
    const parentSkillField = parentSkillSearch ? parentSkillSearch.closest(".parent-skill-search-field") : null;
    const parentSkillSuggest = $("parent-skill-suggest");
    if (parentSkillSearch) {
        parentSkillSearch.addEventListener("input", (event) => {
            state.parentSkillSearch = event.target.value || "";
            state.parentSkillFocused = true;
            state.parentSkillActiveIdx = -1;
            renderParentPanel(state.session);
        });
        parentSkillSearch.addEventListener("keydown", (event) => {
            if (!parentSkillSuggest || parentSkillSuggest.hidden) {
                if (event.key === "ArrowDown" && !state.parentSkillFocused) {
                    state.parentSkillFocused = true;
                    renderParentPanel(state.session);
                }
                return;
            }
            const opts = Array.from(parentSkillSuggest.querySelectorAll('[role="option"]')).filter((b) => !b.disabled);
            if (event.key === "Escape") {
                event.preventDefault();
                closeParentSkillSuggest(true);
                return;
            }
            if (event.key === "ArrowDown") {
                event.preventDefault();
                if (!opts.length) return;
                state.parentSkillActiveIdx = state.parentSkillActiveIdx < opts.length - 1 ? state.parentSkillActiveIdx + 1 : 0;
                syncParentSkillSuggestActive();
                return;
            }
            if (event.key === "ArrowUp") {
                event.preventDefault();
                if (!opts.length) return;
                state.parentSkillActiveIdx = state.parentSkillActiveIdx > 0 ? state.parentSkillActiveIdx - 1 : opts.length - 1;
                syncParentSkillSuggestActive();
                return;
            }
            if (event.key === "Enter") {
                const chosen = state.parentSkillActiveIdx >= 0
                    ? opts[state.parentSkillActiveIdx]
                    : (String(state.parentSkillSearch || "").trim() ? opts[0] : null);
                if (chosen) {
                    event.preventDefault();
                    chosen.click();
                }
            }
        });
    }
    const handleSuggestFocusIn = () => {
        if (!state.parentSkillFocused) {
            state.parentSkillFocused = true;
            renderParentPanel(state.session);
        }
    };
    const handleSuggestFocusOut = (event) => {
        const rel = event.relatedTarget;
        if (rel && ((parentSkillField && parentSkillField.contains(rel)) || (parentSkillSuggest && parentSkillSuggest.contains(rel)))) {
            return;
        }
        if (state.parentSkillFocused) {
            closeParentSkillSuggest(false);
            renderParentPanel(state.session);
        }
    };
    if (parentSkillField) {
        parentSkillField.addEventListener("focusin", handleSuggestFocusIn);
        parentSkillField.addEventListener("focusout", handleSuggestFocusOut);
    }
    if (parentSkillSuggest && (!parentSkillField || !parentSkillField.contains(parentSkillSuggest))) {
        parentSkillSuggest.addEventListener("focusin", handleSuggestFocusIn);
        parentSkillSuggest.addEventListener("focusout", handleSuggestFocusOut);
    }
    const repositionSuggest = () => {
        if (parentSkillSuggest && !parentSkillSuggest.hidden) {
            positionParentSkillSuggest();
        }
    };
    window.addEventListener("resize", repositionSuggest, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", repositionSuggest, { passive: true });
        window.visualViewport.addEventListener("scroll", repositionSuggest, { passive: true });
    }
    document.addEventListener("scroll", (event) => {
        if (parentSkillSuggest && !parentSkillSuggest.hidden && !parentSkillSuggest.contains(event.target)) {
            positionParentSkillSuggest();
        }
    }, { capture: true, passive: true });

    const parentDeckToggle = $("parent-deck-skills-toggle");
    if (parentDeckToggle) {
        parentDeckToggle.addEventListener("click", () => {
            state.parentDeckSkillsOpen = !state.parentDeckSkillsOpen;
            renderParentPanel(state.session);
        });
    }
    const parentEvSearch = $("parent-event-search");
    if (parentEvSearch) {
        parentEvSearch.addEventListener("input", (event) => {
            state.parentEvSearch = event.target.value || "";
            state.parentEvLimit = 24;
            renderParentPanel(state.session);
        });
    }
    const parentEvSkillOnly = $("parent-ev-skill-only-btn");
    if (parentEvSkillOnly) {
        parentEvSkillOnly.addEventListener("mousedown", suppressPointerFocus);
        parentEvSkillOnly.addEventListener("click", () => {
            state.parentEvSkillOnly = !state.parentEvSkillOnly;
            renderParentPanel(state.session);
        });
    }
    bindInlineConfirm($("parent-ev-clear-btn"), "Clear", "Confirm?", 3000, () => {
        saveParentConfig({ target_skills: [], event_locks: {} });
    });
    const parentModalBackdrop = $("parent-turn-modal");
    if (parentModalBackdrop) {
        parentModalBackdrop.addEventListener("click", (event) => {
            if (event.target === parentModalBackdrop) {
                closeParentTurnModal(true);
            }
        });
        parentModalBackdrop.addEventListener("keydown", (event) => {
            if (event.key !== "Tab" || parentModalBackdrop.hidden) return;
            const dialogBox = parentModalBackdrop.querySelector(".parent-modal");
            if (!dialogBox) return;
            const focusables = Array.from(
                dialogBox.querySelectorAll('button:not([disabled]):not([hidden]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
            ).filter((el) => el.offsetParent !== null);
            if (!focusables.length) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey) {
                if (document.activeElement === first || !dialogBox.contains(document.activeElement)) {
                    event.preventDefault();
                    last.focus();
                }
            } else if (document.activeElement === last || !dialogBox.contains(document.activeElement)) {
                event.preventDefault();
                first.focus();
            }
        });
    }
    const parentModalClose = $("parent-modal-close-btn");
    if (parentModalClose) {
        parentModalClose.addEventListener("click", () => closeParentTurnModal(true));
    }
    const parentModalClear = $("parent-modal-clear-btn");
    if (parentModalClear) {
        parentModalClear.addEventListener("click", () => {
            const running = Boolean(state.session && state.session.runner && state.session.runner.running === true);
            const t = state.parentModalTurn;
            if (!t || running) return;
            const cfg = getParentConfig(state.session);
            const nextSched = { ...(cfg.race_schedule || {}) };
            delete nextSched[String(t)];
            state.parentAutoNote = "";
            closeParentTurnModal(false);
            saveParentConfig({ race_schedule: nextSched });
            focusParentCalendarTurn(t);
        });
    }
    const parentModalCompat = $("parent-modal-compat-btn");
    if (parentModalCompat) {
        parentModalCompat.addEventListener("click", () => {
            state.parentModalCompatOnly = !state.parentModalCompatOnly;
            renderParentTurnModal(state.session);
        });
    }

    const turnLogWrap = $("turn-log-wrap");
    if (turnLogWrap) {
        turnLogWrap.addEventListener("scroll", syncTurnLogFade, { passive: true });
    }
    window.addEventListener("resize", () => {
        syncTurnLogFade();
        if (state.session) renderKeyStatus(state.session);
    }, { passive: true });

    const img = $("career-art-img");
    if (img) {
        img.addEventListener("load", fitPortraitToStage);
        img.addEventListener("error", () => {
            img.hidden = true;
            $("dashboard-book").dataset.hasTrainee = "0";
        });
    }
    const artVp = $("folio-showcase");
    if (artVp && typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => fitPortraitToStage());
        ro.observe(artVp);
    }
    window.addEventListener("resize", fitPortraitToStage, { passive: true });

    if (window.matchMedia && window.matchMedia("(hover: hover)").matches) {
        const goddessNames = ["darley", "godolphin", "byerley"];
        document.querySelectorAll(".gm-point").forEach((point, idx) => {
            const gName = goddessNames[idx];
            if (!gName) {
                return;
            }
            point.addEventListener("mouseenter", () => {
                document.body.dataset.goddessHover = gName;
            });
            point.addEventListener("mouseleave", () => {
                if (document.body.dataset.goddessHover === gName) {
                    delete document.body.dataset.goddessHover;
                }
            });
        });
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
                if (state.selectedMode === "ace_factory") renderCmPanel(state.session);
            }
        }
    } catch (_e) {
    }
}

async function init() {
    const startedAt = Date.now();
    const appShell = $("app");
    const loadingNode = $("loading-screen");
    if (appShell && loadingNode && !loadingNode.hidden) {
        appShell.inert = true;
    }
    const statusNode = document.querySelector(".loading-status");
    let phase = "Initializing";
    const loadingClock = setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        if (seconds >= 4 && statusNode) statusNode.textContent = phase + " · " + seconds + "s";
    }, 1000);
    try {
        bindStatic();
        bindUtilitiesEvents();
        loadPortraitManifest();
        let session = await refreshSession();
        const alreadySignedIn = session.logged_in;
        let restoreError = "";
        if (!session.logged_in) {
            const savedToken = readSteamToken();
            phase = savedToken ? "Restoring Steam session" : "Checking Steam session";
            if (statusNode) statusNode.textContent = phase;
            try {
                const restored = await api("/api/auth/restore", "POST", {
                    refresh_token: savedToken,
                    api_key: readBrainKey(),
                    device: readDeviceState(),
                }, 40000);
                adoptDeviceState(restored);
                if (restored && restored.logged_in) {
                    session = restored;
                    bumpSessionEpoch();
                    applySession(session);
                    markConnected();
                    state.lastFreshRefreshAt = Date.now();
                } else {
                    if (restored && restored.reason && restored.reason !== "no_saved_token") {
                        restoreError = String(restored.reason);
                    }
                    session = await refreshSession();
                }
            } catch (error) {
                restoreError = error.message;
                session = await refreshSession();
            }
        }
        phase = session.logged_in ? "Loading account" : "Opening sign-in";
        if (statusNode) statusNode.textContent = phase;
        session = await pushBrainKey(session);
        if (!session.logged_in) {
            const nextTab = defaultAuthTab(session);
            setAuthTab(nextTab, nextTab === "qr" && !restoreError);
            if (restoreError) showAuthError(restoreError);
        }
        startRunnerPolling();
        if (alreadySignedIn && !session.runner?.running && !session.dailies?.running) {
            refreshCareer();
        }
    } catch (error) {
        markDisconnected();
        showAuthError(`Session load failed: ${error.message}`);
    } finally {
        clearInterval(loadingClock);
        const remaining = 2000 - (Date.now() - startedAt);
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
        const busy = Boolean(state.session.runner?.running || state.dailies?.running);
        const cooldown = Date.now() < state.retryNotBeforeAt;
        if (!busy && !cooldown && (Date.now() - state.lastFreshRefreshAt) >= 60000) {
            refreshCareer();
        }
    }
});

const UTILITIES_FOLIOS = [
    { id: "ledger", panelId: "utilities-left-ledger", label: "Account" },
    { id: "veterans", panelId: "veterans", label: "Veterans" },
    { id: "dailies", panelId: "utilities-left-dailies", label: "Dailies" },
];

const DAILY_TASK_LABELS = {
    daily_races: "Daily Races",
    daily_legend_race: "Legend Race",
    club: "Club shoes",
    team_stadium: "Team Trials",
};

function fmtNum(val) {
    const n = Number(val || 0);
    if (!Number.isFinite(n)) {
        return "0";
    }
    return n.toLocaleString();
}

function formatDailyDuration(sec) {
    const total = Math.max(0, Math.round(Number(sec || 0)));
    if (total >= 60) {
        const mins = Math.floor(total / 60);
        const rem = total % 60;
        return `${mins}m ${String(rem).padStart(2, "0")}s`;
    }
    return `${total}s`;
}

function setBanner(id, text, kind) {
    const el = $(id);
    if (!el) {
        return;
    }
    if (!text) {
        el.style.display = "none";
        el.textContent = "";
        return;
    }
    el.className = kind === "error" ? "banner error" : "banner";
    el.style.display = "block";
    el.textContent = sanitizeText(text);
}

function renderUtilitiesPanel(session) {
    const panel = $("utilities-panel");
    if (!panel) {
        return;
    }
    const running = session?.runner?.running === true;
    if (running && state.utilitiesFolio === "dailies") state.utilitiesFolio = "ledger";
    const isVeterans = state.utilitiesFolio === "veterans";
    const isDailies = state.utilitiesFolio === "dailies";
    const utilBook = $("utilities-book");
    if (utilBook) {
        utilBook.dataset.utilFolio = state.utilitiesFolio;
    }
    const tabsHost = $("utilities-folio-tabs");
    if (tabsHost) {
        if (!tabsHost.childElementCount) {
            for (const f of UTILITIES_FOLIOS) {
                const btn = make("button", "sub-tab");
                btn.type = "button";
                btn.id = `util-tab-${f.id}`;
                btn.dataset.folio = f.id;
                btn.setAttribute("role", "tab");
                btn.setAttribute("aria-controls", f.panelId);
                btn.append(make("span", "folio-name", f.label));
                btn.addEventListener("click", () => {
                    if (btn.disabled) return;
                    if (state.utilitiesFolio !== f.id) {
                        setBanner("util-account-feedback", "", "");
                    }
                    state.utilitiesFolio = f.id;
                    renderUtilitiesPanel(state.session);
                    if (f.id === "dailies") {
                        fetchUtilitiesDailiesStatus();
                    }
                    if (window.SweepyArt && typeof window.SweepyArt.triggerFlare === "function") {
                        window.SweepyArt.triggerFlare(0.84, 0.5);
                    }
                });
                tabsHost.append(btn);
            }
            bindTablistKeys(tabsHost);
        }
        Array.from(tabsHost.children).forEach((btn, idx) => {
            const f = UTILITIES_FOLIOS[idx];
            if (!f) return;
            const active = state.utilitiesFolio === f.id;
            const disabled = running && f.id === "dailies";
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-selected", String(active));
            btn.tabIndex = active ? 0 : -1;
            btn.disabled = disabled;
            btn.title = disabled ? "Finish or stop the active career run to use Auto-Dailies" : "";
        });
    }
    const ledgerView = $("utilities-left-ledger");
    const dailiesView = $("utilities-left-dailies");
    if (ledgerView) {
        ledgerView.hidden = isDailies || isVeterans;
        $("veterans").hidden = !isVeterans;
        $("util-account-hero").hidden = isVeterans;
        if (isVeterans && state.selectedTab === "utilities") veteranDesk.load();
    }
    if (dailiesView) {
        dailiesView.hidden = !isDailies;
    }
    const refreshBtn = $("util-account-refresh-btn");
    if (refreshBtn) {
        refreshBtn.hidden = isDailies;
    }
    const badge = $("utilities-status-badge");
    if (badge) {
        badge.hidden = !isDailies;
    }
    renderUtilitiesAccount(session);
    renderUtilitiesDailies(session);
    updateCareerControls();
}

function patchUtilHero(host, cells) {
    const keys = cells.map((c) => c.key);
    const existing = Array.from(host.children);
    const sameKeys = existing.length === keys.length && existing.every((el, idx) => el.dataset.heroKey === keys[idx]);
    if (!sameKeys) {
        host.innerHTML = "";
        for (const c of cells) {
            const cell = make("div", c.isAccent ? "util-hero-cell is-accent" : "util-hero-cell");
            cell.dataset.heroKey = c.key;
            cell.append(make("span", "field-lbl", c.label));
            cell.append(make("strong", "util-hero-val", ""));
            const sub = make("span", "util-hero-sub", "");
            sub.hidden = true;
            cell.append(sub);
            if (c.retry) {
                const retryBtn = make("button", "text-btn util-offline-retry", "Retry");
                retryBtn.type = "button";
                retryBtn.addEventListener("click", () => {
                    const rf = $("util-account-refresh-btn");
                    if (rf && !rf.disabled) rf.click();
                });
                cell.append(retryBtn);
            }
            host.append(cell);
        }
    }
    Array.from(host.children).forEach((cell, idx) => {
        const c = cells[idx];
        if (!c) return;
        cell.classList.toggle("is-accent", Boolean(c.isAccent));
        const valEl = cell.querySelector(".util-hero-val");
        const valSig = `${c.value}|${c.denom || ""}`;
        if (valEl && valEl.dataset.sig !== valSig) {
            valEl.dataset.sig = valSig;
            valEl.replaceChildren(document.createTextNode(String(c.value)));
            if (c.denom) {
                valEl.append(make("span", "util-denom", c.denom));
            }
        }
        const subEl = cell.querySelector(".util-hero-sub");
        if (subEl) {
            subEl.hidden = !c.sub;
            if (subEl.textContent !== (c.sub || "")) {
                subEl.textContent = c.sub || "";
            }
        }
    });
}

function patchUtilLedger(dl, rows) {
    const keys = rows.map((r) => r.label);
    const existing = Array.from(dl.children);
    const sameKeys = existing.length === keys.length && existing.every((el, idx) => el.dataset.rowKey === keys[idx]);
    if (!sameKeys) {
        dl.innerHTML = "";
        for (const r of rows) {
            const row = make("div", "util-dl-row");
            row.dataset.rowKey = r.label;
            const dt = make("dt");
            dt.append(make("span", "util-dt-label", r.label));
            const note = make("span", "util-dt-note", "");
            note.hidden = true;
            dt.append(note);
            const dd = make("dd");
            row.append(dt, dd);
            dl.append(row);
        }
    }
    Array.from(dl.children).forEach((row, idx) => {
        const r = rows[idx];
        if (!r) return;
        const noteEl = row.querySelector(".util-dt-note");
        if (noteEl) {
            const cleanNote = r.dtNote ? sanitizeText(r.dtNote) : "";
            noteEl.hidden = !cleanNote;
            const formatted = cleanNote ? `· ${cleanNote}` : "";
            if (noteEl.textContent !== formatted) {
                noteEl.textContent = formatted;
            }
            if (noteEl.title !== cleanNote) {
                noteEl.title = cleanNote;
            }
        }
        const dd = row.querySelector("dd");
        if (dd) {
            dd.className = r.isGold ? "is-gold" : "";
            const valSig = `${r.value}|${r.denom || ""}`;
            if (dd.dataset.sig !== valSig) {
                dd.dataset.sig = valSig;
                dd.replaceChildren(document.createTextNode(String(r.value)));
                if (r.denom) {
                    dd.append(make("span", "util-denom", r.denom));
                }
            }
        }
    });
}

function patchUtilShoes(host, shoes) {
    const defs = [
        ["Sprint", "sprint"],
        ["Mile", "mile"],
        ["Medium", "medium"],
        ["Long", "long"],
        ["Dirt", "dirt"],
    ];
    if (host.childElementCount !== defs.length) {
        host.innerHTML = "";
        for (const [label, key] of defs) {
            const item = make("div", "util-shoe-item");
            item.dataset.shoeKey = key;
            item.append(make("span", "util-shoe-label", label));
            item.append(make("strong", "util-shoe-val", "0"));
            host.append(item);
        }
    }
    Array.from(host.children).forEach((item, idx) => {
        const def = defs[idx];
        if (!def) return;
        const valEl = item.querySelector(".util-shoe-val");
        const nextVal = fmtNum(shoes[def[1]]);
        if (valEl && valEl.textContent !== nextVal) {
            valEl.textContent = nextVal;
        }
    });
}

function renderUtilitiesAccount(session) {
    const heroHost = $("util-account-hero");
    const raceDl = $("util-race-stock");
    const leftDl = $("util-ledger-left");
    const shoesHost = $("util-shoes-grid");
    if (!heroHost || !raceDl || !leftDl || !shoesHost) {
        return;
    }
    const stockPane = document.querySelector("#utilities-left-ledger .util-pane-stock");
    const acc = (session && session.account) || {};
    const s = (session && session.account_summary) || acc.summary || null;
    if (!s) {
        if (stockPane) stockPane.hidden = true;
        raceDl.replaceChildren();
        leftDl.replaceChildren();
        shoesHost.replaceChildren();
        patchUtilHero(heroHost, [
            { key: "offline", label: "ACCOUNT", value: "OFFLINE", sub: "Account data unavailable.", isAccent: false, retry: true },
        ]);
        return;
    }
    if (stockPane) stockPane.hidden = false;
    const tp = s.tp || { current: 0, max: 100 };
    const rp = s.rp || { current: 0, max: 5 };
    const counts = s.counts || {};
    const vetMax = Number(counts.veterans_max || 0);

    patchUtilHero(heroHost, [
        {
            key: "carats",
            label: "CARATS",
            value: fmtNum(s.carats_total),
            sub: `${fmtNum(s.carats_free)} free · ${fmtNum(s.carats_paid)} paid`,
            isAccent: true,
        },
        { key: "monies", label: "MONIES", value: fmtNum(s.monies), sub: "", isAccent: false },
        { key: "support_pts", label: "SUPPORT PTS", value: fmtNum(s.support_points), sub: "", isAccent: false },
        {
            key: "veterans",
            label: "VETERANS",
            value: fmtNum(counts.veterans),
            denom: vetMax > 0 ? ` / ${fmtNum(vetMax)}` : "",
            sub: `${fmtNum(counts.trainees)} trainees · ${fmtNum(counts.supports)} cards`,
            isAccent: false,
        },
    ]);

    patchUtilLedger(leftDl, [
        { label: "Friend points", value: fmtNum(s.friend_points), dtNote: "", isGold: false },
        {
            label: "Club points",
            value: fmtNum(s.club_points),
            dtNote: counts.club_name ? sanitizeText(counts.club_name) : (counts.club_id > 0 ? `Club ${counts.club_id}` : "No club"),
            isGold: false,
        },
        { label: "Goddess Statues", value: fmtNum(s.goddess_statues), dtNote: "", isGold: false },
        { label: "Alarm Clocks", value: fmtNum(s.clocks), dtNote: "", isGold: false },
        { label: "Toughness 30", value: fmtNum(s.toughness_30), dtNote: "", isGold: false },
        { label: "Carrot Jelly", value: fmtNum(s.carrot_jelly), dtNote: "", isGold: false },
        { label: "Mini Carrot Jelly", value: fmtNum(s.carrot_jelly_mini), dtNote: "", isGold: false },
        { label: "Parfaits", value: fmtNum(s.parfaits), dtNote: "", isGold: false },
    ]);

    const raceRows = [
        {
            label: "TP",
            value: fmtNum(tp.current),
            denom: ` / ${fmtNum(tp.max)}`,
            dtNote: "",
            isGold: Number(tp.current || 0) >= Number(tp.max || 100),
        },
        {
            label: "RP",
            value: fmtNum(rp.current),
            denom: ` / ${fmtNum(rp.max)}`,
            dtNote: "",
            isGold: false,
        },
        { label: "Daily Races", value: fmtNum(s.daily_race_tickets), dtNote: "", isGold: false },
        {
            label: "Legend Race",
            value: fmtNum(s.daily_legend_tickets),
            denom: Number(s.legend_race_tickets || 0) > 0 ? ` (+${fmtNum(s.legend_race_tickets)} event)` : "",
            dtNote: "",
            isGold: false,
        },
        { label: "Trainee tickets", value: fmtNum(s.trainee_tickets), dtNote: "", isGold: false },
        { label: "Support tickets", value: fmtNum(s.support_tickets), dtNote: "", isGold: false },
    ];
    if (counts.team_class > 0) {
        raceRows.push({
            label: "Team Trials",
            value: `Class ${counts.team_class}`,
            dtNote: `Best ${fmtNum(counts.team_best_point)}`,
            isGold: false,
        });
    }
    if (s.unread_presents !== null && s.unread_presents !== undefined) {
        raceRows.push({
            label: "Presents",
            value: fmtNum(s.unread_presents),
            dtNote: Number(s.unread_presents) > 0 ? "Unclaimed" : "",
            isGold: Number(s.unread_presents) > 0,
        });
    }
    patchUtilLedger(raceDl, raceRows);
    patchUtilShoes(shoesHost, s.shoes || {});
}

function readDailiesConfigForm() {
    const cfg = {};
    const humanBtn = $("util-dailies-humanize-btn");
    if (humanBtn) {
        cfg.humanize_timings = humanBtn.getAttribute("aria-checked") !== "false";
    }
    const ridSel = $("util-daily-race-select");
    if (ridSel) {
        cfg.daily_race_id = Number(ridSel.value || 4);
    }
    const shoeSel = $("util-club-shoe-select");
    if (shoeSel) {
        cfg.club_shoe_id = Number(shoeSel.value || 1);
    }
    const ttStr = $("util-tt-strength");
    if (ttStr) {
        cfg.tt_opponent_strength = Math.max(1, Math.min(3, Number(ttStr.value || 2)));
    }
    cfg.daily_legend_race_id = Number($("util-legend-select").value);
    return cfg;
}

function paintDailiesHumanize(on) {
    const btn = $("util-dailies-humanize-btn");
    if (!btn) {
        return;
    }
    const enabled = Boolean(on);
    btn.setAttribute("aria-checked", String(enabled));
    btn.classList.toggle("is-on", enabled);
    let stateNode = btn.querySelector(".toggle-state");
    if (!stateNode) {
        stateNode = make("span", "toggle-state", enabled ? "On" : "Off");
        stateNode.setAttribute("aria-hidden", "true");
        btn.append(stateNode);
    } else {
        stateNode.textContent = enabled ? "On" : "Off";
    }
}

const DAILY_STEPS = {
    "load/index": "Refreshing account",
    "daily_race/index": "Checking tickets",
    "daily_race_skip/race_skip": "Running daily races",
    "daily_legend_race/index": "Checking tickets",
    "daily_legend_race/race_entry": "Entering race",
    "daily_legend_race/reflect_item_effect": "Preparing racer",
    "daily_legend_race/race_start": "Starting race",
    "daily_legend_race/resume": "Checking race status",
    "daily_legend_race/replay_check": "Collecting result",
    "circle/room_enter": "Checking shoe requests",
    "circle_item_request/receive": "Collecting shoes",
    "circle_item_request/donate": "Donating shoes",
    "circle_chat/send_item_request": "Requesting shoes",
    "team_stadium/index": "Checking RP",
    "team_stadium/opponent_list": "Finding opponent",
    "team_stadium/decide_frame_order": "Setting race order",
    "team_stadium/start": "Starting match",
    "team_stadium/replay_check": "Settling round",
    "team_stadium/all_race_end": "Collecting match result",
};

function renderDailyProgress(d) {
    const host = $("util-daily-progress");
    if (!host) return;
    host.hidden = !d.running;
    if (!d.running) return;
    const step = d.step || "";
    const key = step.split("/")[0];
    const task = key.startsWith("circle") ? "club" : key === "daily_race" || key === "daily_race_skip" ? "daily_races" : key;
    const last = d.history?.at(-1);
    const label = DAILY_TASK_LABELS[task] || (step ? "Account" : DAILY_TASK_LABELS[last?.task]);
    const detail = task === "team_stadium" ? d.match : "";
    const action = DAILY_STEPS[step] || (step ? "Preparing" : sanitizeText(d.last_action || ""));
    const remaining = Math.ceil(d.delay_sec - d.step_sec);
    const waiting = Math.max(0, Math.floor(d.step_sec - d.delay_sec));
    let statusLine = "";
    if (remaining > 0) {
        statusLine = action ? `${action} in ${remaining}s` : `Starting in ${remaining}s`;
    } else if (waiting >= 15) {
        statusLine = [action, `Waiting ${waiting}s for game`].filter(Boolean).join(" · ");
    } else if (waiting > 0) {
        statusLine = [action, `${waiting}s`].filter(Boolean).join(" · ");
    } else {
        statusLine = action;
    }
    host.classList.toggle("is-waiting", waiting >= 15);
    host.replaceChildren(
        make("strong", "", [label, detail].filter(Boolean).join(" · ") || "Starting"),
        make("span", "", statusLine)
    );
}

function syncCustomSelect(select, opts) {
    if (!select) return;
    const trigger = select.nextElementSibling;
    if (!trigger || trigger.tagName !== "BUTTON") return;
    const options = opts || {};
    const opt = select.selectedOptions && select.selectedOptions[0];
    const valueText = sanitizeText(opt ? opt.textContent : (options.emptyText || "Unavailable"));
    const isLegend = Boolean(options.isLegend || select.id === "util-legend-select");
    const stamp = `${select.value}|${valueText}|${isLegend && select.selectedIndex >= 0 ? "1" : "0"}`;
    if (trigger.dataset.value !== stamp) {
        trigger.dataset.value = stamp;
        trigger.textContent = valueText;
        if (isLegend && select.selectedIndex >= 0) {
            addLegendIcon(trigger, valueText);
        }
    }
    if (trigger.hasAttribute("title")) {
        trigger.removeAttribute("title");
    }
    const labelBase = select.getAttribute("aria-label")
        || (select.closest("label") && select.closest("label").firstChild ? select.closest("label").firstChild.textContent.trim() : "");
    trigger.setAttribute("aria-label", labelBase ? `${labelBase}, ${valueText}` : valueText);
    const forceDisabled = options.disabled !== undefined ? Boolean(options.disabled) : Boolean(select.disabled);
    trigger.disabled = !select.options.length || forceDisabled;
}

function renderUtilitiesDailies(session) {
    updateCareerControls();
    const d = state.dailies || (session && session.dailies) || {};
    const cfg = state.dailiesConfig || d.config || (session && session.dailies_config) || {};
    const dailiesRunning = Boolean(d.running);
    const careerRunning = Boolean(session && session.runner && session.runner.running === true);

    const badge = $("utilities-status-badge");
    if (badge) {
        const st = String(d.status || "idle").toLowerCase();
        const isFinished = !dailiesRunning && (st === "finished" || d.finished === true);
        const failed = Object.values(d.results || {}).some((result) => result.ok === false);
        const isErrStatus = st === "error" || st === "errors";
        badge.textContent = dailiesRunning ? "RUNNING" : (isFinished ? (failed ? "ERROR" : "FINISHED") : (isErrStatus ? "ERROR" : st.toUpperCase()));
        badge.className = "status-mark " + (dailiesRunning ? "is-running" : (isFinished && failed ? "is-error" : isFinished ? "is-finished" : (isErrStatus ? "is-error" : "is-idle")));
    }

    paintDailiesHumanize(cfg.humanize_timings !== false);
    $("util-dailies-humanize-btn").disabled = dailiesRunning || careerRunning || state.dailiesPending;
    const ridSel = $("util-daily-race-select");
    if (ridSel && document.activeElement !== ridSel) {
        ridSel.value = String(cfg.daily_race_id || 4);
    }
    const shoeSel = $("util-club-shoe-select");
    if (shoeSel && document.activeElement !== shoeSel) {
        shoeSel.value = String(cfg.club_shoe_id || 1);
    }
    const ttStr = $("util-tt-strength");
    if (ttStr && document.activeElement !== ttStr) {
        ttStr.value = String(cfg.tt_opponent_strength || 2);
    }
    const legend = $("util-legend-select");
    const tasks = session?.daily_tasks;
    for (const input of document.querySelectorAll("[data-daily-task]")) {
        const unavailable = Boolean(tasks && !tasks.includes(input.dataset.dailyTask));
        input.disabled = unavailable || dailiesRunning || careerRunning || state.dailiesPending;
        input.closest(".daily-task").hidden = unavailable;
    }
    const races = session?.daily_legends || [];
    if (legend.options.length !== races.length || races.some((r, i) => legend.options[i].value !== String(r.id) || legend.options[i].text !== r.name)) {
        legend.length = 0;
        for (const race of races) {
            legend.add(new Option(sanitizeText(race.name), String(race.id)));
        }
    }
    legend.value = String(cfg.daily_legend_race_id || 10026);
    if (legend.selectedIndex < 0) legend.value = "10026";
    const controlsLocked = dailiesRunning || careerRunning || state.dailiesPending;
    for (const select of document.querySelectorAll(".daily-task select")) {
        syncCustomSelect(select, { disabled: controlsLocked, isLegend: select === legend });
    }
    const picker = $("daily-picker");
    if ((careerRunning || dailiesRunning) && state.utilitiesFolio === "dailies" && picker && picker.open) {
        picker.close();
    }

    const balances = session?.account_summary;
    for (const [key, amount] of [["daily_races", balances?.daily_race_tickets], ["daily_legend_race", balances?.daily_legend_tickets], ["team_stadium", balances?.rp?.current]]) {
        const label = document.querySelector(`[data-daily-task="${key}"]`)?.closest("label");
        if (!label) continue;
        let quantity = label.querySelector(".daily-balance");
        if (amount == null) {
            quantity?.remove();
            continue;
        }
        if (!quantity) {
            quantity = make("small", "daily-balance");
            label.append(quantity);
        }
        quantity.textContent = amount + (key === "team_stadium" ? " RP" : " left");
        quantity.title = key === "team_stadium" ? "RP left" : "Tickets left";
    }
    const stopBtn = $("util-dailies-stop-btn");
    if (stopBtn) {
        stopBtn.hidden = !dailiesRunning;
        $("util-dailies-run-selected-btn").hidden = dailiesRunning;
        stopBtn.disabled = !dailiesRunning || state.dailiesPending;
    }
    renderDailyProgress(d);
    const resultEntries = Object.entries(d.results || {}).filter(([task]) => DAILY_TASK_LABELS[task]);
    const summaryMeta = $("util-dailies-summary-meta");
    if (summaryMeta) {
        const resCount = resultEntries.length;
        if (dailiesRunning) {
            const seconds = Math.floor(d.elapsed_sec || 0);
            summaryMeta.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
        } else if (resCount > 0) {
            const failCount = resultEntries.filter(([, info]) => info && info.ok === false).length;
            const okCount = resCount - failCount;
            const dur = d.elapsed_sec ? formatDailyDuration(d.elapsed_sec) : "";
            if (failCount > 0) {
                const bits = [];
                if (okCount > 0) bits.push(`${okCount} ok`);
                bits.push(`${failCount} failed`);
                if (dur) bits.push(dur);
                summaryMeta.textContent = bits.join(" · ");
            } else {
                const cWord = resCount === 1 ? "task" : "tasks";
                summaryMeta.textContent = dur ? `${resCount} ${cWord} · ${dur}` : `${resCount} ${cWord}`;
            }
        } else {
            summaryMeta.textContent = "";
        }
    }
    const rawDailyErr = d.error ? sanitizeText(d.error) : "";
    const dupTaskErr = Boolean(rawDailyErr && resultEntries.some(([, info]) => {
        if (!info || info.ok !== false) return false;
        const sum = sanitizeText(info.summary || "");
        return Boolean(sum && (sum === rawDailyErr || rawDailyErr.includes(sum) || sum.includes(rawDailyErr)));
    }));
    setBanner("util-dailies-error", dupTaskErr ? "" : rawDailyErr, "error");

    const resultsHost = $("util-dailies-results");
    if (resultsHost) {
        resultsHost.innerHTML = "";
        resultsHost.closest(".util-pane-log").hidden = !resultEntries.length && !dailiesRunning;
        for (const [task, info] of resultEntries) {
            const isFail = Boolean(info && info.ok === false);
            const row = make("div", `util-result-row${isFail ? " is-err" : ""}`);
            row.append(make("span", "util-result-name", DAILY_TASK_LABELS[task] || task));
            const sumText = sanitizeText((info && info.summary) || "");
            const sumEl = make("span", "util-result-summary");
            if (isFail && !/^failed\b/i.test(sumText)) {
                sumEl.append(make("span", "util-result-status", "Failed"));
                if (sumText) sumEl.append(" · ", document.createTextNode(sumText));
            } else {
                sumEl.textContent = sumText;
            }
            row.append(sumEl);
            resultsHost.append(row);
        }
    }
}

function applyDailies(snapshot, started = false) {
    if (!state.session?.logged_in || !snapshot) return;
    const wasRunning = state.dailies?.running;
    state.session.dailies = state.dailies = snapshot;
    renderUtilitiesDailies(state.session);
    if (snapshot.running) {
        ensureDailiesPolling();
    } else {
        stopDailiesPolling();
        if (wasRunning || started) {
            bumpSessionEpoch();
            if (snapshot.status === "stopped") refreshCareer();
            else refreshSession().catch(() => markDisconnected());
        }
    }
}

async function fetchUtilitiesDailiesStatus() {
    if (!state.session?.logged_in || state.dailiesPollInFlight || state.dailiesPending) return;
    const previous = state.dailies;
    state.dailiesPollInFlight = true;
    try {
        const res = await api("/api/utilities/dailies", "GET", null, 6000);
        if (previous === state.dailies && !state.dailiesPending) applyDailies(res.dailies);
    } catch (_e) {
        if (state.dailies?.running) {
            const badge = $("utilities-status-badge");
            if (badge) {
                badge.textContent = "RECONNECTING";
                badge.className = "status-mark is-idle is-waiting";
            }
            const prog = $("util-daily-progress");
            if (prog) {
                prog.classList.add("is-waiting");
                prog.replaceChildren(
                    make("strong", "", "Reconnecting"),
                    make("span", "", "No update from Sweepy. Retrying…")
                );
            }
        }
    } finally {
        state.dailiesPollInFlight = false;
    }
}

function ensureDailiesPolling() {
    if (state.dailiesTimer) {
        return;
    }
    state.dailiesTimer = setInterval(() => {
        fetchUtilitiesDailiesStatus();
    }, 1000);
}

function stopDailiesPolling() {
    if (state.dailiesTimer) {
        clearInterval(state.dailiesTimer);
        state.dailiesTimer = null;
    }
}

async function saveDailiesConfigPatch(patch) {
    const cfg = Object.assign(readDailiesConfigForm(), patch || {});
    state.dailiesConfig = cfg;
    renderUtilitiesDailies(state.session);
    const save = (state.dailiesSave || Promise.resolve()).then(async () => {
        if (cfg !== state.dailiesConfig) return;
        try {
            const res = await api("/api/utilities/dailies/config", "POST", { config: cfg });
            if (cfg === state.dailiesConfig && res.dailies_config) {
                state.dailiesConfig = res.dailies_config;
                renderUtilitiesDailies(state.session);
            }
        } catch (error) {
            if (cfg === state.dailiesConfig) {
                setBanner("util-dailies-error", `Config save failed: ${error.message}`, "error");
            }
        }
    });
    state.dailiesSave = save;
    await save;
    if (state.dailiesSave === save) state.dailiesSave = null;
}

function selectedDailyTasksFromUi() {
    const nodes = document.querySelectorAll("[data-daily-task]");
    const out = [];
    for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].checked && !nodes[i].disabled) {
            out.push(String(nodes[i].dataset.dailyTask || ""));
        }
    }
    return out;
}

async function triggerDailiesRun() {
    if (state.dailiesPending || state.dailies?.running || state.careerStarting || state.careerStopping || state.careerRefreshing ||
        !state.session?.logged_in || state.session.runner?.running) return;
    const tasks = selectedDailyTasksFromUi();
    if (tasks.length === 0) {
        setBanner("util-dailies-error", "Select a task.", "error");
        return;
    }
    const cfg = readDailiesConfigForm();
    setBanner("util-dailies-error", "", "");
    await sendDailiesCommand("run", { tasks, config: cfg });
}

async function sendDailiesCommand(command, payload) {
    if (state.dailiesPending) return;
    state.dailiesPending = true;
    renderUtilitiesDailies(state.session);
    try {
        if (command === "run" && state.dailiesSave) await state.dailiesSave;
        if (!state.session?.logged_in) {
            state.dailiesPending = false;
            return;
        }
        const res = await api(`/api/utilities/dailies/${command}`, "POST", payload);
        state.dailiesPending = false;
        applyDailies(res.dailies, command === "run");
    } catch (error) {
        state.dailiesPending = false;
        renderUtilitiesDailies(state.session);
        setBanner("util-dailies-error", error.message, "error");
        fetchUtilitiesDailiesStatus();
    }
}

function addLegendIcon(button, name) {
    const icon = make("img", "legend-icon");
    icon.alt = "";
    icon.src = `/assets/sweepy_art/legend_${slugifyPortraitName(name)}.webp`;
    icon.onerror = () => icon.remove();
    button.prepend(icon);
}

function bindUtilitiesPicker() {
    const dialog = $("daily-picker");
    const search = $("daily-search");
    const list = $("daily-options");
    const empty = $("daily-no-results");
    if (!dialog || !search || !list || !empty) return;
    let anchor = null;

    function highlightChoiceText(span, fullText, query) {
        span.replaceChildren();
        if (!query) {
            span.textContent = fullText;
            return;
        }
        const lower = fullText.toLowerCase();
        const at = lower.indexOf(query);
        if (at === -1) {
            span.textContent = fullText;
            return;
        }
        span.append(
            document.createTextNode(fullText.slice(0, at)),
            make("mark", "", fullText.slice(at, at + query.length)),
            document.createTextNode(fullText.slice(at + query.length))
        );
    }

    function positionPicker() {
        if (!dialog.open || !anchor) return;
        const rect = anchor.getBoundingClientRect();
        const view = window.visualViewport;
        const viewTop = view ? view.offsetTop : 0;
        const viewLeft = view ? view.offsetLeft : 0;
        const viewW = view ? view.width : window.innerWidth;
        const viewH = view ? view.height : window.innerHeight;
        const viewRight = viewLeft + viewW;
        const viewBottom = viewTop + viewH;
        const topbar = document.querySelector(".topbar");
        const tbRect = topbar ? topbar.getBoundingClientRect() : null;
        const topbarBottom = tbRect && tbRect.height > 0 && tbRect.bottom > 0 ? tbRect.bottom : 0;
        const safeTop = Math.max(viewTop + 8, topbarBottom + 4);
        if (rect.bottom <= topbarBottom || rect.top >= viewBottom || (rect.width === 0 && rect.height === 0)) {
            dialog.close();
            return;
        }
        const minWidth = search.hidden ? 176 : 228;
        const maxWidth = Math.max(160, viewW - 16);
        const width = Math.min(maxWidth, Math.max(minWidth, Math.ceil(rect.width)));
        dialog.style.width = width + "px";

        const pane = anchor.closest(".util-pane");
        const rightBound = pane ? Math.min(viewRight - 8, pane.getBoundingClientRect().right) : (viewRight - 8);
        const onRightHalf = (rect.left + rect.width * 0.5) > (viewLeft + viewW * 0.5);
        let left = (onRightHalf || rect.left + width > rightBound)
            ? (rect.right - width)
            : rect.left;
        left = Math.max(viewLeft + 8, Math.min(left, viewRight - width - 8));
        dialog.style.left = Math.round(left) + "px";

        const availBelow = Math.max(0, viewBottom - rect.bottom - 12);
        const availAbove = Math.max(0, rect.top - safeTop - 4);
        const up = availBelow < 220 && availAbove > availBelow;
        const totalAvail = Math.max(0, viewBottom - safeTop - 16);
        const preferred = up ? availAbove : availBelow;
        const maxH = Math.min(totalAvail, Math.max(preferred, Math.min(120, totalAvail)));
        dialog.style.maxHeight = Math.floor(maxH) + "px";

        const h = dialog.offsetHeight;
        let top = up ? (rect.top - h - 4) : (rect.bottom + 4);
        if (top + h > viewBottom - 8) {
            top = viewBottom - h - 8;
        }
        if (top < safeTop) {
            top = safeTop;
        }
        dialog.style.top = Math.round(top) + "px";
    }

    window.addEventListener("resize", positionPicker, { passive: true });
    window.visualViewport?.addEventListener("resize", positionPicker, { passive: true });
    window.visualViewport?.addEventListener("scroll", positionPicker, { passive: true });
    document.addEventListener("scroll", (event) => {
        if (dialog.open && !dialog.contains(event.target)) positionPicker();
    }, { capture: true, passive: true });
    document.addEventListener("pointerdown", (event) => {
        if (dialog.open && !dialog.contains(event.target) && (!anchor || !anchor.contains(event.target))) dialog.close();
    });
    document.addEventListener("focusin", (event) => {
        if (dialog.open && !dialog.contains(event.target) && event.target !== anchor) dialog.close();
    });
    dialog.onclose = () => {
        if (!dialog.open) {
            if (anchor) anchor.setAttribute("aria-expanded", "false");
            state.pickerAnchor = null;
        }
    };
    search.oninput = () => {
        const query = search.value.trim().toLowerCase();
        for (const row of list.children) {
            const labelStr = row.dataset.label || row.textContent;
            const detailStr = row.dataset.detail || "";
            const matched = (labelStr + " " + detailStr).toLowerCase().includes(query);
            row.hidden = !matched;
            const span = row.querySelector("span");
            if (span && matched) highlightChoiceText(span, labelStr, query);
        }
        const count = list.querySelectorAll("button:not([hidden])").length;
        empty.hidden = count > 0;
        positionPicker();
        list.scrollTop = 0;
    };
    dialog.onkeydown = (event) => {
        const rows = [...list.querySelectorAll("button:not([hidden])")];
        const index = rows.indexOf(document.activeElement);
        if (event.key === "Tab") {
            event.preventDefault();
            const returnTo = anchor;
            dialog.close();
            if (returnTo) returnTo.focus({ preventScroll: true });
            return;
        }
        if (event.key === "Enter" && event.target === search) {
            event.preventDefault();
            if (rows.length) rows[0].click();
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            const returnTo = anchor;
            dialog.close();
            if (returnTo) returnTo.focus({ preventScroll: true });
            return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!rows.length) return;
            if (index === -1) {
                const firstOrLast = event.key === "ArrowDown" ? rows[0] : rows[rows.length - 1];
                if (firstOrLast) firstOrLast.focus();
                return;
            }
            const next = index + (event.key === "ArrowDown" ? 1 : -1);
            if (next < 0 && !search.hidden) {
                search.focus();
            } else {
                rows[(next + rows.length) % rows.length]?.focus();
            }
        }
    };
    for (const select of document.querySelectorAll(".daily-task select, #veterans select")) {
        const trigger = make("button", "line-select");
        const wrapLabel = select.closest("label");
        const label = select.getAttribute("aria-label")
            || (wrapLabel && wrapLabel.firstChild ? wrapLabel.firstChild.textContent.trim() : "");
        trigger.type = "button";
        if (select.id) {
            trigger.id = `${select.id}-trigger`;
            for (const explicitLbl of document.querySelectorAll(`label[for="${select.id}"]`)) {
                explicitLbl.htmlFor = trigger.id;
            }
        }
        trigger.setAttribute("aria-haspopup", "dialog");
        trigger.setAttribute("aria-controls", dialog.id);
        trigger.setAttribute("aria-expanded", "false");
        select.hidden = true;
        select.after(trigger);
        if (wrapLabel) {
            wrapLabel.addEventListener("click", (event) => {
                if (event.target === trigger || trigger.contains(event.target)) return;
                event.preventDefault();
                if (!trigger.disabled) {
                    trigger.focus({ preventScroll: true });
                    trigger.click();
                }
            });
        }
        trigger.onclick = () => {
            if (dialog.open) {
                const same = anchor === trigger;
                dialog.close();
                if (same) return;
            }
            anchor?.setAttribute("aria-expanded", "false");
            anchor = trigger;
            state.pickerAnchor = trigger;
            trigger.setAttribute("aria-expanded", "true");
            dialog.setAttribute("aria-label", label);
            search.hidden = !["util-legend-select", "vet-target", "vet-spark"].includes(select.id);
            const kind = select.id === "vet-spark" ? "spark" : select.id === "vet-target" ? "trainee" : "opponent";
            search.setAttribute("aria-label", "Find " + kind);
            empty.textContent = "No matching " + kind + "s";
            search.value = "";
            empty.hidden = true;
            list.replaceChildren();
            for (const option of select.options) {
                const [rawName, rawDetail] = option.textContent.split(" · ");
                const name = sanitizeText(rawName);
                const detail = rawDetail ? sanitizeText(rawDetail) : "";
                const row = make("button", "daily-choice");
                row.type = "button";
                row.dataset.label = name;
                row.dataset.detail = detail;
                row.setAttribute("aria-pressed", String(option.selected));
                row.append(make("span", "", name));
                if (select.id === "util-legend-select") addLegendIcon(row, name);
                if (select.id === "vet-target" && option.value) veteranDesk.addIcon(row, option.value);
                if (detail) row.append(make("small", "", detail));
                row.onclick = () => {
                    dialog.close();
                    trigger.focus({ preventScroll: true });
                    if (option.selected) return;
                    select.value = option.value;
                    select.dispatchEvent(new Event("change"));
                };
                list.append(row);
            }
            const current = list.querySelector('[aria-pressed="true"]');
            dialog.show();
            positionPicker();
            if (!search.hidden && window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
                search.focus({ preventScroll: true });
            } else if (current) {
                current.focus({ preventScroll: true });
            } else if (!search.hidden) {
                search.focus({ preventScroll: true });
            }
            if (current) {
                list.scrollTop = Math.max(0, current.offsetTop - list.clientHeight / 2);
            }
        };
    }
}

function bindUtilitiesEvents() {
    bindUtilitiesPicker();
    veteranDesk.bind();
    const refreshBtn = $("util-account-refresh-btn");
    if (refreshBtn) {
        const flashUpdated = () => {
            const now = new Date();
            const hh = String(now.getHours()).padStart(2, "0");
            const mm = String(now.getMinutes()).padStart(2, "0");
            refreshBtn.dataset.refreshedTitle = `Refreshed ${hh}:${mm}`;
            refreshBtn.title = refreshBtn.dataset.refreshedTitle;
            refreshBtn.textContent = "Updated";
            clearTimeout(state.utilRefreshFlashTimer);
            state.utilRefreshFlashTimer = setTimeout(() => {
                state.utilRefreshFlashTimer = null;
                if (!state.careerRefreshing && refreshBtn.textContent === "Updated") {
                    refreshBtn.textContent = "Refresh";
                }
            }, 1800);
        };
        refreshBtn.addEventListener("click", async () => {
            if (refreshBtn.disabled) return;
            clearTimeout(state.utilRefreshFlashTimer);
            state.utilRefreshFlashTimer = null;
            refreshBtn.disabled = true;
            refreshBtn.textContent = "Refreshing…";
            setBanner("util-account-feedback", "", "");
            let flashed = false;
            try {
                if (state.utilitiesFolio === "veterans") {
                    await veteranDesk.load(true);
                    const vetNotice = $("vet-notice");
                    const hadErr = Boolean(vetNotice && vetNotice.textContent && vetNotice.textContent.toLowerCase().includes("load veterans"));
                    if (!hadErr) {
                        flashUpdated();
                        flashed = true;
                    }
                    return;
                }
                const res = await refreshCareer();
                if (res && res.ok) {
                    flashUpdated();
                    flashed = true;
                } else if (!res || !res.skipped) {
                    const errMsg = (res && res.error)
                        || (state.session && state.session.refresh_error ? String(state.session.refresh_error) : "Couldn’t refresh account.");
                    setBanner("util-account-feedback", errMsg, "error");
                }
            } catch (error) {
                setBanner("util-account-feedback", `Refresh failed: ${error.message}`, "error");
            } finally {
                if (!flashed) {
                    refreshBtn.textContent = "Refresh";
                }
                updateCareerControls();
            }
        });
    }
    const humanBtn = $("util-dailies-humanize-btn");
    if (humanBtn) {
        humanBtn.addEventListener("click", () => {
            const next = humanBtn.getAttribute("aria-checked") === "false";
            paintDailiesHumanize(next);
            saveDailiesConfigPatch({ humanize_timings: next });
        });
    }
    for (const id of [
        "util-daily-race-select",
        "util-club-shoe-select",
        "util-tt-strength",
        "util-legend-select",
    ]) {
        const el = $(id);
        if (el) {
            el.addEventListener("change", () => saveDailiesConfigPatch({}));
        }
    }
    const runSelBtn = $("util-dailies-run-selected-btn");
    if (runSelBtn) {
        runSelBtn.addEventListener("click", triggerDailiesRun);
    }
    const stopBtn = $("util-dailies-stop-btn");
    if (stopBtn) {
        stopBtn.addEventListener("click", () => sendDailiesCommand("stop", {}));
    }
}

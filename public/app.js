"use strict";

const state = {
    session: null,
    qrTimer: null,
    qrActive: false,
    qrAbort: null,
    qrPollSeq: 0,
    qrRetries: 0,
    qrInterval: 2,
    qrStartInFlight: false,
    authTab: null,
    authConnecting: false,
    authSeq: 0,
    credStartInFlight: false,
    guardCodeInFlight: false,
    guardTypes: [],
    guardHint: "",
    guardUser: "",
    guardMode: "push",
    pendingFinalize: false,
    pendingFinalizeFrom: "",
    loginBaseHeight: 0,
    loginBaseLandscape: null,
    loginBtnPointerActive: false,
    loginKbTimer: null,
    bootRetrying: false,
    staticBound: false,
    credTimer: null,
    credPollActive: false,
    credAbort: null,
    credPollSeq: 0,
    credRetries: 0,
    credInterval: 3,
    runnerTimer: null,
    runnerPollInFlight: false,
    careerRefreshing: false,
    careerStarting: false,
    careerStopping: false,
    careerStopRequested: false,
    careerRefreshFlashTimer: null,
    careerRefreshFlashText: "",
    delayInvalid: false,
    goddessFilterLocked: "",
    topbarCopyTimer: null,
    utilCopyTimer: null,
    lastTrainee: null,
    lastRaceSummarySig: "",
    lastCharaSubSig: "",
    lastAccountStripSig: "",
    settingWrites: new Map(),
    disconnected: false,
    keyMask: "",
    keyError: "",
    keyNotice: "",
    keyLastCompactPhone: null,
    keyEditorOpen: false,
    keyPromptDismissed: false,
    keyFocusPending: false,
    savingKey: false,
    recheckingKey: false,
    loggingOut: false,
    historySig: null,
    pendingTempt: null,
    temptSeq: 0,
    cmSeq: 0,
    pendingCmMode: null,
    cmCatalog: null,
    cmConfig: null,
    cmConfirmedConfig: null,
    veterans: [],
    mateQuery: "",
    parentSeq: 0,
    parentPendingSaves: 0,
    parentSaveError: "",
    parentCatalog: null,
    parentConfig: null,
    parentConfirmedConfig: null,
    parentFolio: "schedule",
    parentYearView: "classic",
    userPickedParentYear: false,
    parentMinApt: 7,
    parentAptOverride: null,
    parentAptOverrideCard: "",
    parentAptMobileOpen: false,
    parentAutoNote: "",
    parentCalSearch: "",
    parentCalRenderSig: "",
    parentModalTurn: null,
    parentModalGrade: 0,
    parentModalCompatOnly: false,
    parentModalSig: "",
    parentEventsCatalog: null,
    parentEventsLoading: false,
    parentEventsError: "",
    parentEventsLockedMemo: null,
    parentDeckSkillsOpen: false,
    parentEvTab: "deck",
    parentEvSkillOnly: true,
    parentSkillSearch: "",
    parentSkillActiveIdx: -1,
    suppressNextSkillSuggest: false,
    parentShop: null,
    parentShopLoading: false,
    parentShopError: "",
    parentShopSearchIndex: null,
    parentShopPrevFilter: null,
    parentModeScrollAnchor: null,
    parentRarity: 0,
    parentEffect: 0,
    parentFitsOnly: false,
    parentSkillFocused: false,
    parentEvSearch: "",
    parentEvLimit: 24,
    parentEvRenderSig: "",
    scoreConfig: null,
    scoreConfirmedConfig: null,
    scoreSeq: 0,
    scorePendingSaves: 0,
    scoreSaveError: "",
    loopConfig: null,
    loopSeq: 0,
    loopInvalid: false,
    whitelistFiltersOpen: false,
    advConditionsOpen: false,
    skillMeta: null,
    pqDragId: 0,
    blSearch: "",
    blActiveIdx: -1,
    scenarios: [],
    selectedScenario: 5,
    selectedMode: "scoremaxxer",
    selectedTab: "scenario",
    utilitiesFolio: "ledger",
    utilVetRefreshing: false,
    utilRefreshSeq: 0,
    utilRefreshFlashTimer: null,
    pickerAnchor: null,
    dailies: null,
    dailiesConfig: null,
    dailiesSave: null,
    dailiesTimer: null,
    dailiesPollInFlight: false,
    dailiesPending: false,
    dailiesUiError: "",
    dailiesStarting: false,
    dailiesStopping: false,
    dailiesRunTotal: 0,
    dailiesReconnecting: false,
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
    sessionApplySeq: 0,
    sessionInFlight: null,
    lastFreshRefreshAt: 0,
    retryNotBeforeAt: 0,
    retryCooldownTimer: null,
    reconnectTimer: null,
    lastCompactDock: null,
    lastPhoneDock: null,
    bootId: "",
    updateToken: "",
    update: null,
    updating: false,
    updateRestarting: false,
    updateReloading: false,
    updatePopoverOpen: false,
    updateApplyInFlight: false,
    updateCheckingInFlight: false,
    updateDismissInFlight: false,
    updateCancelInFlight: false,
    updatePollTimer: null,
    updatePollInFlight: false,
    updatePollPromise: null,
    updatePollFailCount: 0,
    updateReqSeq: 0,
    updatePollAbort: null,
    updateChannel: null,
    updateRestartStartedAt: 0,
    updateRestartRecoveryTimer: null,
    updateRestartHintTimer: null,
    updateRestartFallbackTimer: null,
    updateRestartTimedOut: false,
    updateRestartProbeWake: null,
    updateRestartOldBootId: "",
    updateRestartDepsPending: false,
    updateRestartUseSessionFallback: false,
    updateRestartSawDown: false,
    updateLocalError: "",
    dismissedUpdateTarget: "",
    updateDismissedErrorKey: "",
    updateLastResultAcked: false,
    updateLastResultKey: "",
    updateAwaitingPermission: false,
    updateResumePollUntil: 0,
    updateConfirmedDelta: "",
    updateLastLiveLocked: false,
    updateRuntimeBlockApplySeq: 0,
    updateLastBlockResyncAt: 0,
    updateStartupTimer: null,
    updateStartupCheckScheduled: false,
    updateStartupFollowupScheduled: false,
};

const TOTAL_TURNS = 78;
const CONNECTION_LOST = "Connection lost. Reconnecting...";
const STATUS_NO_CAREER = "Start a career in-game, then refresh.";
const STATUS_FINISHED = "Start a new career in-game, then refresh.";
const STATUS_FINISHED_ACTIVE = "Buy skills and finish in-game, then refresh.";
const STATUS_FINISHED_EARLY = "Career ended early. Finish in-game, then refresh.";
const STATUS_FINISHED_BOUGHT = "Skills bought. Finish and roll sparks in-game, then refresh.";
const STATUS_REFRESH_FAILED = "Couldn't refresh career.";
const CAREER_STATUS_MESSAGES = [
    STATUS_NO_CAREER,
    STATUS_FINISHED,
    STATUS_FINISHED_ACTIVE,
    STATUS_FINISHED_EARLY,
    STATUS_FINISHED_BOUGHT,
    STATUS_REFRESH_FAILED,
];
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
const PARENT_MIN_APT_KEY = "sweepy_parent_min_apt";
const DAILY_TASKS_STORAGE_KEY = "sweepy_daily_tasks";
const UPDATE_DISMISSED_KEY = "sweepy_update_dismissed";
const UPDATE_DISMISSED_ERROR_KEY = "sweepy_update_dismissed_error";
const UPDATE_ACKED_RESULT_KEY = "sweepy_update_acked_result";
const UPDATE_SYNC_STORAGE_KEY = "sweepy_update_sync";
const UPDATE_SAFE_URL_RE = /^https:\/\/github\.com\/SweepTosher\/umamusume-sweepy\/(?:releases(?:\/latest|\/tag\/[A-Za-z0-9._-]+)?|compare\/[0-9a-fA-F]{7,40}\.\.\.[0-9a-fA-F]{7,40})$/;
const UPDATE_RELEASES_FALLBACK_URL = "https://github.com/SweepTosher/umamusume-sweepy/releases/latest";
const UPDATE_ACTIVE_STATES = new Set(["downloading", "verifying", "installing", "restarting"]);
const UPDATE_POLL_STATES = new Set(["checking", "downloading", "verifying", "installing"]);
const UPDATE_RUNTIME_BLOCK_REASONS = new Set([
    "career_running",
    "career_stopping",
    "dailies_running",
    "veterans_transfer_active",
    "auth_in_progress",
    "update_in_progress",
    "settings_sync_pending",
]);
const UPDATE_CLIENT_OBSERVABLE_BLOCKS = new Set([
    "career_running",
    "career_stopping",
    "dailies_running",
    "veterans_transfer_active",
    "auth_in_progress",
]);

function readParentMinApt() {
    try {
        const raw = Number(localStorage.getItem(PARENT_MIN_APT_KEY));
        if (Number.isInteger(raw) && raw >= 1 && raw <= 8) {
            return raw;
        }
    } catch (_e) {
    }
    return 7;
}

function saveParentMinApt(val) {
    try {
        localStorage.setItem(PARENT_MIN_APT_KEY, String(val));
    } catch (_e) {
    }
}

function readSavedDailyTasks() {
    try {
        const raw = localStorage.getItem(DAILY_TASKS_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
            return parsed.map(String);
        }
    } catch (_e) {
    }
    return null;
}

function saveDailyTasks(keys) {
    try {
        localStorage.setItem(DAILY_TASKS_STORAGE_KEY, JSON.stringify(Array.isArray(keys) ? keys : []));
    } catch (_e) {
    }
}

let safeAreaProbeEl = null;

function readSafeAreaInsets() {
    try {
        const host = document.body || document.documentElement;
        if (!host) {
            return { top: 0, right: 0, bottom: 0, left: 0 };
        }
        if (!safeAreaProbeEl || !safeAreaProbeEl.isConnected) {
            safeAreaProbeEl = document.createElement("div");
            safeAreaProbeEl.setAttribute("aria-hidden", "true");
            safeAreaProbeEl.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;border:0;margin:0;visibility:hidden;pointer-events:none;padding:var(--sat) var(--sar) var(--sab) var(--sal);";
            host.appendChild(safeAreaProbeEl);
        }
        const cs = getComputedStyle(safeAreaProbeEl);
        return {
            top: parseFloat(cs.paddingTop) || 0,
            right: parseFloat(cs.paddingRight) || 0,
            bottom: parseFloat(cs.paddingBottom) || 0,
            left: parseFloat(cs.paddingLeft) || 0,
        };
    } catch (_e) {
        return { top: 0, right: 0, bottom: 0, left: 0 };
    }
}

function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

function scrollBehaviorMode() {
    return prefersReducedMotion() ? "auto" : "smooth";
}

function isCoarsePointer() {
    return Boolean(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
}

function isBrainAuthError(error) {
    if (!error) return false;
    if (error.status === 401 || error.status === 403) return true;
    const msg = String(error.message || "");
    return /\bHTTP\s*(?:401|403)\b/i.test(msg) || /\b(?:invalid|revoked|unauthorized|forbidden)\b.*\bkey\b|key_exhausted/i.test(msg);
}

function formatKeyError(error) {
    if (isBrainAuthError(error)) {
        return "Invalid or revoked API key.";
    }
    const msg = sanitizeText((error && error.message) || "");
    if (
        (error && (error.timeout || error.network || (error.status >= 500 && error.status < 600))) ||
        /\b(?:unreachable|connection refused|timed?\s*out|cannot reach|offline|failed to connect|network)\b/i.test(msg)
    ) {
        return "Could not verify key: Brain server is unreachable right now.";
    }
    return msg || "Could not save API key.";
}

function formatUmaError(raw) {
    const str = typeof raw === "string" ? raw : (raw && raw.message ? String(raw.message) : "");
    const text = sanitizeText(str);
    if (!text) {
        return "";
    }
    if (isBrainAuthError({ message: text })) {
        return "API key rejected. Replace your API key to continue.";
    }
    const rcMatch = text.match(/\b(?:rc|result_code|response_code)\s*[:=\s]\s*(\d+)\b/i);
    const rc = rcMatch ? Number(rcMatch[1]) : 0;
    if (rc === 201 || rc === 202 || rc === 217) {
        return "Game session taken over. Close Umamusume, then Resume.";
    }
    if (rc === 917) {
        return "Umamusume servers are under maintenance.";
    }
    if (rc === 709) {
        return "This Steam account is linked to different Umamusume data.";
    }
    if (rc === 708) {
        return "Complete the tutorial and link Steam in-game before signing in.";
    }
    if (rc === 205) {
        return "Game state changed out of sync. Refresh to reload the turn.";
    }
    if (rc === 1503) {
        return "Daily reset occurred. Refresh to reload.";
    }
    return text;
}

function formatAuthError(error) {
    const raw = typeof error === "string" ? error : (error && error.message ? String(error.message) : "");
    const clean = sanitizeText(raw);
    if (!clean) {
        return "";
    }
    if (/(?:InvalidPassword|InvalidLoginAuthCode|InvalidLogin|bad password|wrong password|invalid credentials)/i.test(clean)) {
        return "Incorrect Steam username or password.";
    }
    if (/(?:TwoFactorCodeMismatch|InvalidTwoFactor|InvalidGuard|incorrect.*guard.*code|invalid.*guard.*code|bad.*guard.*code)/i.test(clean)) {
        return "Incorrect Steam Guard code. Try again.";
    }
    if (/(?:AccountLoginDeniedThrottle|RateLimitExceeded|rate.?limit|too many.*attempt)/i.test(clean)) {
        return "Too many Steam sign-in attempts. Wait a moment and try again.";
    }
    if (/(?:session.*expired|no active.*session|invalid.*auth.*session|NoMatch)/i.test(clean)) {
        return "Session expired. Sign in again.";
    }
    if (/(?:Authentication\.[A-Za-z0-9_#]+|IAuthenticationService|[A-Z][a-z]+Service\.[A-Za-z0-9_#]+)/i.test(clean)) {
        return "Steam sign-in failed. Try again.";
    }
    if (/^\/api\//i.test(clean)) {
        return "Could not complete sign-in. Try again.";
    }
    return formatUmaError(clean);
}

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
        state.keyError = "";
        state.keyNotice = "";
        bumpSessionEpoch();
        return await refreshSession();
    } catch (error) {
        if (isBrainAuthError(error)) {
            saveBrainKey("");
            state.keyError = "Invalid or revoked API key.";
        } else {
            state.keyError = formatKeyError(error);
        }
        renderKeyStatus(session);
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
    if (ctrl.idleAria !== undefined) {
        if (ctrl.idleAria) btn.setAttribute("aria-label", ctrl.idleAria);
        else btn.removeAttribute("aria-label");
    }
}

function setInlineConfirmLabels(btn, idleLabel, armedLabel, idleAria, armedAria) {
    if (!btn) return;
    const ctrl = inlineConfirmControls.get(btn);
    if (!ctrl) {
        btn.textContent = idleLabel;
        if (idleAria !== undefined) {
            if (idleAria) btn.setAttribute("aria-label", idleAria);
            else btn.removeAttribute("aria-label");
        }
        return;
    }
    ctrl.idleLabel = idleLabel;
    ctrl.armedLabel = armedLabel;
    ctrl.idleAria = idleAria;
    ctrl.armedAria = armedAria;
    if (ctrl.armed) {
        if (btn.textContent !== armedLabel) btn.textContent = armedLabel;
        if (armedAria !== undefined) {
            if (armedAria) btn.setAttribute("aria-label", armedAria);
            else btn.removeAttribute("aria-label");
        }
    } else {
        if (btn.textContent !== idleLabel) btn.textContent = idleLabel;
        if (idleAria !== undefined) {
            if (idleAria) btn.setAttribute("aria-label", idleAria);
            else btn.removeAttribute("aria-label");
        }
    }
}

function bindInlineConfirm(btn, idleLabel, armedLabel, timeoutMs, onConfirm, options) {
    if (!btn) return;
    const opts = options || {};
    const ctrl = {
        idleLabel,
        armedLabel,
        timeoutMs,
        armed: false,
        timer: null,
        shouldConfirm: typeof opts.shouldConfirm === "function" ? opts.shouldConfirm : null,
        onArm: typeof opts.onArm === "function" ? opts.onArm : null,
        idleAria: opts.idleAria,
        armedAria: opts.armedAria,
    };
    inlineConfirmControls.set(btn, ctrl);
    btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const needsConfirm = ctrl.shouldConfirm ? Boolean(ctrl.shouldConfirm()) : true;
        if (!needsConfirm) {
            disarmInlineConfirm(btn);
            onConfirm();
            return;
        }
        if (!ctrl.armed) {
            if (ctrl.onArm) ctrl.onArm(btn);
            ctrl.armed = true;
            btn.dataset.armed = "1";
            btn.classList.add("is-armed");
            btn.textContent = ctrl.armedLabel;
            if (ctrl.armedAria !== undefined) {
                if (ctrl.armedAria) btn.setAttribute("aria-label", ctrl.armedAria);
                else btn.removeAttribute("aria-label");
            }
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
            event.stopPropagation();
            disarmInlineConfirm(btn);
        }
    });
}

const switchConfirmControls = new Map();

function disarmSwitchConfirm(btn) {
    if (!btn) return;
    const ctrl = switchConfirmControls.get(btn);
    if (!ctrl) return;
    if (ctrl.timer) {
        clearTimeout(ctrl.timer);
        ctrl.timer = null;
    }
    ctrl.armed = false;
    btn.classList.remove("is-armed");
    delete btn.dataset.armed;
    const lbl = btn.querySelector(".toggle-label");
    if (lbl && lbl.textContent !== ctrl.idleText) {
        lbl.textContent = ctrl.idleText;
    }
    const hint = btn.querySelector(".toggle-hint");
    if (hint && ctrl.idleHint !== undefined && hint.textContent !== ctrl.idleHint) {
        hint.textContent = ctrl.idleHint;
    }
}

function armSwitchConfirm(btn, idleText, armedText, timeoutMs, onConfirm, armedHint) {
    if (!btn) return;
    let ctrl = switchConfirmControls.get(btn);
    const hintEl = btn.querySelector(".toggle-hint");
    if (!ctrl) {
        ctrl = {
            idleText,
            armedText,
            idleHint: hintEl ? hintEl.textContent : undefined,
            armedHint,
            timeoutMs,
            armed: false,
            timer: null,
        };
        switchConfirmControls.set(btn, ctrl);
        btn.addEventListener("blur", () => {
            if (ctrl.armed) disarmSwitchConfirm(btn);
        });
        btn.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && ctrl.armed) {
                event.preventDefault();
                event.stopPropagation();
                disarmSwitchConfirm(btn);
            }
        });
    } else {
        ctrl.idleText = idleText;
        ctrl.armedText = armedText;
        if (!ctrl.armed && hintEl && ctrl.idleHint === undefined) {
            ctrl.idleHint = hintEl.textContent;
        }
        ctrl.armedHint = armedHint;
        ctrl.timeoutMs = timeoutMs;
    }
    if (!ctrl.armed) {
        ctrl.armed = true;
        btn.dataset.armed = "1";
        btn.classList.add("is-armed");
        const lbl = btn.querySelector(".toggle-label");
        if (lbl) lbl.textContent = armedText;
        if (hintEl && armedHint !== undefined) {
            hintEl.textContent = armedHint;
        }
        ctrl.timer = setTimeout(() => disarmSwitchConfirm(btn), timeoutMs || 3000);
        return;
    }
    disarmSwitchConfirm(btn);
    onConfirm();
}

function bindTablistKeys(host) {
    if (!host || host.dataset.tablistBound === "1") return;
    host.dataset.tablistBound = "1";
    host.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        const tabs = Array.from(host.querySelectorAll('[role="tab"]')).filter((t) => !t.disabled && !t.hidden && t.getClientRects().length > 0);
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

async function api(path, method = "GET", body = null, timeoutMs = 40000, externalSignal = null) {
    const options = { method, headers: { Accept: "application/json" }, credentials: "same-origin", cache: "no-store" };
    if (body !== null) {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timeout = null;
    let timedOut = false;
    let externalAborted = false;
    let onExternalAbort = null;
    if (externalSignal && externalSignal.aborted) {
        const abortErr = new Error("Request cancelled.");
        abortErr.aborted = true;
        throw abortErr;
    }
    if (controller) {
        if (externalSignal) {
            onExternalAbort = () => {
                externalAborted = true;
                controller.abort();
            };
            externalSignal.addEventListener("abort", onExternalAbort, { once: true });
        }
        timeout = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);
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
                    timeout = setTimeout(() => {
                        timedOut = true;
                        reject(new Error("Request timed out."));
                    }, timeoutMs);
                }),
            ]);
        }
    } catch (error) {
        if (externalAborted || (externalSignal && externalSignal.aborted)) {
            const abortErr = new Error("Request cancelled.");
            abortErr.aborted = true;
            throw abortErr;
        }
        if (timedOut || (error && error.name === "AbortError")) {
            console.error("API timeout:", path, error);
            const tErr = new Error("Request timed out.");
            tErr.timeout = true;
            throw tErr;
        }
        console.error("API network error:", path, error);
        const nErr = new Error("Could not reach server.");
        nErr.network = true;
        throw nErr;
    } finally {
        if (timeout !== null) {
            clearTimeout(timeout);
        }
        if (externalSignal && onExternalAbort) {
            externalSignal.removeEventListener("abort", onExternalAbort);
        }
    }
    const raw = await response.text();
    let payload = null;
    if (raw) {
        try {
            payload = JSON.parse(raw);
        } catch (error) {
            console.error("Malformed JSON:", path, error);
            throw new Error("Invalid server response.");
        }
    }
    if (!response.ok) {
        const detail = payload && (payload.detail || payload.error);
        if (!detail) {
            console.error("API HTTP error:", path, response.status);
        }
        const err = new Error(detail ? sanitizeText(detail) : ("Request failed (HTTP " + response.status + ")."));
        err.status = response.status;
        err.payload = payload;
        err.resultCode = (payload && payload.result_code !== undefined && payload.result_code !== null)
            ? Number(payload.result_code)
            : null;
        throw err;
    }
    if (payload === null) {
        console.error("Empty API response:", path);
        throw new Error("Invalid server response.");
    }
    return payload;
}

const QR_HINT_IDLE = "Scan with Steam Mobile app";

function isAndroidBrowser() {
    return /Android/i.test(navigator.userAgent || "");
}

function isMobileDevice() {
    return isAndroidBrowser() || /iPhone|iPad|iPod/i.test(navigator.userAgent || "") || (navigator.maxTouchPoints > 1 && window.innerWidth <= 820);
}

function defaultAuthTab(session) {
    if (!session || !session.password_auth) {
        return "qr";
    }
    return (isMobileDevice() || window.innerWidth <= 640) ? "credentials" : "qr";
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
    node.classList.toggle("is-live", Boolean(clean && (opts.animated || opts.connecting)));
    node.textContent = clean;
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

function syncAuthErrorSlot(preferredSlotId) {
    const msg = $("auth-error-msg");
    if (!msg) return;
    let slotId = preferredSlotId || "";
    if (!slotId) {
        const bootBtn = $("boot-retry-btn");
        const finPanel = $("finalize-retry-panel");
        const credPanel = $("credentials-panel");
        const guardPanel = $("guard-panel");
        const qrPanel = $("qr-panel");
        if (bootBtn && !bootBtn.hidden) {
            slotId = "auth-error-slot-sheet";
        } else if (finPanel && !finPanel.hidden) {
            slotId = "auth-error-slot-finalize";
        } else if (credPanel && !credPanel.hidden) {
            slotId = guardPanel && !guardPanel.hidden ? "auth-error-slot-guard" : "auth-error-slot-cred";
        } else if (qrPanel && !qrPanel.hidden) {
            slotId = "auth-error-slot-qr";
        } else {
            slotId = "auth-error-slot-sheet";
        }
    }
    const slot = $(slotId);
    if (slot && msg.parentElement !== slot) {
        slot.append(msg);
    }
}

function showAuthError(message) {
    const node = $("auth-error-msg");
    if (!node) {
        return;
    }
    const formatted = message ? formatAuthError(message) : "";
    if (formatted) {
        syncAuthErrorSlot();
    }
    if (node.textContent !== formatted) {
        node.textContent = formatted;
    }
    node.classList.toggle("is-visible", Boolean(formatted));
}

function setStatus(message, tone, kind, action) {
    const node = $("exec-status-line");
    if (!node) {
        return;
    }
    const clean = message ? sanitizeText(message) : "";
    let nextKind = "";
    if (kind !== undefined) {
        nextKind = kind || "";
    } else if (!clean) {
        nextKind = "";
    } else if (tone === "ok") {
        nextKind = "ok";
    }
    const actionLabel = action && action.label ? String(action.label) : "";
    const sig = [clean, tone || "", nextKind, actionLabel].join("\u001f");
    if (node.dataset.statusSig === sig) {
        return;
    }
    node.dataset.statusSig = sig;
    node.dataset.statusKind = nextKind;
    node.classList.toggle("error", tone === "error");
    node.classList.toggle("ok", tone === "ok");
    if (clean && actionLabel && typeof action.onClick === "function") {
        node.replaceChildren(document.createTextNode(clean + " "));
        const btn = make("button", "text-btn exec-status-action", actionLabel);
        btn.type = "button";
        btn.addEventListener("click", action.onClick);
        node.append(btn);
    } else {
        node.textContent = clean;
    }
}

function setFeedback(id, message, tone) {
    const node = $(id);
    if (!node) {
        return;
    }
    const clean = message ? String(message) : "";
    if (node.textContent !== clean) {
        node.textContent = clean;
    }
    node.classList.remove("ok", "err");
    if (tone) {
        node.classList.add(tone);
    }
}

function updateDocumentTitle() {
    if (state.updating || state.updateRestarting) {
        if (document.title !== "Updating · SWEEPY") document.title = "Updating · SWEEPY";
        return;
    }
    if (!state.session || !state.session.logged_in) {
        if (document.title !== "SWEEPY 改三") document.title = "SWEEPY 改三";
        return;
    }
    const runner = state.session.runner || {};
    const brain = state.session.brain || {};
    const hasKey = Boolean(brain.has_api_key);
    const online = Boolean(brain.online);
    const dailiesRunning = Boolean(state.dailies && state.dailies.running);
    const viewScen = Number(state.selectedScenario || 5);
    const career = activeCareerInfo(state.session);
    const careerMatchesView = Boolean(career && Number(career.scenario_id) === viewScen);
    const finishState = getRunnerFinishState(state.session, viewScen);
    const runnerTurn = Number(pick(runner.turn, 0));
    const idleCareerTurn = runnerTurn === 0 && careerMatchesView ? Number(career.turn || 0) : 0;
    const turn = runnerTurn > 0 ? runnerTurn : idleCareerTurn;
    const rawStatus = String(runner.status || "idle").toUpperCase();
    let nextTitle = "SWEEPY 改三";
    if (state.disconnected) {
        nextTitle = "Offline · SWEEPY";
    } else if (runner.running === true) {
        nextTitle = turn > 0 ? ("T" + turn + "/" + TOTAL_TURNS + " · SWEEPY") : "Running · SWEEPY";
    } else if (dailiesRunning) {
        nextTitle = "Dailies · SWEEPY";
    } else if (finishState.finishedInView) {
        nextTitle = finishState.earlyEnd
            ? "Ended · SWEEPY"
            : (finishState.finishTurn > 0 ? ("T" + finishState.finishTurn + " Done · SWEEPY") : "Done · SWEEPY");
    } else if (rawStatus === "ERROR" && (careerMatchesView || finishState.finishedInView)) {
        nextTitle = "Error · SWEEPY";
    } else if (hasKey && !online) {
        nextTitle = "Offline · SWEEPY";
    }
    if (document.title !== nextTitle) {
        document.title = nextTitle;
    }
}

function needsLocalReconnect() {
    if (state.updating || state.updateRestarting) {
        return false;
    }
    if (document.hidden || state.authConnecting || !state.session || !state.session.logged_in) {
        return false;
    }
    const runner = state.session.runner || {};
    const dailies = state.dailies || state.session.dailies || {};
    if (runner.running === true || dailies.running === true) {
        return false;
    }
    const brain = state.session.brain || {};
    const brainOfflineTransient = Boolean(brain.has_api_key && !brain.online && state.keyError !== "Invalid or revoked API key.");
    return Boolean(state.disconnected || brainOfflineTransient);
}

function syncReconnectTimer() {
    if (!needsLocalReconnect()) {
        if (state.reconnectTimer) {
            clearInterval(state.reconnectTimer);
            state.reconnectTimer = null;
        }
        return;
    }
    if (state.reconnectTimer) {
        return;
    }
    state.reconnectTimer = setInterval(() => {
        if (!needsLocalReconnect()) {
            syncReconnectTimer();
            return;
        }
        if (state.careerRefreshing || state.recheckingKey || state.savingKey) {
            return;
        }
        refreshSession(false).catch(() => markDisconnected());
    }, 15000);
}

function syncRetryCooldownTimer() {
    if (state.retryNotBeforeAt > Date.now()) {
        if (!state.retryCooldownTimer) {
            state.retryCooldownTimer = setInterval(() => {
                if (state.retryNotBeforeAt <= Date.now()) {
                    clearInterval(state.retryCooldownTimer);
                    state.retryCooldownTimer = null;
                }
                updateCareerControls();
            }, 1000);
        }
    } else if (state.retryCooldownTimer) {
        clearInterval(state.retryCooldownTimer);
        state.retryCooldownTimer = null;
    }
}

function markDisconnected() {
    if (state.updating || state.updateRestarting) {
        return;
    }
    if (state.disconnected) {
        return;
    }
    state.disconnected = true;
    setStatus(CONNECTION_LOST, "error", "disconnected");
    if (state.selectedTab === "utilities") {
        setBanner("util-account-feedback", CONNECTION_LOST, "error");
    }
    if (state.session && state.session.logged_in) {
        renderRunner(state.session.runner || {});
    }
    updateDocumentTitle();
    syncReconnectTimer();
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
    const utilFb = $("util-account-feedback");
    if (utilFb && utilFb.textContent === CONNECTION_LOST) {
        setBanner("util-account-feedback", "", "");
    }
    if (state.session && state.session.logged_in) {
        renderRunner(state.session.runner || {});
    }
    updateDocumentTitle();
    syncReconnectTimer();
}

function hideLoading() {
    const appShell = $("app");
    const releaseShell = () => {
        if (appShell && !state.updateRestarting) appShell.inert = false;
        if (state.keyFocusPending) {
            state.keyFocusPending = false;
            const editor = $("keybar-editor") || $("key-popover");
            if (editor && !editor.hidden) {
                focusKeyPopoverControl();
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
    const statusNode = document.querySelector(".loading-status");
    if (statusNode) {
        statusNode.classList.remove("is-live");
    }
    const reduced = prefersReducedMotion();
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

const APT_GRADES = ["-", "G", "F", "E", "D", "C", "B", "A", "S"];
const STYLE_SHORT = ["Auto", "Front", "Pace", "Late", "End", "Runaway"];
const TURN_SHORT = { 1: "Right", 2: "Left", 4: "Straight" };
const INOUT_SHORT = { 1: "", 2: "Inner", 3: "Outer", 4: "Outer\u2192Inner" };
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

const SKILL_TIER_LABELS = { 1: "Must", 2: "High", 3: "Norm" };
const SKILL_TIER_FULL = { 1: "Must-buy", 2: "High", 3: "Normal" };
const DEFAULT_SKILL_PRIORITY = 2;

function normalizeSkillPriorities(raw, whitelist) {
    const out = {};
    if (!raw || typeof raw !== "object" || !Array.isArray(whitelist) || !whitelist.length) return out;
    for (const id of whitelist) {
        const v = Number(raw[String(id)]);
        if (v === 1 || v === 2 || v === 3) {
            out[String(id)] = v;
        }
    }
    return out;
}

function normalizeSkillBlacklist(raw, whitelist) {
    if (!Array.isArray(raw)) return [];
    const wlSet = new Set(whitelist || []);
    const out = [];
    const seen = new Set();
    for (const item of raw) {
        const sid = Number(item);
        if (!Number.isInteger(sid) || sid <= 0 || wlSet.has(sid) || seen.has(sid)) continue;
        seen.add(sid);
        out.push(sid);
    }
    return out;
}

function getSkillPriority(prios, sid) {
    if (!prios || typeof prios !== "object") return DEFAULT_SKILL_PRIORITY;
    const v = Number(prios[String(sid)]);
    return (v === 1 || v === 2 || v === 3) ? v : DEFAULT_SKILL_PRIORITY;
}

function orderWhitelistByPriority(whitelist, prios) {
    if (!Array.isArray(whitelist) || !whitelist.length) return [];
    return whitelist
        .map((id, idx) => ({ id, idx, tier: getSkillPriority(prios, id) }))
        .sort((a, b) => a.tier - b.tier || a.idx - b.idx)
        .map((x) => x.id);
}

function defaultParentConfig() {
    return {
        filter_masks: [...PARENT_FULL_MASKS],
        race_schedule: {},
        schedule_preset: "none",
        filter_preset: "all",
        purchase_mode: "auto",
        skill_whitelist: [],
        skill_priorities: {},
        skill_blacklist: [],
        extra_skills: 0,
        running_style: 0,
        target_skills: [],
        event_locks: {},
        fallback_scoremax: true,
    };
}

function defaultScoreConfig() {
    return {
        filter_masks: [...PARENT_FULL_MASKS],
        filter_preset: "all",
        purchase_mode: "auto",
        skill_whitelist: [],
        skill_priorities: {},
        skill_blacklist: [],
        fallback_scoremax: true,
    };
}

function defaultLoopConfig() {
    return {
        enabled: false,
        rest_min_minutes: 1.0,
        rest_max_minutes: 3.0,
        tp_refill: "stop",
    };
}

function getScoreConfig(session) {
    const raw = (state.scoreConfig || (session && session.score_config)) || {};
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
    const rawWhitelist = Array.isArray(raw.skill_whitelist)
        ? [...new Set(raw.skill_whitelist.filter((id) => Number.isInteger(id) && id > 0))]
        : [];
    const cleanWhitelist = state.parentShop && state.parentShop.size > 0
        ? canonicalizeParentWhitelist(rawWhitelist)
        : rawWhitelist;
    const cleanPrios = normalizeSkillPriorities(raw.skill_priorities, cleanWhitelist);
    const orderedWhitelist = orderWhitelistByPriority(cleanWhitelist, cleanPrios);
    const cleanBlacklist = normalizeSkillBlacklist(raw.skill_blacklist, orderedWhitelist);
    return {
        filter_masks: masks,
        filter_preset: masks.every((m, idx) => Number(m) === PARENT_FULL_MASKS[idx]) ? "all" : "custom",
        purchase_mode: ["whitelist", "manual"].includes(raw.purchase_mode) ? raw.purchase_mode : "auto",
        skill_whitelist: orderedWhitelist,
        skill_priorities: cleanPrios,
        skill_blacklist: cleanBlacklist,
        fallback_scoremax: raw.fallback_scoremax !== false,
    };
}

function cloneScoreConfig(cfg) {
    const src = cfg || defaultScoreConfig();
    return {
        ...src,
        filter_masks: Array.isArray(src.filter_masks) ? [...src.filter_masks] : [...PARENT_FULL_MASKS],
        skill_whitelist: Array.isArray(src.skill_whitelist) ? [...src.skill_whitelist] : [],
        skill_priorities: src.skill_priorities && typeof src.skill_priorities === "object" ? { ...src.skill_priorities } : {},
        skill_blacklist: Array.isArray(src.skill_blacklist) ? [...src.skill_blacklist] : [],
        fallback_scoremax: src.fallback_scoremax !== false,
    };
}

function getLoopConfig(session) {
    const raw = (state.loopConfig || (session && session.loop_config)) || {};
    const loRaw = Number(raw.rest_min_minutes);
    const hiRaw = Number(raw.rest_max_minutes);
    const lo = Number.isFinite(loRaw) ? Math.max(0, Math.min(120, loRaw)) : 1.0;
    const hi = Number.isFinite(hiRaw) ? Math.max(lo, Math.min(120, hiRaw)) : Math.max(lo, 3.0);
    const tp = ["stop", "wait", "bottles", "bottles_carats", "carats"].includes(raw.tp_refill) ? raw.tp_refill : "stop";
    return {
        enabled: Boolean(raw.enabled),
        rest_min_minutes: Math.round(lo * 100) / 100,
        rest_max_minutes: Math.round(hi * 100) / 100,
        tp_refill: tp,
    };
}

function isScoreSkillMode() {
    return state.selectedMode === "scoremaxxer";
}

function getActiveSkillConfig(session) {
    return isScoreSkillMode() ? getScoreConfig(session) : getParentConfig(session);
}

function countNarrowedFilterRows(cfg) {
    let n = 0;
    const masks = (cfg && cfg.filter_masks) || PARENT_FULL_MASKS;
    for (let i = 0; i < PARENT_ROW_WIDTHS.length; i += 1) {
        const mask = Number(masks[i] || PARENT_FULL_MASKS[i]);
        if (mask !== PARENT_FULL_MASKS[i]) n += 1;
    }
    return n;
}

function summarizeScoreSkillConfig(cfg, narrowedRows) {
    const n = narrowedRows != null ? narrowedRows : countNarrowedFilterRows(cfg);
    if (cfg.purchase_mode === "manual") return "Manual";
    if (cfg.purchase_mode === "whitelist") {
        const k = (cfg.skill_whitelist || []).length;
        const base = k > 0 ? `Whitelist (${k})` : "Whitelist";
        if (!cfg.fallback_scoremax) return `${base} · Whitelist only`;
        return n === 0 ? `${base} · Then scoremax (all Any)` : `${base} · Filtered scoremax (${n})`;
    }
    return n === 0 ? "Auto · True scoremax (all Any)" : `Auto · Filtered (${n} narrowed)`;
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
    const rawWhitelist = Array.isArray(raw.skill_whitelist)
        ? [...new Set(raw.skill_whitelist.filter((id) => Number.isInteger(id) && id > 0))]
        : [];
    const cleanWhitelist = state.parentShop && state.parentShop.size > 0
        ? canonicalizeParentWhitelist(rawWhitelist)
        : rawWhitelist;
    const cleanPrios = normalizeSkillPriorities(raw.skill_priorities, cleanWhitelist);
    const orderedWhitelist = orderWhitelistByPriority(cleanWhitelist, cleanPrios);
    const cleanBlacklist = normalizeSkillBlacklist(raw.skill_blacklist, orderedWhitelist);
    return {
        filter_masks: masks,
        race_schedule: sched,
        schedule_preset: Object.keys(sched).length ? "custom" : "none",
        filter_preset: masks.every((m, idx) => Number(m) === PARENT_FULL_MASKS[idx]) ? "all" : "custom",
        purchase_mode: ["whitelist", "manual"].includes(raw.purchase_mode) ? raw.purchase_mode : "auto",
        skill_whitelist: orderedWhitelist,
        skill_priorities: cleanPrios,
        skill_blacklist: cleanBlacklist,
        extra_skills: Number.isInteger(raw.extra_skills) && raw.extra_skills >= 0 && raw.extra_skills <= 99 ? raw.extra_skills : 0,
        running_style: [1, 2, 3, 4].includes(raw.running_style) ? raw.running_style : 0,
        target_skills: targetSkills,
        event_locks: eventLocks,
        fallback_scoremax: raw.fallback_scoremax !== false,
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

const parentTurnMapCache = new WeakMap();
const parentRaceLookupCache = new WeakMap();

function buildParentTurnMap(catalog) {
    if (catalog && typeof catalog === "object" && parentTurnMapCache.has(catalog)) {
        return parentTurnMapCache.get(catalog);
    }
    const byTurn = new Map();
    const turns = (catalog && Array.isArray(catalog.turns)) ? catalog.turns : [];
    for (const row of turns) {
        byTurn.set(Number(row.turn), row);
    }
    if (catalog && typeof catalog === "object") {
        parentTurnMapCache.set(catalog, byTurn);
    }
    return byTurn;
}

function buildParentRaceLookup(catalog) {
    if (catalog && typeof catalog === "object" && parentRaceLookupCache.has(catalog)) {
        return parentRaceLookupCache.get(catalog);
    }
    const byTurnPid = new Map();
    const turns = (catalog && Array.isArray(catalog.turns)) ? catalog.turns : [];
    for (const row of turns) {
        const t = Number(row.turn);
        for (const r of row.races || []) {
            byTurnPid.set(`${t}:${Number(r.program_id)}`, { ...r, turn: t, turn_label: row.label });
        }
    }
    if (catalog && typeof catalog === "object") {
        parentRaceLookupCache.set(catalog, byTurnPid);
    }
    return byTurnPid;
}

const parentG1TurnCountsCache = new WeakMap();

function buildParentG1TurnCounts(catalog) {
    if (catalog && typeof catalog === "object" && parentG1TurnCountsCache.has(catalog)) {
        return parentG1TurnCountsCache.get(catalog);
    }
    const counts = new Map();
    const turns = (catalog && Array.isArray(catalog.turns)) ? catalog.turns : [];
    for (const row of turns) {
        for (const r of row.races || []) {
            if (Number(r.grade) === 100) {
                const rid = Number(r.race_id || 0);
                if (rid > 0) {
                    counts.set(rid, (counts.get(rid) || 0) + 1);
                }
            }
        }
    }
    if (catalog && typeof catalog === "object") {
        parentG1TurnCountsCache.set(catalog, counts);
    }
    return counts;
}

function formatCompactFans(n) {
    const v = Number(n || 0);
    if (!Number.isFinite(v) || v <= 0) return "0";
    if (v < 1000) return String(Math.round(v));
    return `${(v / 1000).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}k`;
}

function countParentOptionalRacesSplit(session) {
    const s = session || state.session;
    const cfg = getParentConfig(s);
    const sched = cfg.race_schedule || {};
    const career = activeCareerInfo(s);
    const careerActive = Boolean(career && career.active === true);
    if (!careerActive) {
        const upcoming = Object.keys(sched).length;
        return { past: 0, upcoming, total: upcoming };
    }
    const catalog = state.parentCatalog || (s && s.parent_catalog) || {};
    const mandatoryTurns = getParentMandatoryTurns(s, catalog);
    const lookup = buildParentRaceLookup(catalog);
    const curTurn = getParentCurrentTurn(s);
    const raceHistory = getParentRaceHistoryByProgram(s);
    const histByTurn = new Map();
    for (const row of raceHistory.values()) {
        const t = Number(row.turn || 0);
        if (t > 0 && !histByTurn.has(t)) {
            histByTurn.set(t, row);
        }
    }
    let past = 0;
    let upcoming = 0;
    for (let t = 14; t <= 72; t += 1) {
        const tk = String(t);
        if (mandatoryTurns[tk]) continue;
        if (t < curTurn) {
            const pastHist = histByTurn.get(t);
            if (pastHist && (lookup.size === 0 || lookup.has(`${t}:${Number(pastHist.program_id)}`))) {
                past += 1;
            }
        } else if (Number(sched[tk] || 0) > 0) {
            upcoming += 1;
        }
    }
    return { past, upcoming, total: past + upcoming };
}

function countActiveParentOptionalRaces(session) {
    return countParentOptionalRacesSplit(session).total;
}

function attachBannerFallback(img, fallbackText) {
    if (!img) return;
    img.addEventListener("error", () => {
        if (!img.parentNode) return;
        const fb = make("span", "parent-banner-fallback", fallbackText || "RACE");
        img.replaceWith(fb);
    }, { once: true });
}

function getParentCurrentTurn(session) {
    const career = activeCareerInfo(session);
    if (!career || career.active !== true) return 0;
    const runnerTurn = Number((session && session.runner && session.runner.turn) || 0);
    const careerTurn = Number(career.turn || 0);
    return Math.max(runnerTurn, careerTurn);
}

function getFutureParentOptionalCount(session) {
    const s = session || state.session;
    const cfg = getParentConfig(s);
    const catalog = state.parentCatalog || (s && s.parent_catalog) || {};
    const mandatoryTurns = getParentMandatoryTurns(s, catalog);
    const curTurn = getParentCurrentTurn(s);
    const firstTurn = Math.max(14, curTurn);
    let n = 0;
    for (const tk of Object.keys(cfg.race_schedule || {})) {
        const t = Number(tk);
        if (t >= firstTurn && !mandatoryTurns[tk]) {
            n += 1;
        }
    }
    return n;
}

function autoSelectParentRaces(maxGrade) {
    const session = state.session;
    const catalog = state.parentCatalog || (session && session.parent_catalog) || {};
    const byTurn = buildParentTurnMap(catalog);
    const apts = getEffectiveParentAptitudes(session);
    const minApt = Number(state.parentMinApt || 7);
    const mandatoryTurns = getParentMandatoryTurns(session, catalog);
    const career = activeCareerInfo(session);
    const careerActive = Boolean(career && career.active === true);
    const curTurn = getParentCurrentTurn(session);
    if (!state.userPickedParentYear) {
        if (careerActive && curTurn > 0) {
            state.parentYearView = curTurn <= 24 ? "junior" : (curTurn <= 48 ? "classic" : "senior");
        } else {
            state.parentYearView = "classic";
        }
    }
    const firstTurn = Math.max(14, curTurn);
    if (state.careerStarting || session?.runner?.running || firstTurn > 72) return;
    const raceHistory = careerActive ? getParentRaceHistoryByProgram(session) : new Map();
    const histByTurn = new Map();
    for (const row of raceHistory.values()) {
        const t = Number(row.turn || 0);
        if (t > 0 && !histByTurn.has(t)) {
            histByTurn.set(t, row);
        }
    }
    const raced = new Set([...histByTurn.keys()]);
    const lookup = buildParentRaceLookup(catalog);
    const g1TurnCounts = buildParentG1TurnCounts(catalog);
    const claimedRaceIds = new Set();
    for (const row of raceHistory.values()) {
        if (Number(row.result_rank) === 1) {
            const info = lookup.get(`${Number(row.turn)}:${Number(row.program_id)}`);
            if (info && Number(info.race_id) > 0) {
                claimedRaceIds.add(Number(info.race_id));
            }
        }
    }
    for (const [mtk, mInfo] of Object.entries(mandatoryTurns)) {
        if (Number(mtk) >= firstTurn && mInfo && Number(mInfo.race_id) > 0) {
            claimedRaceIds.add(Number(mInfo.race_id));
        }
    }

    const bestForTurn = (t, classicBannedRids) => {
        const tRow = byTurn.get(t);
        if (!tRow || !Array.isArray(tRow.races)) {
            return null;
        }
        const isSummer = (t >= 37 && t <= 40) || (t >= 61 && t <= 64);
        const compat = tRow.races.filter((r) => {
            const g = Number(r.grade);
            if (g > maxGrade) {
                return false;
            }
            if (isSummer && g > 100) {
                return false;
            }
            const rid = Number(r.race_id || 0);
            if (g === 100 && rid > 0 && claimedRaceIds.has(rid)) {
                return false;
            }
            if (g === 100 && t <= 48 && rid > 0 && classicBannedRids && classicBannedRids.has(rid)) {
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
            if (Number(a.grade) === 100) {
                const aOnce = (g1TurnCounts.get(Number(a.race_id)) || 0) === 1 ? 1 : 0;
                const bOnce = (g1TurnCounts.get(Number(b.race_id)) || 0) === 1 ? 1 : 0;
                if (aOnce !== bOnce) {
                    return bOnce - aOnce;
                }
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

    const weightForRace = (r) => {
        const g = Number(r.grade || 400);
        const base = g === 100 ? 10000 : (g === 200 ? 2000 : 500);
        const sc = raceAptGrades(r, apts);
        const fansBonus = Math.min(300, Math.floor(Number(r.fans_1st || 0) / 100));
        return base + sc.min * 20 + sc.sum * 5 + fansBonus;
    };

    const NEG = -1e12;
    const streak = raced.has(firstTurn - 1) ? (raced.has(firstTurn - 2) ? 2 : 1) : 0;

    const runPass = (classicBannedRids) => {
        let dp = [NEG, NEG, NEG];
        dp[streak] = 0;
        const trace = new Map();
        const cands = new Map();

        for (let t = firstTurn; t <= 72; t += 1) {
            const isMand = Boolean(mandatoryTurns[String(t)]) || raced.has(t);
            const cand = isMand ? null : bestForTurn(t, classicBannedRids);
            cands.set(t, cand);
            const ndp = [NEG, NEG, NEG];
            const step = [null, null, null];
            if (isMand) {
                for (const prevS of [0, 1, 2]) {
                    if (dp[prevS] > NEG / 2) {
                        const ns = Math.min(2, prevS + 1);
                        if (dp[prevS] > ndp[ns]) {
                            ndp[ns] = dp[prevS];
                            step[ns] = { prev: prevS, take: false };
                        }
                    }
                }
            } else {
                let bestSkip = 0;
                for (const s of [1, 2]) {
                    if (dp[s] > dp[bestSkip]) bestSkip = s;
                }
                ndp[0] = dp[bestSkip];
                step[0] = { prev: bestSkip, take: false };
                if (cand) {
                    const w = weightForRace(cand);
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
        const picked = {};
        const races = {};
        let curS = bestEnd;
        for (let t = 72; t >= firstTurn; t -= 1) {
            const info = trace.get(t)[curS];
            if (!info) {
                break;
            }
            if (info.take) {
                const c = cands.get(t);
                if (c) {
                    picked[String(t)] = Number(c.program_id);
                    races[String(t)] = c;
                }
            }
            curS = info.prev;
        }
        return { picked, races };
    };

    const classicBannedRids = new Set();
    let pickedFuture = {};
    for (let pass = 0; pass < 4; pass += 1) {
        const res = runPass(classicBannedRids);
        pickedFuture = res.picked;
        const classicG1s = new Set();
        const seniorG1s = new Set();
        for (const [tk, race] of Object.entries(res.races)) {
            if (Number(race.grade) !== 100) continue;
            const rid = Number(race.race_id || 0);
            if (rid <= 0) continue;
            if (Number(tk) <= 48) classicG1s.add(rid);
            else seniorG1s.add(rid);
        }
        let addedDup = false;
        for (const rid of classicG1s) {
            if (seniorG1s.has(rid) && !classicBannedRids.has(rid)) {
                classicBannedRids.add(rid);
                addedDup = true;
            }
        }
        if (!addedDup) break;
    }

    const futureCount = Object.keys(pickedFuture).length;
    if (futureCount === 0) {
        state.parentAutoNote = "No matching races";
        renderParentPanel(state.session);
        return;
    }
    const existingSched = (getParentConfig(session).race_schedule) || {};
    const nextSched = {};
    for (const [k, v] of Object.entries(existingSched)) {
        if (careerActive && Number(k) < firstTurn && histByTurn.has(Number(k))) {
            nextSched[k] = v;
        }
    }
    for (const [k, v] of Object.entries(pickedFuture)) {
        nextSched[k] = v;
    }
    state.parentAutoNote = `Filled ${futureCount} race${futureCount === 1 ? "" : "s"}`;
    saveParentConfig({ race_schedule: nextSched, schedule_preset: Object.keys(nextSched).length ? "custom" : "none" });
}

function summarizeParentConfig(cfg, session) {
    const split = session ? countParentOptionalRacesSplit(session) : { past: 0, upcoming: Object.keys(cfg.race_schedule || {}).length, total: Object.keys(cfg.race_schedule || {}).length };
    const nSkills = (cfg.target_skills || []).length;
    const nLocks = Object.keys(cfg.event_locks || {}).length;
    let base = "";
    if (split.upcoming > 0 && split.past > 0) {
        base = `${split.upcoming} upcoming · ${split.past} done`;
    } else if (split.upcoming > 0) {
        base = `${split.upcoming} race${split.upcoming === 1 ? "" : "s"}`;
    } else if (split.past > 0) {
        base = `${split.past} done`;
    }
    const totalEv = nSkills + nLocks;
    if (totalEv === 0) {
        return base;
    }
    return [base, `${totalEv} lock${totalEv === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
}

function cloneParentConfig(cfg) {
    const src = cfg || defaultParentConfig();
    const sortedLocks = {};
    const rawLocks = src.event_locks || {};
    for (const k of Object.keys(rawLocks).sort()) {
        sortedLocks[k] = rawLocks[k];
    }
    return {
        ...src,
        filter_masks: Array.isArray(src.filter_masks) ? [...src.filter_masks] : [...PARENT_FULL_MASKS],
        race_schedule: { ...(src.race_schedule || {}) },
        skill_whitelist: Array.isArray(src.skill_whitelist) ? [...src.skill_whitelist] : [],
        skill_priorities: src.skill_priorities && typeof src.skill_priorities === "object" ? { ...src.skill_priorities } : {},
        skill_blacklist: Array.isArray(src.skill_blacklist) ? [...src.skill_blacklist] : [],
        target_skills: Array.isArray(src.target_skills) ? [...src.target_skills] : [],
        event_locks: sortedLocks,
    };
}

async function saveParentConfig(patch) {
    if (state.careerStarting || (state.session && state.session.runner && state.session.runner.running === true)) {
        return;
    }
    const prev = getParentConfig(state.session);
    if (!state.parentConfirmedConfig) {
        state.parentConfirmedConfig = cloneParentConfig(prev);
    }
    const rawLocks = patch.event_locks ? { ...patch.event_locks } : { ...(prev.event_locks || {}) };
    const sortedLocks = {};
    for (const k of Object.keys(rawLocks).sort()) {
        sortedLocks[k] = rawLocks[k];
    }
    const nextWlRaw = patch.skill_whitelist ? [...patch.skill_whitelist] : [...(prev.skill_whitelist || [])];
    const nextPriosRaw = patch.skill_priorities ? { ...patch.skill_priorities } : { ...(prev.skill_priorities || {}) };
    const nextPrios = normalizeSkillPriorities(nextPriosRaw, nextWlRaw);
    const nextWl = orderWhitelistByPriority(nextWlRaw, nextPrios);
    const nextBl = normalizeSkillBlacklist(patch.skill_blacklist !== undefined ? patch.skill_blacklist : prev.skill_blacklist, nextWl);
    const next = {
        ...prev,
        ...patch,
        filter_masks: patch.filter_masks ? [...patch.filter_masks] : [...prev.filter_masks],
        race_schedule: patch.race_schedule ? { ...patch.race_schedule } : { ...prev.race_schedule },
        skill_whitelist: nextWl,
        skill_priorities: nextPrios,
        skill_blacklist: nextBl,
        target_skills: patch.target_skills ? [...patch.target_skills] : [...(prev.target_skills || [])],
        event_locks: sortedLocks,
    };
    next.schedule_preset = Object.keys(next.race_schedule || {}).length ? "custom" : "none";
    next.filter_preset = next.filter_masks.every((m, idx) => Number(m) === PARENT_FULL_MASKS[idx]) ? "all" : "custom";
    state.parentSaveError = "";
    state.parentConfig = next;
    state.parentCalRenderSig = "";
    state.parentEvRenderSig = "";
    if (state.session) {
        state.session.parent_config = next;
    }
    const modeChanging = Boolean(
        patch &&
        Object.prototype.hasOwnProperty.call(patch, "purchase_mode") &&
        patch.purchase_mode !== prev.purchase_mode
    );
    const filtersPanel = modeChanging ? $("parent-folio-filters") : null;
    const purchasesBar = modeChanging ? $("parent-purchases") : null;
    let modeAnchorTop = null;
    if (modeChanging && filtersPanel && !filtersPanel.hidden && purchasesBar) {
        const fRect = filtersPanel.getBoundingClientRect();
        const pRect = purchasesBar.getBoundingClientRect();
        if (fRect.height > 0 && pRect.height > 0) {
            modeAnchorTop = pRect.top;
            const floorH = Math.ceil(Math.max(0, window.innerHeight - fRect.top));
            if (next.purchase_mode === "manual" || (next.purchase_mode === "whitelist" && (!state.parentShop || !state.parentShop.size))) {
                if (floorH > 0) {
                    filtersPanel.style.minHeight = floorH + "px";
                }
                state.parentModeScrollAnchor = next.purchase_mode === "whitelist" ? { anchorTop: modeAnchorTop, floorH } : null;
            } else {
                filtersPanel.style.minHeight = "";
                state.parentModeScrollAnchor = null;
            }
        }
    }
    renderParentPanel(state.session);
    if (modeAnchorTop !== null && purchasesBar) {
        const nextTop = purchasesBar.getBoundingClientRect().top;
        const delta = Math.round(nextTop - modeAnchorTop);
        if (Math.abs(delta) > 1) {
            window.scrollBy(0, delta);
        }
    }
    renderRunner((state.session || {}).runner);
    updatePlannerShortcut();
    const seq = ++state.parentSeq;
    state.parentPendingSaves += 1;
    try {
        const res = await saveSetting("/api/settings/parent", next);
        if (seq !== state.parentSeq) {
            return;
        }
        state.parentSaveError = "";
        if (res && res.parent_config) {
            const confirmed = cloneParentConfig(getParentConfig({ parent_config: res.parent_config }));
            state.parentConfig = confirmed;
            state.parentConfirmedConfig = cloneParentConfig(confirmed);
            if (state.session) {
                state.session.parent_config = confirmed;
            }
            state.parentCalRenderSig = "";
            renderParentPanel(state.session);
            renderRunner((state.session || {}).runner);
            updatePlannerShortcut();
        } else {
            state.parentConfirmedConfig = cloneParentConfig(next);
        }
    } catch (error) {
        if (seq === state.parentSeq) {
            const rollback = cloneParentConfig(state.parentConfirmedConfig || prev);
            state.parentConfig = rollback;
            if (state.session) {
                state.session.parent_config = rollback;
            }
            state.parentSaveError = `Save failed: ${error.message}`;
            state.parentCalRenderSig = "";
            state.parentEvRenderSig = "";
            renderParentPanel(state.session);
            renderRunner((state.session || {}).runner);
            updatePlannerShortcut();
            const warn = $("parent-brain-warning");
            if (warn && warn.style.display !== "none" && warn.getBoundingClientRect().bottom < 64) {
                warn.scrollIntoView({ behavior: scrollBehaviorMode(), block: "nearest" });
            }
        }
    } finally {
        state.parentPendingSaves = Math.max(0, state.parentPendingSaves - 1);
    }
}

async function saveScoreConfig(patch) {
    if (state.careerStarting || (state.session && state.session.runner && state.session.runner.running === true)) {
        return;
    }
    const prev = getScoreConfig(state.session);
    if (!state.scoreConfirmedConfig) {
        state.scoreConfirmedConfig = cloneScoreConfig(prev);
    }
    const nextWlRaw = patch.skill_whitelist ? [...patch.skill_whitelist] : [...(prev.skill_whitelist || [])];
    const nextPriosRaw = patch.skill_priorities ? { ...patch.skill_priorities } : { ...(prev.skill_priorities || {}) };
    const nextPrios = normalizeSkillPriorities(nextPriosRaw, nextWlRaw);
    const nextWl = orderWhitelistByPriority(nextWlRaw, nextPrios);
    const nextBl = normalizeSkillBlacklist(patch.skill_blacklist !== undefined ? patch.skill_blacklist : prev.skill_blacklist, nextWl);
    const next = {
        ...prev,
        ...patch,
        filter_masks: patch.filter_masks ? [...patch.filter_masks] : [...prev.filter_masks],
        skill_whitelist: nextWl,
        skill_priorities: nextPrios,
        skill_blacklist: nextBl,
        fallback_scoremax: patch.fallback_scoremax !== undefined ? Boolean(patch.fallback_scoremax) : prev.fallback_scoremax !== false,
    };
    next.filter_preset = next.filter_masks.every((m, idx) => Number(m) === PARENT_FULL_MASKS[idx]) ? "all" : "custom";
    state.scoreSaveError = "";
    state.scoreConfig = next;
    if (state.session) {
        state.session.score_config = next;
    }
    renderParentPanel(state.session);
    renderRunner((state.session || {}).runner);
    updatePlannerShortcut();
    const seq = ++state.scoreSeq;
    state.scorePendingSaves += 1;
    try {
        const res = await saveSetting("/api/settings/score", next);
        if (seq !== state.scoreSeq) return;
        state.scoreSaveError = "";
        if (res && res.score_config) {
            const confirmed = cloneScoreConfig(getScoreConfig({ score_config: res.score_config }));
            state.scoreConfig = confirmed;
            state.scoreConfirmedConfig = cloneScoreConfig(confirmed);
            if (state.session) {
                state.session.score_config = confirmed;
            }
            renderParentPanel(state.session);
            renderRunner((state.session || {}).runner);
            updatePlannerShortcut();
        } else {
            state.scoreConfirmedConfig = cloneScoreConfig(next);
        }
    } catch (error) {
        if (seq === state.scoreSeq) {
            const rollback = cloneScoreConfig(state.scoreConfirmedConfig || prev);
            state.scoreConfig = rollback;
            if (state.session) {
                state.session.score_config = rollback;
            }
            state.scoreSaveError = `Save failed: ${error.message}`;
            renderParentPanel(state.session);
            renderRunner((state.session || {}).runner);
            updatePlannerShortcut();
        }
    } finally {
        state.scorePendingSaves = Math.max(0, state.scorePendingSaves - 1);
    }
}

function saveActiveSkillConfig(patch) {
    return isScoreSkillMode() ? saveScoreConfig(patch) : saveParentConfig(patch);
}

function setParentModalBackgroundInert(active) {
    const lock = Boolean(active || state.parentModalTurn);
    const topbar = document.querySelector(".topbar");
    const keybar = $("keybar-editor") || $("key-popover");
    const updatePop = $("update-popover");
    const cover = document.querySelector("#dashboard-view > .book-cover");
    const parentPanel = $("parent-panel");
    const cmPanel = $("cm-panel");
    const utilPanel = $("utilities-panel");
    if (topbar) topbar.inert = lock;
    if (keybar) keybar.inert = lock;
    if (updatePop) updatePop.inert = lock;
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
    const grid = $("parent-calendar-grid");
    if (grid && turn) {
        const exact = grid.querySelector(`[data-turn="${turn}"]:not(:disabled)`);
        if (exact) {
            exact.focus({ preventScroll: true });
            return;
        }
        const cards = Array.from(grid.querySelectorAll("[data-turn]:not(:disabled)"));
        if (cards.length) {
            const tNum = Number(turn);
            let nextCard = cards.find((c) => Number(c.dataset.turn) > tNum);
            if (!nextCard) {
                nextCard = cards[cards.length - 1];
            }
            if (nextCard) {
                nextCard.focus({ preventScroll: true });
                return;
            }
        }
    }
    const activeTab = document.querySelector('#parent-year-tabs [aria-selected="true"]');
    if (activeTab) {
        activeTab.focus({ preventScroll: true });
    }
}

function openParentTurnModal(turn) {
    const tNum = Number(turn);
    const catalog = state.parentCatalog || (state.session && state.session.parent_catalog) || {};
    const byTurn = buildParentTurnMap(catalog);
    if (!tNum || !byTurn.get(tNum)) {
        return;
    }
    if (state.keyEditorOpen) closeKeyPopover(false);
    if (state.updatePopoverOpen) closeUpdatePopover(false);
    closeUtilitiesPicker();
    state.parentModalTurn = tNum;
    state.parentModalGrade = 0;
    state.parentModalSig = "";
    renderParentTurnModal(state.session, { initialOpen: true });
    const modal = $("parent-turn-modal");
    if (modal && !modal.hidden) {
        setParentModalBackgroundInert(true);
        const listHost = $("parent-modal-list");
        const selectedCard = listHost ? listHost.querySelector(".parent-pick-card.is-selected") : null;
        if (selectedCard && typeof selectedCard.scrollIntoView === "function") {
            selectedCard.scrollIntoView({ block: "nearest" });
        }
        const focusTarget = (selectedCard && !selectedCard.disabled)
            ? selectedCard
            : (listHost ? listHost.querySelector(".parent-pick-card:not(:disabled)") : null);
        if (focusTarget) {
            focusTarget.focus({ preventScroll: true });
        } else {
            const closeBtn = $("parent-modal-close-btn");
            if (closeBtn) closeBtn.focus({ preventScroll: true });
        }
    }
}

function closeParentTurnModal(restoreFocus) {
    const turn = state.parentModalTurn;
    const shouldFocus = restoreFocus !== false;
    disarmInlineConfirm($("parent-modal-clear-btn"));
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

function buildParentCheckSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "parent-pick-check");
    svg.setAttribute("width", "12");
    svg.setAttribute("height", "12");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M2 6.4L4.7 9L10 3.2");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
}

function renderParentTurnModal(session, opts) {
    const backdrop = $("parent-turn-modal");
    if (!backdrop) {
        return;
    }
    const turn = state.parentModalTurn;
    if (!turn) {
        backdrop.hidden = true;
        return;
    }
    const options = opts || {};
    const activeSession = session || state.session;
    const catalog = state.parentCatalog || (activeSession && activeSession.parent_catalog) || {};
    const byTurn = buildParentTurnMap(catalog);
    const tRow = byTurn.get(Number(turn));
    if (!tRow) {
        state.parentModalTurn = null;
        state.parentModalSig = "";
        backdrop.hidden = true;
        setParentModalBackgroundInert(false);
        return;
    }
    backdrop.hidden = false;

    const cfg = getParentConfig(activeSession);
    const sched = cfg.race_schedule || {};
    const tKey = String(turn);
    const apts = getEffectiveParentAptitudes(activeSession);
    const minApt = Number(state.parentMinApt || 7);
    const bannerSet = new Set(Array.isArray(catalog.banner_race_ids) ? catalog.banner_race_ids : []);
    const isLocked = Boolean((activeSession && activeSession.runner && activeSession.runner.running === true) || state.careerStarting);
    const career = activeCareerInfo(activeSession);
    const careerActive = Boolean(career && career.active === true);
    const curTurn = getParentCurrentTurn(activeSession);
    const isPast = Boolean(careerActive && Number(turn) < curTurn);
    const readOnly = Boolean(isLocked || isPast);
    const raceHistory = career ? getParentRaceHistoryByProgram(activeSession) : new Map();
    const mandatoryTurns = getParentMandatoryTurns(activeSession, catalog);
    const lookup = buildParentRaceLookup(catalog);
    const g1TurnCounts = buildParentG1TurnCounts(catalog);
    let pastHist = null;
    if (isPast) {
        for (const row of raceHistory.values()) {
            if (Number(row.turn) === Number(turn)) {
                pastHist = row;
                break;
            }
        }
    }
    const schedPid = isPast ? Number((pastHist && pastHist.program_id) || 0) : Number(sched[tKey] || 0);
    const wonRaceIds = new Set();
    if (careerActive) {
        for (const row of raceHistory.values()) {
            if (Number(row.result_rank) === 1 && Number(row.turn) !== Number(turn)) {
                const info = lookup.get(`${Number(row.turn)}:${Number(row.program_id)}`);
                if (info && Number(info.race_id) > 0) {
                    wonRaceIds.add(Number(info.race_id));
                }
            }
        }
    }
    const plannedRaceIds = new Set();
    for (const [tk, pidVal] of Object.entries(sched)) {
        const otherTurn = Number(tk);
        if (otherTurn === Number(turn) || mandatoryTurns[tk]) continue;
        if (careerActive && otherTurn < curTurn) continue;
        const info = lookup.get(`${otherTurn}:${Number(pidVal)}`);
        if (info && Number(info.race_id) > 0) {
            plannedRaceIds.add(Number(info.race_id));
        }
    }
    for (const [mtk, mInfo] of Object.entries(mandatoryTurns)) {
        const otherTurn = Number(mtk);
        if (otherTurn === Number(turn)) continue;
        if (careerActive && otherTurn < curTurn) continue;
        if (mInfo && Number(mInfo.race_id) > 0) {
            plannedRaceIds.add(Number(mInfo.race_id));
        }
    }
    const rStats = activeSession && activeSession.runner && activeSession.runner.running === true && activeSession.runner.stats
        ? activeSession.runner.stats
        : null;
    let liveFans = null;
    if (rStats && rStats.fans != null) {
        liveFans = Number(rStats.fans);
    } else if (career && career.stats && career.stats.fans != null) {
        liveFans = Number(career.stats.fans);
    } else if (career && career.fans != null) {
        liveFans = Number(career.fans);
    }
    if (liveFans !== null && !Number.isFinite(liveFans)) {
        liveFans = null;
    }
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
        runTag.hidden = !isLocked;
        runTag.textContent = "Locked · running";
    }
    const metaTag = $("parent-modal-meta-tag");
    if (metaTag) {
        let metaText = "";
        if (isPast) {
            metaText = pastHist && Number(pastHist.result_rank) === 1 ? "Past · Won" : "Past turn";
        } else {
            const occ = new Set(careerActive ? [...raceHistory.values()].map((r) => Number(r.turn)) : []);
            const optSet = new Set();
            for (const tk of Object.keys(sched)) {
                const tn = Number(tk);
                if (tn >= curTurn && !mandatoryTurns[tk]) {
                    occ.add(tn);
                    optSet.add(tn);
                }
            }
            for (const mtk of Object.keys(mandatoryTurns)) {
                const mn = Number(mtk);
                if (mn >= curTurn) occ.add(mn);
            }
            const tN = Number(turn);
            const formsStreak = (occ.has(tN - 2) && occ.has(tN - 1)) ||
                (occ.has(tN - 1) && optSet.has(tN + 1)) ||
                (occ.has(tN + 1) && optSet.has(tN + 2));
            if (formsStreak) {
                metaText = "3+ streak";
            }
        }
        metaTag.hidden = !metaText;
        metaTag.textContent = metaText;
        metaTag.classList.toggle("is-warn", metaText === "3+ streak");
    }
    const searchNote = $("parent-modal-search-note");
    if (searchNote) {
        searchNote.hidden = !q;
        searchNote.textContent = q ? `Matching "${rawSearch}"` : "";
    }
    const clearBtn = $("parent-modal-clear-btn");
    if (clearBtn) {
        clearBtn.hidden = readOnly || schedPid <= 0;
        clearBtn.disabled = readOnly;
        if (clearBtn.hidden || clearBtn.disabled) {
            disarmInlineConfirm(clearBtn);
        }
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
            if (gradeHost.dataset.navBound !== "1") {
                gradeHost.dataset.navBound = "1";
                gradeHost.addEventListener("keydown", (event) => {
                    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                    const btns = Array.from(gradeHost.querySelectorAll("button:not(:disabled)"));
                    const cur = btns.indexOf(document.activeElement);
                    if (cur === -1 || btns.length < 2) return;
                    event.preventDefault();
                    let idx = cur;
                    if (event.key === "ArrowRight") idx = (cur + 1) % btns.length;
                    else if (event.key === "ArrowLeft") idx = (cur - 1 + btns.length) % btns.length;
                    else if (event.key === "Home") idx = 0;
                    else if (event.key === "End") idx = btns.length - 1;
                    btns[idx].focus();
                    btns[idx].click();
                });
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
            btn.title = empty ? `No ${gi.label} races this turn` : "";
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
        if (Number(a.grade) === 100) {
            const aRid = Number(a.race_id || 0);
            const bRid = Number(b.race_id || 0);
            const aUnclaimed = (!wonRaceIds.has(aRid) && !plannedRaceIds.has(aRid)) ? 1 : 0;
            const bUnclaimed = (!wonRaceIds.has(bRid) && !plannedRaceIds.has(bRid)) ? 1 : 0;
            if (aUnclaimed !== bUnclaimed) {
                return bUnclaimed - aUnclaimed;
            }
            const aOnce = (g1TurnCounts.get(aRid) || 0) === 1 ? 1 : 0;
            const bOnce = (g1TurnCounts.get(bRid) || 0) === 1 ? 1 : 0;
            if (aOnce !== bOnce) {
                return bOnce - aOnce;
            }
        }
        return Number(b.fans_1st || 0) - Number(a.fans_1st || 0);
    });

    const filterSig = `${turn}|${state.parentModalGrade}|${state.parentModalCompatOnly ? 1 : 0}`;
    const filterChanged = options.initialOpen || listHost.dataset.filterSig !== filterSig;
    const modalSig = JSON.stringify([
        turn,
        schedPid,
        state.parentModalGrade,
        state.parentModalCompatOnly,
        q,
        minApt,
        readOnly,
        apts.ground,
        apts.distance,
        Number(turn) === curTurn ? liveFans : null,
        raceHistory.size,
        sched,
        Object.keys(mandatoryTurns),
        races.map((r) => r.program_id),
    ]);
    if (modalSig === state.parentModalSig) {
        return;
    }
    state.parentModalSig = modalSig;
    listHost.dataset.filterSig = filterSig;

    const prevScroll = filterChanged ? 0 : listHost.scrollTop;
    const activeEl = document.activeElement;
    const prevFocusedPid = activeEl && listHost.contains(activeEl) && activeEl.dataset && activeEl.dataset.pid
        ? String(activeEl.dataset.pid)
        : null;
    const wasInList = Boolean(activeEl && listHost.contains(activeEl));
    listHost.innerHTML = "";

    const schedRace = schedPid > 0 ? allTurnRaces.find((r) => Number(r.program_id) === schedPid) : null;
    const schedHiddenByFilter = Boolean(schedRace && !races.some((r) => Number(r.program_id) === schedPid));
    if (schedHiddenByFilter) {
        const noteRow = make("div", "parent-modal-hidden-note");
        noteRow.append(make("span", "", `Scheduled: ${sanitizeText(schedRace.name)} (hidden by filter)`));
        const showBtn = make("button", "text-btn", "Show");
        showBtn.type = "button";
        showBtn.addEventListener("click", () => {
            const gMatch = state.parentModalGrade === 0 ||
                (state.parentModalGrade === 400 ? Number(schedRace.grade) >= 400 : Number(schedRace.grade) === state.parentModalGrade);
            const cMatch = !state.parentModalCompatOnly || raceAptGrades(schedRace, apts).min >= minApt;
            if (!gMatch) state.parentModalGrade = 0;
            if (!cMatch) state.parentModalCompatOnly = false;
            state.parentModalSig = "";
            renderParentTurnModal(state.session);
            const shownCard = listHost.querySelector(`[data-pid="${schedPid}"]`);
            if (shownCard && !shownCard.disabled) {
                shownCard.focus({ preventScroll: true });
            }
        });
        noteRow.append(showBtn);
        listHost.append(noteRow);
    }

    if (races.length === 0) {
        const emptyBox = make("div", "parent-pick-empty");
        emptyBox.append(make("span", "", "No matching races"));
        if (state.parentModalGrade !== 0 || state.parentModalCompatOnly) {
            const resetFiltersBtn = make("button", "text-btn", "Reset filters");
            resetFiltersBtn.type = "button";
            resetFiltersBtn.addEventListener("click", () => {
                if (state.parentModalGrade !== 0) {
                    const anyCompat = !state.parentModalCompatOnly || allTurnRaces.some((r) => raceAptGrades(r, apts).min >= minApt);
                    state.parentModalGrade = 0;
                    if (!anyCompat) {
                        state.parentModalCompatOnly = false;
                    }
                } else {
                    state.parentModalCompatOnly = false;
                }
                state.parentModalSig = "";
                renderParentTurnModal(state.session);
                const firstCard = listHost.querySelector(".parent-pick-card:not(:disabled)") || $("parent-modal-close-btn");
                if (firstCard) firstCard.focus({ preventScroll: true });
            });
            emptyBox.append(" ", resetFiltersBtn);
        }
        listHost.append(emptyBox);
        listHost.scrollTop = 0;
        if (wasInList) {
            const fallback = listHost.querySelector("button") || $("parent-modal-close-btn");
            if (fallback) fallback.focus({ preventScroll: true });
        }
        return;
    }

    const colHead = make("div", "parent-modal-col-head");
    colHead.setAttribute("aria-hidden", "true");
    colHead.append(make("span", "", "Surf"), make("span", "", "Dist"));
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
        card.dataset.pid = String(pid);
        card.disabled = readOnly;
        card.setAttribute("aria-pressed", String(selected));

        const thumb = make("div", "parent-pick-thumb");
        if (bannerSet.size === 0 || bannerSet.has(rid)) {
            const img = document.createElement("img");
            img.src = `/assets/parent/races/${rid}.webp`;
            img.alt = "";
            img.width = 220;
            img.height = 110;
            img.decoding = "async";
            attachBannerFallback(img, raceName);
            thumb.append(img);
        } else {
            thumb.append(make("span", "parent-banner-fallback", raceName));
        }
        card.append(thumb);

        const body = make("div", "parent-pick-body");
        const top = make("div", "parent-pick-top");
        top.append(buildParentGradeBadge(r.grade, r.grade_label));
        top.append(make("span", "parent-pick-name", raceName));
        if (selected) {
            top.append(buildParentCheckSvg());
        }
        body.append(top);

        const surfTxt = Number(r.ground) === 2 ? "Dirt" : "Turf";
        const meta = make("div", "parent-pick-meta");
        meta.append(document.createTextNode(`${surfTxt} ${r.distance}m · ${normalizeTrackLabel(r.track)} · +${Number(r.fans_1st || 0).toLocaleString()}\u00a0fans`));
        const needFans = Number(r.need_fans || 0);
        if (needFans > 0) {
            meta.append(document.createTextNode(" · "));
            const reqTxt = `Req\u00a0${formatCompactFans(needFans)}`;
            if (careerActive && Number(turn) === curTurn && liveFans !== null && liveFans < needFans) {
                meta.append(make("span", "is-warn", reqTxt));
            } else {
                meta.append(document.createTextNode(reqTxt));
            }
        }
        if (wonRaceIds.has(rid)) {
            meta.append(document.createTextNode(" · Won"));
        } else if (plannedRaceIds.has(rid)) {
            meta.append(document.createTextNode(" · Planned"));
        }
        body.append(meta);
        card.append(body);

        const gGrade = APT_GRADES[sc.gApt] || "?";
        const dGrade = APT_GRADES[sc.dApt] || "?";
        const aptBox = make("div", `parent-pick-apt${incompat ? " is-warn" : ""}`);
        aptBox.title = `Surface ${gGrade}, Distance ${dGrade}`;
        const srApt = make("span", "sr-only", `Surface ${gGrade}, Distance ${dGrade}`);
        const gSpan = make("span", sc.gApt >= minApt ? "apt-ok" : "apt-bad", gGrade);
        gSpan.setAttribute("aria-hidden", "true");
        const dSpan = make("span", sc.dApt >= minApt ? "apt-ok" : "apt-bad", dGrade);
        dSpan.setAttribute("aria-hidden", "true");
        aptBox.append(srApt, gSpan, dSpan);
        card.append(aptBox);

        card.addEventListener("click", () => {
            const liveLocked = Boolean((state.session && state.session.runner && state.session.runner.running === true) || state.careerStarting);
            const livePast = Boolean(activeCareerInfo(state.session) && Number(turn) < getParentCurrentTurn(state.session));
            if (liveLocked || livePast) {
                return;
            }
            const latestCfg = getParentConfig(state.session);
            const latestSched = { ...(latestCfg.race_schedule || {}) };
            if (Number(latestSched[tKey] || 0) === pid) {
                closeParentTurnModal(true);
                return;
            }
            latestSched[tKey] = pid;
            state.parentAutoNote = "";
            closeParentTurnModal(false);
            saveParentConfig({ race_schedule: latestSched });
            focusParentCalendarTurn(turn);
        });
        listHost.append(card);
    }
    listHost.scrollTop = prevScroll;
    if (prevFocusedPid) {
        const nextCard = listHost.querySelector(`button.parent-pick-card[data-pid="${prevFocusedPid}"]:not(:disabled)`);
        if (nextCard) {
            nextCard.focus({ preventScroll: true });
        } else {
            const fallback = listHost.querySelector("button.parent-pick-card:not(:disabled)") || $("parent-modal-close-btn");
            if (fallback) fallback.focus({ preventScroll: true });
        }
    }
}

function normalizeSkillSearch(raw) {
    return String(raw || "")
        .toLowerCase()
        .replace(/[,'"\-]/g, "")
        .replace(/[○◎]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function computeParentTraineeFitInfo(session, cfg) {
    const apts = getEffectiveParentAptitudes(session);
    if (!apts || apts.source === "manual") {
        return { available: false, mask: 0, label: "" };
    }
    const minApt = Number(state.parentMinApt || 7);
    let mask = 0;
    const gNames = [];
    const dNames = [];
    const sNames = [];
    const gLabels = ["Turf", "Dirt"];
    const dLabels = ["Sprint", "Mile", "Med", "Long"];
    const sLabels = ["Front", "Pace", "Late", "End"];
    for (let i = 0; i < 2; i += 1) {
        if ((apts.ground[i] || 1) >= minApt) {
            mask |= (1 << i);
            gNames.push(gLabels[i]);
        }
    }
    for (let i = 0; i < 4; i += 1) {
        if ((apts.distance[i] || 1) >= minApt) {
            mask |= (1 << (2 + i));
            dNames.push(dLabels[i]);
        }
    }
    const chosenStyle = Number((cfg && cfg.running_style) || 0);
    if (chosenStyle >= 1 && chosenStyle <= 4) {
        mask |= (1 << (5 + chosenStyle));
        sNames.push(sLabels[chosenStyle - 1]);
    } else if (apts.hasWire) {
        for (let i = 0; i < 4; i += 1) {
            if ((apts.style[i] || 1) >= minApt) {
                mask |= (1 << (6 + i));
                sNames.push(sLabels[i]);
            }
        }
    }
    if (!mask) {
        return { available: false, mask: 0, label: "" };
    }
    const parts = [];
    if (gNames.length) parts.push(gNames.join("/"));
    if (dNames.length) parts.push(dNames.join("/"));
    if (sNames.length) parts.push(sNames.join("/"));
    return { available: true, mask, label: parts.join(" · ") };
}

function skillFitsMask(skill, fitMask) {
    const sm = Number((skill && skill.fitMask) || 0);
    if (!sm || !fitMask) return true;
    if ((sm & 3) && (fitMask & 3) && !(sm & fitMask & 3)) return false;
    if ((sm & 60) && (fitMask & 60) && !(sm & fitMask & 60)) return false;
    if ((sm & 960) && (fitMask & 960) && !(sm & fitMask & 960)) return false;
    return true;
}

function canonicalizeParentWhitelist(ids) {
    const next = new Set(ids);
    if (!state.parentShop || !state.parentShop.size) return [...next];
    for (const id of [...next]) {
        const sk = state.parentShop.get(id);
        for (let prev = sk && state.parentShop.get(sk.lower); prev; prev = state.parentShop.get(prev.lower)) {
            next.delete(prev.id);
        }
    }
    return [...next];
}

function getMissingEventTargetSkills(cfg) {
    if (!state.parentShop || !state.parentShop.size || !cfg) return [];
    const targets = Array.isArray(cfg.target_skills) ? cfg.target_skills : [];
    if (!targets.length) return [];
    const selected = new Set(cfg.skill_whitelist || []);
    const covered = new Set(selected);
    for (const id of selected) {
        const sk = state.parentShop.get(id);
        for (let prev = sk && state.parentShop.get(sk.lower); prev; prev = state.parentShop.get(prev.lower)) {
            covered.add(prev.id);
        }
    }
    const missing = [];
    const seen = new Set();
    for (const rawId of targets) {
        const id = Number(rawId);
        if (!state.parentShop.has(id) || covered.has(id) || seen.has(id)) continue;
        seen.add(id);
        missing.push(id);
    }
    return missing;
}

function parentSkillEffectWords(effects, rarity) {
    const words = [rarity === 2 ? "gold" : "white"];
    const mask = Number(effects || 0);
    if (mask & 1) words.push("speed");
    if (mask & 2) words.push("accel acceleration");
    if (mask & 4) words.push("recovery stamina heal");
    if (mask & 8) words.push("debuff");
    if (mask & 16) words.push("passive green");
    if (!(mask & 31)) words.push("other");
    return words.join(" ");
}

function computeSkillChainSp(skill) {
    if (!skill) return 0;
    let total = Number(skill.baseCost || 0);
    if (!state.parentShop) return total;
    for (let prev = state.parentShop.get(skill.lower); prev; prev = state.parentShop.get(prev.lower)) {
        total += Number(prev.baseCost || 0);
    }
    return total;
}

async function loadParentShop() {
    if (state.parentShopLoading || state.parentShop) return;
    state.parentShopLoading = true;
    state.parentShopError = "";
    try {
        const [shopRes, metaRes] = await Promise.all([
            fetch("/data/parent_skills.json", { cache: "no-store" }),
            fetch("/api/skills/meta", { cache: "no-store" }).catch(() => null),
        ]);
        if (!shopRes.ok) throw new Error("Skill catalog unavailable");
        const data = await shopRes.json();
        if (!Array.isArray(data) || !data.length) throw new Error("Empty skill catalog");
        let metaMap = {};
        if (metaRes && metaRes.ok) {
            try {
                const metaJson = await metaRes.json();
                if (metaJson && metaJson.meta && typeof metaJson.meta === "object") {
                    metaMap = metaJson.meta;
                }
            } catch (_err) {
                metaMap = {};
            }
        }
        state.skillMeta = metaMap;
        const skills = new Map(data.map(([id, rawName, rarity, icon, lower, effects, rawCond, rawFit]) => {
            const rawClean = sanitizeText(rawName);
            const name = rawClean.replace(/ ([○◎])$/, "\u00a0$1");
            const key = rawClean.toLowerCase();
            const norm = normalizeSkillSearch(rawClean);
            const cond = sanitizeText(rawCond || "");
            const condNorm = normalizeSkillSearch(cond || "universal any");
            const metaWords = parentSkillEffectWords(effects, rarity);
            const ownNorm = [norm, condNorm, metaWords].filter(Boolean).join(" ");
            const fitMask = Number(rawFit || 0);
            const pair = Array.isArray(metaMap[String(id)]) ? metaMap[String(id)] : null;
            const baseCost = pair ? Number(pair[0] || 0) : 0;
            const gradeValue = pair ? Number(pair[1] || 0) : 0;
            return [id, { id, name, rarity, icon, lower, effects, cond, condNorm, ownNorm, fitMask, key, norm, familyNorm: ownNorm, baseCost, gradeValue }];
        }));
        for (const skill of skills.values()) {
            const base = skills.get(skill.lower);
            if (base) base.upgrade = skill;
        }
        for (const skill of skills.values()) {
            const parts = [skill.ownNorm];
            for (let prev = skills.get(skill.lower); prev; prev = skills.get(prev.lower)) {
                parts.push(prev.norm, prev.condNorm);
            }
            for (let up = skill.upgrade; up; up = up.upgrade) {
                parts.push(up.norm, up.condNorm);
            }
            skill.familyNorm = parts.filter(Boolean).join(" ");
        }
        state.parentShop = skills;
        state.parentShopError = "";
        const curCfg = getParentConfig(state.session);
        if (curCfg && Array.isArray(curCfg.skill_whitelist) && curCfg.skill_whitelist.length > 0) {
            const rawSrc = (state.parentConfig && Array.isArray(state.parentConfig.skill_whitelist))
                ? state.parentConfig.skill_whitelist
                : ((state.session && state.session.parent_config && Array.isArray(state.session.parent_config.skill_whitelist))
                    ? state.session.parent_config.skill_whitelist
                    : curCfg.skill_whitelist);
            const canon = canonicalizeParentWhitelist(rawSrc);
            if (canon.length !== rawSrc.length) {
                const nextCfg = { ...curCfg, skill_whitelist: canon };
                state.parentConfig = nextCfg;
                if (state.session) {
                    state.session.parent_config = nextCfg;
                }
                if (state.parentConfirmedConfig) {
                    state.parentConfirmedConfig = { ...state.parentConfirmedConfig, skill_whitelist: [...canon] };
                }
            }
        }
    } catch (error) {
        state.parentShop = new Map();
        state.parentShopError = sanitizeText((error && error.message) || "Skill catalog unavailable.");
        setStatus(state.parentShopError, "error", "shop_error");
    } finally {
        state.parentShopLoading = false;
        if (state.parentFolio === "events") state.parentEvRenderSig = "";
        const anchorInfo = state.parentModeScrollAnchor;
        const filtersPanel = $("parent-folio-filters");
        const purchasesBar = $("parent-purchases");
        const prevTop = anchorInfo && purchasesBar && filtersPanel && !filtersPanel.hidden
            ? anchorInfo.anchorTop
            : (purchasesBar && filtersPanel && !filtersPanel.hidden && state.parentFolio === "filters"
                ? purchasesBar.getBoundingClientRect().top
                : null);
        renderParentPanel(state.session);
        const curCfg = getActiveSkillConfig(state.session);
        if (filtersPanel && curCfg && curCfg.purchase_mode === "whitelist" && state.parentShop && state.parentShop.size > 0) {
            filtersPanel.style.minHeight = "";
        }
        state.parentModeScrollAnchor = null;
        if (prevTop !== null && purchasesBar && filtersPanel && !filtersPanel.hidden) {
            const curTop = purchasesBar.getBoundingClientRect().top;
            const delta = Math.round(curTop - prevTop);
            if (Math.abs(delta) > 1) {
                window.scrollBy(0, delta);
            }
        }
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
    const text = make("span", "skill-row-copy");
    if (query) {
        const at = skill.key ? skill.key.indexOf(query) : -1;
        if (at !== -1) {
            const end = at + query.length;
            text.append(skill.name.slice(0, at), make("mark", "", skill.name.slice(at, end)), skill.name.slice(end));
        } else {
            text.textContent = skill.name;
        }
    } else {
        text.textContent = skill.name;
    }
    if (picked) row.setAttribute("aria-label", "Remove " + skill.name);
    const subParts = [];
    if (skill.cond) subParts.push(skill.cond);
    const spCost = computeSkillChainSp(skill);
    if (spCost > 0) subParts.push(spCost + " SP");
    if (picked || query || showIncludes) {
        const required = [];
        for (let prev = state.parentShop && state.parentShop.get(skill.lower); prev; prev = state.parentShop.get(prev.lower)) {
            required.unshift(prev.name);
        }
        if (required.length) subParts.push("incl. " + required.join(", "));
    }
    if (subParts.length) {
        text.append(make("small", "", subParts.join(" · ")));
    }
    if (skill.icon) row.append(parentSkillIcon(skill.icon));
    row.append(text);
    return row;
}

function buildPriorityQueueRow(skill, rankIdx, totalCount, tier, running) {
    const row = make("div", "pq-row" + (skill.rarity === 2 ? " is-gold" : "") + (running ? " is-locked" : ""));
    row.setAttribute("role", "listitem");
    row.dataset.pqSkill = String(skill.id);
    row.dataset.tier = String(tier);
    row.draggable = !running;

    const grip = make("span", "pq-grip", "⋮⋮");
    grip.setAttribute("aria-hidden", "true");
    grip.title = running ? "" : "Drag to reorder";

    const rank = make("span", "pq-rank", "#" + (rankIdx + 1));

    const icon = skill.icon ? parentSkillIcon(skill.icon) : make("span", "pq-icon-ph");

    const copy = make("div", "pq-copy");
    copy.append(make("span", "pq-name", skill.name));
    const metaParts = [];
    if (skill.cond) metaParts.push(skill.cond);
    const spCost = computeSkillChainSp(skill);
    if (spCost > 0) metaParts.push(spCost + " SP");
    const required = [];
    for (let prev = state.parentShop && state.parentShop.get(skill.lower); prev; prev = state.parentShop.get(prev.lower)) {
        required.unshift(prev.name);
    }
    if (required.length) metaParts.push("incl. " + required.join(", "));
    if (metaParts.length) {
        copy.append(make("span", "pq-meta", metaParts.join(" · ")));
    }

    const tierBtn = make("button", "pq-tier-btn", SKILL_TIER_LABELS[tier] || "High");
    tierBtn.type = "button";
    tierBtn.dataset.pqAct = "tier";
    tierBtn.dataset.pqId = String(skill.id);
    tierBtn.dataset.tier = String(tier);
    tierBtn.disabled = running;
    tierBtn.title = running
        ? (SKILL_TIER_FULL[tier] || "High") + " priority"
        : "Priority: " + (SKILL_TIER_FULL[tier] || "High") + " · Click to cycle (Must / High / Normal)";
    tierBtn.setAttribute("aria-label", skill.name + " priority " + (SKILL_TIER_FULL[tier] || "High") + ", click to change");

    const acts = make("div", "pq-acts");
    const upBtn = make("button", "pq-act-btn", "↑");
    upBtn.type = "button";
    upBtn.dataset.pqAct = "up";
    upBtn.dataset.pqId = String(skill.id);
    upBtn.disabled = running || rankIdx === 0;
    upBtn.title = "Move up";
    upBtn.setAttribute("aria-label", "Move " + skill.name + " up");

    const downBtn = make("button", "pq-act-btn", "↓");
    downBtn.type = "button";
    downBtn.dataset.pqAct = "down";
    downBtn.dataset.pqId = String(skill.id);
    downBtn.disabled = running || rankIdx >= totalCount - 1;
    downBtn.title = "Move down";
    downBtn.setAttribute("aria-label", "Move " + skill.name + " down");

    const rmBtn = make("button", "pq-act-btn is-rm", "×");
    rmBtn.type = "button";
    rmBtn.dataset.pqAct = "remove";
    rmBtn.dataset.pqId = String(skill.id);
    rmBtn.disabled = running;
    rmBtn.title = "Remove " + skill.name;
    rmBtn.setAttribute("aria-label", "Remove " + skill.name);

    acts.append(upBtn, downBtn, rmBtn);
    row.append(grip, rank, icon, copy, tierBtn, acts);
    return row;
}

function parentCatalogRows(query, fitInfo) {
    const rows = document.createDocumentFragment();
    const effect = state.parentEffect;
    const useFits = Boolean(state.parentFitsOnly && fitInfo && fitInfo.available);
    const normQ = normalizeSkillSearch(query);
    const tokens = normQ ? normQ.split(" ").filter(Boolean) : [];
    const matches = (skill) =>
        (!state.parentRarity || skill.rarity === state.parentRarity) &&
        (!effect || (effect === 32 ? !(skill.effects & 31) : skill.effects & effect)) &&
        (!useFits || skillFitsMask(skill, fitInfo.mask));
    const matchesQuery = (skill) => {
        if (!tokens.length) return true;
        return tokens.every((tok) => skill.familyNorm.includes(tok) || skill.key.includes(tok));
    };
    const paired = !query && !state.parentRarity;
    const list = $("parent-shop-list");
    list.classList.toggle("has-families", paired);
    let count = 0;
    if (!paired) {
        const showInc = state.parentRarity === 2 || state.parentRarity === 1;
        const matched = [];
        for (const skill of state.parentShop.values()) {
            if (!matches(skill) || !matchesQuery(skill)) continue;
            let rank = 4;
            if (!tokens.length) {
                rank = 0;
            } else if (skill.norm === normQ) {
                rank = 0;
            } else if (skill.norm.startsWith(normQ)) {
                rank = 1;
            } else if (tokens.every((tok) => skill.norm.includes(tok))) {
                rank = 2;
            } else if (tokens.every((tok) => skill.ownNorm.includes(tok))) {
                rank = 3;
            }
            matched.push({ skill, rank });
        }
        if (tokens.length) {
            matched.sort((a, b) => a.rank - b.rank || a.skill.key.localeCompare(b.skill.key));
        }
        matched.forEach(({ skill }, idx) => {
            const rowEl = parentSkillRow(skill, false, query, showInc);
            if (query && idx === 0) rowEl.classList.add("is-enter-target");
            rows.append(rowEl);
            count += 1;
        });
    } else {
        for (const root of state.parentShop.values()) {
            if (root.lower) continue;
            const family = make("div", "parent-skill-family");
            for (let skill = root; skill; skill = skill.upgrade) {
                if (!matches(skill)) continue;
                count += 1;
                if (skill.rarity === 1 && skill.lower && family.childElementCount) {
                    const level = make("button", "parent-double", "◎ +");
                    level.type = "button";
                    level.dataset.skill = String(skill.id);
                    level.title = skill.name;
                    level.setAttribute("aria-label", skill.name);
                    family.classList.add("has-double");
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
            state.parentFitsOnly = false;
            renderParentShop(getActiveSkillConfig(state.session), Boolean(state.session?.runner?.running || state.careerStarting));
            if (search) search.focus({ preventScroll: true });
        });
        emptyWrap.append(" ", resetBtn);
        rows.append(emptyWrap);
    }
    return { frag: rows, count };
}

function flushParentExtraInput() {
    const input = $("parent-extra");
    if (!input || input.disabled) return;
    const cfg = getParentConfig(state.session);
    if (cfg.purchase_mode !== "whitelist") return;
    const raw = input.valueAsNumber;
    const extra = Number.isFinite(raw) ? Math.max(0, Math.min(99, Math.trunc(raw))) : cfg.extra_skills;
    input.value = String(extra);
    if (extra !== cfg.extra_skills) {
        saveParentConfig({ extra_skills: extra });
    }
}

function renderParentShop(cfg, running) {
    const orderedIds = orderWhitelistByPriority(cfg.skill_whitelist || [], cfg.skill_priorities || {});
    const prios = cfg.skill_priorities || {};
    const selected = new Set(orderedIds);
    const rankMap = new Map();
    orderedIds.forEach((id, idx) => rankMap.set(id, idx + 1));
    const list = $("parent-shop-list");
    const picks = $("parent-picked-list");
    const view = $("parent-show-selected");
    const input = $("parent-extra");
    if (document.activeElement !== input) input.value = String(cfg.extra_skills);
    input.disabled = running;
    const extraHint = $("parent-extra-hint");
    if (extraHint) {
        extraHint.textContent = cfg.extra_skills > 0 ? "After queue" : "Queue only";
    }
    for (const button of $("parent-extra-line").querySelectorAll("[data-step]")) {
        button.disabled = running || (button.dataset.step === "-1" ? cfg.extra_skills === 0 : cfg.extra_skills === 99);
    }
    const query = $("parent-shop-search").value.trim().toLowerCase();
    $("parent-search-reset").hidden = !$("parent-shop-search").value;
    for (const button of $("parent-rarity").querySelectorAll("button[data-rarity]")) {
        button.setAttribute("aria-pressed", String(state.parentRarity === Number(button.dataset.rarity)));
    }
    const fitInfo = computeParentTraineeFitInfo(state.session, cfg);
    const fitsBtn = $("parent-shop-fits");
    if (fitsBtn) {
        fitsBtn.hidden = !fitInfo.available;
        const fitsActive = Boolean(state.parentFitsOnly && fitInfo.available);
        fitsBtn.setAttribute("aria-pressed", String(fitsActive));
        fitsBtn.title = fitInfo.available ? ("Show skills fitting " + fitInfo.label) : "";
    }
    for (const button of $("parent-types").querySelectorAll("button[data-effect]")) {
        button.setAttribute("aria-pressed", String(state.parentEffect === Number(button.dataset.effect)));
    }
    const isScore = isScoreSkillMode();
    $("parent-selected-count").textContent = orderedIds.length;
    let totalSp = 0;
    let nMust = 0;
    let nHigh = 0;
    let nNorm = 0;
    for (const id of orderedIds) {
        const t = getSkillPriority(prios, id);
        if (t === 1) nMust += 1;
        else if (t === 2) nHigh += 1;
        else nNorm += 1;
        const sk = state.parentShop && state.parentShop.get(id);
        totalSp += computeSkillChainSp(sk);
    }
    const spEstEl = $("parent-selected-sp");
    if (spEstEl) {
        spEstEl.hidden = !orderedIds.length || totalSp <= 0;
        spEstEl.textContent = totalSp > 0 ? ("~" + totalSp.toLocaleString() + " SP") : "";
        spEstEl.title = "Estimated base SP before hint discounts";
    }
    const hintLine = $("pq-hint-line");
    if (hintLine) {
        hintLine.hidden = !orderedIds.length;
    }
    const zeroBuyWarn = orderedIds.length === 0 && !cfg.fallback_scoremax && (isScore || cfg.extra_skills === 0);
    const selLabel = $("parent-selected-label");
    if (selLabel) {
        if (orderedIds.length) {
            const tierBits = [];
            if (nMust) tierBits.push(nMust + " Must");
            if (nHigh) tierBits.push(nHigh + " High");
            if (nNorm) tierBits.push(nNorm + " Norm");
            selLabel.textContent = `Queue · ${orderedIds.length} (${tierBits.join(", ")})`;
        } else {
            selLabel.textContent = zeroBuyWarn
                ? "Queue empty (bot buys none)"
                : (cfg.fallback_scoremax ? "Queue empty · fallback will scoremax" : "Queue empty");
        }
        selLabel.classList.toggle("is-warn", zeroBuyWarn);
    }
    const syncEvBtn = $("parent-sync-events-btn");
    if (syncEvBtn) {
        const missingEv = isScore ? [] : getMissingEventTargetSkills(cfg);
        syncEvBtn.hidden = isScore || running || !missingEv.length;
        if (missingEv.length) {
            syncEvBtn.textContent = "+ " + missingEv.length + " from events";
            syncEvBtn.title = "Add " + missingEv.length + " Event Choices target skill" + (missingEv.length === 1 ? "" : "s") + " to priority queue";
        }
        const picksHead = syncEvBtn.closest(".parent-picks-head");
        if (picksHead) {
            picksHead.classList.toggle("has-event-sync", !syncEvBtn.hidden);
        }
    }
    const clearShopBtn = $("parent-shop-clear");
    clearShopBtn.hidden = !orderedIds.length || running;
    if (clearShopBtn.hidden) disarmInlineConfirm(clearShopBtn);
    if (!orderedIds.length) view.setAttribute("aria-expanded", "false");
    view.disabled = !orderedIds.length;

    const shopLoaded = Boolean(state.parentShop && state.parentShop.size > 0);
    const selection = JSON.stringify([state.selectedMode, orderedIds, prios, cfg.extra_skills || 0, cfg.fallback_scoremax !== false, running, shopLoaded ? 1 : 0]);
    if (picks.dataset.selection !== selection) {
        const preview = $("parent-preview");
        const top = picks.scrollTop;
        preview.replaceChildren();
        let previewCount = 0;
        const rows = document.createDocumentFragment();
        orderedIds.forEach((id, idx) => {
            const skill = (state.parentShop && state.parentShop.get(id)) || { id, name: "Skill " + id };
            const tier = getSkillPriority(prios, id);
            const row = buildPriorityQueueRow(skill, idx, orderedIds.length, tier, running);
            rows.append(row);
            if (skill.icon && previewCount < 3) {
                preview.append(parentSkillIcon(skill.icon));
                previewCount += 1;
            }
        });
        if (orderedIds.length > previewCount) {
            preview.append(make("span", "parent-preview-more", "+" + (orderedIds.length - previewCount)));
        }
        if (!orderedIds.length) {
            const emptyTxt = zeroBuyWarn
                ? "No skills queued (bot buys none)"
                : (cfg.fallback_scoremax ? "Click skills on the left to queue them by priority. Leftover SP will scoremax." : "Click skills on the left to build your priority queue.");
            rows.append(make("span", zeroBuyWarn ? "empty is-warn" : "empty", emptyTxt));
        }
        picks.replaceChildren(rows);
        picks.scrollTop = top;
        picks.dataset.selection = selection;
    }

    const shopCountEl = $("parent-shop-count");
    if (!state.parentShop) {
        list.replaceChildren(make("span", "empty", "Loading skills..."));
        if (shopCountEl) shopCountEl.textContent = "";
        loadParentShop();
        return;
    }
    if (!state.parentShop.size) {
        const errWrap = make("div", "empty");
        errWrap.append(make("span", "", state.parentShopError || "Skill catalog unavailable."));
        const retry = make("button", "text-btn", "Reload skill list");
        retry.type = "button";
        retry.onclick = () => {
            state.parentShop = null;
            state.parentShopError = "";
            loadParentShop();
        };
        errWrap.append(" ", retry);
        list.replaceChildren(errWrap);
        if (shopCountEl) shopCountEl.textContent = "";
        return;
    }
    const fitsSig = state.parentFitsOnly && fitInfo.available ? String(fitInfo.mask) : "0";
    const reSig = state.parentRarity + ":" + state.parentEffect + ":" + fitsSig;
    if (state.parentShopPrevFilter !== null && state.parentShopPrevFilter !== reSig) {
        delete list.dataset.queryScroll;
    }
    state.parentShopPrevFilter = reSig;
    const filter = JSON.stringify([query, state.parentRarity, state.parentEffect, fitsSig]);
    if (list.dataset.filter !== filter) {
        if (query && !list.dataset.queryScroll) list.dataset.queryScroll = String(list.scrollTop);
        const res = parentCatalogRows(query, fitInfo);
        list.replaceChildren(res.frag);
        list.scrollTop = query ? 0 : Number(list.dataset.queryScroll || 0);
        if (!query) delete list.dataset.queryScroll;
        list.dataset.filter = filter;
        list.dataset.matchCount = String(res.count);
        delete list.dataset.selection;
    }
    if (shopCountEl) {
        const cnt = Number(list.dataset.matchCount || 0);
        shopCountEl.textContent = cnt > 0 ? `${cnt} skill${cnt === 1 ? "" : "s"}` : "";
    }
    const coveredByMap = new Map();
    for (const id of orderedIds) {
        const sk = state.parentShop.get(id);
        for (let prev = sk && state.parentShop.get(sk.lower); prev; prev = state.parentShop.get(prev.lower)) {
            if (!coveredByMap.has(prev.id)) {
                coveredByMap.set(prev.id, sk);
            }
        }
    }
    if (list.dataset.selection !== selection) {
        for (const row of list.querySelectorAll("[data-skill]")) {
            const id = Number(row.dataset.skill);
            const isPicked = selected.has(id);
            const covering = !isPicked ? coveredByMap.get(id) : null;
            const isCovered = Boolean(covering);
            const pressed = isPicked ? "true" : (isCovered ? "mixed" : "false");
            if (row.getAttribute("aria-pressed") !== pressed) row.setAttribute("aria-pressed", pressed);
            const coveredStr = isCovered ? "true" : "false";
            if (row.dataset.covered !== coveredStr) row.dataset.covered = coveredStr;
            if (isCovered) {
                row.dataset.coveredBy = String(covering.id);
                row.removeAttribute("aria-disabled");
                row.title = running
                    ? ("Included by " + covering.name)
                    : ("Included by " + covering.name + " · click to select only this tier");
            } else {
                delete row.dataset.coveredBy;
                row.removeAttribute("aria-disabled");
                if (row.classList.contains("parent-double")) {
                    const sk = state.parentShop.get(id);
                    row.title = sk ? sk.name : "";
                } else {
                    row.title = "";
                }
            }
            if (row.classList.contains("parent-double")) {
                const rankN = rankMap.get(id);
                row.textContent = isCovered ? "◎ incl." : (isPicked ? ("◎ #" + rankN) : "◎ +");
            } else {
                const existingPill = row.querySelector(".skill-rank-pill");
                if (isPicked) {
                    const rankN = rankMap.get(id);
                    const tier = getSkillPriority(prios, id);
                    const badgeTxt = (SKILL_TIER_LABELS[tier] || "High") + " #" + rankN;
                    if (existingPill) {
                        if (existingPill.textContent !== badgeTxt) existingPill.textContent = badgeTxt;
                        existingPill.dataset.tier = String(tier);
                    } else {
                        const pill = make("span", "skill-rank-pill", badgeTxt);
                        pill.dataset.tier = String(tier);
                        row.append(pill);
                    }
                } else if (existingPill) {
                    existingPill.remove();
                }
            }
            if (row.disabled !== running) row.disabled = running;
        }
        list.dataset.selection = selection;
    }
}

function summarizeNarrowedConditionsBrief(cfg, filterRows) {
    if (!cfg || !Array.isArray(cfg.filter_masks) || !Array.isArray(filterRows)) return "";
    const parts = [];
    const byIdx = new Map(filterRows.map((r) => [Number(r.row), r]));
    for (const rIdx of [4, 1, 3, 5, 6, 7, 8, 2, 0]) {
        const row = byIdx.get(rIdx);
        if (!row) continue;
        const full = PARENT_FULL_MASKS[rIdx];
        const mask = Number(cfg.filter_masks[rIdx] || full);
        if (mask === full) continue;
        const labels = (row.options || [])
            .filter((o) => (mask & (1 << Number(o.bit))) !== 0)
            .map((o) => sanitizeText(o.label || ""));
        if (labels.length > 0 && labels.length <= 3) {
            parts.push(labels.join("/"));
        } else if (labels.length > 3) {
            parts.push(`${labels.length} ${row.label || "items"}`);
        }
    }
    return parts.slice(0, 4).join(" · ") + (parts.length > 4 ? ` (+${parts.length - 4})` : "");
}

function renderSkillPipeline(cfg, narrowedRows, isScore, filterRows) {
    const bar = $("skill-pipeline-bar");
    if (!bar) return;
    const mode = cfg.purchase_mode || "auto";
    const fallbackOn = cfg.fallback_scoremax !== false;
    const prios = cfg.skill_priorities || {};
    const orderedIds = orderWhitelistByPriority(cfg.skill_whitelist || [], prios);
    const blCount = (cfg.skill_blacklist || []).length;
    const frag = document.createDocumentFragment();
    const addStep = (cls, text) => {
        if (frag.childNodes.length > 1) {
            frag.append(make("span", "pipe-arrow", "→"));
        }
        frag.append(make("span", "pipe-step " + cls, text));
    };
    frag.append(make("span", "pipe-kicker", "Turn 78 plan"));
    if (mode === "manual") {
        addStep("is-stop", "Pause at Turn 78 · buy skills in-game");
    } else if (mode === "auto") {
        if (!isScore && !fallbackOn) {
            addStep("is-stop", "End scoremax off · keep leftover SP");
        } else if (narrowedRows === 0) {
            addStep("is-scoremax", "1. Scoremax all hinted skills (all Any)");
        } else {
            const brief = summarizeNarrowedConditionsBrief(cfg, filterRows);
            addStep("is-filtered", brief ? ("1. Scoremax matching " + brief) : (`1. Scoremax (${narrowedRows} filters)`));
        }
        if (blCount > 0 && (isScore || fallbackOn)) {
            frag.append(make("span", "pipe-step is-excl", `${blCount} excluded`));
        }
    } else {
        let stepNum = 1;
        let nMust = 0;
        let nHigh = 0;
        let nNorm = 0;
        for (const id of orderedIds) {
            const t = getSkillPriority(prios, id);
            if (t === 1) nMust += 1;
            else if (t === 2) nHigh += 1;
            else nNorm += 1;
        }
        if (nMust > 0) addStep("is-must", `${stepNum++}. Must (${nMust})`);
        if (nHigh > 0) addStep("is-high", `${stepNum++}. High (${nHigh})`);
        if (nNorm > 0) addStep("is-norm", `${stepNum++}. Norm (${nNorm})`);
        if (orderedIds.length === 0) {
            addStep("is-stop", "Queue empty");
        }
        if (fallbackOn) {
            if (narrowedRows === 0) {
                addStep("is-scoremax", `${stepNum}. Scoremax leftover (all Any)`);
            } else {
                const brief = summarizeNarrowedConditionsBrief(cfg, filterRows);
                addStep("is-filtered", brief ? (`${stepNum}. Scoremax (${brief})`) : (`${stepNum}. Scoremax (${narrowedRows} filters)`));
            }
            if (blCount > 0) {
                frag.append(make("span", "pipe-step is-excl", `${blCount} excluded`));
            }
        } else {
            addStep("is-stop", "Stop (keep leftover SP)");
        }
    }
    bar.replaceChildren(frag);
}

function renderSkillBlacklist(cfg, running, isScore) {
    const sec = $("skill-blacklist-section");
    if (!sec) return;
    const fallbackOn = cfg.fallback_scoremax !== false;
    const visible = (cfg.purchase_mode === "auto" && (isScore || fallbackOn))
        || (cfg.purchase_mode === "whitelist" && fallbackOn);
    sec.hidden = !visible;
    if (!visible) return;
    const blIds = Array.isArray(cfg.skill_blacklist) ? cfg.skill_blacklist : [];
    const cntEl = $("skill-bl-count");
    if (cntEl) {
        cntEl.hidden = !blIds.length;
        cntEl.textContent = String(blIds.length);
    }
    const clearBtn = $("skill-bl-clear-btn");
    if (clearBtn) {
        clearBtn.hidden = !blIds.length || running;
    }
    const inp = $("skill-bl-search");
    if (inp) {
        inp.disabled = running;
    }
    const chipsEl = $("skill-bl-chips");
    if (chipsEl) {
        chipsEl.hidden = !blIds.length;
        const sig = JSON.stringify([blIds, running, Boolean(state.parentShop && state.parentShop.size)]);
        if (chipsEl.dataset.sig !== sig) {
            chipsEl.dataset.sig = sig;
            const frag = document.createDocumentFragment();
            for (const sid of blIds) {
                const sk = (state.parentShop && state.parentShop.get(sid)) || { id: sid, name: "Skill " + sid };
                const chip = make("span", "skill-bl-chip");
                if (sk.icon) chip.append(parentSkillIcon(sk.icon));
                chip.append(make("span", "", sk.name));
                const rm = make("button", "", "×");
                rm.type = "button";
                rm.disabled = running;
                rm.setAttribute("aria-label", "Un-exclude " + sk.name);
                rm.addEventListener("click", () => {
                    const liveCfg = getActiveSkillConfig(state.session);
                    const nextBl = (liveCfg.skill_blacklist || []).filter((x) => x !== sid);
                    saveActiveSkillConfig({ skill_blacklist: nextBl });
                });
                chip.append(rm);
                frag.append(chip);
            }
            chipsEl.replaceChildren(frag);
        }
    }
}

function renderSkillBlacklistSuggest() {
    const inp = $("skill-bl-search");
    const box = $("skill-bl-suggest");
    const reset = $("skill-bl-search-reset");
    if (!inp || !box) return;
    const rawQ = String(inp.value || "");
    if (reset) reset.hidden = !rawQ;
    const normQ = normalizeSkillSearch(rawQ);
    if (!normQ || !state.parentShop || !state.parentShop.size) {
        box.hidden = true;
        box.replaceChildren();
        inp.setAttribute("aria-expanded", "false");
        return;
    }
    const cfg = getActiveSkillConfig(state.session);
    const wlSet = new Set(cfg.skill_whitelist || []);
    const blSet = new Set(cfg.skill_blacklist || []);
    const tokens = normQ.split(" ").filter(Boolean);
    const hits = [];
    for (const sk of state.parentShop.values()) {
        if (wlSet.has(sk.id) || blSet.has(sk.id)) continue;
        if (!tokens.every((t) => sk.ownNorm.includes(t) || sk.key.includes(t))) continue;
        const score = sk.norm === normQ ? 0 : (sk.norm.startsWith(normQ) ? 1 : 2);
        hits.push({ sk, score });
    }
    hits.sort((a, b) => a.score - b.score || a.sk.key.localeCompare(b.sk.key));
    const top = hits.slice(0, 12);
    if (!top.length) {
        box.hidden = true;
        box.replaceChildren();
        inp.setAttribute("aria-expanded", "false");
        return;
    }
    const frag = document.createDocumentFragment();
    top.forEach(({ sk }, idx) => {
        const btn = make("button", "parent-ev-skill-btn" + (sk.rarity === 2 ? " is-gold" : "") + (idx === state.blActiveIdx ? " is-kbd-active" : ""));
        btn.type = "button";
        btn.setAttribute("role", "option");
        btn.dataset.blSid = String(sk.id);
        if (sk.icon) btn.append(parentSkillIcon(sk.icon));
        const copy = make("span", "parent-ev-skill-copy");
        copy.append(make("span", "parent-ev-skill-main", sk.name));
        if (sk.cond) copy.append(make("span", "parent-ev-skill-alias", sk.cond));
        btn.append(copy);
        btn.addEventListener("mousedown", (ev) => ev.preventDefault());
        btn.addEventListener("click", () => {
            const liveCfg = getActiveSkillConfig(state.session);
            const nextBl = [...(liveCfg.skill_blacklist || []), sk.id];
            inp.value = "";
            state.blActiveIdx = -1;
            box.hidden = true;
            if (reset) reset.hidden = true;
            inp.setAttribute("aria-expanded", "false");
            saveActiveSkillConfig({ skill_blacklist: nextBl });
        });
        frag.append(btn);
    });
    box.replaceChildren(frag);
    box.hidden = false;
    inp.setAttribute("aria-expanded", "true");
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
                        if (key === "purchase_mode") saveActiveSkillConfig({ [key]: value });
                        else saveParentConfig({ [key]: value });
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
                            if (key === "purchase_mode") saveActiveSkillConfig({ [key]: val });
                            else saveParentConfig({ [key]: val });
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
                button.title = running
                    ? "Stop active run to change running style"
                    : (index === 0 ? "Bot picks style per race" : "");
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
    const styleWarn = $("parent-style-warn");
    if (styleWarn) {
        const rs = Number(cfg.running_style || 0);
        const rank = rs >= 1 && rs <= 4 && grades ? Number(grades[rs - 1] || 0) : 0;
        const isLow = Boolean(rs >= 1 && rs <= 4 && rank >= 1 && rank <= 4);
        const warnText = isLow ? `Low aptitude (${APT_GRADES[rank]})` : "";
        if (styleWarn.textContent !== warnText) {
            styleWarn.textContent = warnText;
        }
        styleWarn.hidden = !isLow;
        styleWarn.classList.toggle("is-active", isLow);
        styleWarn.setAttribute("role", "status");
        styleWarn.setAttribute("aria-live", "polite");
        const prefHost = styleWarn.closest(".parent-style");
        if (prefHost) {
            prefHost.classList.toggle("has-style-warn", isLow);
        }
    }
    const isScore = isScoreSkillMode();
    const fallbackOn = cfg.fallback_scoremax !== false;
    choices("parent-purchases", "purchase_mode", ["Auto", "Whitelist", "Manual"], ["auto", "whitelist", "manual"]);
    $("parent-folio-filters").dataset.purchase = cfg.purchase_mode;
    const showFiltersForWhitelist = Boolean(cfg.purchase_mode === "whitelist" && fallbackOn && state.whitelistFiltersOpen);
    $("parent-conditions-head").hidden = $("parent-filter-rows").hidden = !(cfg.purchase_mode === "auto" || showFiltersForWhitelist);
    $("parent-whitelist").hidden = cfg.purchase_mode !== "whitelist";
    $("parent-extra-line").hidden = isScore || cfg.purchase_mode !== "whitelist";
    $("parent-manual-note").hidden = cfg.purchase_mode !== "manual";
    const fbLine = $("skill-fallback-line");
    const fbBtn = $("skill-fallback-btn");
    const fbLbl = $("skill-fallback-label");
    const scopePill = $("skill-scope-pill");
    const editFiltersBtn = $("skill-edit-filters-btn");
    if (fbLine) {
        fbLine.hidden = cfg.purchase_mode === "manual";
    }
    if (fbBtn && fbLbl) {
        const hideToggle = isScore && cfg.purchase_mode === "auto";
        fbBtn.hidden = hideToggle;
        fbBtn.disabled = running;
        fbBtn.setAttribute("aria-checked", String(fallbackOn));
        const stNode = fbBtn.querySelector(".toggle-state");
        if (stNode) stNode.textContent = fallbackOn ? "On" : "Off";
        fbLbl.textContent = cfg.purchase_mode === "whitelist" ? "Then scoremax" : "End scoremax";
        fbBtn.title = cfg.purchase_mode === "whitelist"
            ? "Buy all whitelist skills first, then scoremax leftover SP within Auto conditions"
            : "Spend leftover SP at career end maximizing rating within Auto conditions";
    }
    const canEditWhitelistFilters = Boolean(cfg.purchase_mode === "whitelist" && fallbackOn);
    if (scopePill) {
        let scopeTxt = "";
        let scopeCls = "skill-scope-pill";
        if (cfg.purchase_mode === "auto") {
            if (!isScore && !fallbackOn) {
                scopeTxt = "No end scoremax";
                scopeCls += " is-off";
            } else if (narrowedRows === 0) {
                scopeTxt = "True scoremax · all Any";
                scopeCls += " is-true-scoremax";
            } else {
                scopeTxt = `Filtered scoremax · ${narrowedRows} narrowed`;
                scopeCls += " is-filtered";
            }
        } else if (cfg.purchase_mode === "whitelist" && !fallbackOn) {
            scopeTxt = "Queue only";
            scopeCls += " is-off";
        }
        scopePill.textContent = scopeTxt;
        scopePill.className = scopeCls;
        scopePill.hidden = !scopeTxt || canEditWhitelistFilters;
    }
    if (editFiltersBtn) {
        editFiltersBtn.hidden = !canEditWhitelistFilters;
        if (canEditWhitelistFilters) {
            const caret = state.whitelistFiltersOpen ? "▴" : "▾";
            const scopePrefix = narrowedRows === 0
                ? "Fallback: all Any"
                : `Fallback: ${narrowedRows} ${narrowedRows === 1 ? "filter" : "filters"}`;
            editFiltersBtn.textContent = `${scopePrefix} · ${state.whitelistFiltersOpen ? "Hide" : "Conditions"} ${caret}`;
            editFiltersBtn.classList.toggle("is-true-scoremax", narrowedRows === 0 && !state.whitelistFiltersOpen);
        }
        editFiltersBtn.setAttribute("aria-expanded", String(Boolean(canEditWhitelistFilters && state.whitelistFiltersOpen)));
    }
    const catalog = state.parentCatalog || (session && session.parent_catalog) || {};
    const filterRows = Array.isArray(catalog.filter_rows) ? catalog.filter_rows : [];
    renderSkillPipeline(cfg, narrowedRows, isScore, filterRows);
    renderSkillBlacklist(cfg, running, isScore);
    const manualSaved = $("parent-manual-saved");
    if (manualSaved) {
        if (cfg.purchase_mode === "manual") {
            const links = [];
            if (narrowedRows > 0) {
                links.push({
                    mode: "auto",
                    label: narrowedRows + " Auto " + (narrowedRows === 1 ? "condition" : "conditions"),
                });
            }
            const wlCount = (cfg.skill_whitelist || []).length;
            if (wlCount > 0) {
                links.push({
                    mode: "whitelist",
                    label: wlCount + " Whitelist " + (wlCount === 1 ? "skill" : "skills"),
                });
            }
            if (links.length) {
                manualSaved.replaceChildren(document.createTextNode("Saved: "));
                links.forEach((lk, idx) => {
                    if (idx > 0) manualSaved.append(make("span", "ink-dot", "·"));
                    const btn = make("button", "text-btn parent-manual-link", lk.label);
                    btn.type = "button";
                    btn.disabled = running;
                    btn.addEventListener("click", () => {
                        if (!btn.disabled) {
                            saveActiveSkillConfig({ purchase_mode: lk.mode });
                        }
                    });
                    manualSaved.append(btn);
                });
                manualSaved.hidden = false;
            } else {
                manualSaved.replaceChildren();
                manualSaved.hidden = true;
            }
        } else {
            manualSaved.hidden = true;
        }
    }
    if (cfg.purchase_mode === "whitelist" && (isScore || state.parentFolio === "filters")) renderParentShop(cfg, running);
}

function bindParentShop() {
    const refresh = () => renderParentShop(getActiveSkillConfig(state.session), Boolean(state.session?.runner?.running || state.careerStarting));
    const search = $("parent-shop-search");
    let shopSearchTimer = null;
    search.addEventListener("input", () => {
        $("parent-search-reset").hidden = !search.value;
        clearTimeout(shopSearchTimer);
        shopSearchTimer = setTimeout(refresh, 100);
    });
    search.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && search.value.trim()) {
            event.preventDefault();
            clearTimeout(shopSearchTimer);
            refresh();
            const candidates = Array.from($("parent-shop-list").querySelectorAll("[data-skill]:not(:disabled)"));
            const targetMatch = candidates.find((el) => el.getAttribute("aria-pressed") !== "true" && el.dataset.covered !== "true");
            if (targetMatch) {
                targetMatch.click();
                search.value = "";
                refresh();
                search.focus({ preventScroll: true });
            }
            return;
        }
        if (event.key === "Escape" && search.value) {
            event.preventDefault();
            event.stopPropagation();
            clearTimeout(shopSearchTimer);
            search.value = "";
            refresh();
        }
    });
    $("parent-search-reset").addEventListener("click", () => {
        clearTimeout(shopSearchTimer);
        search.value = "";
        search.focus();
        refresh();
    });
    for (const button of $("parent-rarity").querySelectorAll("button[data-rarity]")) {
        button.addEventListener("click", () => {
            state.parentRarity = Number(button.dataset.rarity);
            refresh();
        });
    }
    const fitsBtn = $("parent-shop-fits");
    if (fitsBtn) {
        fitsBtn.addEventListener("click", () => {
            state.parentFitsOnly = !state.parentFitsOnly;
            refresh();
        });
    }
    const syncEvBtn = $("parent-sync-events-btn");
    if (syncEvBtn) {
        syncEvBtn.addEventListener("click", () => {
            if (state.session?.runner?.running || state.careerStarting) return;
            const cfg = getParentConfig(state.session);
            const missing = getMissingEventTargetSkills(cfg);
            if (!missing.length) return;
            saveParentConfig({ skill_whitelist: canonicalizeParentWhitelist([...cfg.skill_whitelist, ...missing]) });
        });
    }
    for (const button of $("parent-types").querySelectorAll("button[data-effect]")) {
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
        const pqBtn = event.target.closest("[data-pq-act]");
        if (pqBtn) {
            if (pqBtn.disabled || state.session?.runner?.running || state.careerStarting) return;
            const act = pqBtn.dataset.pqAct;
            const sid = Number(pqBtn.dataset.pqId);
            const curCfg = getActiveSkillConfig(state.session);
            const ordered = orderWhitelistByPriority(curCfg.skill_whitelist || [], curCfg.skill_priorities || {});
            const prios = { ...(curCfg.skill_priorities || {}) };
            const idx = ordered.indexOf(sid);
            if (idx === -1) return;
            if (act === "remove") {
                const nextWl = ordered.filter((x) => x !== sid);
                delete prios[String(sid)];
                saveActiveSkillConfig({ skill_whitelist: nextWl, skill_priorities: prios });
                return;
            }
            if (act === "tier") {
                const curTier = getSkillPriority(prios, sid);
                const nextTier = curTier === 1 ? 2 : (curTier === 2 ? 3 : 1);
                prios[String(sid)] = nextTier;
                saveActiveSkillConfig({ skill_whitelist: ordered, skill_priorities: prios });
                return;
            }
            if (act === "up" && idx > 0) {
                const targetTier = getSkillPriority(prios, ordered[idx - 1]);
                const nextWl = [...ordered];
                nextWl[idx] = nextWl[idx - 1];
                nextWl[idx - 1] = sid;
                prios[String(sid)] = targetTier;
                saveActiveSkillConfig({ skill_whitelist: nextWl, skill_priorities: prios });
                return;
            }
            if (act === "down" && idx < ordered.length - 1) {
                const targetTier = getSkillPriority(prios, ordered[idx + 1]);
                const nextWl = [...ordered];
                nextWl[idx] = nextWl[idx + 1];
                nextWl[idx + 1] = sid;
                prios[String(sid)] = targetTier;
                saveActiveSkillConfig({ skill_whitelist: nextWl, skill_priorities: prios });
                return;
            }
            return;
        }
        const row = event.target.closest("[data-skill]");
        if (!row || row.disabled || state.session?.runner?.running || state.careerStarting) return;
        const curCfg = getActiveSkillConfig(state.session);
        const selected = new Set(curCfg.skill_whitelist || []);
        const prios = { ...(curCfg.skill_priorities || {}) };
        const id = Number(row.dataset.skill);
        if (row.dataset.covered === "true") {
            const coverId = Number(row.dataset.coveredBy || 0);
            const coverTier = coverId ? getSkillPriority(prios, coverId) : DEFAULT_SKILL_PRIORITY;
            if (coverId) {
                selected.delete(coverId);
                delete prios[String(coverId)];
            }
            const sk = state.parentShop && state.parentShop.get(id);
            for (let up = sk && sk.upgrade; up; up = up.upgrade) {
                selected.delete(up.id);
                delete prios[String(up.id)];
            }
            selected.add(id);
            prios[String(id)] = coverTier;
            for (let prev = sk && state.parentShop.get(sk.lower); prev; prev = state.parentShop.get(prev.lower)) {
                selected.delete(prev.id);
                delete prios[String(prev.id)];
            }
            saveActiveSkillConfig({ skill_whitelist: [...selected], skill_priorities: prios });
            return;
        }
        if (!selected.delete(id)) {
            selected.add(id);
            let inheritedTier = DEFAULT_SKILL_PRIORITY;
            const sk = state.parentShop && state.parentShop.get(id);
            for (let prev = sk && state.parentShop.get(sk.lower); prev; prev = state.parentShop.get(prev.lower)) {
                if (selected.has(prev.id)) {
                    inheritedTier = Math.min(inheritedTier, getSkillPriority(prios, prev.id));
                }
                selected.delete(prev.id);
                delete prios[String(prev.id)];
            }
            prios[String(id)] = inheritedTier;
        } else {
            delete prios[String(id)];
        }
        saveActiveSkillConfig({ skill_whitelist: [...selected], skill_priorities: prios });
    });
    const picksHost = $("parent-picked-list");
    if (picksHost) {
        const clearDropClasses = () => {
            for (const el of picksHost.querySelectorAll(".is-drop-before, .is-drop-after, .is-dragging")) {
                el.classList.remove("is-drop-before", "is-drop-after", "is-dragging");
            }
        };
        picksHost.addEventListener("dragstart", (ev) => {
            const row = ev.target.closest(".pq-row");
            if (!row || row.classList.contains("is-locked")) return;
            state.pqDragId = Number(row.dataset.pqSkill || 0);
            row.classList.add("is-dragging");
            if (ev.dataTransfer) {
                ev.dataTransfer.effectAllowed = "move";
                ev.dataTransfer.setData("text/plain", String(state.pqDragId));
            }
        });
        picksHost.addEventListener("dragover", (ev) => {
            if (!state.pqDragId) return;
            const row = ev.target.closest(".pq-row");
            if (!row) return;
            ev.preventDefault();
            if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
            const rect = row.getBoundingClientRect();
            const after = (ev.clientY - rect.top) > (rect.height / 2);
            for (const el of picksHost.querySelectorAll(".is-drop-before, .is-drop-after")) {
                if (el !== row) el.classList.remove("is-drop-before", "is-drop-after");
            }
            row.classList.toggle("is-drop-after", after);
            row.classList.toggle("is-drop-before", !after);
        });
        picksHost.addEventListener("dragleave", (ev) => {
            const row = ev.target.closest(".pq-row");
            if (row && !row.contains(ev.relatedTarget)) {
                row.classList.remove("is-drop-before", "is-drop-after");
            }
        });
        picksHost.addEventListener("drop", (ev) => {
            ev.preventDefault();
            const dragId = state.pqDragId;
            state.pqDragId = 0;
            const row = ev.target.closest(".pq-row");
            clearDropClasses();
            if (!dragId || !row || state.session?.runner?.running || state.careerStarting) return;
            const targetId = Number(row.dataset.pqSkill || 0);
            if (!targetId || targetId === dragId) return;
            const rect = row.getBoundingClientRect();
            const after = (ev.clientY - rect.top) > (rect.height / 2);
            const curCfg = getActiveSkillConfig(state.session);
            const ordered = orderWhitelistByPriority(curCfg.skill_whitelist || [], curCfg.skill_priorities || {});
            const prios = { ...(curCfg.skill_priorities || {}) };
            const fromIdx = ordered.indexOf(dragId);
            if (fromIdx === -1) return;
            const targetTier = getSkillPriority(prios, targetId);
            const without = ordered.filter((x) => x !== dragId);
            let insertAt = without.indexOf(targetId);
            if (insertAt === -1) return;
            if (after) insertAt += 1;
            without.splice(insertAt, 0, dragId);
            prios[String(dragId)] = targetTier;
            saveActiveSkillConfig({ skill_whitelist: without, skill_priorities: prios });
        });
        picksHost.addEventListener("dragend", () => {
            state.pqDragId = 0;
            clearDropClasses();
        });
    }
    bindInlineConfirm($("parent-shop-clear"), "Clear all", "Confirm clear?", 3500, () => {
        saveActiveSkillConfig({ skill_whitelist: [], skill_priorities: {} });
    });
    const blInput = $("skill-bl-search");
    if (blInput) {
        blInput.addEventListener("input", () => {
            state.blActiveIdx = -1;
            renderSkillBlacklistSuggest();
        });
        blInput.addEventListener("focus", () => {
            if (!state.parentShop && !state.parentShopLoading) loadParentShop();
            if (blInput.value.trim()) renderSkillBlacklistSuggest();
        });
        blInput.addEventListener("blur", () => {
            setTimeout(() => {
                const box = $("skill-bl-suggest");
                if (box) box.hidden = true;
                blInput.setAttribute("aria-expanded", "false");
            }, 120);
        });
        blInput.addEventListener("keydown", (ev) => {
            const box = $("skill-bl-suggest");
            const opts = box && !box.hidden ? Array.from(box.querySelectorAll('[role="option"]')) : [];
            if (ev.key === "ArrowDown" && opts.length) {
                ev.preventDefault();
                state.blActiveIdx = (state.blActiveIdx + 1) % opts.length;
                renderSkillBlacklistSuggest();
                return;
            }
            if (ev.key === "ArrowUp" && opts.length) {
                ev.preventDefault();
                state.blActiveIdx = (state.blActiveIdx - 1 + opts.length) % opts.length;
                renderSkillBlacklistSuggest();
                return;
            }
            if (ev.key === "Enter" && opts.length) {
                ev.preventDefault();
                const pick = opts[Math.max(0, state.blActiveIdx)] || opts[0];
                if (pick) pick.click();
                return;
            }
            if (ev.key === "Escape") {
                if (box) box.hidden = true;
                blInput.value = "";
                const rst = $("skill-bl-search-reset");
                if (rst) rst.hidden = true;
                blInput.setAttribute("aria-expanded", "false");
            }
        });
    }
    const blReset = $("skill-bl-search-reset");
    if (blReset && blInput) {
        blReset.addEventListener("click", () => {
            blInput.value = "";
            blReset.hidden = true;
            state.blActiveIdx = -1;
            const box = $("skill-bl-suggest");
            if (box) box.hidden = true;
            blInput.focus();
        });
    }
    const blClear = $("skill-bl-clear-btn");
    if (blClear) {
        bindInlineConfirm(blClear, "Clear", "Clear?", 3000, () => {
            saveActiveSkillConfig({ skill_blacklist: [] });
        });
    }
    const fbBtn = $("skill-fallback-btn");
    if (fbBtn) {
        fbBtn.addEventListener("click", () => {
            if (fbBtn.disabled || state.session?.runner?.running || state.careerStarting) return;
            const cur = getActiveSkillConfig(state.session);
            saveActiveSkillConfig({ fallback_scoremax: cur.fallback_scoremax === false });
        });
    }
    const editFiltersBtn = $("skill-edit-filters-btn");
    if (editFiltersBtn) {
        editFiltersBtn.addEventListener("click", () => {
            state.whitelistFiltersOpen = !state.whitelistFiltersOpen;
            renderParentPanel(state.session);
        });
    }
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
    const isScore = state.selectedMode === "scoremaxxer";
    const isParent = state.selectedMode === "parent_farmer";
    const parentActive = Boolean(
        state.selectedTab !== "utilities" &&
        session &&
        isSelectionUnlocked() &&
        ((isParent && session.parent_enabled) || isScore)
    );
    if (!parentActive) {
        if (panel) {
            panel.style.display = "none";
            panel.inert = true;
        }
        closeParentTurnModal(false);
        syncPlannerScrollState();
        return;
    }
    if (!panel) {
        return;
    }
    panel.inert = Boolean(state.parentModalTurn);
    panel.style.display = "";
    panel.dataset.skillMode = isScore ? "scoremaxxer" : "parent_farmer";

    const parentTitle = $("parent-title");
    if (parentTitle) {
        parentTitle.textContent = isScore ? "Scoremaxxer · Skills" : "Parent Farmer";
    }

    const cfg = getParentConfig(session);
    const skillCfg = isScore ? getScoreConfig(session) : cfg;
    const catalog = state.parentCatalog || (session && session.parent_catalog) || {};
    const filterRows = Array.isArray(catalog.filter_rows) ? catalog.filter_rows : [];
    const bannerSet = new Set(Array.isArray(catalog.banner_race_ids) ? catalog.banner_race_ids : []);
    const running = Boolean(session && session.runner && session.runner.running === true);
    const locked = Boolean(running || state.careerStarting);
    const apts = getEffectiveParentAptitudes(session);
    const minApt = Number(state.parentMinApt || 7);
    const mandatoryTurns = getParentMandatoryTurns(session, catalog);
    const career = activeCareerInfo(session);
    const raceHistory = career ? getParentRaceHistoryByProgram(session) : new Map();
    const careerActive = Boolean(career && career.active === true);
    const curTurn = getParentCurrentTurn(session);
    if (!state.userPickedParentYear) {
        if (careerActive && curTurn > 0) {
            state.parentYearView = curTurn <= 24 ? "junior" : (curTurn <= 48 ? "classic" : "senior");
        } else {
            state.parentYearView = "classic";
        }
    }

    const lockNote = $("parent-run-lock-note");
    if (lockNote) {
        lockNote.hidden = !locked;
        lockNote.textContent = state.careerStarting ? "Starting career..." : "Locked · Career running";
    }

    const summaryPill = $("parent-summary-pill");
    if (summaryPill) {
        if (isScore) {
            summaryPill.textContent = summarizeScoreSkillConfig(skillCfg);
            summaryPill.hidden = false;
        } else {
            const pSum = summarizeParentConfig(cfg, session);
            summaryPill.textContent = pSum;
            summaryPill.hidden = !pSum;
        }
    }

    const brain = (session && session.brain) || {};
    const brainWarn = $("parent-brain-warning");
    const hasParentModel = hasParentModelOnBrain(session);
    if (brainWarn) {
        const warnParts = [];
        let warnAction = null;
        if (!brain.has_api_key) {
            warnParts.push(isScore ? "Add an API key to run Scoremaxxer." : "Add an API key to run Parent Farmer.");
            warnAction = {
                label: "Set key",
                onClick: (event) => {
                    if (event) event.stopPropagation();
                    openKeyPopover(Boolean(event && event.detail > 0));
                },
            };
        } else if (!brain.online) {
            warnParts.push("Brain server unreachable.");
            warnAction = { label: "Recheck", onClick: () => recheckKeyStatus() };
        } else if (!isScore && !hasParentModel) {
            warnParts.push("Parent Farmer is unavailable on this server.");
        }
        const saveErr = isScore ? state.scoreSaveError : state.parentSaveError;
        if (saveErr) {
            warnParts.push(saveErr);
        }
        const warnText = warnParts.join(" · ");
        const warnSig = warnText + "|" + (warnAction ? warnAction.label : "");
        if (warnParts.length) {
            brainWarn.style.display = "block";
            if (brainWarn.dataset.warnSig !== warnSig) {
                brainWarn.dataset.warnSig = warnSig;
                if (warnAction) {
                    brainWarn.replaceChildren(document.createTextNode(warnText + " "));
                    const actBtn = make("button", "text-btn exec-status-action", warnAction.label);
                    actBtn.type = "button";
                    actBtn.addEventListener("click", warnAction.onClick);
                    brainWarn.append(actBtn);
                } else {
                    brainWarn.textContent = warnText;
                }
            }
        } else {
            brainWarn.style.display = "none";
            if (brainWarn.dataset.warnSig !== "") {
                brainWarn.dataset.warnSig = "";
                brainWarn.replaceChildren();
            }
        }
    }

    const sched = cfg.race_schedule || {};
    const schedKeys = Object.keys(sched).sort((a, b) => Number(a) - Number(b));
    const lookup = buildParentRaceLookup(catalog);
    const byTurn = buildParentTurnMap(catalog);
    const histByTurn = new Map();
    if (careerActive) {
        for (const row of raceHistory.values()) {
            const t = Number(row.turn || 0);
            if (t > 0 && !histByTurn.has(t)) {
                histByTurn.set(t, row);
            }
        }
    }
    const resolveTurnRace = (t) => {
        const tKey = String(t);
        const goalInfo = mandatoryTurns[tKey] || null;
        if (goalInfo) {
            const histRow = raceHistory.get(`${t}:${goalInfo.program_id}`) || (careerActive ? histByTurn.get(t) : null) || null;
            return { goalInfo, schedInfo: null, activeRace: goalInfo, histRow };
        }
        if (careerActive && t < curTurn) {
            const pastHist = histByTurn.get(t) || null;
            const pastInfo = pastHist ? (lookup.get(`${t}:${Number(pastHist.program_id)}`) || null) : null;
            return { goalInfo: null, schedInfo: pastInfo, activeRace: pastInfo, histRow: pastHist };
        }
        const schedPid = Number(sched[tKey] || 0);
        const schedInfo = schedPid > 0 ? (lookup.get(`${tKey}:${schedPid}`) || null) : null;
        const histRow = schedInfo ? (raceHistory.get(`${t}:${schedInfo.program_id}`) || null) : null;
        return { goalInfo: null, schedInfo, activeRace: schedInfo, histRow };
    };

    const allRaceTurns = new Set(careerActive ? [...raceHistory.values()].map((row) => Number(row.turn)) : []);
    const optionalTurns = new Set();
    for (const tk of schedKeys) {
        const tNum = Number(tk);
        if (mandatoryTurns[tk]) continue;
        if (!careerActive || tNum >= curTurn) {
            allRaceTurns.add(tNum);
            optionalTurns.add(tNum);
        }
    }
    for (const mtk of Object.keys(mandatoryTurns)) {
        const mNum = Number(mtk);
        if (mNum >= curTurn) allRaceTurns.add(mNum);
    }
    const streakTurns = new Set();
    let firstStreakTurn = 0;
    for (let t = 14; t <= 72; t += 1) {
        if (optionalTurns.has(t) && allRaceTurns.has(t - 1) && allRaceTurns.has(t - 2)) {
            if (!firstStreakTurn) firstStreakTurn = t;
            streakTurns.add(t);
        }
    }

    const autoNoteEl = $("parent-auto-note");
    if (autoNoteEl) {
        autoNoteEl.hidden = !state.parentAutoNote;
        autoNoteEl.textContent = state.parentAutoNote || "";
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
            schedStats.dataset.firstStreakTurn = String(firstStreakTurn);
            schedStats.classList.add("is-warn");
            schedStats.hidden = false;
        } else {
            schedStats.textContent = "";
            delete schedStats.dataset.firstStreakTurn;
            schedStats.classList.remove("is-warn");
            schedStats.hidden = true;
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
            const summaryRow = make("div", "parent-apt-summary-row");
            const summarySpan = make("span", "parent-apt-summary", "");
            summarySpan.id = "parent-apt-summary";
            const editBtn = make("button", "text-btn btn-sm parent-apt-edit-btn", "Edit");
            editBtn.id = "parent-apt-edit-btn";
            editBtn.type = "button";
            editBtn.setAttribute("aria-expanded", "false");
            editBtn.addEventListener("click", () => {
                state.parentAptMobileOpen = !state.parentAptMobileOpen;
                renderParentPanel(state.session);
            });
            summaryRow.append(summarySpan, editBtn);
            aptBar.append(summaryRow);

            const chipsWrap = make("div", "parent-apt-chips-wrap");
            chipsWrap.append(make("span", "label parent-apt-label", "Aptitudes"));
            chipDefs.forEach((def, defIdx) => {
                if (defIdx === 2) {
                    const sep = make("span", "parent-apt-sep", "");
                    sep.setAttribute("aria-hidden", "true");
                    chipsWrap.append(sep);
                }
                const chip = make("button", "parent-apt-chip");
                chip.type = "button";
                chip.dataset.aptKey = def.key;
                chip.title = "Cycle aptitude";
                chip.append(make("span", "", def.label));
                chip.append(make("span", "parent-apt-grade", "-"));
                chip.addEventListener("click", () => {
                    if (chip.disabled) return;
                    const cur = getEffectiveParentAptitudes(state.session);
                    const liveCareer = activeCareerInfo(state.session);
                    const liveCardKey = liveCareer && liveCareer.active === true ? String(liveCareer.card_id || liveCareer.name || "") : "";
                    const nextGround = [...cur.ground];
                    const nextDist = [...cur.distance];
                    const arr = def.kind === "ground" ? nextGround : nextDist;
                    arr[def.idx] = arr[def.idx] >= 8 ? 1 : arr[def.idx] + 1;
                    state.parentAptOverride = { ground: nextGround, distance: nextDist };
                    state.parentAptOverrideCard = liveCardKey;
                    state.parentAutoNote = "";
                    state.parentCalRenderSig = "";
                    renderParentPanel(state.session);
                });
                chipsWrap.append(chip);
            });
            const rst = make("button", "text-btn btn-sm", "Reset");
            rst.type = "button";
            rst.dataset.aptReset = "1";
            rst.hidden = true;
            rst.addEventListener("click", () => {
                if (rst.disabled) return;
                state.parentAptOverride = null;
                state.parentAptOverrideCard = "";
                state.parentAutoNote = "";
                state.parentCalRenderSig = "";
                renderParentPanel(state.session);
                const firstChip = aptBar.querySelector('[data-apt-key="ground-0"]');
                if (firstChip) firstChip.focus({ preventScroll: true });
            });
            chipsWrap.append(rst);
            aptBar.append(chipsWrap);
        }
        const chipsWrap = aptBar.querySelector(".parent-apt-chips-wrap");
        if (chipsWrap) {
            chipsWrap.classList.toggle("is-open", Boolean(state.parentAptMobileOpen));
        }
        const editBtn = $("parent-apt-edit-btn");
        if (editBtn) {
            editBtn.textContent = state.parentAptMobileOpen ? "Done" : "Edit";
            editBtn.setAttribute("aria-expanded", String(Boolean(state.parentAptMobileOpen)));
            editBtn.disabled = locked;
        }
        const aptLabelEl = aptBar.querySelector(".parent-apt-label");
        if (aptLabelEl) {
            aptLabelEl.textContent = apts.source === "manual" ? "Aptitudes (Default)" : "Aptitudes";
        }
        const summarySpan = $("parent-apt-summary");
        if (summarySpan) {
            const qualifying = chipDefs.filter((d) => Number(d.val || 1) >= minApt);
            let shownDefs = qualifying;
            if (!shownDefs.length) {
                const bestG = chipDefs[0].val >= chipDefs[1].val ? chipDefs[0] : chipDefs[1];
                const bestD = chipDefs.slice(2).reduce((a, b) => (b.val > a.val ? b : a));
                shownDefs = [bestG, bestD];
            }
            const parts = shownDefs.map((d) => `${d.label}\u00a0${APT_GRADES[d.val] || "-"}`);
            const simTag = state.parentAptOverride !== null ? " · Sim" : (apts.source === "manual" ? " · Default" : "");
            summarySpan.textContent = `Aptitudes · ${parts.join(" · ")}${simTag}`;
        }
        for (const def of chipDefs) {
            const chip = aptBar.querySelector(`[data-apt-key="${def.key}"]`);
            if (!chip) continue;
            const baseArr = wireApts ? (def.kind === "ground" ? wireApts.ground : wireApts.distance) : null;
            const isOver = Boolean(state.parentAptOverride !== null && (!baseArr || baseArr[def.idx] !== def.val));
            const gLabel = APT_GRADES[def.val] || "-";
            chip.disabled = locked;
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
            rstBtn.hidden = state.parentAptOverride === null;
            rstBtn.disabled = locked;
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
                    saveParentMinApt(item.id);
                    state.parentAutoNote = "";
                    state.parentCalRenderSig = "";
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

    const optSplit = countParentOptionalRacesSplit(session);
    const futureOptionalCount = getFutureParentOptionalCount(session);
    for (const [id, idleLabel] of [
        ["parent-auto-g1-btn", "G1"],
        ["parent-auto-g2-btn", "G1-G2"],
        ["parent-auto-g3-btn", "G1-G3"],
    ]) {
        const b = $(id);
        if (b) {
            b.disabled = locked || curTurn > 72;
            const armedAria = `Confirm replacing ${futureOptionalCount} scheduled race${futureOptionalCount === 1 ? "" : "s"}`;
            setInlineConfirmLabels(b, idleLabel, "Replace?", "", armedAria);
            if (b.disabled) disarmInlineConfirm(b);
        }
    }
    const clearBtn = $("parent-sched-clear-btn");
    if (clearBtn) {
        const clearCount = careerActive ? futureOptionalCount : schedKeys.length;
        clearBtn.disabled = locked || clearCount === 0;
        if (clearCount > 0) {
            const aria = `Clear ${clearCount} upcoming optional race${clearCount === 1 ? "" : "s"}`;
            setInlineConfirmLabels(clearBtn, `Clear ${clearCount}`, `Clear ${clearCount}?`, aria, `Confirm clearing ${clearCount} upcoming optional races`);
            clearBtn.title = aria;
        } else {
            setInlineConfirmLabels(clearBtn, "Clear", "Clear", "Clear upcoming optional races", "");
            clearBtn.title = optSplit.past > 0
                ? `No upcoming optional races to clear (${optSplit.past} completed)`
                : "No upcoming optional races to clear";
        }
        if (clearBtn.disabled) disarmInlineConfirm(clearBtn);
    }

    const raceSearchReset = $("parent-race-search-reset");
    if (raceSearchReset) {
        raceSearchReset.hidden = !String(state.parentCalSearch || "");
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

    let totalOptCount = 0;
    let plannedCount = 0;
    let plannedOptCount = 0;
    let plannedPastOptCount = 0;
    let plannedFutureOptCount = 0;
    let plannedGoalCount = 0;
    const plannedG1Ids = new Set();
    let plannedG1Slots = 0;
    let plannedLowAptOpt = 0;
    for (const yr of PARENT_YEARS) {
        for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
            const resolved = resolveTurnRace(t);
            const activeRace = resolved.activeRace;
            const goalInfo = resolved.goalInfo;
            if (!activeRace) continue;
            if (!goalInfo) totalOptCount += 1;
            if (q && !parentRaceMatchesQuery(activeRace, q)) continue;
            plannedCount += 1;
            if (goalInfo) {
                plannedGoalCount += 1;
            } else {
                plannedOptCount += 1;
                const isPastTurn = Boolean(careerActive && t < curTurn);
                if (isPastTurn) {
                    plannedPastOptCount += 1;
                } else {
                    plannedFutureOptCount += 1;
                }
                if (!isPastTurn && raceAptGrades(activeRace, apts).min < minApt) {
                    plannedLowAptOpt += 1;
                }
            }
            if (Number(activeRace.grade) === 100 && Number(activeRace.race_id) > 0) {
                plannedG1Slots += 1;
                plannedG1Ids.add(Number(activeRace.race_id));
            }
        }
    }
    const uniqG1 = plannedG1Ids.size;
    const dupG1 = Math.max(0, plannedG1Slots - uniqG1);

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
                    const resolved = resolveTurnRace(t);
                    if (!resolved.goalInfo && resolved.activeRace) yc += 1;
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
                tab.setAttribute("aria-controls", "parent-calendar-grid");
                tab.append(make("span", "folio-name", vi.label));
                const numSpan = make("span", "parent-tab-num", "");
                numSpan.hidden = true;
                tab.append(numSpan);
                tab.addEventListener("click", () => {
                    state.userPickedParentYear = true;
                    state.parentYearView = vi.key;
                    state.parentCalRenderSig = "";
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
    const calSig = state.parentFolio === "schedule" ? JSON.stringify([
        state.parentYearView,
        q,
        minApt,
        locked,
        curTurn,
        apts.ground,
        apts.distance,
        sched,
        Object.keys(mandatoryTurns),
        raceHistory.size,
        [...streakTurns],
        Boolean(catalog && Array.isArray(catalog.turns) && catalog.turns.length),
    ]) : "";
    if (calHost && state.parentFolio === "schedule" && calSig !== state.parentCalRenderSig) {
        state.parentCalRenderSig = calSig;
        let calFocusSel = "";
        const activeCal = document.activeElement;
        if (activeCal && calHost.contains(activeCal)) {
            if (activeCal.dataset.turn) calFocusSel = `[data-turn="${activeCal.dataset.turn}"]`;
            else if (activeCal.dataset.rmTurn) calFocusSel = `[data-rm-turn="${activeCal.dataset.rmTurn}"]`;
        }
        calHost.innerHTML = "";

        if (state.parentYearView === "planned") {
            if (plannedCount > 0) {
                const sumParts = [];
                if (plannedFutureOptCount > 0 && plannedPastOptCount > 0) {
                    sumParts.push(`${plannedFutureOptCount} upcoming · ${plannedPastOptCount} done optional`);
                } else if (plannedFutureOptCount > 0) {
                    sumParts.push(`${plannedFutureOptCount} upcoming optional`);
                } else if (plannedPastOptCount > 0) {
                    sumParts.push(`${plannedPastOptCount} completed optional (0 upcoming)`);
                }
                if (plannedGoalCount > 0) sumParts.push(`${plannedGoalCount} career goal${plannedGoalCount === 1 ? "" : "s"}`);
                if (uniqG1 > 0) {
                    sumParts.push(`${uniqG1} unique G1${uniqG1 === 1 ? "" : "s"}${dupG1 > 0 ? ` (${dupG1} repeat)` : ""}`);
                }
                if (sumParts.length || plannedLowAptOpt > 0) {
                    const sumEl = make("div", "parent-plan-summary");
                    if (sumParts.length) {
                        sumEl.append(document.createTextNode(sumParts.join(" · ")));
                    }
                    if (plannedLowAptOpt > 0) {
                        if (sumParts.length) sumEl.append(document.createTextNode(" · "));
                        sumEl.append(make("span", "is-warn", `${plannedLowAptOpt} low-apt`));
                    }
                    calHost.append(sumEl);
                }
            }
            let renderedAny = false;
            for (const yr of PARENT_YEARS) {
                const items = [];
                for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
                    const tKey = String(t);
                    const resolved = resolveTurnRace(t);
                    const activeRace = resolved.activeRace;
                    if (!activeRace) continue;
                    if (q && !parentRaceMatchesQuery(activeRace, q)) {
                        continue;
                    }
                    items.push({
                        turn: t,
                        tKey,
                        schedInfo: resolved.schedInfo,
                        goalInfo: resolved.goalInfo,
                        activeRace,
                        histRow: resolved.histRow,
                    });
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
                    const isPast = Boolean(careerActive && it.turn < curTurn);
                    const isWarn = sc.min < minApt;
                    const isStreak = streakTurns.has(it.turn);
                    const raceName = sanitizeText(r.name);

                    const wrap = make("div", "parent-plan-wrap");
                    const card = make("button", `parent-plan-card${isGoal ? " is-goal" : ""}${isStreak ? " is-streak" : ""}${isPast ? " is-past" : ""}`);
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
                        attachBannerFallback(img, r.grade_label || "RACE");
                        frame.append(img);
                    } else {
                        frame.append(make("span", "parent-banner-fallback", r.grade_label || "RACE"));
                    }
                    card.append(frame);

                    const info = make("div", "parent-plan-info");
                    info.append(make("span", "parent-plan-name", raceName));
                    const surfTxt = Number(r.ground) === 2 ? "Dirt" : "Turf";
                    info.append(make("span", "parent-plan-sub", `${parentTurnLabel(it.turn)} · ${surfTxt} ${r.distance}m`));

                    const meta = make("div", "parent-plan-meta");
                    meta.append(buildParentGradeBadge(r.grade, r.grade_label));
                    meta.append(make("span", isWarn ? "is-warn" : "", `${APT_GRADES[sc.gApt] || "?"}/${APT_GRADES[sc.dApt] || "?"}`));
                    if (isGoal) {
                        const gTxt = it.histRow && Number(it.histRow.result_rank) === 1 ? "WON · GOAL" : "GOAL";
                        meta.append(make("span", "parent-goal-pill", gTxt));
                    } else if (it.histRow) {
                        meta.append(make("span", "parent-goal-pill", Number(it.histRow.result_rank) === 1 ? "WON" : `#${it.histRow.result_rank}`));
                    }
                    if (isStreak) {
                        meta.append(make("span", "parent-streak-pill", "STREAK"));
                    }
                    info.append(meta);
                    card.append(info);

                    if (!isGoal) {
                        card.addEventListener("click", () => openParentTurnModal(it.turn));
                        if (!isPast && !locked) {
                            const rm = make("button", "parent-card-rm", "×");
                            rm.type = "button";
                            rm.title = `Remove ${raceName}`;
                            rm.setAttribute("aria-label", `Remove ${raceName}`);
                            rm.dataset.rmTurn = String(it.turn);
                            rm.addEventListener("click", (ev) => {
                                ev.stopPropagation();
                                if (locked) return;
                                const latestSched = { ...(getParentConfig(state.session).race_schedule || {}) };
                                delete latestSched[it.tKey];
                                state.parentAutoNote = "";
                                saveParentConfig({ race_schedule: latestSched });
                            });
                            wrap.append(card, rm);
                        } else {
                            wrap.append(card);
                        }
                    } else {
                        wrap.append(card);
                    }
                    grid.append(wrap);
                }
                group.append(grid);
                calHost.append(group);
            }
            if (!renderedAny) {
                const emptyEl = make("div", "parent-empty-state");
                emptyEl.append(make("span", "", q ? "No matching races." : "No races scheduled."));
                if (q) {
                    const clearSearchBtn = make("button", "text-btn btn-sm", "Clear search");
                    clearSearchBtn.type = "button";
                    clearSearchBtn.addEventListener("click", () => {
                        const searchInp = $("parent-race-search");
                        if (searchInp) searchInp.value = "";
                        state.parentCalSearch = "";
                        const resetEl = $("parent-race-search-reset");
                        if (resetEl) resetEl.hidden = true;
                        state.parentCalRenderSig = "";
                        renderParentPanel(state.session);
                        if (searchInp) searchInp.focus({ preventScroll: true });
                    });
                    emptyEl.append(" ", clearSearchBtn);
                } else if (!locked && curTurn <= 72) {
                    const autoG1Btn = make("button", "text-btn btn-sm", "Auto-fill G1");
                    autoG1Btn.type = "button";
                    autoG1Btn.addEventListener("click", () => autoSelectParentRaces(100));
                    emptyEl.append(" ", autoG1Btn);
                }
                calHost.append(emptyEl);
            }
        } else {
            const yr = PARENT_YEARS.find((y) => y.key === state.parentYearView) || PARENT_YEARS[1];
            const otherMatchYears = q
                ? PARENT_YEARS.filter((other) => other.key !== yr.key && (yearHits.get(other.key) || 0) > 0)
                : [];
            if (q && (yearHits.get(yr.key) || 0) === 0) {
                const noteWrap = make("div", "parent-search-note");
                if (otherMatchYears.length) {
                    noteWrap.append(document.createTextNode(`None in ${yr.title}. Matches in `));
                    otherMatchYears.forEach((other, idx) => {
                        if (idx > 0) noteWrap.append(document.createTextNode(", "));
                        const jumpBtn = make("button", "text-btn parent-year-jump-btn", `${other.title} (${yearHits.get(other.key)})`);
                        jumpBtn.type = "button";
                        jumpBtn.addEventListener("click", () => {
                            state.userPickedParentYear = true;
                            state.parentYearView = other.key;
                            state.parentCalRenderSig = "";
                            renderParentPanel(state.session);
                        });
                        noteWrap.append(jumpBtn);
                    });
                } else {
                    noteWrap.append(make("span", "", "No matching races."));
                    const clearSearchBtn = make("button", "text-btn btn-sm", "Clear search");
                    clearSearchBtn.type = "button";
                    clearSearchBtn.addEventListener("click", () => {
                        const searchInp = $("parent-race-search");
                        if (searchInp) searchInp.value = "";
                        state.parentCalSearch = "";
                        const resetEl = $("parent-race-search-reset");
                        if (resetEl) resetEl.hidden = true;
                        state.parentCalRenderSig = "";
                        renderParentPanel(state.session);
                        if (searchInp) searchInp.focus({ preventScroll: true });
                    });
                    noteWrap.append(" ", clearSearchBtn);
                }
                calHost.append(noteWrap);
            } else if (q && otherMatchYears.length) {
                const noteWrap = make("div", "parent-search-note");
                noteWrap.append(document.createTextNode("Also in "));
                otherMatchYears.forEach((other, idx) => {
                    if (idx > 0) noteWrap.append(document.createTextNode(", "));
                    const jumpBtn = make("button", "text-btn parent-year-jump-btn", `${other.title} (${yearHits.get(other.key)})`);
                    jumpBtn.type = "button";
                    jumpBtn.addEventListener("click", () => {
                        state.userPickedParentYear = true;
                        state.parentYearView = other.key;
                        state.parentCalRenderSig = "";
                        renderParentPanel(state.session);
                    });
                    noteWrap.append(jumpBtn);
                });
                calHost.append(noteWrap);
            }
            const grid = make("div", `parent-year-slots${q ? " is-searching" : ""}`);
            if (yr.key === "junior" && !q) {
                const preCell = make("div", "parent-turn-cell early is-pre-debut");
                preCell.style.setProperty("--month", "1");
                const preInner = make("div", "parent-turn-btn is-past is-pre-debut");
                const preDate = make("span", "parent-turn-date");
                preDate.append(make("b", "", "Jul"), make("span", "", "Early"));
                preInner.append(preDate, make("span", "parent-available-info", "Pre-debut"));
                preCell.append(preInner);
                grid.append(preCell);
            }
            for (let t = yr.startTurn; t <= yr.endTurn; t += 1) {
                const tKey = String(t);
                const tRow = byTurn.get(t);
                const turnRaces = tRow && Array.isArray(tRow.races) ? tRow.races : [];
                const hasVolRaces = turnRaces.length > 0;
                const resolved = resolveTurnRace(t);
                const goalInfo = resolved.goalInfo;
                const schedInfo = resolved.schedInfo;
                const activeRace = resolved.activeRace;
                const isGoal = Boolean(goalInfo);
                const histRow = resolved.histRow;
                const isPast = Boolean(careerActive && t < curTurn);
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
                if (q && !isSearchHit) {
                    continue;
                }
                const isStreak = streakTurns.has(t) && Boolean(activeRace);

                const cell = make("div", `parent-turn-cell${activeRace ? " has-race" : ""}${isCur ? " is-current" : ""}`);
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
                        attachBannerFallback(img, activeRace.grade_label || "RACE");
                        btn.append(img);
                    }
                    if (isCur) {
                        foot.append(make("span", "parent-turn-tag is-now", "NOW"));
                    }
                    if (isGoal) {
                        const tagText = histRow
                            ? (Number(histRow.result_rank) === 1 ? "WON · GOAL" : `#${histRow.result_rank} · GOAL`)
                            : "GOAL";
                        foot.append(make("span", "parent-turn-tag is-goal", tagText));
                        if (isStreak) {
                            foot.append(make("span", "parent-streak-pill", "STREAK"));
                        }
                    } else {
                        if (histRow) {
                            const resTxt = Number(histRow.result_rank) === 1 ? "WON" : `#${histRow.result_rank}`;
                            foot.append(make("span", "parent-turn-tag is-goal", resTxt));
                            const sep = make("span", "parent-turn-sep", "·");
                            sep.setAttribute("aria-hidden", "true");
                            foot.append(sep);
                        }
                        foot.append(make("span", `parent-turn-tag${sc.min < minApt ? " is-warn" : ""}`, `${APT_GRADES[sc.gApt] || "?"}/${APT_GRADES[sc.dApt] || "?"}`));
                        if (isStreak) {
                            foot.append(make("span", "parent-streak-pill", "STREAK"));
                        }
                    }

                    if (!isGoal) {
                        btn.addEventListener("click", () => openParentTurnModal(t));
                        if (!isPast && !locked) {
                            rmBtn = make("button", "parent-turn-rm", "×");
                            rmBtn.type = "button";
                            rmBtn.title = `Remove ${raceName}`;
                            rmBtn.setAttribute("aria-label", `Remove ${raceName}`);
                            rmBtn.dataset.rmTurn = String(t);
                            rmBtn.addEventListener("click", (ev) => {
                                ev.stopPropagation();
                                if (locked) return;
                                const latestSched = { ...(getParentConfig(state.session).race_schedule || {}) };
                                delete latestSched[tKey];
                                state.parentAutoNote = "";
                                saveParentConfig({ race_schedule: latestSched });
                            });
                        }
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
        const mask = Number(skillCfg.filter_masks[i] || PARENT_FULL_MASKS[i]);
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
        resetBtn.disabled = locked || narrowedRows === 0;
        if (resetBtn.disabled) disarmInlineConfirm(resetBtn);
    }
    const matchUmaBtn = $("parent-filter-match-uma-btn");
    if (matchUmaBtn) {
        const aptLbl = APT_GRADES[minApt] || "A";
        let alreadyMatched = false;
        const matchParts = [];
        if (apts.source !== "manual") {
            const targetMasks = [...skillCfg.filter_masks];
            const gNames = [];
            const dNames = [];
            const sNames = [];
            const gLbls = ["Turf", "Dirt"];
            const dLbls = ["Sprint", "Mile", "Medium", "Long"];
            const sLbls = ["Front", "Pace", "Late", "End"];
            let gMask = 0;
            for (let i = 0; i < 2; i += 1) {
                if ((apts.ground[i] || 1) >= minApt) {
                    gMask |= (1 << i);
                    gNames.push(gLbls[i]);
                }
            }
            let dMask = 0;
            for (let i = 0; i < 4; i += 1) {
                if ((apts.distance[i] || 1) >= minApt) {
                    dMask |= (1 << i);
                    dNames.push(dLbls[i]);
                }
            }
            if (gMask > 0) targetMasks[4] = gMask;
            if (dMask > 0) targetMasks[1] = dMask;
            if (apts.hasWire) {
                let sMask = 0;
                for (let i = 0; i < 4; i += 1) {
                    if ((apts.style[i] || 1) >= minApt) {
                        sMask |= (1 << i);
                        sNames.push(sLbls[i]);
                    }
                }
                if (sMask > 0) targetMasks[3] = sMask;
            }
            if (gNames.length) matchParts.push(gNames.join("/"));
            if (dNames.length) matchParts.push(dNames.join("/"));
            if (sNames.length) matchParts.push(sNames.join("/"));
            alreadyMatched = targetMasks.every((m, idx) => Number(m) === Number(skillCfg.filter_masks[idx]));
        }
        const actionsWrap = matchUmaBtn.parentElement;
        if (actionsWrap) {
            let aptSummaryEl = $("parent-match-apt-summary");
            if (!aptSummaryEl) {
                aptSummaryEl = make("span", "sec-meta parent-match-apt-summary");
                aptSummaryEl.id = "parent-match-apt-summary";
                actionsWrap.insertBefore(aptSummaryEl, matchUmaBtn);
            }
            const summaryTxt = matchParts.join(" · ");
            aptSummaryEl.textContent = summaryTxt;
            aptSummaryEl.hidden = !summaryTxt;
        }
        matchUmaBtn.disabled = locked || apts.source === "manual" || alreadyMatched;
        matchUmaBtn.textContent = apts.source === "manual"
            ? "Match trainee"
            : (alreadyMatched ? `Matched ${aptLbl}+` : `Match ${aptLbl}+`);
        const matchTitle = apts.source === "manual"
            ? "Start a career or set aptitudes to match trainee"
            : (alreadyMatched
                ? `Conditions already match ${aptLbl}+ aptitudes`
                : `Match ${aptLbl}+ trainee aptitudes${apts.source === "override" ? " (override)" : ""}`);
        matchUmaBtn.title = matchTitle;
        matchUmaBtn.setAttribute("aria-label", matchTitle);
    }

    const rowsHost = $("parent-filter-rows");
    if (rowsHost) {
        const primaryIndices = [4, 1, 3];
        const advIndices = [5, 6, 7, 8, 2, 0];
        const orderedIndices = [...primaryIndices, ...advIndices];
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
            const buildConditionRow = (rIdx) => {
                const row = rowByIdx.get(rIdx);
                if (!row) return null;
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
                    const liveLocked = Boolean((state.session && state.session.runner && state.session.runner.running === true) || state.careerStarting);
                    const liveCfg = getActiveSkillConfig(state.session);
                    const liveMask = Number(liveCfg.filter_masks[rIdx] || full);
                    if (liveLocked || liveMask === full) {
                        return;
                    }
                    const nextMasks = [...liveCfg.filter_masks];
                    nextMasks[rIdx] = full;
                    saveActiveSkillConfig({ filter_masks: nextMasks });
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
                        const liveLocked = Boolean((state.session && state.session.runner && state.session.runner.running === true) || state.careerStarting);
                        if (liveLocked) {
                            return;
                        }
                        const liveCfg = getActiveSkillConfig(state.session);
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
                        saveActiveSkillConfig({ filter_masks: nextMasks });
                    });
                    optsEl.append(btn);
                }

                rowEl.append(optsEl);
                return rowEl;
            };
            const catSig = orderedIndices.map((rIdx) => {
                const r = rowByIdx.get(rIdx);
                if (!r) return "";
                return `${rIdx}:${(r.options || []).map((o) => o.bit).join(",")}`;
            }).join("|");
            if (rowsHost.dataset.catalogSig !== catSig) {
                rowsHost.dataset.catalogSig = catSig;
                rowsHost.innerHTML = "";
                const primaryWrap = make("div", "parent-filter-primary");
                for (const rIdx of primaryIndices) {
                    const el = buildConditionRow(rIdx);
                    if (el) primaryWrap.append(el);
                }
                const advBar = make("div", "parent-filter-adv-bar");
                const advBtn = make("button", "skill-adv-toggle-btn");
                advBtn.type = "button";
                advBtn.id = "skill-adv-filters-btn";
                advBtn.setAttribute("aria-expanded", "false");
                advBtn.setAttribute("aria-controls", "parent-filter-adv-grid");
                advBtn.append(
                    make("span", "skill-adv-lbl", "Track, Season & Weather"),
                    make("span", "skill-adv-meta", "All Any ▾")
                );
                advBtn.addEventListener("click", () => {
                    state.advConditionsOpen = !state.advConditionsOpen;
                    renderParentPanel(state.session);
                });
                advBar.append(advBtn);

                const advGrid = make("div", "parent-filter-adv-grid");
                advGrid.id = "parent-filter-adv-grid";
                advGrid.hidden = true;
                for (const rIdx of advIndices) {
                    const el = buildConditionRow(rIdx);
                    if (el) advGrid.append(el);
                }
                rowsHost.append(primaryWrap, advBar, advGrid);
            }
            let advNarrowed = 0;
            for (const rIdx of orderedIndices) {
                const row = rowByIdx.get(rIdx);
                const rowEl = rowsHost.querySelector(`[data-row="${rIdx}"]`);
                if (!row || !rowEl) continue;
                const width = Number(row.width || PARENT_ROW_WIDTHS[rIdx] || 1);
                const full = (1 << width) - 1;
                const curMask = Number(skillCfg.filter_masks[rIdx] || full);
                const isAll = curMask === full;
                if (!isAll && advIndices.includes(rIdx)) advNarrowed += 1;
                rowEl.classList.toggle("is-narrowed", !isAll);
                for (const btn of rowEl.querySelectorAll(".ink-opt")) {
                    const bitAttr = btn.dataset.bit;
                    if (bitAttr === "any") {
                        btn.classList.toggle("is-selected", isAll);
                        btn.setAttribute("aria-pressed", String(isAll));
                        btn.disabled = locked;
                    } else {
                        const bit = 1 << Number(bitAttr);
                        const on = !isAll && (curMask & bit) !== 0;
                        btn.classList.toggle("is-selected", on);
                        btn.setAttribute("aria-pressed", String(on));
                        btn.disabled = locked;
                    }
                }
            }
            const advOpen = Boolean(state.advConditionsOpen || advNarrowed > 0);
            const advGrid = $("parent-filter-adv-grid");
            const advBtn = $("skill-adv-filters-btn");
            if (advGrid) advGrid.hidden = !advOpen;
            if (advBtn) {
                advBtn.setAttribute("aria-expanded", String(advOpen));
                advBtn.classList.toggle("has-narrowed", advNarrowed > 0);
                const metaEl = advBtn.querySelector(".skill-adv-meta");
                if (metaEl) {
                    const caret = advOpen ? "▴" : "▾";
                    metaEl.textContent = advNarrowed > 0
                        ? `${advNarrowed} narrowed ${caret}`
                        : `All Any ${caret}`;
                }
            }
        }
    }

    renderParentPreferences(session, skillCfg, locked, narrowedRows);
    const folioTabsHost = $("parent-folio-tabs");
    const nEvActive = (cfg.target_skills || []).length + Object.keys(cfg.event_locks || {}).length;
    if (folioTabsHost) {
        folioTabsHost.hidden = isScore;
        const skillsMeta = cfg.purchase_mode === "auto"
            ? (narrowedRows ? String(narrowedRows) : "")
            : cfg.purchase_mode === "whitelist"
                ? (cfg.skill_whitelist.length ? String(cfg.skill_whitelist.length) : "")
                : (cfg.purchase_mode === "manual" ? "Manual" : "");
        const schedMeta = optSplit.upcoming > 0
            ? String(optSplit.upcoming)
            : (optSplit.past > 0 ? `${optSplit.past} done` : "");
        const schedTitle = optSplit.upcoming > 0 && optSplit.past > 0
            ? `${optSplit.upcoming} upcoming · ${optSplit.past} completed optional races`
            : (optSplit.past > 0 && optSplit.upcoming === 0 ? `${optSplit.past} completed optional · 0 upcoming` : "");
        const folios = [
            {
                id: "schedule",
                panelId: "parent-folio-schedule",
                label: "Race Schedule",
                meta: schedMeta,
                title: schedTitle,
            },
            {
                id: "filters",
                panelId: "parent-folio-filters",
                label: "Skills",
                meta: skillsMeta,
                title: "",
            },
            {
                id: "events",
                panelId: "parent-events-block",
                label: "Event Choices",
                meta: nEvActive > 0 ? String(nEvActive) : "",
                title: "",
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
                    state.parentCalRenderSig = "";
                    state.parentEvRenderSig = "";
                    renderParentPanel(state.session);
                });
                folioTabsHost.append(tab);
                const linkedPanel = $(f.panelId);
                if (linkedPanel) {
                    linkedPanel.setAttribute("aria-labelledby", tab.id);
                }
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
            tab.title = f.title || "";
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
    const activeFolio = isScore ? "filters" : state.parentFolio;
    if (fSched) fSched.hidden = activeFolio !== "schedule";
    if (fFilt) {
        fFilt.hidden = activeFolio !== "filters";
        if (activeFolio !== "filters") {
            fFilt.style.minHeight = "";
            state.parentModeScrollAnchor = null;
        }
    }
    if (fEv) fEv.hidden = activeFolio !== "events";

    if (state.parentModalTurn && !isScore) {
        renderParentTurnModal(session);
    }

    if (activeFolio === "filters" && !state.parentShop && !state.parentShopLoading && !state.parentShopError) {
        loadParentShop();
    }
    if (!isScore && activeFolio === "events") {
        renderParentEventsBlock(session, cfg, locked);
    } else if (!isScore && nEvActive > 0 && !state.parentEventsCatalog && !state.parentEventsError) {
        ensureParentEventsCatalog();
    }
    syncPlannerScrollState();
}

function sortEventLocks(locks) {
    const out = {};
    if (!locks || typeof locks !== "object") return out;
    for (const k of Object.keys(locks).sort()) {
        out[k] = locks[k];
    }
    return out;
}

function indexParentEventsCatalog(data) {
    if (!data || typeof data !== "object") return;
    const skillsMap = data.skills || {};
    const supportsMap = data.supports || {};
    const traineesMap = data.trainees || {};
    const indexOne = (ev) => {
        if (!ev || typeof ev !== "object") return;
        const parts = [sanitizeText(ev.title || "")];
        for (const ch of ev.ch || []) {
            if (!ch) continue;
            if (ch.s) parts.push(sanitizeText(ch.s));
            for (const row of ch.sk || []) {
                if (Array.isArray(row) && row[0]) {
                    const sm = skillsMap[String(row[0])];
                    if (sm && sm.n) parts.push(sanitizeText(sm.n));
                }
            }
        }
        for (const d of ev.down || []) {
            if (Array.isArray(d) && d[0]) {
                const sm = skillsMap[String(d[0])];
                if (sm && sm.n) parts.push(sanitizeText(sm.n));
            }
        }
        const owners = Array.isArray(ev.owners) ? ev.owners : [];
        for (const rawId of owners) {
            const id = String(rawId);
            const o = ev.kind === "support"
                ? (supportsMap[id] || traineesMap[id])
                : (traineesMap[id] || supportsMap[id]);
            if (o && o.n) parts.push(sanitizeText(o.n));
        }
        ev._searchHay = normalizeEventSearch(parts.join(" "));
    };
    for (const ev of Object.values(data.events || {})) indexOne(ev);
    for (const ev of Object.values(data.overrides || {})) indexOne(ev);
}

function normalizeEventSearch(raw) {
    return String(raw || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[\[\],'".\-]/g, " ")
        .replace(/[○◎]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

async function ensureParentEventsCatalog(force) {
    if (state.parentEventsCatalog || state.parentEventsLoading) {
        return;
    }
    if (!force && state.parentEventsError) {
        return;
    }
    state.parentEventsLoading = true;
    state.parentEventsError = "";
    try {
        const res = await fetch("/data/parent_events.json", { cache: "no-store" });
        if (!res.ok) {
            throw new Error("Couldn't load events catalog.");
        }
        const data = await res.json();
        if (!data || typeof data !== "object" || !data.events) {
            throw new Error("Events catalog is empty.");
        }
        indexParentEventsCatalog(data);
        state.parentEventsCatalog = data;
        state.parentEventsLockedMemo = null;
        state.parentEvRenderSig = "";
        if (state.session) {
            renderParentPanel(state.session);
        }
    } catch (error) {
        state.parentEventsError = (error && error.message) ? sanitizeText(error.message) : "Couldn't load events catalog.";
        state.parentEvRenderSig = "";
        if (state.session) {
            renderParentPanel(state.session);
        }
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
    let topSkillName = "";
    let topIsChain = false;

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
                topSkillName = tName;
                topIsChain = topRank[0] === 1;
                topLabel = `${tName}${topIsChain ? " (chain)" : ""}`;
            }
            if (candidates.length === 1) break;
        }
    }
    if (!candidates.length || candidates.length >= choices.length) {
        return null;
    }
    if (candidates.length === 1) {
        return {
            idx: candidates[0],
            allowed: candidates,
            tier: "skill",
            label: topLabel || "Target skill",
            skillName: topSkillName || "Target skill",
            isChain: topIsChain,
        };
    }
    return {
        idx: -1,
        allowed: candidates,
        tier: "skill",
        label: `${topLabel || "Target"} · Safe`,
        skillName: topSkillName || "Target skill",
        isChain: topIsChain,
    };
}

function getActiveDeckInfo(session) {
    const career = session && session.account && session.account.career;
    const runner = career && career.active && session.runner;
    const cardId = String((career && career.card_id) || (runner && runner.card_id) || "");
    const rawSups = (career && Array.isArray(career.support_card_ids) && career.support_card_ids.length)
        ? career.support_card_ids
        : ((runner && Array.isArray(runner.support_card_ids)) ? runner.support_card_ids : []);
    const supportIds = rawSups.map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0);
    return { cardId, supportIds };
}

function parseOwnerName(rawName) {
    const clean = sanitizeText(rawName || "").trim();
    const m = clean.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (m) {
        return { name: m[2].trim(), epithet: m[1].trim() };
    }
    return { name: clean, epithet: "" };
}

function buildOwnerInfo(rawName, extraCount, stepText) {
    const parsed = parseOwnerName(rawName);
    const parts = [parsed.name];
    if (parsed.epithet) parts.push(parsed.epithet);
    if (extraCount > 0) parts.push(`+${extraCount} ${extraCount === 1 ? "card" : "cards"}`);
    if (stepText) parts.push(stepText);
    return {
        name: parsed.name,
        epithet: parsed.epithet,
        extraCount: extraCount || 0,
        stepText: stepText || "",
        plain: parts.filter(Boolean).join(" · "),
    };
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
            const stepText = ev.sec === "chain" && ev.step > 0 ? `Chain ${ev.step}` : (ev.sec === "date" && ev.step > 0 ? `Date ${ev.step}` : "");
            const ownerInfo = buildOwnerInfo(sup.n, 0, stepText);
            out.push({ key: evKey, ev, ownerLabel: ownerInfo.plain, ownerInfo, group: "deck" });
        }
    }
    if (deck.cardId) {
        const tr = evCatalog.trainees && evCatalog.trainees[deck.cardId];
        if (tr && Array.isArray(tr.ev)) {
            for (const evKey of tr.ev) {
                const ev = lookupEv(evKey);
                if (!ev || seen.has(evKey)) continue;
                seen.add(evKey);
                const ownerInfo = buildOwnerInfo(tr.n, 0, "");
                out.push({ key: evKey, ev, ownerLabel: ownerInfo.plain, ownerInfo, group: "deck" });
            }
        }
    }
    const leg = evCatalog.events && evCatalog.events["400005105"];
    if (leg && !seen.has("400005105")) {
        const ownerInfo = { name: "Grand Masters", epithet: "", extraCount: 0, stepText: "T78", plain: "Grand Masters · T78" };
        out.unshift({ key: "400005105", ev: leg, ownerLabel: ownerInfo.plain, ownerInfo, group: "scenario" });
    }
    return out;
}

function eventHasPositiveSkill(ev) {
    if (!ev || !Array.isArray(ev.ch)) return false;
    if (ev.ch.some((c) => c && Array.isArray(c.sk) && c.sk.length > 0)) return true;
    if (Array.isArray(ev.down) && ev.down.length > 0) return true;
    return false;
}

function ownerInfoForEvent(evCatalog, evKey, ev, deck, deckSet) {
    if (!ev) return { name: "", epithet: "", extraCount: 0, stepText: "", plain: "" };
    if (ev.kind === "scenario") {
        return { name: "Grand Masters", epithet: "", extraCount: 0, stepText: "T78", plain: "Grand Masters · T78" };
    }
    const stepText = ev.sec === "chain" && ev.step > 0 ? `Chain ${ev.step}` : (ev.sec === "date" && ev.step > 0 ? `Date ${ev.step}` : "");
    if (evKey.includes(":")) {
        const oid = evKey.split(":")[1];
        const o = (evCatalog.supports && evCatalog.supports[oid]) || (evCatalog.trainees && evCatalog.trainees[oid]);
        if (o && o.n) return buildOwnerInfo(o.n, 0, stepText);
    }
    const owners = Array.isArray(ev.owners) ? ev.owners : [];
    if (owners.length) {
        const activeDeckSet = deckSet || new Set([
            ...((deck && Array.isArray(deck.supportIds)) ? deck.supportIds.map(String) : []),
            ...(deck && deck.cardId ? [String(deck.cardId)] : []),
        ]);
        const preferredId = owners.map(String).find((id) => activeDeckSet.has(id)) || String(owners[0]);
        const o = ev.kind === "support"
            ? (evCatalog.supports && evCatalog.supports[preferredId])
            : (evCatalog.trainees && evCatalog.trainees[preferredId]);
        if (o && o.n) {
            const extraCount = owners.length > 1 && !activeDeckSet.has(preferredId) ? owners.length - 1 : 0;
            return buildOwnerInfo(o.n, extraCount, stepText);
        }
    }
    const fallbackName = ev.kind === "support" ? "Support" : "Trainee";
    return buildOwnerInfo(fallbackName, 0, stepText);
}

function ownerLabelForEvent(evCatalog, evKey, ev, deck, deckSet) {
    return ownerInfoForEvent(evCatalog, evKey, ev, deck, deckSet).plain;
}

function buildOwnerLineNode(ownerInfo, autoSrcText, downInfo) {
    const wrap = make("span", "parent-ev-owner");
    if (ownerInfo && ownerInfo.name) {
        wrap.append(make("span", "parent-ev-owner-name", ownerInfo.name));
    }
    if (ownerInfo && ownerInfo.epithet) {
        wrap.append(make("span", "parent-ev-owner-ep", ownerInfo.epithet));
    }
    if (ownerInfo && ownerInfo.extraCount > 0) {
        wrap.append(make("span", "parent-ev-owner-meta", `+${ownerInfo.extraCount} ${ownerInfo.extraCount === 1 ? "card" : "cards"}`));
    }
    if (ownerInfo && ownerInfo.stepText) {
        wrap.append(make("span", "parent-ev-owner-chain", ownerInfo.stepText));
    }
    let cleanAutoSrc = autoSrcText || "";
    if (cleanAutoSrc && downInfo && downInfo.text) {
        const autoBase = cleanAutoSrc.replace(/\s*[○◎]$/, "").trim().toLowerCase();
        if (autoBase && downInfo.text.toLowerCase().includes(autoBase)) {
            cleanAutoSrc = "";
        }
    }
    if (cleanAutoSrc) {
        wrap.append(make("span", "parent-ev-auto-src", `· for ${cleanAutoSrc}`));
    }
    if (downInfo && downInfo.text) {
        const downCls = `parent-ev-owner-down${downInfo.cutsChain ? " is-neg" : (downInfo.isGold ? " is-gold" : "")}`;
        wrap.append(make("span", downCls, "\u2192 " + downInfo.text));
    }
    return wrap;
}

function appendStructuredOutcomeText(container, rawText, targetSkillNames) {
    const text = sanitizeText(rawText || "");
    const clauses = text.split(" · ");
    const negRe = /^(?:rng:\s*)?(?:ends chain|rng end chain|debuff risk|practice poor|slacker|slow metabolism|migraine|night owl|(?:mood|bond|en|energy|spd|sta|pow|gut|wit|pt|fans?)\s*-\d+)$/i;
    clauses.forEach((clause, cIdx) => {
        if (cIdx > 0) {
            container.append(document.createTextNode(" · "));
        }
        const subs = clause.split(", ");
        subs.forEach((sub, sIdx) => {
            if (sIdx > 0) {
                container.append(document.createTextNode(", "));
            }
            const trimmed = sub.trim();
            if (negRe.test(trimmed) || /^(?:ends chain|rng end chain)\b/i.test(trimmed)) {
                container.append(make("span", "is-neg", sub));
                return;
            }
            let matched = false;
            if (targetSkillNames && targetSkillNames.length) {
                const low = sub.toLowerCase();
                for (const name of targetSkillNames) {
                    if (!name) continue;
                    const idx = low.indexOf(name.toLowerCase());
                    if (idx !== -1) {
                        if (idx > 0) container.append(document.createTextNode(sub.slice(0, idx)));
                        container.append(make("span", "is-skill-hit", sub.slice(idx, idx + name.length)));
                        if (idx + name.length < sub.length) {
                            container.append(document.createTextNode(sub.slice(idx + name.length)));
                        }
                        matched = true;
                        break;
                    }
                }
            }
            if (!matched) {
                container.append(document.createTextNode(sub));
            }
        });
    });
}

let suggestScrollBound = false;

function handleParentSuggestScroll(event) {
    const suggestHost = $("parent-skill-suggest");
    if (!suggestHost || suggestHost.hidden) {
        setParentSuggestScrollListening(false);
        return;
    }
    if (!suggestHost.contains(event.target)) {
        positionParentSkillSuggest();
    }
}

function setParentSuggestScrollListening(active) {
    const want = Boolean(active);
    if (want === suggestScrollBound) return;
    suggestScrollBound = want;
    if (want) {
        document.addEventListener("scroll", handleParentSuggestScroll, { capture: true, passive: true });
    } else {
        document.removeEventListener("scroll", handleParentSuggestScroll, true);
    }
}

function positionParentSkillSuggest() {
    const suggestHost = $("parent-skill-suggest");
    const input = $("parent-skill-search");
    if (!suggestHost || !input || suggestHost.hidden) {
        setParentSuggestScrollListening(false);
        return;
    }
    setParentSuggestScrollListening(true);
    const rect = input.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewTop = vv ? vv.offsetTop : 0;
    const viewLeft = vv ? vv.offsetLeft : 0;
    const viewW = vv ? vv.width : window.innerWidth;
    const viewH = vv ? vv.height : window.innerHeight;
    const insets = readSafeAreaInsets();
    const topbar = document.querySelector(".topbar");
    const tbRect = topbar ? topbar.getBoundingClientRect() : null;
    const topbarBottom = tbRect && tbRect.height > 0 && tbRect.bottom > 0 ? tbRect.bottom : 0;
    const safeTop = Math.max(viewTop + Math.max(8, insets.top), topbarBottom + 4);
    let safeBottom = viewTop + viewH - Math.max(8, insets.bottom);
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
    if ((rect.width === 0 && rect.height === 0) || rect.bottom <= topbarBottom || rect.top >= safeBottom) {
        closeParentSkillSuggest(false);
        return;
    }
    const skillBar = input.closest(".parent-ev-skill-bar");
    const barRect = skillBar ? skillBar.getBoundingClientRect() : null;
    const padL = Math.max(8, insets.left);
    const padR = Math.max(8, insets.right);
    const maxW = Math.max(180, viewW - padL - padR);
    let left;
    let width;
    if (viewW <= 600 && barRect && barRect.width > 0) {
        left = Math.max(viewLeft + padL, barRect.left);
        width = Math.min(Math.max(180, viewLeft + viewW - padR - left), Math.round(barRect.width));
    } else {
        width = Math.min(maxW, Math.max(Math.ceil(rect.width), Math.min(260, maxW)));
        left = Math.max(viewLeft + padL, Math.min(rect.left, viewLeft + viewW - width - padR));
    }
    const clampedBottom = Math.min(safeBottom, Math.max(safeTop, rect.bottom));
    const clampedTop = Math.min(safeBottom, Math.max(safeTop, rect.top));
    const spaceBelow = Math.max(0, safeBottom - clampedBottom - 6);
    const spaceAbove = Math.max(0, clampedTop - safeTop - 6);
    const flipUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const availH = Math.max(96, flipUp ? spaceAbove : spaceBelow);
    const maxH = Math.min(220, Math.max(96, Math.min(availH, safeBottom - safeTop)));
    suggestHost.style.position = "fixed";
    suggestHost.style.zIndex = "35";
    suggestHost.style.left = Math.round(left) + "px";
    suggestHost.style.width = Math.round(width) + "px";
    suggestHost.style.maxHeight = Math.floor(maxH) + "px";
    if (flipUp) {
        const h = Math.min(suggestHost.scrollHeight || maxH, maxH);
        suggestHost.style.top = Math.max(safeTop, Math.round(clampedTop - h - 6)) + "px";
        suggestHost.style.bottom = "auto";
    } else {
        const nextTop = Math.min(Math.max(safeTop, Math.round(clampedBottom + 6)), Math.max(safeTop, Math.round(safeBottom - maxH)));
        suggestHost.style.top = nextTop + "px";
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
    state.parentEvRenderSig = "";
    state.parentSkillActiveIdx = -1;
    setParentSuggestScrollListening(false);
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
    const clearBtn = $("parent-ev-clear-btn");
    const unpinAllBtn = $("parent-ev-unpin-all-btn");
    const skillInput = $("parent-skill-search");
    const skillReset = $("parent-skill-search-reset");
    const evSearchInput = $("parent-event-search");
    const evSearchReset = $("parent-event-search-reset");
    const deckToggleBtn = $("parent-deck-skills-toggle");
    if (skillInput) skillInput.disabled = Boolean(running);
    if (deckToggleBtn) deckToggleBtn.disabled = Boolean(running);
    if (skillReset) skillReset.hidden = !String(state.parentSkillSearch || "");
    if (evSearchReset) evSearchReset.hidden = !String(state.parentEvSearch || "");

    if (!state.parentEventsCatalog) {
        if (clearBtn) {
            clearBtn.disabled = true;
            disarmInlineConfirm(clearBtn);
        }
        if (unpinAllBtn) {
            unpinAllBtn.disabled = true;
            disarmInlineConfirm(unpinAllBtn);
        }
        const list = $("parent-event-list");
        if (state.parentEventsError) {
            if (list) {
                list.innerHTML = "";
                const errWrap = make("div", "parent-pick-empty");
                errWrap.append(make("span", "", state.parentEventsError));
                const retryBtn = make("button", "ink-action-btn", "Retry");
                retryBtn.type = "button";
                retryBtn.addEventListener("click", () => {
                    ensureParentEventsCatalog(true);
                    renderParentEventsBlock(state.session, getParentConfig(state.session), Boolean((state.session && state.session.runner && state.session.runner.running === true) || state.careerStarting));
                });
                errWrap.append(retryBtn);
                list.append(errWrap);
            }
            return;
        }
        ensureParentEventsCatalog(false);
        if (list) {
            list.innerHTML = "";
            list.append(make("div", "parent-pick-empty", "Loading events..."));
        }
        return;
    }

    if (!state.parentShop && !state.parentShopError) loadParentShop();
    const evCatalog = state.parentEventsCatalog;
    const skillsMap = evCatalog.skills || {};
    const targetSkills = cfg.target_skills || [];
    const eventLocks = cfg.event_locks || {};
    const sortedLocks = sortEventLocks(eventLocks);
    const deck = getActiveDeckInfo(session);
    const hasDeck = deck.supportIds.length > 0 || Boolean(deck.cardId);

    const buildSig = (limVal) => JSON.stringify({
        ts: targetSkills,
        el: sortedLocks,
        deck,
        tab: state.parentEvTab,
        so: state.parentEvSkillOnly,
        sq: state.parentSkillSearch,
        sf: state.parentSkillFocused,
        eq: state.parentEvSearch,
        dkOpen: state.parentDeckSkillsOpen,
        lim: limVal,
        running,
        shopLoaded: Boolean(state.parentShop && state.parentShop.size > 0),
    });
    const sig = buildSig(state.parentEvLimit);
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
    const nLocks = Object.keys(sortedLocks).length;
    const statsEl = $("parent-ev-stats");
    if (statsEl) {
        const bits = [];
        if (nSkills > 0) bits.push(`${nSkills} skill${nSkills === 1 ? "" : "s"}`);
        if (nLocks > 0) bits.push(`${nLocks} pinned`);
        statsEl.textContent = bits.join(" · ");
    }
    if (clearBtn) {
        clearBtn.hidden = nSkills === 0;
        clearBtn.disabled = running || nSkills === 0;
        setInlineConfirmLabels(
            clearBtn,
            "Clear skills",
            `Clear ${nSkills}?`,
            `Clear ${nSkills} target skill${nSkills === 1 ? "" : "s"}`,
            `Confirm clearing ${nSkills} target skill${nSkills === 1 ? "" : "s"}`
        );
        if (clearBtn.hidden || clearBtn.disabled) disarmInlineConfirm(clearBtn);
    }
    if (unpinAllBtn) {
        unpinAllBtn.hidden = nLocks === 0;
        unpinAllBtn.disabled = running || nLocks === 0;
        setInlineConfirmLabels(
            unpinAllBtn,
            "Unpin all",
            `Unpin ${nLocks}?`,
            `Unpin all ${nLocks} pinned event choice${nLocks === 1 ? "" : "s"}`,
            `Confirm unpinning ${nLocks} event choice${nLocks === 1 ? "" : "s"}`
        );
        if (unpinAllBtn.hidden || unpinAllBtn.disabled) disarmInlineConfirm(unpinAllBtn);
    }

    const deckSet = new Set([
        ...deck.supportIds.map(String),
        ...(deck.cardId ? [String(deck.cardId)] : []),
    ]);
    const deckRecords = collectDeckEventRecords(evCatalog, deck);
    const scopedKeys = new Map();
    for (const rec of deckRecords) {
        if (rec.ev.kind !== "support" || rec.key.includes(":")) continue;
        const owner = deck.supportIds.find((id) => (rec.ev.owners || []).includes(Number(id)));
        const scoped = `${rec.key}:${owner}`;
        if (owner && Object.prototype.hasOwnProperty.call(sortedLocks, scoped)) {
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
    const sqRaw = String(state.parentSkillSearch || "").trim();
    const sqTokens = normalizeEventSearch(sqRaw).split(" ").filter(Boolean);
    if (suggestHost) {
        suggestHost.innerHTML = "";
        if (state.parentSkillFocused && !running) {
            const targetSet = new Set(targetSkills);
            const matches = [];
            const matchedSids = new Set();
            for (const [sidStr, meta] of Object.entries(skillsMap)) {
                const sid = Number(sidStr);
                if (targetSet.has(sid)) continue;
                const nm = sanitizeText(meta.n || "");
                if (sqTokens.length) {
                    const hay = normalizeEventSearch(nm);
                    if (!sqTokens.every((tok) => hay.includes(tok))) continue;
                }
                const inDeck = deckSkillIds.has(sid) ? 1 : 0;
                matchedSids.add(sid);
                matches.push({ sid, nm, r: Number(meta.r || 1), inDeck, aliasOf: "" });
            }
            if (sqTokens.length > 0 && state.parentShop && state.parentShop.size > 0) {
                for (const gold of state.parentShop.values()) {
                    if (gold.rarity !== 2 || !gold.lower || skillsMap[String(gold.id)]) continue;
                    const gHay = normalizeEventSearch(gold.name || "");
                    if (!sqTokens.every((tok) => gHay.includes(tok))) continue;
                    let baseSid = 0;
                    for (let prev = state.parentShop.get(gold.lower); prev; prev = state.parentShop.get(prev.lower)) {
                        if (skillsMap[String(prev.id)]) {
                            baseSid = Number(prev.id);
                            break;
                        }
                    }
                    if (!baseSid || targetSet.has(baseSid) || matchedSids.has(baseSid)) continue;
                    matchedSids.add(baseSid);
                    const baseMeta = skillsMap[String(baseSid)];
                    const nm = sanitizeText((baseMeta && baseMeta.n) || "");
                    const inDeck = deckSkillIds.has(baseSid) ? 1 : 0;
                    matches.push({ sid: baseSid, nm, r: Number((baseMeta && baseMeta.r) || 1), inDeck, aliasOf: gold.name });
                }
            }
            matches.sort((a, b) => (b.inDeck - a.inDeck) || (b.r - a.r) || a.nm.localeCompare(b.nm));
            const top = matches.slice(0, sqTokens.length ? 18 : 10);
            if (top.length) {
                suggestHost.hidden = false;
                top.forEach((m, optIdx) => {
                    const btn = make("button", `parent-ev-skill-btn${m.r === 2 ? " is-gold" : ""}`);
                    btn.type = "button";
                    btn.id = `parent-skill-opt-${optIdx}`;
                    btn.setAttribute("role", "option");
                    btn.setAttribute("aria-selected", "false");
                    btn.disabled = running;
                    const icon = state.parentShop && state.parentShop.get(m.sid) ? state.parentShop.get(m.sid).icon : "";
                    if (icon) btn.append(parentSkillIcon(icon));
                    if (m.aliasOf) {
                        const copyCol = make("span", "parent-ev-skill-copy");
                        copyCol.append(make("span", "parent-ev-skill-main", m.nm));
                        copyCol.append(make("span", "parent-ev-skill-alias", "Base of " + m.aliasOf));
                        btn.append(copyCol);
                    } else {
                        btn.append(make("span", "", m.nm));
                    }
                    if (m.inDeck) {
                        btn.append(make("span", "parent-ev-tag", "Deck"));
                    }
                    btn.addEventListener("mousedown", (e) => e.preventDefault());
                    btn.addEventListener("click", () => {
                        if (running) return;
                        state.parentSkillSearch = "";
                        state.parentSkillFocused = false;
                        state.parentSkillActiveIdx = -1;
                        setParentSuggestScrollListening(false);
                        if (skillInput) {
                            skillInput.value = "";
                            skillInput.setAttribute("aria-expanded", "false");
                            skillInput.removeAttribute("aria-activedescendant");
                        }
                        if (skillReset) skillReset.hidden = true;
                        suggestHost.hidden = true;
                        const liveCfg = getParentConfig(state.session);
                        const liveTs = liveCfg.target_skills || [];
                        if (!liveTs.includes(m.sid)) {
                            saveParentConfig({ target_skills: [...liveTs, m.sid] });
                        }
                    });
                    suggestHost.append(btn);
                });
                state.parentSkillActiveIdx = -1;
                if (skillInput) skillInput.setAttribute("aria-expanded", "true");
                positionParentSkillSuggest();
                syncParentSkillSuggestActive();
            } else if (sqTokens.length) {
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
                setParentSuggestScrollListening(false);
                state.parentSkillActiveIdx = -1;
                if (skillInput) {
                    skillInput.setAttribute("aria-expanded", "false");
                    skillInput.removeAttribute("aria-activedescendant");
                }
            }
        } else {
            suggestHost.hidden = true;
            setParentSuggestScrollListening(false);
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
            const icon = state.parentShop && state.parentShop.get(sid) ? state.parentShop.get(sid).icon : "";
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
            rmBtn.dataset.tsIdx = String(idx);
            rmBtn.disabled = running;
            rmBtn.setAttribute("aria-label", `Remove ${skillName}`);
            rmBtn.addEventListener("click", () => {
                if (running) return;
                state.parentSkillRemovedIdx = idx;
                saveParentConfig({ target_skills: targetSkills.filter((x) => x !== sid) });
            });
            chip.append(rmBtn);
            tsHost.append(chip);
        }
    }

    const deckToggleWrap = $("parent-deck-skills-toggle-wrap");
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
                    const icon = state.parentShop && state.parentShop.get(item.sid) ? state.parentShop.get(item.sid).icon : "";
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

    const activeTab = (!hasDeck && state.parentEvTab === "deck")
        ? (nLocks > 0 || nSkills > 0 ? "locked" : "all")
        : state.parentEvTab;

    const allEventsLookup = (k) => {
        if (evCatalog.overrides && evCatalog.overrides[k]) return evCatalog.overrides[k];
        const parts = k.split(":");
        const sid = parts[0];
        const owner = parts[1];
        const ev = evCatalog.events && evCatalog.events[sid];
        if (owner && (!ev || !ev.owners || !ev.owners.includes(Number(owner)))) return null;
        return ev;
    };
    const ovSids = new Set(Object.keys(evCatalog.overrides || {}).map((k) => k.split(":")[0]));

    const deckKeySet = new Set(deckRecords.map((r) => r.key));
    const deckBaseSet = new Set(deckRecords.map((r) => String(r.ev.sid)));
    const memoKey = JSON.stringify({ ts: targetSkills, el: sortedLocks, deck });
    let lockedRecords;
    if (state.parentEventsLockedMemo && state.parentEventsLockedMemo.catalog === evCatalog && state.parentEventsLockedMemo.key === memoKey) {
        lockedRecords = state.parentEventsLockedMemo.records;
    } else {
        lockedRecords = [];
        const seenLocked = new Set();
        for (const evKey of Object.keys(sortedLocks)) {
            const ev = allEventsLookup(evKey);
            if (!ev || seenLocked.has(evKey)) continue;
            seenLocked.add(evKey);
            const inDeck = hasDeck && (deckKeySet.has(evKey) || deckBaseSet.has(String(ev.sid)));
            const ownerInfo = ownerInfoForEvent(evCatalog, evKey, ev, deck, deckSet);
            lockedRecords.push({
                key: evKey,
                ev,
                ownerLabel: ownerInfo.plain,
                ownerInfo,
                prio: inDeck ? 0 : 2,
            });
        }
        if (targetSkills.length) {
            for (const rec of deckRecords) {
                if (seenLocked.has(rec.key)) continue;
                const res = resolveParentEventLockClient(evCatalog, rec.ev, rec.key, targetSkills, sortedLocks);
                if (res && res.tier === "skill") {
                    seenLocked.add(rec.key);
                    lockedRecords.push({ key: rec.key, ev: rec.ev, ownerLabel: rec.ownerLabel, ownerInfo: rec.ownerInfo, prio: 1 });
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
                const res = resolveParentEventLockClient(evCatalog, ev, evKey, targetSkills, sortedLocks);
                if (res && res.tier === "skill") {
                    seenLocked.add(evKey);
                    const ownerInfo = ownerInfoForEvent(evCatalog, evKey, ev, deck, deckSet);
                    lockedRecords.push({
                        key: evKey,
                        ev,
                        ownerLabel: ownerInfo.plain,
                        ownerInfo,
                        prio: 3,
                    });
                }
            }
        }
        lockedRecords.sort((a, b) => a.prio - b.prio);
        state.parentEventsLockedMemo = { catalog: evCatalog, key: memoKey, records: lockedRecords };
    }

    const eqRaw = String(state.parentEvSearch || "").trim();
    const eqTokens = normalizeEventSearch(eqRaw).split(" ").filter(Boolean);
    const matchesEvQuery = (rec) => {
        if (!eqTokens.length) return true;
        const ev = rec.ev;
        const hay = (ev._searchHay || "") + " " + normalizeEventSearch(rec.ownerLabel || "");
        return eqTokens.every((tok) => hay.includes(tok));
    };

    let allPool = null;
    const getAllPool = () => {
        if (allPool) return allPool;
        const pool = [];
        for (const [k, ev] of Object.entries(evCatalog.overrides || {})) {
            const ownerInfo = ownerInfoForEvent(evCatalog, k, ev, deck, deckSet);
            pool.push({ key: k, ev, ownerLabel: ownerInfo.plain, ownerInfo });
        }
        for (const [k, ev] of Object.entries(evCatalog.events || {})) {
            if (ovSids.has(k)) continue;
            const key = scopedKeys.get(k) || k;
            const ownerInfo = ownerInfoForEvent(evCatalog, key, ev, deck, deckSet);
            pool.push({ key, ev, ownerLabel: ownerInfo.plain, ownerInfo });
        }
        allPool = pool;
        return pool;
    };

    const countVisible = (list, applySkillOnly) => list.filter((rec) => {
        if (!matchesEvQuery(rec)) return false;
        if (!applySkillOnly) return true;
        const isPinned = Object.prototype.hasOwnProperty.call(sortedLocks, rec.key) ||
            Object.prototype.hasOwnProperty.call(sortedLocks, String(rec.ev.sid));
        return isPinned || eventHasPositiveSkill(rec.ev);
    }).length;

    const deckVisibleCount = hasDeck ? countVisible(deckRecords, Boolean(state.parentEvSkillOnly)) : 0;
    const lockedVisibleCount = eqTokens.length ? countVisible(lockedRecords, false) : lockedRecords.length;
    const allVisibleCount = eqTokens.length ? countVisible(getAllPool(), Boolean(state.parentEvSkillOnly)) : 0;

    const tabsHost = $("parent-ev-tabs");
    if (tabsHost) {
        const tabs = [
            { id: "deck", label: "Deck", count: hasDeck ? deckVisibleCount : 0, disabled: !hasDeck },
            { id: "locked", label: "Active", count: lockedVisibleCount, disabled: false },
            { id: "all", label: "All", count: eqTokens.length ? allVisibleCount : 0, disabled: false },
        ];
        if (!tabsHost.childElementCount) {
            for (const t of tabs) {
                const btn = make("button", "folio-tab");
                btn.type = "button";
                btn.dataset.evTab = t.id;
                btn.setAttribute("role", "tab");
                btn.setAttribute("aria-controls", "parent-event-list");
                btn.append(make("span", "folio-name", t.label));
                const numSpan = make("span", "parent-tab-num", "");
                numSpan.hidden = true;
                btn.append(numSpan);
                btn.addEventListener("click", () => {
                    if (btn.disabled) return;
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
            btn.disabled = Boolean(t.disabled);
            btn.title = t.disabled ? "Start a career to view deck events" : "";
            btn.classList.toggle("is-active", isAct);
            btn.setAttribute("aria-selected", String(isAct));
            btn.tabIndex = isAct ? 0 : -1;
            const numSpan = btn.querySelector(".parent-tab-num");
            if (numSpan) {
                const isSearchBadge = Boolean(eqTokens.length && !t.disabled);
                numSpan.classList.toggle("is-search", isSearchBadge);
                numSpan.hidden = isSearchBadge ? false : t.count <= 0;
                numSpan.textContent = (isSearchBadge || t.count > 0) ? String(t.count) : "";
            }
        });
    }

    const skillOnlyBtn = $("parent-ev-skill-only-btn");
    if (skillOnlyBtn) {
        skillOnlyBtn.hidden = activeTab === "locked";
        setToggle("parent-ev-skill-only-btn", Boolean(state.parentEvSkillOnly));
    }

    let rows = [];
    if (activeTab === "deck") {
        rows = deckRecords;
    } else if (activeTab === "locked") {
        rows = lockedRecords;
    } else {
        rows = getAllPool();
    }

    let hiddenBySkillOnly = 0;
    const filtered = rows.filter((rec) => {
        if (!matchesEvQuery(rec)) return false;
        const ev = rec.ev;
        const isPinned = Object.prototype.hasOwnProperty.call(sortedLocks, rec.key) ||
            Object.prototype.hasOwnProperty.call(sortedLocks, String(ev.sid));
        if (state.parentEvSkillOnly && activeTab !== "locked" && !isPinned && !eventHasPositiveSkill(ev)) {
            hiddenBySkillOnly += 1;
            return false;
        }
        return true;
    });

    const targetSkillNames = [];
    for (const sid of targetSkills) {
        const meta = skillsMap[String(sid)];
        if (!meta || !meta.n) continue;
        const full = sanitizeText(meta.n);
        const stripped = full.replace(/\s*[○◎]$/, "").trim();
        if (full) targetSkillNames.push(full);
        if (stripped && stripped !== full) targetSkillNames.push(stripped);
    }
    targetSkillNames.sort((a, b) => b.length - a.length);

    const buildEventRowNode = (rec) => {
        const ev = rec.ev;
        const resolved = resolveParentEventLockClient(evCatalog, ev, rec.key, targetSkills, sortedLocks);
        const skillFallback = resolveParentEventLockClient(evCatalog, ev, rec.key, targetSkills, null);
        const hasExactPin = Object.prototype.hasOwnProperty.call(sortedLocks, rec.key);
        const hasBasePin = !hasExactPin && Object.prototype.hasOwnProperty.call(sortedLocks, String(ev.sid));
        const hasManual = hasExactPin || hasBasePin;
        const manualIdx = hasExactPin
            ? Number(sortedLocks[rec.key])
            : (hasBasePin ? Number(sortedLocks[String(ev.sid)]) : -1);
        const fbSkillName = skillFallback ? sanitizeText(skillFallback.skillName || skillFallback.label || "Target skill") : "";

        let autoSrcText = "";
        if (!hasManual && resolved && resolved.tier === "skill") {
            const cleanSk = sanitizeText(resolved.skillName || resolved.label || "").replace(/\s*\(chain\)\s*$/i, "").replace(/\s*·\s*Safe\s*$/i, "").trim();
            const cleanBase = cleanSk.replace(/\s*[○◎]$/, "").trim().toLowerCase();
            const pickedIndices = resolved.idx >= 0 ? [resolved.idx] : (Array.isArray(resolved.allowed) ? resolved.allowed : []);
            const pickedText = pickedIndices.map((i) => sanitizeText((ev.ch && ev.ch[i] && ev.ch[i].s) || "")).join(" ").toLowerCase();
            if (resolved.isChain || !cleanBase || !pickedText.includes(cleanBase)) {
                autoSrcText = cleanSk;
            }
        }

        let downInfo = null;
        if (Array.isArray(ev.down) && ev.down.length > 0) {
            const resolvedDown = [];
            const seenDownSids = new Set();
            const goldGroups = new Set();
            for (const d of ev.down) {
                if (!Array.isArray(d) || !d[0]) continue;
                const sid = Number(d[0]);
                if (seenDownSids.has(sid)) continue;
                const meta = skillsMap[String(sid)];
                if (!meta || !meta.n) continue;
                seenDownSids.add(sid);
                const r = Number(meta.r || 1);
                const g = Number(meta.g || 0);
                if (r === 2 && g > 0) goldGroups.add(g);
                resolvedDown.push({
                    sid,
                    name: sanitizeText(meta.n),
                    r,
                    g,
                    guar: Number(d[1] || 0),
                });
            }
            const deduped = resolvedDown.filter((item) => !(item.r !== 2 && item.g > 0 && goldGroups.has(item.g)));
            deduped.sort((a, b) => (b.r - a.r) || a.name.localeCompare(b.name));
            if (deduped.length > 0) {
                const text = deduped.map((item) => `${item.name}${item.guar === 0 ? " (RNG)" : ""}`).join(", ");
                const isGold = deduped.some((item) => item.r === 2);
                const activeIndices = hasManual && manualIdx >= 0
                    ? [manualIdx]
                    : (!hasManual && resolved ? (resolved.idx >= 0 ? [resolved.idx] : (Array.isArray(resolved.allowed) ? resolved.allowed : [])) : []);
                const cutsChain = activeIndices.some((ci) => ev.ch && ev.ch[ci] && Number(ev.ch[ci].ce || 0) > 0);
                downInfo = { text, isGold, cutsChain };
            }
        }

        const rowEl = make("div", `parent-ev-row${hasManual ? " is-pinned is-override" : (resolved ? " is-auto" : "")}`);
        const headEl = make("div", "parent-ev-row-head");
        const titlesEl = make("div", "parent-ev-titles");
        titlesEl.append(buildOwnerLineNode(rec.ownerInfo || ownerInfoForEvent(evCatalog, rec.key, ev, deck, deckSet), autoSrcText, downInfo));
        titlesEl.append(make("span", "parent-ev-title", sanitizeText(ev.title || `Event ${ev.sid}`)));
        headEl.append(titlesEl);
        rowEl.append(headEl);

        const choicesEl = make("div", "parent-ev-choices");
        if (!hasManual && skillFallback) {
            const autoLbl = make("span", "parent-ev-auto-lbl", "Auto");
            autoLbl.setAttribute("aria-label", `Auto-picked for ${fbSkillName}`);
            autoLbl.title = `Auto-picked for ${fbSkillName}`;
            choicesEl.append(autoLbl);
        } else {
            const isBotActive = !hasManual && !skillFallback;
            const botLabel = hasManual ? "Reset" : "Bot";
            const botBtn = make("button", `parent-ev-ch-btn parent-ev-bot-btn${isBotActive ? " is-active" : ""}`, botLabel);
            botBtn.type = "button";
            botBtn.dataset.evAct = `${rec.key}:bot`;
            botBtn.disabled = running || !hasManual;
            botBtn.setAttribute("aria-pressed", String(isBotActive));
            botBtn.title = hasManual
                ? (skillFallback ? `Unpin (reverts to ${fbSkillName})` : "Return to bot")
                : "Bot decides";
            botBtn.addEventListener("click", () => {
                if (running || !hasManual) return;
                const liveLocks = { ...(getParentConfig(state.session).event_locks || {}) };
                delete liveLocks[rec.key];
                if (rec.key.includes(":") || hasBasePin) {
                    delete liveLocks[String(ev.sid)];
                }
                saveParentConfig({ event_locks: liveLocks });
            });
            choicesEl.append(botBtn);
        }

        const chList = ev.ch || [];
        const chRail = make("div", "parent-ev-ch-rail");
        chRail.style.setProperty("--ch-cols", (chList.length === 3 || chList.length >= 5) ? "3" : "2");
        for (let ci = 0; ci < chList.length; ci += 1) {
            const ch = chList[ci];
            const isPinCh = hasManual && manualIdx === ci;
            const isAutoCh = !hasManual && resolved && (
                resolved.idx === ci || (Array.isArray(resolved.allowed) && resolved.allowed.includes(ci))
            );
            const cls = `parent-ev-ch-btn${isPinCh ? " is-pinned is-override" : (isAutoCh ? " is-auto-pick" : "")}`;
            const chBtn = make("button", cls);
            chBtn.type = "button";
            chBtn.dataset.evAct = `${rec.key}:${ci}`;
            chBtn.disabled = running;
            const chText = sanitizeText((ch && ch.s) || `Choice ${ci + 1}`);
            chBtn.title = isPinCh ? "Unpin" : `Pin choice ${ci + 1}`;
            chBtn.setAttribute("aria-pressed", String(isPinCh));
            if (isPinCh) {
                chBtn.setAttribute("aria-label", `Choice ${ci + 1}, pinned: ${chText}`);
            } else if (isAutoCh) {
                chBtn.setAttribute("aria-label", `Choice ${ci + 1}, auto-picked for ${fbSkillName}: ${chText}`);
            } else {
                chBtn.setAttribute("aria-label", `Choice ${ci + 1}: ${chText}`);
            }
            chBtn.append(make("span", "parent-ev-ch-num", String(ci + 1)));
            const textSpan = make("span", "parent-ev-ch-text");
            appendStructuredOutcomeText(textSpan, chText, targetSkillNames);
            chBtn.append(textSpan);
            chBtn.addEventListener("click", () => {
                if (running) return;
                const liveLocks = { ...(getParentConfig(state.session).event_locks || {}) };
                if (isPinCh) {
                    delete liveLocks[rec.key];
                    if (rec.key.includes(":") || hasBasePin) {
                        delete liveLocks[String(ev.sid)];
                    }
                } else {
                    liveLocks[rec.key] = ci;
                    if (rec.key.includes(":")) {
                        delete liveLocks[String(ev.sid)];
                    }
                }
                saveParentConfig({ event_locks: liveLocks });
            });
            chRail.append(chBtn);
        }
        choicesEl.append(chRail);
        rowEl.append(choicesEl);
        return rowEl;
    };

    const limit = eqTokens.length ? Math.max(40, state.parentEvLimit) : state.parentEvLimit;
    const listHost = $("parent-event-list");
    if (listHost) {
        const prevEvScroll = listHost.scrollTop;
        listHost.innerHTML = "";
        if (!filtered.length) {
            const emptyWrap = make("div", "parent-pick-empty");
            const emptyMsg = activeTab === "deck" && !hasDeck
                ? "No active career deck."
                : (activeTab === "locked" ? "No active locks." : "No matching events.");
            emptyWrap.append(make("span", "", emptyMsg));
            if (hiddenBySkillOnly > 0) {
                const showAllBtn = make("button", "text-btn btn-sm", `Show all (${hiddenBySkillOnly} hidden)`);
                showAllBtn.type = "button";
                showAllBtn.addEventListener("click", () => {
                    state.parentEvSkillOnly = false;
                    renderParentEventsBlock(state.session, getParentConfig(state.session), Boolean((state.session && state.session.runner && state.session.runner.running === true) || state.careerStarting));
                });
                emptyWrap.append(showAllBtn);
            }
            listHost.append(emptyWrap);
        } else {
            const makeHiddenNoteRow = () => {
                const noteRow = make("div", "parent-ev-more-row");
                noteRow.append(make("span", "parent-ev-count-note", `${hiddenBySkillOnly} non-skill event${hiddenBySkillOnly === 1 ? "" : "s"} hidden`));
                const showAllBtn = make("button", "text-btn btn-sm", "Show all");
                showAllBtn.type = "button";
                showAllBtn.addEventListener("click", () => {
                    state.parentEvSkillOnly = false;
                    renderParentEventsBlock(state.session, getParentConfig(state.session), Boolean((state.session && state.session.runner && state.session.runner.running === true) || state.careerStarting));
                });
                noteRow.append(showAllBtn);
                return noteRow;
            };
            if (hiddenBySkillOnly > 0 && eqTokens.length > 0) {
                listHost.append(makeHiddenNoteRow());
            }
            const showActiveGroups = activeTab === "locked" && hasDeck &&
                filtered.some((r) => r.prio <= 1) && filtered.some((r) => r.prio >= 2);
            let activeGroupShown = "";
            const appendSlice = (startIdx, endIdx, beforeNode) => {
                const frag = document.createDocumentFragment();
                let firstNewRow = null;
                for (let i = startIdx; i < endIdx && i < filtered.length; i += 1) {
                    const rec = filtered[i];
                    if (showActiveGroups) {
                        const grp = rec.prio <= 1 ? "deck" : "other";
                        if (grp !== activeGroupShown) {
                            activeGroupShown = grp;
                            frag.append(make("div", "parent-ev-group-lbl", grp === "deck" ? "In deck" : "Other cards"));
                        }
                    }
                    const rowEl = buildEventRowNode(rec);
                    if (!firstNewRow) firstNewRow = rowEl;
                    frag.append(rowEl);
                }
                if (beforeNode) {
                    listHost.insertBefore(frag, beforeNode);
                } else {
                    listHost.append(frag);
                }
                return firstNewRow;
            };

            let renderedCount = Math.min(filtered.length, limit);
            appendSlice(0, renderedCount, null);

            if (filtered.length > renderedCount) {
                const foot = make("div", "parent-ev-more-row");
                const countNote = make("span", "parent-ev-count-note", `Showing ${renderedCount} of ${filtered.length}`);
                const moreBtn = make("button", "ink-action-btn", "Show more");
                moreBtn.type = "button";
                moreBtn.addEventListener("click", () => {
                    const prevCount = renderedCount;
                    const nextCount = Math.min(filtered.length, prevCount + 60);
                    const firstNew = appendSlice(prevCount, nextCount, foot);
                    renderedCount = nextCount;
                    state.parentEvLimit = Math.max(state.parentEvLimit, nextCount);
                    state.parentEvRenderSig = buildSig(state.parentEvLimit);
                    if (renderedCount >= filtered.length) {
                        foot.remove();
                    } else {
                        countNote.textContent = `Showing ${renderedCount} of ${filtered.length}`;
                    }
                    if (firstNew) {
                        const focusTarget = firstNew.querySelector("button:not(:disabled)");
                        if (focusTarget) focusTarget.focus({ preventScroll: true });
                    }
                });
                foot.append(countNote, moreBtn);
                listHost.append(foot);
            }
            if (hiddenBySkillOnly > 0 && activeTab === "deck" && eqTokens.length === 0) {
                listHost.append(makeHiddenNoteRow());
            }
        }
        listHost.scrollTop = prevEvScroll;
    }

    if (evFocusKey) {
        let targetEl = null;
        if (evFocusKey.startsWith("ts:")) {
            const actVal = evFocusKey.slice(3);
            if (actVal.endsWith(":rm")) {
                const rmIdx = Number.isInteger(state.parentSkillRemovedIdx) ? state.parentSkillRemovedIdx : 0;
                state.parentSkillRemovedIdx = null;
                const chips = tsHost ? Array.from(tsHost.querySelectorAll(".parent-skill-chip")) : [];
                if (chips.length) {
                    const neighborChip = chips[Math.min(rmIdx, chips.length - 1)];
                    targetEl = neighborChip.querySelector('[data-ts-act$=":dn"]:not(:disabled)')
                        || neighborChip.querySelector('[data-ts-act$=":up"]:not(:disabled)')
                        || $("parent-skill-search");
                } else {
                    targetEl = $("parent-skill-search");
                }
            } else {
                targetEl = block.querySelector(`[data-ts-act="${actVal}"]`);
                if (!targetEl || targetEl.disabled) {
                    const [sidPart] = actVal.split(":");
                    targetEl = block.querySelector(`[data-ts-act="${sidPart}:dn"]:not(:disabled)`)
                        || block.querySelector(`[data-ts-act="${sidPart}:up"]:not(:disabled)`)
                        || $("parent-skill-search");
                }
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
    const ySilhouetteTop = m.y0 !== undefined ? m.y0 : 0;
    const yHeadRef = m.yHeadTop !== undefined ? m.yHeadTop : ySilhouetteTop;
    const yFaceRef = m.yFace !== undefined ? m.yFace : (yHeadRef + (m.y1 - yHeadRef) * 0.15);
    const headSpan = Math.max(0.32, (m.y1 - ySilhouetteTop) * 0.40);
    const scale = Math.min(width / (m.natW * Math.max(0.42, m.coreW * 0.92)), height / (m.natH * headSpan));
    const w = m.natW * scale;
    const h = m.natH * scale;
    const x = width / 2 - m.xCore * w;
    const padTop = Math.max(4, Math.round(height * 0.06));
    const maxTop = padTop - ySilhouetteTop * h;
    const faceCenteredTop = height * 0.45 - yFaceRef * h;
    const minTop = Math.max(-ySilhouetteTop * h, padTop - ySilhouetteTop * h - Math.round(height * 0.02));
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

function currentElapsedSeconds(runner) {
    let secs = Number(pick(state.runBaseElapsed, runner && runner.elapsed_sec));
    if (!Number.isFinite(secs) || secs < 0) {
        secs = 0;
    }
    if (state.runIsActive && state.runSyncAt > 0) {
        secs += Math.max(0, (Date.now() - state.runSyncAt) * 0.001);
    }
    return secs;
}

function formatCompactDockAction(runner, elapsedStr) {
    const rawAct = sanitizeText((runner && runner.last_action) || "");
    const statusPrefixed = /^(ERROR|FINISHED|STOPPED|FAILED|IDLE|WAITING|RUNNING)\b/i.test(rawAct);
    let shortAct = "";
    if (rawAct && !statusPrefixed) {
        shortAct = rawAct
            .replace(/\bExecuting\s+/gi, "")
            .replace(/\b(Speed|Stamina|Power|Guts|Wit)\s+Training\b/gi, "$1")
            .replace(/\(([+-]\d+)\s*(?:SPD|STA|PWR|GUT|WIT)[^)]*\)/gi, "$1")
            .replace(/^(T\d+)\s*·\s*/i, "$1 ")
            .replace(/\s{2,}/g, " ")
            .trim();
    } else {
        const turnNum = Number(pick(runner && runner.turn, 0));
        const stopReq = Boolean((runner && runner.stop_requested) || state.careerStopRequested || state.careerStopping);
        shortAct = stopReq
            ? (turnNum > 0 ? `T${turnNum} Stopping` : "Stopping")
            : (turnNum > 0 ? `T${turnNum} Running` : "Running");
    }
    return elapsedStr ? `${elapsedStr} · ${shortAct}` : shortAct;
}

function paintElapsedClock() {
    const runner = (state.session && state.session.runner) || {};
    const secs = currentElapsedSeconds(runner);
    const activeOrRan = state.runIsActive || secs > 0 || runner.finished === true || runner.stopped === true;
    const elapsedText = activeOrRan ? formatElapsedSec(secs) : "-";
    setFolioText("folio-elapsed-val", elapsedText);
    if (state.runIsActive && !state.disconnected && window.innerWidth <= 960) {
        const dockBadge = $("dock-runner-badge");
        if (dockBadge) {
            const liveLabel = formatCompactDockAction(runner, elapsedText !== "-" ? elapsedText : formatElapsedSec(0));
            const dockText = dockBadge.querySelector(".status-text");
            if (dockText) {
                if (dockText.textContent !== liveLabel) dockText.textContent = liveLabel;
            } else if (dockBadge.textContent !== liveLabel) {
                dockBadge.textContent = liveLabel;
            }
        }
    }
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

function getRunnerFinishState(session, viewScen) {
    const finishedInView = isRunnerFinishedInView(session, viewScen);
    const runner = (session && session.runner) || {};
    const result = runner.result && typeof runner.result === "object" ? runner.result : {};
    const runnerTurn = Number(pick(runner.turn, 0));
    const finishTurn = Number(pick(result.turn, runnerTurn)) || 0;
    const earlyEnd = Boolean(finishedInView && finishTurn > 0 && finishTurn < TOTAL_TURNS);
    let skillsAlreadyBought = false;
    if (finishedInView && !earlyEnd) {
        const parentCfg = getParentConfig(session);
        const hist = Array.isArray(runner.history) ? runner.history : [];
        skillsAlreadyBought = Boolean(
            runner.parent_active &&
            parentCfg &&
            parentCfg.purchase_mode !== "manual" &&
            hist.some((e) => e && String(e.kind || "").toLowerCase() === "skill")
        );
    }
    return { finishedInView, finishTurn, earlyEnd, skillsAlreadyBought };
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

    const finishState = getRunnerFinishState(session, viewScen);
    const finishedInView = finishState.finishedInView;
    const earlyEnd = finishState.earlyEnd;
    const finishTurn = finishState.finishTurn;
    const unsupported = Boolean(career && !isSupportedScenario(Number(career.scenario_id || 0), session));
    const summary = $("race-summary");
    const races = careerInView || finishedInView ? [...getParentRaceHistoryByProgram(session).values()] : [];
    const wins = races.filter((race) => Number(race.result_rank) === 1).length;
    const scheduled = careerInView && runner.parent_active ? Number(runner.parent_scheduled_count || 0) : 0;
    if (summary) {
        const hideSummary = !careerInView && !races.length;
        const summarySig = `${hideSummary ? 0 : 1}|${wins}|${races.length}|${scheduled}`;
        if (summarySig !== state.lastRaceSummarySig) {
            state.lastRaceSummarySig = summarySig;
            summary.hidden = hideSummary;
            summary.replaceChildren();
            if (!hideSummary) {
                summary.append(make("em", "meta-k", "Races"));
                const valParts = [`${wins}W/${races.length}`];
                if (scheduled) valParts.push(`${scheduled} scheduled`);
                summary.append(make("strong", "", valParts.join(" · ")));
            }
        }
    }

    const completedCard = finishedInView ? Number(runner.card_id) : 0;
    if (completedCard && !careerInView && !state.cardNames) {
        state.cardNames = {};
        state.cardBaseNames = {};
        api("/data/lineage.json").then((data) => {
            state.cardNames = data.names || {};
            state.cardBaseNames = data.base || {};
            if (state.session && state.session.logged_in) syncScenarioArt(state.selectedScenario);
        }).catch(() => {});
    }
    const subject = careerInView
        ? career.name
        : completedCard
        ? (state.cardNames && state.cardNames[completedCard]) || (state.cardBaseNames && state.cardBaseNames[Math.floor(completedCard / 100)])
        : "";
    const slug = slugifyPortraitName(subject);
    const entry = state.portraitManifest && state.portraitManifest[slug];
    let displayName = sanitizeText(String(subject || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\([^)]+\)\s*$/, ""));
    const rawVariant = extractPortraitVariant(subject) || (String(subject || "").match(/^\[([^\]]+)\]/) || [])[1];
    let variant = rawVariant ? sanitizeText(rawVariant) : "";
    let src = entry && entry.file ? entry.file : "";
    if (careerInView && displayName) {
        state.lastTrainee = {
            cardId: Number(career.card_id || 0),
            displayName,
            variant,
            src,
        };
    } else if (finishedInView && !displayName && state.lastTrainee) {
        if (!completedCard || !state.lastTrainee.cardId || state.lastTrainee.cardId === completedCard) {
            displayName = state.lastTrainee.displayName || "";
            if (!variant) variant = state.lastTrainee.variant || "";
            if (!src) src = state.lastTrainee.src || "";
        }
    }
    const blockLabel = unsupported ? resolveScenarioLabel(career.scenario_id, career, session) : "";
    const name = $("career-name");
    const nextNameText = displayName || (finishedInView ? (earlyEnd ? "Career ended" : "Career complete") : (unsupported ? `${blockLabel} unsupported` : (career ? scenLabel : "No active career")));
    if (name.textContent !== nextNameText) {
        name.textContent = nextNameText;
    }
    name.classList.toggle("is-placeholder", !careerInView && !finishedInView && !unsupported);
    name.classList.toggle("long-name", /\S{13}/.test(name.textContent));
    const planner = $("open-planner");
    const planning = (state.selectedMode === "parent_farmer" && session.parent_enabled) || state.selectedMode === "scoremaxxer";
    const cm = state.selectedMode === "ace_factory" && session.cm_enabled;
    planner.hidden = !(planning || cm) || !isSelectionUnlocked();
    updatePlannerShortcut();
    const runnerTurn = Number(pick(runner.turn, 0));
    const turn = careerInView ? Math.max(runnerTurn, Number(career.turn || 0)) : 0;

    const sub = $("folio-chara-sub");
    const renderAptSub = (aptObj, prefix) => {
        const grades = aptObj ? [...(aptObj.ground || [0, 0]), ...(aptObj.distance || [0, 0, 0, 0]), ...(aptObj.style || [])]
            .map((grade, i) => grade >= 7 ? `${["Turf", "Dirt", "Sprint", "Mile", "Med", "Long", "Front", "Pace", "Late", "End"][i]} ${APT_GRADES[grade]}` : "")
            .filter(Boolean) : [];
        const subSig = `${prefix}|${variant}|${grades.join(",")}`;
        if (sub && subSig !== state.lastCharaSubSig) {
            state.lastCharaSubSig = subSig;
            sub.replaceChildren();
            if (variant) sub.append(make("span", "career-variant", variant));
            for (const grade of grades) {
                const [label, rank] = grade.split(" ");
                const item = make("span", "career-grade", label + " ");
                item.append(make("b", rank === "S" ? "is-s" : "", rank));
                sub.append(item);
            }
            if (!sub.childNodes.length) sub.textContent = "";
        }
    };
    if (finishedInView) {
        setFolioText("folio-kicker", earlyEnd ? ("Ended · Turn " + finishTurn) : (displayName ? "Career complete" : ""));
        const result = runner.result || {};
        if (result.rank_score != null || result.rank != null) {
            const subSig = `fin|${result.rank_score != null ? result.rank_score : ""}|${result.rank != null ? result.rank : ""}|${variant}`;
            if (sub && subSig !== state.lastCharaSubSig) {
                state.lastCharaSubSig = subSig;
                sub.replaceChildren();
                let added = false;
                if (result.rank_score != null) {
                    const scoreItem = make("span", "fin-metric");
                    scoreItem.append(make("span", "meta-k", "SCORE"), " ", make("strong", "fin-score", fmtNum(result.rank_score)));
                    sub.append(scoreItem);
                    added = true;
                }
                if (result.rank != null) {
                    if (added) sub.append(make("span", "fin-sep", "·"));
                    const rankItem = make("span", "fin-metric");
                    rankItem.append(make("span", "meta-k", "RANK"), " ", make("strong", "fin-rank", String(result.rank)));
                    sub.append(rankItem);
                }
            }
        } else {
            renderAptSub((career && career.aptitudes) || runner.aptitudes, "finapt");
        }
    } else if (careerInView) {
        const playingState = Number(runner.playing_state || 0);
        let dateTag = "";
        if (turn >= 78) {
            dateTag = playingState === 5 ? "Turn 78 · Skill Shop" : "GM Finale";
        } else if (turn >= 73) {
            dateTag = "GM Prep " + (turn - 72) + "/5";
        } else if (turn > 0) {
            dateTag = parentFullTurnLabel(turn);
        }
        if (runner.running && playingState === 6) {
            dateTag = dateTag ? (dateTag + " · Claw Machine") : "Claw Machine";
        }
        setFolioText("folio-kicker", dateTag);
        renderAptSub(career.aptitudes || runner.aptitudes, "act");
    } else if (unsupported) {
        const uTurn = Number(career.turn || 0);
        setFolioText("folio-kicker", uTurn > 0 ? `Unsupported · Turn ${uTurn}` : "Unsupported scenario");
        if (sub && state.lastCharaSubSig !== "empty") {
            state.lastCharaSubSig = "empty";
            sub.textContent = "";
        }
    } else {
        setFolioText("folio-kicker", "");
        if (sub && state.lastCharaSubSig !== "empty") {
            state.lastCharaSubSig = "empty";
            sub.textContent = "";
        }
    }

    setFolioText("folio-trainer-val", (account && account.trainer_name) || "-");
    syncElapsedClock(runner);
    syncStandbySwitchButton(session);

    const img = $("career-art-img");
    const book = $("dashboard-book");
    const showResult = finishedInView && (runner.turn > 0 || completedCard > 0);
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
        if (img.complete && img.naturalWidth) {
            fitPortraitBox($("folio-showcase"), img);
        }
    } else if (img.hidden) {
        book.dataset.hasTrainee = "0";
    }
    const controlsTab = document.querySelector('.career-pages [data-page="controls"]');
    if (controlsTab) controlsTab.hidden = finishedInView;
    if (finishedInView && book.dataset.pane === "controls") selectCareerPage("overview");
}

function renderGrimoireNav(session) {
    const scenarios = getScenarios(session);
    state.scenarios = scenarios;
    const running = Boolean((session && session.runner && session.runner.running === true) || state.careerStarting);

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
                    btn.setAttribute("aria-controls", "utilities-panel");
                    btn.addEventListener("click", () => selectUtilitiesTab());
                } else {
                    btn.dataset.scenarioId = String(spec.sid);
                    btn.setAttribute("aria-controls", "dashboard-book");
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
                btn.setAttribute("aria-controls", model.id === "parent_farmer" ? "parent-panel" : (model.id === "ace_factory" ? "cm-panel" : "dashboard-book"));
                btn.dataset.modeId = model.id;
                btn.append(make("span", "folio-name", model.label || model.id));
                btn.addEventListener("click", (event) => {
                    if (!btn.disabled) selectModel(model.id, event);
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

async function persistModeSelection(scenarioId, modeId, prevMode) {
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
            if (prevMode && prevMode !== state.selectedMode) {
                state.selectedMode = prevMode;
                if (document.body) {
                    document.body.dataset.mode = String(state.selectedMode || "scoremaxxer");
                }
                renderKeyStatus(state.session);
                renderGrimoireNav(state.session);
                renderCmPanel(state.session);
                renderParentPanel(state.session);
                renderRunner((state.session || {}).runner);
                updateCareerStatusLine(state.session);
            }
            setStatus(`Mode selection failed: ${error.message}`, "error");
        }
    }
}

function selectUtilitiesTab() {
    const wasNotUtil = state.selectedTab !== "utilities";
    if (typeof closeUtilitiesPicker === "function") closeUtilitiesPicker();
    if (state.keyEditorOpen) closeKeyPopover(false);
    closeParentSkillSuggest(false);
    state.selectedTab = "utilities";
    renderGrimoireNav(state.session);
    applyTopViewVisibility(state.session);
    renderUtilitiesPanel(state.session);
    fetchUtilitiesDailiesStatus();
    if (state.disconnected) {
        setBanner("util-account-feedback", CONNECTION_LOST, "error");
    }
    if (wasNotUtil) {
        window.scrollTo(0, 0);
    }
    syncPlannerScrollState();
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
    if (typeof closeUtilitiesPicker === "function") closeUtilitiesPicker();
    if (state.keyEditorOpen) closeKeyPopover(false);
    closeParentSkillSuggest(false);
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
    syncPlannerScrollState();
}

function fixedTopbarHeight() {
    const topbar = document.querySelector(".topbar");
    if (!topbar) return 0;
    const pos = window.getComputedStyle(topbar).position;
    if (pos !== "fixed" && pos !== "sticky") return 0;
    const rect = topbar.getBoundingClientRect();
    return rect && rect.height > 0 ? Math.ceil(rect.height) : 48;
}

function scrollToPlannerPanel(panel) {
    if (!panel || panel.style.display === "none") return;
    const tbH = fixedTopbarHeight();
    const targetY = Math.max(0, Math.round(window.scrollY + panel.getBoundingClientRect().top - tbH));
    window.scrollTo({ top: targetY, behavior: scrollBehaviorMode() });
}

function selectModel(modeId, event) {
    if (state.careerStarting || (state.session && state.session.runner && state.session.runner.running)) {
        return;
    }
    const mod = getModelMeta(state.selectedScenario, modeId, state.session);
    if (!mod || mod.unlocked !== true) {
        return;
    }
    if (mod.id === state.selectedMode) {
        if (mod.id === "parent_farmer" && event && event.detail > 0) {
            const pPanel = $("parent-panel");
            if (pPanel && pPanel.style.display !== "none") {
                scrollToPlannerPanel(pPanel);
            }
        }
        return;
    }
    if (typeof closeUtilitiesPicker === "function") closeUtilitiesPicker();
    if (state.keyEditorOpen) closeKeyPopover(false);
    closeParentSkillSuggest(false);
    state.whitelistFiltersOpen = false;
    const prevMode = state.selectedMode;
    state.userPickedScenario = true;
    state.selectedMode = mod.id;
    if (document.body) {
        document.body.dataset.mode = String(state.selectedMode || "scoremaxxer");
    }
    renderKeyStatus(state.session);
    renderGrimoireNav(state.session);
    renderCmPanel(state.session);
    renderParentPanel(state.session);
    renderRunner((state.session || {}).runner);
    updateCareerStatusLine(state.session);
    persistModeSelection(state.selectedScenario, state.selectedMode, prevMode);
    if (mod.id === "parent_farmer" && event) {
        requestAnimationFrame(() => {
            const pPanel = $("parent-panel");
            if (!pPanel || pPanel.style.display === "none") return;
            const rect = pPanel.getBoundingClientRect();
            const viewH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
            if (rect.top >= viewH - 64) {
                scrollToPlannerPanel(pPanel);
            }
            syncPlannerScrollState();
        });
    } else {
        syncPlannerScrollState();
    }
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

function hasParentModelOnBrain(session) {
    const brain = (session && session.brain) || {};
    const h = brain.health || {};
    return Boolean(
        h.gm_parent ||
        h.has_gm_parent ||
        (h.gm && (h.gm.parent_ready || h.gm.parent_model))
    );
}

function isSelectedModeBrainUnavailable(session) {
    const s = session || state.session;
    const brain = (s && s.brain) || {};
    if (!brain.has_api_key || !brain.online) {
        return true;
    }
    const h = brain.health || {};
    const hCm = typeof h.cm_mode === "boolean" ? h.cm_mode : null;
    const hHasCm = typeof h.has_cm_model === "boolean" ? h.has_cm_model : hCm;
    if (state.selectedMode === "ace_factory" && s && s.cm_enabled && hCm === false && hHasCm !== true) {
        return true;
    }
    if (state.selectedMode === "parent_farmer" && s && s.parent_enabled && !hasParentModelOnBrain(s)) {
        return true;
    }
    return false;
}

function openKeyPopover(viaPointer) {
    if (state.updatePopoverOpen) closeUpdatePopover(false);
    const editor = $("keybar-editor") || $("key-popover");
    state.keyEditorOpen = true;
    if (editor) {
        if (viaPointer) {
            editor.dataset.openVia = "pointer";
        } else {
            delete editor.dataset.openVia;
        }
    }
    renderKeyStatus(state.session);
}

function updateCareerStatusLine(session) {
    syncStandbySwitchButton(session);
    if (!session || !session.logged_in) {
        return;
    }
    if (state.disconnected) {
        return;
    }
    const career = activeCareerInfo(session);
    const viewScen = Number(state.selectedScenario || 5);
    const finishState = getRunnerFinishState(session, viewScen);
    const finishedInView = finishState.finishedInView;
    const brain = (session && session.brain) || {};
    const hasKey = Boolean(brain.has_api_key);
    const online = Boolean(brain.online);
    const isInvalidKey = Boolean(hasKey && !online && state.keyError === "Invalid or revoked API key.");
    const careerRunning = Boolean(session.runner && session.runner.running === true);
    const dailiesRunning = Boolean(state.dailies && state.dailies.running);
    const errBanner = $("hud-error-banner");
    const hasErrBanner = Boolean(errBanner && errBanner.style.display !== "none" && errBanner.textContent.trim());
    const setKeyAction = {
        label: "Set key",
        onClick: (event) => {
            if (event) event.stopPropagation();
            openKeyPopover(Boolean(event && event.detail > 0));
        },
    };
    const recheckAction = { label: "Recheck", onClick: () => recheckKeyStatus() };
    if (dailiesRunning && !careerRunning) {
        setStatus("Auto-Dailies running in Utilities.", "", "dailies_lock");
        return;
    }
    if (!career) {
        if (finishedInView) {
            setStatus(finishState.earlyEnd ? STATUS_FINISHED_EARLY : STATUS_FINISHED, finishState.earlyEnd ? "error" : "", "finished");
        } else if (!hasKey) {
            setStatus("Start a career in-game, then refresh. Add an API key to run.", "", "nokey", setKeyAction);
        } else if (isInvalidKey) {
            setStatus("Invalid or revoked API key.", "error", "invalid_key", setKeyAction);
        } else if (!online) {
            setStatus("Brain unreachable.", "error", "offline", recheckAction);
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
        setStatus(msg, "", "unsupported");
        return;
    }
    if (activeScen !== viewScen) {
        const chapName = resolveScenarioLabel(activeScen, career, session);
        setStatus(`Active career is in ${chapName}.`, "error", "wrong_scenario");
        return;
    }
    if (finishedInView) {
        if (finishState.earlyEnd) {
            setStatus(STATUS_FINISHED_EARLY, "error", "finished");
        } else if (finishState.skillsAlreadyBought) {
            setStatus(STATUS_FINISHED_BOUGHT, "", "finished");
        } else {
            setStatus(STATUS_FINISHED_ACTIVE, "", "finished");
        }
        return;
    }
    if (!hasKey && !hasErrBanner) {
        setStatus("Add an API key to run.", "", "nokey", setKeyAction);
        return;
    }
    if (isInvalidKey && !hasErrBanner) {
        setStatus("Invalid or revoked API key.", "error", "invalid_key", setKeyAction);
        return;
    }
    if (hasKey && !online && !hasErrBanner) {
        setStatus("Brain unreachable.", "error", "offline", recheckAction);
        return;
    }
    if (!hasErrBanner && state.selectedMode === "ace_factory" && session.cm_enabled && isSelectionUnlocked(session)) {
        const h = brain.health || {};
        const hCm = typeof h.cm_mode === "boolean" ? h.cm_mode : null;
        const hHasCm = typeof h.has_cm_model === "boolean" ? h.has_cm_model : hCm;
        if (online && hCm === false && hHasCm !== true) {
            setStatus("Champions Meeting is unavailable on this server.", "error", "ace_unavailable");
            return;
        }
        if (isCmSupportBlocked(session)) {
            setStatus("Choose two different teammates for this support.", "", "cm_mates");
            return;
        }
    }
    if (!hasErrBanner && state.selectedMode === "parent_farmer" && session.parent_enabled && online && !hasParentModelOnBrain(session)) {
        setStatus("Parent Farmer is unavailable on this server.", "error", "parent_unavailable");
        return;
    }
    const statusNode = $("exec-status-line");
    const kind = statusNode ? String(statusNode.dataset.statusKind || "") : "";
    const statusText = statusNode ? statusNode.textContent || "" : "";
    if (
        hasErrBanner ||
        [
            "unsupported", "wrong_scenario", "refresh_error", "offline", "invalid_key", "nokey",
            "nocareer", "finished", "run_error", "stop_error", "delay_error",
            "clock_error", "clock_warn", "dailies_lock", "ace_unavailable",
            "parent_unavailable", "cm_mates",
        ].includes(kind) ||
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

function formatViewerId(raw) {
    const digits = String(raw || "").replace(/\D+/g, "");
    if (!digits || Number(digits) <= 0) return "";
    return digits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function copyTextToClipboard(text) {
    const val = String(text || "");
    if (!val) return Promise.resolve(false);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        return navigator.clipboard.writeText(val).then(() => true).catch(() => {
            try {
                const ta = document.createElement("textarea");
                ta.value = val;
                ta.setAttribute("readonly", "");
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand("copy");
                ta.remove();
                return Boolean(ok);
            } catch (_e) {
                return false;
            }
        });
    }
    try {
        const ta = document.createElement("textarea");
        ta.value = val;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return Promise.resolve(Boolean(ok));
    } catch (_e) {
        return Promise.resolve(false);
    }
}

function renderTrainerIdentity(session) {
    const logged = Boolean(session && session.logged_in);
    const acc = (session && session.account) || {};
    const sum = (session && session.account_summary) || acc.summary || {};
    const trainerName = sanitizeText(sum.trainer_name || acc.trainer_name || "");
    const rawVid = pick(sum.viewer_id, acc.viewer_id);
    const vidDigits = String(rawVid || "").replace(/\D+/g, "");
    const formattedVid = formatViewerId(vidDigits);
    const hasVid = Boolean(formattedVid);

    const topBtn = $("topbar-trainer");
    if (topBtn) {
        if (!logged || (!trainerName && !hasVid)) {
            topBtn.hidden = true;
            topBtn.textContent = "";
            delete topBtn.dataset.viewerId;
            delete topBtn.dataset.baseLabel;
        } else {
            const label = trainerName || ("ID " + formattedVid);
            topBtn.hidden = false;
            topBtn.dataset.viewerId = hasVid ? vidDigits : "";
            topBtn.dataset.baseLabel = label;
            topBtn.disabled = !hasVid;
            if (!state.topbarCopyTimer && topBtn.textContent !== label) {
                topBtn.textContent = label;
            }
            topBtn.title = hasVid
                ? ((trainerName ? trainerName + " · " : "") + "ID " + formattedVid + " (click to copy)")
                : trainerName;
            topBtn.setAttribute("aria-label", hasVid
                ? ("Copy Viewer ID " + formattedVid + (trainerName ? " for " + trainerName : ""))
                : trainerName);
        }
    }

    const utilHdr = $("util-trainer-header");
    const utilName = $("util-trainer-name");
    const utilIdBtn = $("util-trainer-id-btn");
    if (utilHdr) {
        if (!logged || (!trainerName && !hasVid)) {
            utilHdr.hidden = true;
            if (utilName) utilName.textContent = "";
            if (utilIdBtn) {
                utilIdBtn.textContent = "";
                utilIdBtn.hidden = true;
                delete utilIdBtn.dataset.viewerId;
                delete utilIdBtn.dataset.baseLabel;
            }
        } else {
            utilHdr.hidden = false;
            if (utilName) {
                utilName.textContent = trainerName;
                utilName.hidden = !trainerName;
            }
            if (utilIdBtn) {
                const idLabel = hasVid ? ("ID " + formattedVid) : "";
                utilIdBtn.hidden = !hasVid;
                utilIdBtn.dataset.viewerId = hasVid ? vidDigits : "";
                utilIdBtn.dataset.baseLabel = idLabel;
                if (!state.utilCopyTimer && utilIdBtn.textContent !== idLabel) {
                    utilIdBtn.textContent = idLabel;
                }
                utilIdBtn.title = hasVid ? ("Copy Viewer ID " + formattedVid) : "";
                utilIdBtn.setAttribute("aria-label", hasVid ? ("Copy Viewer ID " + formattedVid) : "");
            }
        }
    }
}

function resetKeyRevealToggle() {
    const keyInput = $("key-input");
    const revealBtn = $("key-reveal-btn");
    if (keyInput) {
        keyInput.type = "password";
    }
    if (revealBtn) {
        revealBtn.textContent = "Show";
        revealBtn.setAttribute("aria-label", "Show API key");
        revealBtn.setAttribute("aria-pressed", "false");
    }
}

function syncKeySaveBtn() {
    const input = $("key-input");
    const saveBtn = $("key-save-btn");
    if (!saveBtn) return;
    saveBtn.disabled = state.savingKey || !input || !input.value.trim();
}

function positionKeyPopover(fromScroll) {
    const editor = $("keybar-editor") || $("key-popover");
    if (!editor || editor.hidden) {
        return;
    }
    const topbar = document.querySelector(".topbar");
    const badge = $("key-status-badge");
    const tbRect = topbar ? topbar.getBoundingClientRect() : null;
    const badgeRect = badge ? badge.getBoundingClientRect() : null;
    const vv = window.visualViewport;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const insets = readSafeAreaInsets();
    const safeTop = Math.ceil(insets.top);
    if (fromScroll && topbar && tbRect && !state.savingKey) {
        const tbPos = window.getComputedStyle(topbar).position;
        if (tbPos !== "fixed" && tbPos !== "sticky" && tbRect.bottom <= safeTop) {
            closeKeyPopover(false);
            return;
        }
    }
    const top = Math.max(safeTop + 6, Math.round(tbRect && tbRect.bottom > safeTop ? tbRect.bottom + 6 : safeTop + 6));
    if (window.innerWidth > 767) {
        const padR = Math.max(12, Math.ceil(insets.right));
        const padL = Math.max(12, Math.ceil(insets.left));
        const rawRight = badgeRect ? Math.round(window.innerWidth - badgeRect.right) : padR;
        const edWidth = editor.offsetWidth || 320;
        const maxRight = Math.max(padR, window.innerWidth - padL - edWidth);
        const clampedRight = Math.max(padR, Math.min(rawRight, maxRight));
        editor.style.top = top + "px";
        editor.style.right = clampedRight + "px";
        editor.style.left = "auto";
        editor.style.width = "";
    } else {
        const padL = Math.max(12, Math.ceil(insets.left));
        const padR = Math.max(12, Math.ceil(insets.right));
        editor.style.top = top + "px";
        editor.style.left = padL + "px";
        editor.style.right = padR + "px";
        editor.style.width = "auto";
    }
    if (vvHeight <= 520) {
        const avail = Math.max(120, Math.floor(vvHeight - top - Math.max(12, Math.ceil(insets.bottom))));
        editor.style.maxHeight = avail + "px";
        editor.style.overflowY = "auto";
    } else {
        editor.style.maxHeight = "";
        editor.style.overflowY = "";
    }
}

function focusKeyPopoverControl() {
    const editor = $("keybar-editor") || $("key-popover");
    if (!editor || editor.hidden) {
        return;
    }
    const brain = (state.session && state.session.brain) || {};
    const hasKey = Boolean(brain.has_api_key);
    const online = Boolean(brain.online);
    const recheckBtn = $("key-recheck-btn");
    const inp = $("key-input");
    if (hasKey && !online && recheckBtn && !recheckBtn.hidden && !recheckBtn.disabled) {
        recheckBtn.focus({ preventScroll: true });
        return;
    }
    if (editor.dataset.openVia === "pointer" && hasKey && online) {
        editor.focus({ preventScroll: true });
        return;
    }
    if (inp && !inp.disabled) {
        inp.focus({ preventScroll: true });
        return;
    }
    editor.focus({ preventScroll: true });
}

function closeKeyPopover(restoreFocus) {
    const editor = $("keybar-editor") || $("key-popover");
    const wasOpen = Boolean(editor && !editor.hidden);
    state.keyEditorOpen = false;
    state.keyPromptDismissed = true;
    resetKeyRevealToggle();
    if (editor) {
        delete editor.dataset.openVia;
    }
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

    if (hasKey && online && (state.keyError === "Still unreachable." || state.keyError === "Invalid or revoked API key.")) {
        state.keyError = "";
    }
    const isInvalidKey = Boolean(hasKey && !online && state.keyError === "Invalid or revoked API key.");
    const link = $("key-link");
    if (link) {
        link.textContent = hasKey ? "Manage key" : "Get key";
        if (brain.api_url) {
            const host = String(brain.api_url).replace(/^https?:\/\//, "");
            link.href = brain.api_url;
            link.title = `${hasKey ? "Manage" : "Get"} key on ${host}`;
        }
    }
    const inp = $("key-input");
    if (inp) {
        const host = String(brain.api_url || "").replace(/^https?:\/\//, "").split("/")[0] || "mayano.top";
        inp.placeholder = hasKey ? "Replace key" : ("Paste " + host + " key");
    }
    const showEditor = Boolean(logged && state.keyEditorOpen);
    const editor = $("keybar-editor") || $("key-popover");
    const wasOpen = Boolean(editor && !editor.hidden);
    if (editor) {
        editor.hidden = !showEditor;
        if (showEditor) {
            positionKeyPopover();
        }
    }
    const recheckBtn = $("key-recheck-btn");
    if (recheckBtn) {
        const showRecheck = Boolean(hasKey && !isInvalidKey && !online);
        recheckBtn.hidden = !showRecheck;
        recheckBtn.disabled = state.recheckingKey || state.savingKey;
    }
    if (!showEditor) {
        state.keyFocusPending = false;
    } else if (!wasOpen) {
        const appShell = $("app");
        if (appShell && appShell.inert) {
            state.keyFocusPending = true;
        } else {
            focusKeyPopoverControl();
        }
    }
    const isOpen = editor ? !editor.hidden : showEditor;
    const badge = $("key-status-badge");
    if (badge) {
        const compactPhone = Boolean(window.innerWidth <= 520);
        state.keyLastCompactPhone = compactPhone;
        badge.textContent = !hasKey
            ? "NO KEY"
            : online
                ? "API KEY"
                : isInvalidKey
                    ? (compactPhone ? "BAD KEY" : "INVALID KEY")
                    : (compactPhone ? "OFFLINE" : "BRAIN OFFLINE");
        badge.className = `status-mark status-trigger ${hasKey && online ? "is-ready" : (hasKey ? "is-offline" : "is-idle")}`;
        if (!hasKey) {
            badge.title = "Add API key";
        } else if (isInvalidKey) {
            badge.title = "Invalid or revoked API key";
        } else if (!online) {
            badge.title = "Brain unreachable · API key saved";
        } else {
            badge.title = "API key · Online";
        }
        badge.setAttribute("aria-expanded", String(isOpen));
    }
    if (state.savingKey) {
        setFeedback("key-feedback", "Saving...", "");
    } else if (state.recheckingKey) {
        setFeedback("key-feedback", "Checking connection...", "");
    } else if (state.keyError) {
        setFeedback("key-feedback", state.keyError, "err");
    } else if (hasKey && !online) {
        setFeedback("key-feedback", "Brain server unreachable.", "err");
    } else if (state.keyNotice) {
        setFeedback("key-feedback", state.keyNotice, "ok");
    } else {
        setFeedback("key-feedback", "", "");
    }
    state.keyMask = hasKey ? String(brain.api_key_masked || "") : "";
    const maskMeta = $("key-mask-meta");
    if (maskMeta) {
        maskMeta.textContent = hasKey && state.keyMask ? state.keyMask : "";
        maskMeta.hidden = !(hasKey && state.keyMask);
    }
    syncKeySaveBtn();
}

function readDismissedUpdateTarget() {
    try {
        return String(localStorage.getItem(UPDATE_DISMISSED_KEY) || "").trim();
    } catch (_e) {
        return "";
    }
}

function saveDismissedUpdateTarget(targetId) {
    try {
        if (targetId) {
            localStorage.setItem(UPDATE_DISMISSED_KEY, String(targetId));
        } else {
            localStorage.removeItem(UPDATE_DISMISSED_KEY);
        }
    } catch (_e) {
    }
}

function readDismissedUpdateErrorKey() {
    try {
        return String(localStorage.getItem(UPDATE_DISMISSED_ERROR_KEY) || "").trim();
    } catch (_e) {
        return "";
    }
}

function saveDismissedUpdateErrorKey(errorKey) {
    try {
        if (errorKey) {
            localStorage.setItem(UPDATE_DISMISSED_ERROR_KEY, String(errorKey));
        } else {
            localStorage.removeItem(UPDATE_DISMISSED_ERROR_KEY);
        }
    } catch (_e) {
    }
}

function readAckedUpdateRollbackKey() {
    try {
        return String(localStorage.getItem(UPDATE_ACKED_RESULT_KEY) || "").trim();
    } catch (_e) {
        return "";
    }
}

function saveAckedUpdateRollbackKey(key) {
    try {
        if (key) {
            localStorage.setItem(UPDATE_ACKED_RESULT_KEY, String(key));
        } else {
            localStorage.removeItem(UPDATE_ACKED_RESULT_KEY);
        }
    } catch (_e) {
    }
}

function getUpdateErrorKey(snap) {
    const u = snap || state.update;
    if (!u || u.state !== "error") return "";
    const targetId = getUpdateTargetId(u) || "error";
    const boot = String(u.boot_id || state.bootId || "").trim();
    const code = String(u.error_code || "").trim();
    const detail = String(u.error_detail || "").trim();
    return [boot, targetId, code, detail].join("|");
}

function getUpdateRollbackStorageKey(snap) {
    const u = snap || state.update;
    const lr = u && u.last_result && typeof u.last_result === "object" ? u.last_result : null;
    if (!lr || lr.ok !== false) return "";
    const boot = String((u && u.boot_id) || state.bootId || "").trim();
    const lrKey = [lr.error_code || "", lr.from_sha || "", lr.to_sha || "", lr.detail || ""].join("|");
    return boot + "|" + lrKey;
}

function isAndroidNativeApp() {
    return Boolean(typeof window !== "undefined" && window.SweepyAndroid);
}

function getSafeReleaseUrl(rawUrl, allowFallback) {
    const candidate = String(rawUrl || "").trim();
    if (candidate && UPDATE_SAFE_URL_RE.test(candidate)) {
        return candidate;
    }
    return allowFallback === false ? "" : UPDATE_RELEASES_FALLBACK_URL;
}

function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(ms) || 0)));
}

function formatUpdateBytesMb(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return "0 MB";
    return (n / (1024 * 1024)).toFixed(1) + " MB";
}

function isUpdateBusy(snap) {
    const u = snap || state.update;
    return Boolean(
        state.updateApplyInFlight ||
        state.updateRestarting ||
        (u && UPDATE_ACTIVE_STATES.has(String(u.state || "")))
    );
}

function getUpdateTargetId(snap) {
    const u = snap || state.update;
    const latest = u && u.latest && typeof u.latest === "object" ? u.latest : null;
    if (!latest) return "";
    return String(latest.target_id || latest.sha || latest.version || latest.label || "").trim();
}

function isCommitOnlyUpdate(snap) {
    const u = snap || state.update;
    const latest = u && u.latest && typeof u.latest === "object" ? u.latest : null;
    if (!u || !latest || u.mode !== "pc_git") return false;
    const cur = u.current && typeof u.current === "object" ? u.current : {};
    const curVer = String(cur.version || "").trim();
    const latVer = String(latest.version || "").trim();
    const latLabel = String(latest.label || "").trim();
    const behind = Number(latest.commits_behind || 0);
    if (!latVer || !latLabel) return true;
    return Boolean(curVer && curVer === latVer && behind > 0);
}

function formatUpdateDelta(snap) {
    const u = snap || state.update;
    if (!u) return "";
    const cur = u.current && typeof u.current === "object" ? u.current : {};
    const latest = u.latest && typeof u.latest === "object" ? u.latest : null;
    if (!latest) return "";
    if (isCommitOnlyUpdate(u)) {
        const curSha = String(cur.short_sha || "").trim();
        const latSha = String(latest.short_sha || "").trim();
        const behind = Number(latest.commits_behind || 0);
        if (curSha && latSha && curSha !== latSha) {
            return behind > 0 ? (curSha + " -> " + latSha + " (" + behind + " behind)") : (curSha + " -> " + latSha);
        }
        if (behind > 0) {
            return behind + (behind === 1 ? " commit behind" : " commits behind");
        }
        return "";
    }
    const curLabel = String(cur.label || (cur.version ? "v" + cur.version : "") || "").trim();
    const latLabel = String(latest.label || (latest.version ? "v" + latest.version : "") || "").trim();
    if (curLabel && latLabel && curLabel !== latLabel) {
        return curLabel + " -> " + latLabel;
    }
    return latLabel;
}

function defaultUpdateStageLabel(st, stage, progress) {
    if (st === "downloading") {
        return stage === "awaiting_permission" ? "Allow installs from Sweepy in Settings" : "Downloading update";
    }
    if (st === "verifying") {
        return "Verifying update";
    }
    if (st === "installing") {
        if (stage === "syncing_deps") return "Installing updated packages";
        if (stage === "awaiting_user_action") return "Confirm update in Android dialog";
        if (stage === "awaiting_foreground") return "Return to Sweepy to confirm update";
        if (stage === "preflight") return "Verifying new build";
        return "Applying update";
    }
    if (st === "restarting") {
        return progress && progress.deps_pending_on_restart ? "Installing packages and restarting" : "Restarting Sweepy";
    }
    if (st === "checking") {
        return "Checking for updates";
    }
    return "";
}

function cleanUpdateNoteLine(raw) {
    let text = String(raw || "")
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, "");
    text = text.replace(/!\[([^\]]*)\]\((?:[^()]+|\([^()]*\))*\)/g, "$1");
    text = text.replace(/\[([^\]]+)\]\((?:[^()]+|\([^()]*\))*\)/g, "$1");
    const parts = text.split(/(`[^`]+`)/g);
    for (let i = 0; i < parts.length; i += 1) {
        const seg = parts[i];
        if (seg.length >= 2 && seg.startsWith("`") && seg.endsWith("`")) {
            parts[i] = seg.slice(1, -1);
        } else {
            parts[i] = seg
                .replace(/\*\*([^*]+)\*\*/g, "$1")
                .replace(/~~([^~]+)~~/g, "$1")
                .replace(/(^|[^\w])__([^_\s](?:[^_]*[^_\s])?)__(?=[^\w.]|$)/g, "$1$2")
                .replace(/(^|[^\w])\*([^*\s](?:[^*]*[^*\s])?)\*(?=[^\w]|$)/g, "$1$2")
                .replace(/(^|[^\w])_([^_\s](?:[^_]*[^_\s])?)_(?=[^\w]|$)/g, "$1$2");
        }
    }
    return sanitizeText(parts.join(""));
}

function clampUpdateNoteLine(text, maxLineChars) {
    const limit = Number(maxLineChars || 280);
    if (!text || text.length <= limit) return { text, cut: false };
    let slice = text.slice(0, limit);
    const lastSpace = slice.lastIndexOf(" ");
    if (lastSpace > Math.floor(limit * 0.6)) {
        slice = slice.slice(0, lastSpace);
    }
    return { text: slice.trim() + "...", cut: true };
}

function renderUpdateNotes(container, rawText) {
    if (!container) return false;
    const raw = String(rawText || "").replace(/\r\n?/g, "\n").trim();
    if (container.dataset.notesSig === raw) {
        return container.childNodes.length > 0;
    }
    container.dataset.notesSig = raw;
    container.replaceChildren();
    if (!raw) {
        return false;
    }
    const strippedRaw = raw
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "\n")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "\n");
    const lines = strippedRaw.split("\n");
    const frag = document.createDocumentFragment();
    let listEl = null;
    let itemCount = 0;
    let charCount = 0;
    let truncated = false;
    const maxItems = 16;
    const maxChars = 900;
    for (let i = 0; i < lines.length; i += 1) {
        const trimmed = lines[i].trim();
        if (!trimmed) {
            listEl = null;
            continue;
        }
        if (itemCount >= maxItems || charCount >= maxChars) {
            truncated = true;
            break;
        }
        const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
        if (headingMatch) {
            const hClean = clampUpdateNoteLine(cleanUpdateNoteLine(headingMatch[1]), 160);
            if (!hClean.text) continue;
            if (hClean.cut) truncated = true;
            listEl = null;
            const h4 = document.createElement("h4");
            h4.appendChild(document.createTextNode(hClean.text));
            frag.appendChild(h4);
            itemCount += 1;
            charCount += hClean.text.length;
            continue;
        }
        const bulletMatch = trimmed.match(/^[-*+]\s+(.+)$/);
        if (bulletMatch) {
            const bClean = clampUpdateNoteLine(cleanUpdateNoteLine(bulletMatch[1]), 280);
            if (!bClean.text) continue;
            if (bClean.cut) truncated = true;
            if (!listEl) {
                listEl = document.createElement("ul");
                frag.appendChild(listEl);
            }
            const li = document.createElement("li");
            li.appendChild(document.createTextNode(bClean.text));
            listEl.appendChild(li);
            itemCount += 1;
            charCount += bClean.text.length;
            continue;
        }
        const pClean = clampUpdateNoteLine(cleanUpdateNoteLine(trimmed), 280);
        if (!pClean.text) continue;
        if (pClean.cut) truncated = true;
        listEl = null;
        const p = document.createElement("p");
        p.appendChild(document.createTextNode(pClean.text));
        frag.appendChild(p);
        itemCount += 1;
        charCount += pClean.text.length;
    }
    if (truncated && itemCount > 0) {
        const moreEl = document.createElement("p");
        moreEl.className = "update-notes-truncated";
        moreEl.appendChild(document.createTextNode("More in Changelog..."));
        frag.appendChild(moreEl);
    }
    container.appendChild(frag);
    return container.childNodes.length > 0;
}

function syncUpdateNotesScrollState() {
    const notesWrap = $("update-notes-wrap");
    const notesEl = $("update-notes");
    if (!notesWrap || !notesEl || notesWrap.hidden) {
        if (notesEl) notesEl.removeAttribute("tabindex");
        if (notesWrap) notesWrap.classList.remove("has-more-above", "has-more-below", "is-scrollable");
        return;
    }
    const canScroll = notesEl.scrollHeight > notesEl.clientHeight + 2;
    if (canScroll) {
        notesEl.setAttribute("tabindex", "0");
    } else {
        notesEl.removeAttribute("tabindex");
    }
    const hasMoreAbove = canScroll && notesEl.scrollTop > 2;
    const hasMoreBelow = canScroll && (notesEl.scrollHeight - notesEl.scrollTop - notesEl.clientHeight > 2);
    notesWrap.classList.toggle("is-scrollable", canScroll);
    notesWrap.classList.toggle("has-more-above", hasMoreAbove);
    notesWrap.classList.toggle("has-more-below", hasMoreBelow);
}

function getLiveUpdateRunLock() {
    const sess = state.session;
    const runner = sess && sess.runner;
    if (runner && runner.running === true) {
        if (runner.stop_requested === true || state.careerStopping || state.careerStopRequested) {
            return { locked: true, reason: "career_stopping", text: "Stop active run to update" };
        }
        return { locked: true, reason: "career_running", text: "Stop active run to update" };
    }
    if (state.careerStarting || state.careerStopping) {
        return { locked: true, reason: "career_running", text: "Stop active run to update" };
    }
    const dailies = state.dailies || (sess && sess.dailies);
    if ((dailies && dailies.running === true) || state.dailiesPending || state.dailiesStarting || state.dailiesStopping) {
        return { locked: true, reason: "dailies_running", text: "Stop active run to update" };
    }
    const desk = (typeof window !== "undefined" && window.veteranDesk) || (typeof veteranDesk !== "undefined" ? veteranDesk : null);
    if (desk && typeof desk.isSending === "function" && desk.isSending()) {
        return { locked: true, reason: "veterans_transfer_active", text: "Stop active run to update" };
    }
    if (state.authConnecting || state.loggingOut) {
        return { locked: true, reason: "auth_in_progress", text: "Finish sign-in before updating" };
    }
    return { locked: false, reason: "", text: "" };
}

function getUpdateRequestHeaders(isPost, requireToken) {
    const headers = { Accept: "application/json" };
    if (isPost) {
        headers["Content-Type"] = "application/json";
        headers["X-Sweepy-Update"] = "1";
    }
    if (requireToken) {
        if (isAndroidNativeApp() && typeof window.SweepyAndroid.getBridgeToken === "function") {
            let bridgeTok = "";
            try {
                bridgeTok = String(window.SweepyAndroid.getBridgeToken() || "").trim();
            } catch (_e) {
                bridgeTok = "";
            }
            if (bridgeTok) {
                headers["X-Sweepy-Bridge-Token"] = bridgeTok;
            }
        } else if (state.updateToken) {
            headers["X-Sweepy-Update-Token"] = state.updateToken;
        }
    }
    return headers;
}

async function updateApi(path, method, body, opts) {
    const options = opts || {};
    const isPost = method === "POST";
    const timeoutMs = Number(options.timeoutMs || 15000);
    const fetchOpts = {
        method,
        headers: getUpdateRequestHeaders(isPost, Boolean(options.requireToken)),
        credentials: "same-origin",
        cache: "no-store",
    };
    if (isPost) {
        fetchOpts.body = JSON.stringify(body !== undefined && body !== null ? body : {});
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timer = null;
    let timedOut = false;
    if (controller) {
        timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);
        fetchOpts.signal = controller.signal;
    }
    let response;
    try {
        response = await fetch(path, fetchOpts);
    } catch (error) {
        if (timedOut || (error && error.name === "AbortError")) {
            const tErr = new Error("Request timed out.");
            tErr.timeout = true;
            throw tErr;
        }
        const nErr = new Error("Could not reach server.");
        nErr.network = true;
        throw nErr;
    } finally {
        if (timer !== null) clearTimeout(timer);
    }
    const raw = await response.text();
    let payload = null;
    if (raw) {
        try {
            payload = JSON.parse(raw);
        } catch (_e) {
            throw new Error("Invalid server response.");
        }
    }
    if (!response.ok) {
        const detail = payload && (payload.detail || payload.error);
        const err = new Error(detail ? sanitizeText(detail) : ("Request failed (HTTP " + response.status + ")."));
        err.status = response.status;
        err.payload = payload;
        throw err;
    }
    return payload || {};
}

function positionUpdatePopover(fromScroll) {
    const popover = $("update-popover");
    if (!popover || popover.hidden) {
        return;
    }
    const topbar = document.querySelector(".topbar");
    const badge = $("update-badge");
    const tbRect = topbar ? topbar.getBoundingClientRect() : null;
    const badgeRect = badge && !badge.hidden ? badge.getBoundingClientRect() : null;
    const vv = window.visualViewport;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const insets = readSafeAreaInsets();
    const safeTop = Math.ceil(insets.top);
    if (fromScroll && topbar && tbRect && !isUpdateBusy()) {
        const tbPos = window.getComputedStyle(topbar).position;
        if (tbPos !== "fixed" && tbPos !== "sticky" && tbRect.bottom <= safeTop) {
            closeUpdatePopover(false);
            return;
        }
    }
    const viewportW = (document.documentElement && document.documentElement.clientWidth) || window.innerWidth;
    const top = Math.max(safeTop + 6, Math.round(tbRect && tbRect.bottom > safeTop ? tbRect.bottom + 6 : safeTop + 6));
    if (window.innerWidth > 767) {
        const padR = Math.max(12, Math.ceil(insets.right));
        const padL = Math.max(12, Math.ceil(insets.left));
        const rawRight = badgeRect && badgeRect.width > 0 ? Math.round(viewportW - badgeRect.right) : padR;
        const popWidth = popover.offsetWidth || 384;
        const maxRight = Math.max(padR, viewportW - padL - popWidth);
        const clampedRight = Math.max(padR, Math.min(rawRight, maxRight));
        popover.style.top = top + "px";
        popover.style.right = clampedRight + "px";
        popover.style.left = "auto";
        popover.style.width = "";
    } else {
        popover.style.top = top + "px";
        popover.style.left = "";
        popover.style.right = "";
        popover.style.width = "";
    }
    if (vvHeight <= 520) {
        const avail = Math.max(120, Math.floor(vvHeight - top - Math.max(12, Math.ceil(insets.bottom))));
        popover.style.maxHeight = avail + "px";
        popover.style.overflowY = "auto";
    } else {
        popover.style.maxHeight = "";
        popover.style.overflowY = "";
    }
    syncUpdateNotesScrollState();
}

function focusUpdatePopoverControl() {
    const popover = $("update-popover");
    if (!popover || popover.hidden) {
        return;
    }
    if (popover.dataset.openVia === "pointer") {
        popover.focus({ preventScroll: true });
        return;
    }
    const primaryBtn = $("update-primary-btn");
    if (primaryBtn && !primaryBtn.hidden && !primaryBtn.disabled) {
        primaryBtn.focus({ preventScroll: true });
        return;
    }
    const closeBtn = $("update-close-btn");
    if (closeBtn && !closeBtn.hidden && !closeBtn.disabled) {
        closeBtn.focus({ preventScroll: true });
        return;
    }
    popover.focus({ preventScroll: true });
}

function openUpdatePopover(viaPointer) {
    if (state.updateRestarting) return;
    if (state.keyEditorOpen) closeKeyPopover(false);
    closeUtilitiesPicker();
    closeParentSkillSuggest(false);
    const popover = $("update-popover");
    state.updatePopoverOpen = true;
    if (popover) {
        if (viaPointer) {
            popover.dataset.openVia = "pointer";
        } else {
            delete popover.dataset.openVia;
        }
    }
    renderUpdateUi();
    focusUpdatePopoverControl();
    if (!isUpdateBusy() && !state.updatePollInFlight) {
        fetchUpdateStatus();
    }
}

function closeUpdatePopover(restoreFocus) {
    const popover = $("update-popover");
    const wasOpen = Boolean(state.updatePopoverOpen || (popover && !popover.hidden));
    state.updatePopoverOpen = false;
    if (popover) {
        delete popover.dataset.openVia;
    }
    renderUpdateUi();
    if (restoreFocus && wasOpen) {
        const badge = $("update-badge");
        if (badge && !badge.hidden) {
            badge.focus({ preventScroll: true });
        } else {
            const fallback = $("key-status-badge") || $("logout-btn");
            if (fallback && !fallback.hidden) fallback.focus({ preventScroll: true });
        }
    }
    return wasOpen;
}

function hasUnackedUpdateRollback(snap) {
    const u = snap || state.update;
    const lr = u && u.last_result && typeof u.last_result === "object" ? u.last_result : null;
    if (!lr || lr.ok !== false || state.updateLastResultAcked) return false;
    const storageKey = getUpdateRollbackStorageKey(u);
    if (storageKey && readAckedUpdateRollbackKey() === storageKey) {
        state.updateLastResultAcked = true;
        return false;
    }
    return true;
}

function syncUpdateLockState() {
    const popover = $("update-popover");
    if (!popover) return;
    let u = state.update;
    const busy = isUpdateBusy(u);
    const liveLock = getLiveUpdateRunLock();
    const wasLiveLocked = Boolean(state.updateLastLiveLocked);
    state.updateLastLiveLocked = liveLock.locked;

    if (
        !busy &&
        !liveLock.locked &&
        u &&
        u.blocked_reason &&
        UPDATE_CLIENT_OBSERVABLE_BLOCKS.has(u.blocked_reason) &&
        (wasLiveLocked || (state.updateRuntimeBlockApplySeq > 0 && state.sessionApplySeq > state.updateRuntimeBlockApplySeq))
    ) {
        u = { ...u, blocked_reason: null, blocked_detail: "" };
        state.update = u;
        state.updateRuntimeBlockApplySeq = 0;
        const now = Date.now();
        if (!state.updatePollInFlight && !state.updateApplyInFlight && !state.updateRestarting && now - state.updateLastBlockResyncAt > 1500) {
            state.updateLastBlockResyncAt = now;
            fetchUpdateStatus();
        }
    }

    const lockNote = $("update-lock-note");
    const exportNote = $("update-export-note");
    const primaryBtn = $("update-primary-btn");
    const errBanner = $("update-error-banner");
    const bannerVisible = Boolean(errBanner && !errBanner.hidden && errBanner.textContent.trim());
    const bannerText = bannerVisible ? errBanner.textContent.trim() : "";
    const effAction = primaryBtn ? String(primaryBtn.dataset.action || (u && u.action) || "none") : String((u && u.action) || "none");
    const isApplyAction = effAction === "auto_update" || (effAction === "retry" && Boolean(getUpdateTargetId(u)) && (!u || u.error_code !== "target_changed"));

    let lockText = "";
    let runtimeBlocked = false;
    if (!busy && u) {
        if (liveLock.locked) {
            lockText = liveLock.text;
            runtimeBlocked = true;
        } else if (u.blocked_reason && UPDATE_RUNTIME_BLOCK_REASONS.has(u.blocked_reason) && u.blocked_reason !== "update_in_progress") {
            lockText = sanitizeText(u.blocked_detail || "Stop active run to update");
            runtimeBlocked = true;
        } else if (u.blocked_reason && u.blocked_detail) {
            const cleanBlockDetail = sanitizeText(u.blocked_detail);
            const sameAsBanner = Boolean(
                bannerVisible &&
                (
                    (u.state === "error" && u.error_code && u.blocked_reason === u.error_code) ||
                    (cleanBlockDetail && bannerText.indexOf(cleanBlockDetail) !== -1)
                )
            );
            if (!sameAsBanner) {
                let detail = cleanBlockDetail;
                if (u.blocked_reason === "dirty_tree" && Array.isArray(u.dirty_files) && u.dirty_files.length && detail.indexOf(u.dirty_files[0]) === -1) {
                    detail += " (" + u.dirty_files.slice(0, 5).join(", ") + ")";
                }
                lockText = detail;
            } else if (u.notice) {
                const cleanNotice = sanitizeText(u.notice);
                if (cleanNotice && bannerText.indexOf(cleanNotice) === -1) {
                    lockText = cleanNotice;
                }
            }
        } else if (u.notice) {
            const cleanNotice = sanitizeText(u.notice);
            if (cleanNotice && (!bannerVisible || bannerText.indexOf(cleanNotice) === -1)) {
                lockText = cleanNotice;
            }
        }
    }
    if (lockNote) {
        lockNote.textContent = lockText;
        lockNote.hidden = !lockText;
    }
    if (exportNote) {
        const exportReady = Boolean(state.session && state.session.runner && state.session.runner.final_turn_export_ready === true);
        exportNote.hidden = !(exportReady && !busy);
    }
    if (primaryBtn && !primaryBtn.hidden && !busy) {
        primaryBtn.disabled = Boolean(
            (isApplyAction && runtimeBlocked) ||
            state.updateApplyInFlight ||
            state.updateDismissInFlight
        );
    }
}

function renderUpdateUi() {
    const logged = Boolean(state.session && state.session.logged_in);
    const badge = $("update-badge");
    const popover = $("update-popover");
    const u = state.update;
    if (!logged || !u) {
        if (badge) {
            badge.hidden = true;
            badge.setAttribute("aria-expanded", "false");
        }
        if (popover) {
            popover.hidden = true;
        }
        return;
    }

    const latest = u.latest && typeof u.latest === "object" ? u.latest : null;
    const targetId = getUpdateTargetId(u);
    const storedDismissed = readDismissedUpdateTarget();
    const localDismissed = Boolean(
        targetId && (state.dismissedUpdateTarget === targetId || storedDismissed === targetId)
    );
    const isDismissed = Boolean(u.dismissed || localDismissed);
    const currentErrorKey = getUpdateErrorKey(u);
    const storedDismissedErr = readDismissedUpdateErrorKey();
    const errorDismissed = Boolean(
        isDismissed ||
        (currentErrorKey && (state.updateDismissedErrorKey === currentErrorKey || storedDismissedErr === currentErrorKey)) ||
        (!targetId && u.state === "error" && (state.dismissedUpdateTarget === "error" || u.dismissed === true))
    );
    const busy = isUpdateBusy(u);
    const hasRollback = hasUnackedUpdateRollback(u);
    const backendError = Boolean(u.state === "error" && !errorDismissed && (u.user_initiated || u.update_available));
    const showError = Boolean(!busy && (hasRollback || state.updateLocalError || backendError));
    const showAvailable = Boolean(u.update_available && !isDismissed);
    const showBadge = Boolean(busy || showAvailable || showError);

    if (!showBadge && state.updatePopoverOpen) {
        state.updatePopoverOpen = false;
    }

    const commitOnly = isCommitOnlyUpdate(u);
    const commitsBehind = Number((latest && latest.commits_behind) || 0);
    const latestLabel = String((latest && (latest.label || (latest.version ? "v" + latest.version : ""))) || "").trim();
    const prog = u.progress && typeof u.progress === "object" ? u.progress : {};
    const pctVal = (typeof prog.percent === "number" && Number.isFinite(prog.percent))
        ? Math.max(0, Math.min(100, Math.round(prog.percent)))
        : null;

    let shortText = "";
    let fullText = "";
    let ariaLabel = "Update available";
    if (busy) {
        shortText = pctVal !== null ? (pctVal + "%") : "UPDATING";
        fullText = pctVal !== null ? ("UPDATING " + pctVal + "%") : "UPDATING";
        ariaLabel = pctVal !== null ? ("Updating Sweepy: " + pctVal + "%") : "Updating Sweepy";
    } else if (showError) {
        shortText = "FAILED";
        fullText = "UPDATE FAILED";
        ariaLabel = "Update failed";
    } else if (commitOnly) {
        const behindLbl = commitsBehind > 0 ? (commitsBehind + " BEHIND") : "UPDATE";
        shortText = behindLbl;
        fullText = behindLbl;
        ariaLabel = commitsBehind > 0
            ? ("Update available: " + commitsBehind + (commitsBehind === 1 ? " commit behind" : " commits behind"))
            : "Update available";
    } else {
        shortText = latestLabel || "NEW";
        fullText = latestLabel ? ("UPDATE " + latestLabel) : "UPDATE";
        ariaLabel = latestLabel ? ("Update available: " + latestLabel) : "Update available";
    }

    const showPopover = Boolean(showBadge && state.updatePopoverOpen && !state.updateRestarting);
    const badgeStatus = busy ? "busy" : (showError ? "error" : "ready");

    if (badge) {
        badge.hidden = !showBadge;
        badge.classList.toggle("is-busy", busy);
        badge.classList.toggle("is-error", showError);
        badge.dataset.updateState = String(u.state || "idle");
        badge.dataset.updateStatus = badgeStatus;
        badge.dataset.updateKind = commitOnly ? "commits" : "release";
        if (busy && pctVal !== null) {
            badge.style.setProperty("--update-pct", pctVal + "%");
        } else {
            badge.style.removeProperty("--update-pct");
        }
        badge.setAttribute("aria-label", ariaLabel);
        badge.title = ariaLabel;
        badge.setAttribute("aria-expanded", String(showPopover));
        const icoUp = badge.querySelector(".update-ico-up");
        const icoBusy = badge.querySelector(".update-ico-busy");
        const icoErr = badge.querySelector(".update-ico-err");
        if (icoUp) {
            const showUp = badgeStatus === "ready";
            icoUp.toggleAttribute("hidden", !showUp);
            icoUp.style.display = showUp ? "" : "none";
        }
        if (icoBusy) {
            const showBusyIco = badgeStatus === "busy";
            icoBusy.toggleAttribute("hidden", !showBusyIco);
            icoBusy.style.display = showBusyIco ? "" : "none";
        }
        if (icoErr) {
            const showErrIco = badgeStatus === "error";
            icoErr.toggleAttribute("hidden", !showErrIco);
            icoErr.style.display = showErrIco ? "" : "none";
        }
        const shortEl = badge.querySelector(".update-badge-short");
        const fullEl = badge.querySelector(".update-badge-full");
        if (shortEl && shortEl.textContent !== shortText) shortEl.textContent = shortText;
        if (fullEl && fullEl.textContent !== fullText) fullEl.textContent = fullText;
    }

    if (!popover) return;
    popover.hidden = !showPopover;
    if (!showPopover) {
        return;
    }

    const titleEl = $("update-popover-title");
    if (titleEl) {
        titleEl.textContent = u.state === "restarting"
            ? "Restarting Sweepy"
            : (busy
                ? (state.updateCheckingInFlight ? "Checking for updates" : "Updating Sweepy")
                : (showError ? "Update failed" : "Update available"));
    }

    const deltaEl = $("update-delta");
    if (deltaEl) {
        const deltaText = formatUpdateDelta(u);
        deltaEl.textContent = deltaText;
        deltaEl.hidden = !deltaText;
    }

    const notesWrap = $("update-notes-wrap");
    const notesEl = $("update-notes");
    if (notesWrap && notesEl) {
        const hasNotes = renderUpdateNotes(notesEl, latest && latest.release_notes ? latest.release_notes : "");
        notesWrap.hidden = !hasNotes;
    }

    const progWrap = $("update-progress-wrap");
    const stageEl = $("update-stage-label");
    const pctEl = $("update-progress-pct");
    const fillEl = $("update-progress-fill");
    const barEl = progWrap ? progWrap.querySelector(".update-bar") : null;
    if (progWrap) {
        progWrap.hidden = !busy;
        if (busy) {
            const inActiveBackendState = UPDATE_ACTIVE_STATES.has(String(u.state || ""));
            const stageText = state.updateCheckingInFlight && !inActiveBackendState
                ? "Checking for updates"
                : (state.updateApplyInFlight && !inActiveBackendState
                    ? "Preparing update"
                    : sanitizeText(u.stage_label || defaultUpdateStageLabel(u.state, u.stage, prog)));
            if (stageEl) stageEl.textContent = stageText || "Updating Sweepy";
            const bytesDone = Number(prog.bytes_downloaded || 0);
            const bytesTotal = Number(prog.bytes_total || 0);
            let pctMeta = "";
            if (inActiveBackendState && pctVal !== null && bytesTotal > 0) {
                pctMeta = pctVal + "% · " + formatUpdateBytesMb(bytesDone) + " / " + formatUpdateBytesMb(bytesTotal);
            } else if (inActiveBackendState && pctVal !== null) {
                pctMeta = pctVal + "%";
            }
            if (pctEl) pctEl.textContent = pctMeta;
            if (barEl && fillEl) {
                if (inActiveBackendState && pctVal !== null) {
                    delete barEl.dataset.indeterminate;
                    barEl.setAttribute("aria-valuenow", String(pctVal));
                    fillEl.style.width = pctVal + "%";
                } else {
                    barEl.dataset.indeterminate = "1";
                    barEl.removeAttribute("aria-valuenow");
                    fillEl.style.width = "34%";
                }
            }
        }
    }

    const errBanner = $("update-error-banner");
    if (errBanner) {
        let errText = "";
        if (state.updateLocalError) {
            errText = state.updateLocalError;
        } else if (backendError) {
            errText = u.error_detail || "Update failed. Try again or open Releases.";
            if (u.error_code === "dirty_tree" && Array.isArray(u.dirty_files) && u.dirty_files.length && errText.indexOf(u.dirty_files[0]) === -1) {
                errText += " Files: " + u.dirty_files.slice(0, 5).join(", ") + ".";
            }
        } else if (hasRollback) {
            const lr = u.last_result || {};
            errText = lr.detail || "The previous update failed and was rolled back automatically.";
        }
        const cleanErr = errText ? sanitizeText(errText) : "";
        errBanner.textContent = cleanErr;
        errBanner.hidden = !cleanErr;
    }

    const primaryBtn = $("update-primary-btn");
    if (primaryBtn) {
        if (busy) {
            const inActiveBackendState = UPDATE_ACTIVE_STATES.has(String(u.state || ""));
            primaryBtn.hidden = false;
            primaryBtn.disabled = true;
            primaryBtn.className = "btn-crimson btn-sm";
            primaryBtn.dataset.action = "busy";
            primaryBtn.textContent = state.updateCheckingInFlight && !inActiveBackendState
                ? "Checking..."
                : (state.updateApplyInFlight && !inActiveBackendState
                    ? "Starting..."
                    : (u.state === "restarting"
                        ? "Restarting..."
                        : (u.state === "installing"
                            ? "Installing..."
                            : (u.state === "verifying" ? "Verifying..." : "Downloading..."))));
        } else {
            let effAction = String(u.action || "none");
            if (effAction === "none" && hasRollback) {
                effAction = "open_releases";
            }
            if (effAction === "none") {
                primaryBtn.hidden = true;
                primaryBtn.disabled = true;
                primaryBtn.dataset.action = "none";
            } else {
                const isAmber = effAction === "open_settings" || effAction === "open_releases" || effAction === "manual_git";
                const defaultLabel = effAction === "open_settings"
                    ? "Open Settings"
                    : ((effAction === "open_releases" || effAction === "manual_git")
                        ? "Open Releases"
                        : (effAction === "retry"
                            ? "Retry"
                            : (u.mode === "android_apk" ? "Download & Install" : "Update & Restart")));
                primaryBtn.hidden = false;
                primaryBtn.className = isAmber ? "btn-amber btn-sm" : "btn-crimson btn-sm";
                primaryBtn.textContent = sanitizeText(u.action_label || defaultLabel);
                primaryBtn.dataset.action = effAction;
                primaryBtn.disabled = Boolean(state.updateApplyInFlight || state.updateDismissInFlight);
            }
        }
    }

    const cancelBtn = $("update-cancel-btn");
    if (cancelBtn) {
        const showCancel = Boolean(u.can_cancel && (u.state === "downloading" || u.state === "verifying"));
        cancelBtn.hidden = !showCancel;
        cancelBtn.disabled = Boolean(state.updateCancelInFlight);
        cancelBtn.textContent = state.updateCancelInFlight ? "Canceling..." : "Cancel";
    }

    const changelogLink = $("update-changelog-link");
    if (changelogLink) {
        const safeUrl = getSafeReleaseUrl(latest && latest.release_url, false);
        const isCompareUrl = Boolean(safeUrl && safeUrl.indexOf("/compare/") !== -1);
        const redundantWithPrimary = Boolean(
            !busy &&
            primaryBtn &&
            !primaryBtn.hidden &&
            (primaryBtn.dataset.action === "open_releases" || primaryBtn.dataset.action === "manual_git") &&
            !isCompareUrl
        );
        const showChangelog = Boolean(safeUrl && !redundantWithPrimary);
        changelogLink.hidden = !showChangelog;
        if (showChangelog) {
            changelogLink.href = safeUrl;
        } else {
            changelogLink.removeAttribute("href");
        }
    }

    const dismissBtn = $("update-dismiss-btn");
    if (dismissBtn) {
        const canDismiss = Boolean(!busy && (targetId || showError || hasRollback));
        dismissBtn.hidden = !canDismiss;
        dismissBtn.disabled = Boolean(state.updateDismissInFlight || state.updateApplyInFlight);
    }

    const closeBtn = $("update-close-btn");
    if (closeBtn) {
        closeBtn.disabled = false;
    }

    syncUpdateLockState();
    positionUpdatePopover(false);
    requestAnimationFrame(syncUpdateNotesScrollState);
}

function clearUpdatePollTimer() {
    if (state.updatePollTimer !== null) {
        clearTimeout(state.updatePollTimer);
        state.updatePollTimer = null;
    }
}

function scheduleUpdatePoll(delayMs) {
    clearUpdatePollTimer();
    if (state.updateRestarting) return;
    state.updatePollTimer = setTimeout(() => {
        state.updatePollTimer = null;
        fetchUpdateStatus();
    }, Math.max(150, Number(delayMs) || 400));
}

function startUpdatePermissionResumePolling(windowMs) {
    const duration = Math.max(2000, Number(windowMs) || 5000);
    const nextUntil = Date.now() + duration;
    if (nextUntil > state.updateResumePollUntil) {
        state.updateResumePollUntil = nextUntil;
    }
    if (state.updatePollInFlight) {
        if (state.updatePollTimer === null) {
            scheduleUpdatePoll(400);
        }
        return;
    }
    fetchUpdateStatus();
}

async function fetchUpdateStatus() {
    if (state.updateRestarting || state.updateReloading) {
        return state.update;
    }
    if (state.updatePollInFlight && state.updatePollPromise) {
        return state.updatePollPromise;
    }
    const reqSeq = ++state.updateReqSeq;
    state.updatePollInFlight = true;
    const run = (async () => {
        try {
            const payload = await updateApi("/api/update", "GET", null, { timeoutMs: 6000 });
            if (state.updateRestarting || state.updateReloading) {
                return state.update;
            }
            if (payload && typeof payload.update_token === "string" && payload.update_token.trim()) {
                state.updateToken = payload.update_token.trim();
            }
            if (reqSeq !== state.updateReqSeq) {
                return state.update;
            }
            state.updatePollFailCount = 0;
            if (payload && payload.update && typeof payload.update === "object") {
                applyUpdateSnapshot(payload.update);
            }
            return state.update;
        } catch (_err) {
            if (reqSeq !== state.updateReqSeq || state.updateRestarting || state.updateReloading) {
                return state.update;
            }
            const cur = state.update;
            if (cur && cur.platform === "pc" && cur.state === "installing") {
                enterPcRestartOverlay(cur, {
                    depsPendingOnRestart: cur.stage === "syncing_deps",
                    depsChanged: cur.stage === "syncing_deps" || Boolean(cur.progress && cur.progress.deps_changed),
                });
                return cur;
            }
            if (state.updateResumePollUntil > Date.now()) {
                scheduleUpdatePoll(400);
                return state.update;
            }
            if (cur && UPDATE_POLL_STATES.has(cur.state)) {
                state.updatePollFailCount += 1;
                if (state.updatePollFailCount <= 3) {
                    scheduleUpdatePoll(600);
                } else {
                    state.updateLocalError = "Lost connection while checking update progress.";
                    renderUpdateUi();
                }
            }
            return state.update;
        } finally {
            state.updatePollInFlight = false;
            if (state.updatePollPromise === run) {
                state.updatePollPromise = null;
            }
        }
    })();
    state.updatePollPromise = run;
    return run;
}

async function refreshUpdateTokenFromServer(forceFresh) {
    if (isAndroidNativeApp() || state.updateRestarting || state.updateReloading) {
        return state.updateToken;
    }
    const prevTok = state.updateToken;
    if (state.updatePollPromise) {
        try {
            await state.updatePollPromise;
        } catch (_e) {
        }
    }
    if (state.updateRestarting || state.updateReloading) {
        return "";
    }
    if (!state.updateToken || (forceFresh && state.updateToken === prevTok)) {
        await fetchUpdateStatus();
    }
    if (state.updateRestarting || state.updateReloading) {
        return "";
    }
    return state.updateToken;
}

async function postUpdateWithTokenRetry(path, body, opts) {
    const options = opts || {};
    const requireToken = Boolean(options.requireToken);
    const timeoutMs = Number(options.timeoutMs || 15000);
    const retrySettingsSync = Boolean(options.retrySettingsSync);
    if (requireToken && !isAndroidNativeApp() && !state.updateToken) {
        await refreshUpdateTokenFromServer(false);
        if (state.updateReloading || state.updateRestarting) {
            return null;
        }
    }
    const doPost = () => updateApi(path, "POST", body, { requireToken, timeoutMs });
    let retriedToken = false;
    let retriedSync = false;
    for (;;) {
        try {
            return await doPost();
        } catch (err) {
            if (
                retrySettingsSync &&
                !retriedSync &&
                err &&
                err.status === 409 &&
                err.payload &&
                err.payload.error === "settings_sync_pending"
            ) {
                retriedSync = true;
                await refreshSession(false).catch(() => {});
                if (state.updateReloading || state.updateRestarting) {
                    return null;
                }
                continue;
            }
            if (
                requireToken &&
                !retriedToken &&
                err &&
                err.status === 403 &&
                !isAndroidNativeApp()
            ) {
                retriedToken = true;
                await refreshUpdateTokenFromServer(true);
                if (state.updateReloading || state.updateRestarting) {
                    return null;
                }
                continue;
            }
            throw err;
        }
    }
}

function applyUpdateSnapshot(snap) {
    if (!snap || typeof snap !== "object") {
        return;
    }
    const snapBoot = typeof snap.boot_id === "string" ? snap.boot_id.trim() : "";
    if (state.bootId && snapBoot && snapBoot !== state.bootId) {
        state.updateReloading = true;
        window.location.reload();
        return;
    }
    if (snapBoot && !state.bootId) {
        state.bootId = snapBoot;
    }
    if (
        state.update &&
        snapBoot &&
        state.update.boot_id === snapBoot &&
        typeof snap.seq === "number" &&
        typeof state.update.seq === "number" &&
        snap.seq < state.update.seq
    ) {
        return;
    }

    const lr = snap.last_result && typeof snap.last_result === "object" ? snap.last_result : null;
    if (lr && lr.ok === false) {
        const lrKey = [lr.error_code || "", lr.from_sha || "", lr.to_sha || "", lr.detail || ""].join("|");
        if (lrKey !== state.updateLastResultKey) {
            state.updateLastResultKey = lrKey;
            const storageKey = getUpdateRollbackStorageKey(snap);
            state.updateLastResultAcked = Boolean(storageKey && readAckedUpdateRollbackKey() === storageKey);
        }
    }

    const wasAwaitingPermission = Boolean(state.updateAwaitingPermission);
    state.update = snap;
    if (snap.state !== "restarting") {
        const nextDelta = formatUpdateDelta(snap);
        if (nextDelta && (nextDelta.indexOf(" -> ") !== -1 || !state.updateConfirmedDelta)) {
            state.updateConfirmedDelta = nextDelta;
        }
    }
    if (snap.state !== "error" && state.dismissedUpdateTarget === "error") {
        state.dismissedUpdateTarget = "";
    }
    if (snap.blocked_reason && UPDATE_CLIENT_OBSERVABLE_BLOCKS.has(snap.blocked_reason) && !state.updateRuntimeBlockApplySeq) {
        state.updateRuntimeBlockApplySeq = state.sessionApplySeq;
    }

    if (snap.stage === "awaiting_permission") {
        state.updateAwaitingPermission = true;
    } else if (UPDATE_ACTIVE_STATES.has(snap.state) || snap.state === "error" || snap.state === "up_to_date") {
        state.updateAwaitingPermission = false;
        state.updateResumePollUntil = 0;
    } else if (wasAwaitingPermission && snap.state === "available" && snap.action === "auto_update") {
        if (state.updateResumePollUntil <= Date.now()) {
            state.updateResumePollUntil = Date.now() + 5000;
        }
    } else if (snap.state !== "available" || snap.action !== "open_settings") {
        if (state.updateResumePollUntil <= Date.now()) {
            state.updateAwaitingPermission = false;
        }
    }

    if (UPDATE_ACTIVE_STATES.has(snap.state)) {
        state.updateLocalError = "";
    }

    const isPc = snap.platform !== "android" && !isAndroidNativeApp();
    if (snap.state === "restarting" && isPc) {
        clearUpdatePollTimer();
        enterPcRestartOverlay(snap, {});
        return;
    }

    if (snap.state === "downloading" || snap.state === "verifying" || snap.state === "installing") {
        scheduleUpdatePoll(400);
    } else if (snap.state === "checking") {
        scheduleUpdatePoll(800);
    } else if (state.updateResumePollUntil > Date.now() && snap.state === "available") {
        scheduleUpdatePoll(400);
    } else {
        if (state.updateResumePollUntil > 0 && Date.now() >= state.updateResumePollUntil) {
            state.updateResumePollUntil = 0;
            if (snap.stage !== "awaiting_permission" && snap.action !== "open_settings") {
                state.updateAwaitingPermission = false;
            }
        }
        clearUpdatePollTimer();
    }

    renderUpdateUi();
}

async function flushPendingSettingsBeforeUpdate() {
    if (typeof flushParentExtraInput === "function") {
        flushParentExtraInput();
    }
    if (state.settingWrites && state.settingWrites.size) {
        await Promise.all(Array.from(state.settingWrites.values())).catch(() => {});
    }
    if (state.dailiesSave) {
        await state.dailiesSave.catch(() => {});
    }
    let waitParent = 0;
    while (state.parentPendingSaves > 0 && waitParent < 30) {
        await sleepMs(100);
        waitParent += 1;
    }
    try {
        await refreshSession(false);
    } catch (_e) {
    }
}

async function handleUpdateCheck(force) {
    if (state.updateApplyInFlight || state.updateRestarting || state.updateReloading || isUpdateBusy()) {
        return;
    }
    const forceFlag = Boolean(force);
    state.updateReqSeq += 1;
    state.updateApplyInFlight = true;
    state.updateCheckingInFlight = true;
    state.updateLocalError = "";
    state.updateDismissedErrorKey = "";
    saveDismissedUpdateErrorKey("");
    if (state.dismissedUpdateTarget === "error") {
        state.dismissedUpdateTarget = "";
    }
    renderUpdateUi();
    try {
        const payload = await postUpdateWithTokenRetry(
            "/api/update/check",
            { force: forceFlag },
            { requireToken: forceFlag, timeoutMs: 15000 }
        );
        if (!payload || state.updateReloading) {
            return;
        }
        if (typeof payload.update_token === "string" && payload.update_token.trim()) {
            state.updateToken = payload.update_token.trim();
        }
        if (payload.update && typeof payload.update === "object") {
            applyUpdateSnapshot(payload.update);
        } else {
            scheduleUpdatePoll(800);
        }
    } catch (error) {
        const errPayload = error && error.payload && typeof error.payload === "object" ? error.payload : null;
        if (errPayload && errPayload.update && typeof errPayload.update === "object") {
            applyUpdateSnapshot(errPayload.update);
        } else {
            state.updateLocalError = sanitizeText((error && error.message) || "Could not check for updates.");
            renderUpdateUi();
        }
    } finally {
        state.updateApplyInFlight = false;
        state.updateCheckingInFlight = false;
        renderUpdateUi();
    }
}

async function handleUpdatePrimaryAction() {
    const u = state.update;
    if (!u || state.updateApplyInFlight || isUpdateBusy(u)) {
        return;
    }
    const confirmedTargetId = getUpdateTargetId(u);
    const confirmedDeltaText = formatUpdateDelta(u);
    let effAction = String(u.action || "none");
    if (effAction === "none" && hasUnackedUpdateRollback(u)) {
        effAction = "open_releases";
    }
    if (effAction === "open_releases" || effAction === "manual_git") {
        if (isAndroidNativeApp() && typeof window.SweepyAndroid.openLatestReleasePage === "function") {
            try {
                window.SweepyAndroid.openLatestReleasePage();
            } catch (_e) {
            }
        } else {
            const safeUrl = getSafeReleaseUrl(u.latest && u.latest.release_url, true);
            window.open(safeUrl, "_blank", "noopener,noreferrer");
        }
        return;
    }
    if (effAction === "open_settings") {
        state.updateAwaitingPermission = true;
        if (isAndroidNativeApp() && typeof window.SweepyAndroid.openUnknownSourcesSettings === "function") {
            try {
                window.SweepyAndroid.openUnknownSourcesSettings();
            } catch (_e) {
            }
        }
        return;
    }
    if (effAction !== "auto_update" && effAction !== "retry") {
        return;
    }
    if (effAction === "retry" && (!confirmedTargetId || u.error_code === "target_changed")) {
        return handleUpdateCheck(true);
    }
    if (getLiveUpdateRunLock().locked) {
        syncUpdateLockState();
        return;
    }

    if (confirmedDeltaText) {
        state.updateConfirmedDelta = confirmedDeltaText;
    }
    state.updateReqSeq += 1;
    state.updateApplyInFlight = true;
    state.updateCheckingInFlight = false;
    state.updateLocalError = "";
    state.updateDismissedErrorKey = "";
    saveDismissedUpdateErrorKey("");
    if (state.dismissedUpdateTarget === "error") {
        state.dismissedUpdateTarget = "";
    }
    state.updateLastResultAcked = true;
    const ackKey = getUpdateRollbackStorageKey(u);
    if (ackKey) {
        saveAckedUpdateRollbackKey(ackKey);
    }
    renderUpdateUi();

    try {
        await flushPendingSettingsBeforeUpdate();
        if (state.updateRestarting || state.updateReloading) {
            return;
        }
        if (getLiveUpdateRunLock().locked) {
            syncUpdateLockState();
            return;
        }
        const body = { confirm: true };
        if (confirmedTargetId) body.expected_target = confirmedTargetId;
        const payload = await postUpdateWithTokenRetry("/api/update/apply", body, {
            requireToken: true,
            timeoutMs: 25000,
            retrySettingsSync: true,
        });
        if (!payload || state.updateReloading) {
            return;
        }

        if (typeof payload.update_token === "string" && payload.update_token.trim()) {
            state.updateToken = payload.update_token.trim();
        }
        if (payload.update && typeof payload.update === "object") {
            applyUpdateSnapshot(payload.update);
        } else {
            scheduleUpdatePoll(400);
        }
    } catch (error) {
        const errPayload = error && error.payload && typeof error.payload === "object" ? error.payload : null;
        const errCode = errPayload ? String(errPayload.error || "") : "";
        const isTransientLock = Boolean(error && error.status === 409 && UPDATE_RUNTIME_BLOCK_REASONS.has(errCode));
        if (errPayload && errPayload.update && typeof errPayload.update === "object") {
            let nextSnap = errPayload.update;
            if (isTransientLock && errCode !== "update_in_progress") {
                nextSnap = {
                    ...nextSnap,
                    state: nextSnap.state === "error" ? "available" : nextSnap.state,
                    blocked_reason: nextSnap.blocked_reason || errCode,
                    blocked_detail: nextSnap.blocked_detail || sanitizeText((errPayload && errPayload.detail) || (error && error.message) || "Stop active run to update"),
                };
            }
            applyUpdateSnapshot(nextSnap);
        }
        if (error && error.status === 409 && errCode === "update_in_progress") {
            state.updateLocalError = "";
            scheduleUpdatePoll(400);
        } else if (isTransientLock) {
            state.updateLocalError = "";
            if (state.update) {
                state.update = {
                    ...state.update,
                    state: state.update.state === "error" ? "available" : state.update.state,
                    blocked_reason: state.update.blocked_reason || errCode,
                    blocked_detail: state.update.blocked_detail || sanitizeText((errPayload && errPayload.detail) || (error && error.message) || "Stop active run to update"),
                };
            }
            state.updateRuntimeBlockApplySeq = state.sessionApplySeq;
            renderUpdateUi();
            refreshSession(false).catch(() => {});
        } else {
            state.updateLocalError = sanitizeText((error && error.message) || "Could not start update.");
            renderUpdateUi();
        }
    } finally {
        state.updateApplyInFlight = false;
        renderUpdateUi();
    }
}

async function handleUpdateDismiss() {
    if (state.updateDismissInFlight || isUpdateBusy()) {
        return;
    }
    const u = state.update;
    const targetId = getUpdateTargetId(u);
    const hasError = Boolean((u && u.state === "error") || state.updateLocalError);
    const hasRollback = hasUnackedUpdateRollback(u);
    const dismissTarget = targetId || ((hasError || hasRollback) ? "error" : "");
    const errorKey = getUpdateErrorKey(u);
    const rollbackKey = getUpdateRollbackStorageKey(u);
    state.updateReqSeq += 1;
    state.updateDismissInFlight = true;
    state.updateLastResultAcked = true;
    state.updateLocalError = "";
    if (rollbackKey) {
        saveAckedUpdateRollbackKey(rollbackKey);
    }
    if (errorKey) {
        state.updateDismissedErrorKey = errorKey;
        saveDismissedUpdateErrorKey(errorKey);
    }
    if (dismissTarget) {
        state.dismissedUpdateTarget = dismissTarget;
        saveDismissedUpdateTarget(dismissTarget);
        if (state.update) {
            state.update = { ...state.update, dismissed: true };
        }
    }
    state.updatePopoverOpen = false;
    renderUpdateUi();
    const nextFocus = $("key-status-badge") || $("logout-btn");
    if (nextFocus && !nextFocus.hidden && !nextFocus.disabled) {
        nextFocus.focus({ preventScroll: true });
    }
    try {
        if (dismissTarget) {
            const body = { target_id: dismissTarget };
            if (hasRollback) {
                body.ack_last_result = true;
            }
            const payload = await postUpdateWithTokenRetry("/api/update/dismiss", body, { requireToken: false, timeoutMs: 8000 });
            if (payload && payload.update && typeof payload.update === "object") {
                applyUpdateSnapshot(payload.update);
            }
        }
    } catch (_e) {
    } finally {
        state.updateDismissInFlight = false;
        renderUpdateUi();
    }
}

async function handleUpdateCancel() {
    if (state.updateCancelInFlight || state.updateRestarting) {
        return;
    }
    state.updateReqSeq += 1;
    state.updateCancelInFlight = true;
    renderUpdateUi();
    try {
        const payload = await postUpdateWithTokenRetry("/api/update/cancel", {}, { requireToken: true, timeoutMs: 8000 });
        if (!payload || state.updateReloading) {
            return;
        }
        if (payload.update && typeof payload.update === "object") {
            applyUpdateSnapshot(payload.update);
        } else {
            await fetchUpdateStatus();
        }
    } catch (error) {
        if (error && error.payload && error.payload.update && typeof error.payload.update === "object") {
            applyUpdateSnapshot(error.payload.update);
        } else {
            state.updateLocalError = sanitizeText((error && error.message) || "Could not cancel update.");
            renderUpdateUi();
        }
    } finally {
        state.updateCancelInFlight = false;
        renderUpdateUi();
    }
}

function broadcastUpdateEvent(msg) {
    if (!msg || typeof msg !== "object") return;
    if (state.updateChannel) {
        try {
            state.updateChannel.postMessage(msg);
        } catch (_e) {
        }
    }
    try {
        localStorage.setItem(UPDATE_SYNC_STORAGE_KEY, JSON.stringify(msg));
    } catch (_e) {
    }
}

function clearRestartOverlayTimers() {
    if (state.updateRestartRecoveryTimer !== null) {
        clearTimeout(state.updateRestartRecoveryTimer);
        state.updateRestartRecoveryTimer = null;
    }
    if (state.updateRestartHintTimer !== null) {
        clearTimeout(state.updateRestartHintTimer);
        state.updateRestartHintTimer = null;
    }
    if (state.updateRestartFallbackTimer !== null) {
        clearInterval(state.updateRestartFallbackTimer);
        state.updateRestartFallbackTimer = null;
    }
    if (state.updatePollAbort) {
        try {
            state.updatePollAbort.abort();
        } catch (_e) {
        }
        state.updatePollAbort = null;
    }
    if (state.updateRestartProbeWake) {
        const wake = state.updateRestartProbeWake;
        state.updateRestartProbeWake = null;
        wake();
    }
}

function exitPcRestartOverlay() {
    clearRestartOverlayTimers();
    state.updating = false;
    state.updateRestarting = false;
    state.updateRestartTimedOut = false;
    state.updateRestartUseSessionFallback = false;
    state.updateRestartSawDown = false;
    const overlay = $("update-restart-overlay");
    if (overlay) {
        overlay.hidden = true;
        delete overlay.dataset.timedOut;
    }
    const appShell = $("app");
    if (appShell) appShell.inert = false;
    updateDocumentTitle();
    syncReconnectTimer();
}

function handleUpdateBroadcast(msg) {
    if (!msg || typeof msg !== "object") return;
    const ts = Number(msg.ts || 0);
    if (ts > 0 && Math.abs(Date.now() - ts) > 60000) {
        return;
    }
    if (msg.type === "updating") {
        if (!state.updateRestarting && !isAndroidNativeApp()) {
            enterPcRestartOverlay(state.update, {
                fromBroadcast: true,
                oldBootId: String(msg.oldBootId || state.bootId || ""),
                depsChanged: Boolean(msg.depsChanged),
                depsPendingOnRestart: Boolean(msg.depsPendingOnRestart),
                deltaText: String(msg.deltaText || ""),
            });
        }
        return;
    }
    if (msg.type === "reloaded") {
        const nextBoot = String(msg.bootId || "");
        if (!nextBoot || !state.bootId || nextBoot !== state.bootId) {
            state.updateReloading = true;
            window.location.reload();
        }
        return;
    }
    if (msg.type === "aborted") {
        if (state.updateRestarting) {
            exitPcRestartOverlay();
            fetchUpdateStatus();
        }
    }
}

function initUpdateChannel() {
    if (!state.updateChannel && typeof BroadcastChannel === "function") {
        try {
            state.updateChannel = new BroadcastChannel("sweepy_update");
            state.updateChannel.onmessage = (event) => {
                handleUpdateBroadcast(event && event.data);
            };
        } catch (_e) {
            state.updateChannel = null;
        }
    }
    window.addEventListener("storage", (event) => {
        if (!event) return;
        if (event.key === UPDATE_SYNC_STORAGE_KEY && event.newValue) {
            try {
                handleUpdateBroadcast(JSON.parse(event.newValue));
            } catch (_e) {
            }
        } else if (
            event.key === UPDATE_DISMISSED_KEY ||
            event.key === UPDATE_DISMISSED_ERROR_KEY ||
            event.key === UPDATE_ACKED_RESULT_KEY
        ) {
            renderUpdateUi();
        }
    });
}

function setRestartStepState(id, stepState) {
    const el = $(id);
    if (!el) return;
    el.dataset.state = stepState;
    el.hidden = stepState === "skipped";
}

function waitInterruptibleMs(ms) {
    return new Promise((resolve) => {
        let done = false;
        let timer = null;
        const finish = () => {
            if (done) return;
            done = true;
            if (timer !== null) clearTimeout(timer);
            if (state.updateRestartProbeWake === finish) {
                state.updateRestartProbeWake = null;
            }
            resolve();
        };
        state.updateRestartProbeWake = finish;
        timer = setTimeout(finish, Math.max(0, Number(ms) || 0));
    });
}

function isRestartProbeReady(probe, oldBootId, sawDown, useSessionFallback) {
    if (!probe) return false;
    if (probe.status === "ready") return true;
    if (probe.status === "same_boot" && sawDown) {
        if (!oldBootId) return true;
        if (useSessionFallback && !probe.bootId) return true;
    }
    return false;
}

async function probeServerHealthOnce(oldBootId, useSessionFallback) {
    const PROBE_TIMEOUT_MS = 1500;
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    state.updatePollAbort = ctrl;
    let timer = null;
    if (ctrl) {
        timer = setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
    }
    try {
        const url = useSessionFallback ? "/api/session" : "/api/health";
        const res = await fetch(url, {
            method: "GET",
            cache: "no-store",
            credentials: "same-origin",
            headers: { Accept: "application/json" },
            signal: ctrl ? ctrl.signal : undefined,
        });
        if (res.status === 404 && !useSessionFallback) {
            return { status: "fallback" };
        }
        if (res.ok) {
            const data = await res.json();
            const newBootId = String((data && data.boot_id) || "").trim();
            if (data && data.ok === true && oldBootId && newBootId && newBootId !== oldBootId) {
                return { status: "ready", bootId: newBootId };
            }
            if (data && data.ok === true) {
                return { status: "same_boot", bootId: newBootId };
            }
        }
        return { status: "down" };
    } catch (_err) {
        return { status: "down" };
    } finally {
        if (timer !== null) clearTimeout(timer);
        if (state.updatePollAbort === ctrl) {
            state.updatePollAbort = null;
        }
    }
}

function completeRestartReload(newBootId) {
    clearRestartOverlayTimers();
    state.updateReloading = true;
    setRestartStepState("update-step-download", "done");
    const depsStep = $("update-step-deps");
    if (depsStep && !depsStep.hidden) {
        setRestartStepState("update-step-deps", "done");
    }
    setRestartStepState("update-step-restart", "done");
    const statusEl = $("update-restart-status");
    if (statusEl) {
        delete statusEl.dataset.state;
        statusEl.setAttribute("role", "status");
        statusEl.textContent = "Sweepy is ready. Reloading";
    }
    broadcastUpdateEvent({ type: "reloaded", bootId: newBootId || "", ts: Date.now() });
    window.location.reload();
}

async function runSingleRestartHealthCheck() {
    if (!state.updateRestarting || state.updatePollAbort) return;
    const oldBootId = state.updateRestartOldBootId;
    let res = await probeServerHealthOnce(oldBootId, state.updateRestartUseSessionFallback);
    if (!state.updateRestarting) return;
    if (res && res.status === "fallback") {
        state.updateRestartUseSessionFallback = true;
        res = await probeServerHealthOnce(oldBootId, true);
        if (!state.updateRestarting) return;
    }
    if (res && res.status === "down") {
        state.updateRestartSawDown = true;
    } else if (isRestartProbeReady(res, oldBootId, state.updateRestartSawDown, state.updateRestartUseSessionFallback)) {
        completeRestartReload((res && res.bootId) || "");
    }
}

function triggerImmediateHealthProbe() {
    if (!state.updateRestarting) return;
    if (state.updateRestartProbeWake) {
        const wake = state.updateRestartProbeWake;
        state.updateRestartProbeWake = null;
        wake();
        return;
    }
    if (state.updateRestartTimedOut && !state.updatePollAbort) {
        runSingleRestartHealthCheck();
    }
}

async function waitForServerRestart(oldBootId, depsPendingOnRestart) {
    const DEADLINE_MS = depsPendingOnRestart ? 180000 : 30000;
    const CADENCE_MS = 400;
    const deadline = Date.now() + DEADLINE_MS;
    state.updateRestartUseSessionFallback = false;
    state.updateRestartSawDown = false;

    while (state.updating && state.updateRestarting && Date.now() < deadline) {
        const tickStart = Date.now();
        const probe = await probeServerHealthOnce(oldBootId, state.updateRestartUseSessionFallback);
        if (!state.updating || !state.updateRestarting) {
            return;
        }
        if (probe.status === "fallback") {
            state.updateRestartUseSessionFallback = true;
            continue;
        }
        if (isRestartProbeReady(probe, oldBootId, state.updateRestartSawDown, state.updateRestartUseSessionFallback)) {
            completeRestartReload(probe.bootId || "");
            return;
        }
        if (probe.status === "down") {
            state.updateRestartSawDown = true;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        const waitMs = Math.min(remaining, Math.max(0, CADENCE_MS - (Date.now() - tickStart)));
        if (waitMs > 0) {
            await waitInterruptibleMs(waitMs);
        }
    }

    if (!state.updating || !state.updateRestarting) {
        return;
    }
    state.updateRestartTimedOut = true;
    const overlay = $("update-restart-overlay");
    if (overlay) {
        overlay.dataset.timedOut = "1";
    }
    const depsStep = $("update-step-deps");
    if (depsStep && depsStep.dataset.state === "active") {
        setRestartStepState("update-step-deps", "timeout");
    }
    const restartStep = $("update-step-restart");
    if (restartStep && restartStep.dataset.state === "active") {
        setRestartStepState("update-step-restart", "timeout");
    }
    const statusEl = $("update-restart-status");
    if (statusEl) {
        statusEl.classList.remove("is-live");
        statusEl.dataset.state = "timeout";
        statusEl.setAttribute("role", "alert");
        statusEl.textContent = "Restart timed out.";
    }
    const actionsEl = $("update-restart-actions");
    const reloadBtn = $("update-reload-btn");
    const hintEl = $("update-restart-hint");
    if (actionsEl) actionsEl.hidden = false;
    if (hintEl) {
        const elapsed = Date.now() - state.updateRestartStartedAt;
        hintEl.textContent = elapsed >= 45000
            ? "If Sweepy did not reopen automatically, start it again from your terminal or shortcut, then reload."
            : "Check your terminal or shortcut, then reload this page.";
        hintEl.hidden = false;
    }
    if (reloadBtn) {
        reloadBtn.hidden = false;
        const activeEl = document.activeElement;
        if (!activeEl || activeEl === document.body || activeEl === overlay) {
            reloadBtn.focus({ preventScroll: true });
        }
    }
    if (state.updateRestartFallbackTimer === null) {
        state.updateRestartFallbackTimer = setInterval(() => {
            if (!state.updateRestarting || state.updatePollAbort) return;
            runSingleRestartHealthCheck();
        }, 3000);
    }
}

function enterPcRestartOverlay(snapshot, opts) {
    const options = opts || {};
    if (state.updateRestarting) {
        return;
    }
    const snap = snapshot || state.update || {};
    const prog = snap.progress && typeof snap.progress === "object" ? snap.progress : {};
    const oldBootId = String(options.oldBootId || state.bootId || snap.boot_id || "").trim();
    const depsPendingOnRestart = Boolean(options.depsPendingOnRestart || prog.deps_pending_on_restart);
    const depsChanged = Boolean(options.depsChanged || prog.deps_changed || depsPendingOnRestart);
    const computedDelta = formatUpdateDelta(snap);
    const hasArrow = (val) => Boolean(val && val.indexOf(" -> ") !== -1);
    const deltaText = String(
        options.deltaText ||
        (hasArrow(computedDelta) ? computedDelta : "") ||
        (hasArrow(state.updateConfirmedDelta) ? state.updateConfirmedDelta : "") ||
        computedDelta ||
        state.updateConfirmedDelta ||
        ""
    ).trim();

    clearUpdatePollTimer();
    clearRestartOverlayTimers();

    state.disconnected = false;
    state.updating = true;
    state.updateRestarting = true;
    state.updateRestartTimedOut = false;
    state.updateRestartUseSessionFallback = false;
    state.updateRestartSawDown = false;
    state.updateRestartStartedAt = Date.now();
    state.updateRestartOldBootId = oldBootId;
    state.updateRestartDepsPending = depsPendingOnRestart;
    state.updatePopoverOpen = false;
    state.updateAwaitingPermission = false;
    state.updateResumePollUntil = 0;

    bumpSessionEpoch();
    syncReconnectTimer();
    const statusNode = $("exec-status-line");
    if (statusNode && (statusNode.textContent === CONNECTION_LOST || statusNode.dataset.statusKind === "disconnected")) {
        setStatus("", "", "");
    }
    const utilFb = $("util-account-feedback");
    if (utilFb && utilFb.textContent === CONNECTION_LOST) {
        setBanner("util-account-feedback", "", "");
    }
    closeKeyPopover(false);
    closeUtilitiesPicker();
    closeParentSkillSuggest(false);

    if (!options.fromBroadcast) {
        broadcastUpdateEvent({
            type: "updating",
            oldBootId,
            depsChanged,
            depsPendingOnRestart,
            deltaText,
            ts: Date.now(),
        });
    }

    const appShell = $("app");
    if (appShell) appShell.inert = true;

    const overlay = $("update-restart-overlay");
    const titleEl = $("update-restart-title");
    const deltaEl = $("update-restart-delta");
    const statusEl = $("update-restart-status");
    const actionsEl = $("update-restart-actions");
    const hintEl = $("update-restart-hint");
    const reloadBtn = $("update-reload-btn");

    if (titleEl) titleEl.textContent = "Updating Sweepy";
    if (deltaEl) {
        deltaEl.textContent = deltaText;
        deltaEl.hidden = !deltaText;
    }
    setRestartStepState("update-step-download", "done");
    if (depsPendingOnRestart) {
        setRestartStepState("update-step-deps", "active");
        setRestartStepState("update-step-restart", "pending");
    } else if (depsChanged) {
        setRestartStepState("update-step-deps", "done");
        setRestartStepState("update-step-restart", "active");
    } else {
        setRestartStepState("update-step-deps", "skipped");
        setRestartStepState("update-step-restart", "active");
    }
    if (statusEl) {
        delete statusEl.dataset.state;
        statusEl.setAttribute("role", "status");
        statusEl.textContent = depsPendingOnRestart
            ? "Installing updated packages and restarting Sweepy"
            : "Waiting for Sweepy to restart";
        statusEl.classList.add("is-live");
    }
    if (actionsEl) actionsEl.hidden = true;
    if (hintEl) {
        hintEl.textContent = "";
        hintEl.hidden = true;
    }
    if (reloadBtn) reloadBtn.hidden = true;
    if (overlay) {
        delete overlay.dataset.timedOut;
        overlay.hidden = false;
        overlay.focus({ preventScroll: true });
    }

    renderUpdateUi();
    updateDocumentTitle();

    state.updateRestartRecoveryTimer = setTimeout(() => {
        state.updateRestartRecoveryTimer = null;
        if (!state.updateRestarting) return;
        const aEl = $("update-restart-actions");
        const rBtn = $("update-reload-btn");
        const hEl = $("update-restart-hint");
        if (aEl) aEl.hidden = false;
        if (rBtn) rBtn.hidden = false;
        if (hEl && !hEl.textContent) {
            hEl.textContent = "Taking longer than usual. You can wait or reload manually.";
            hEl.hidden = false;
        }
    }, 20000);

    state.updateRestartHintTimer = setTimeout(() => {
        state.updateRestartHintTimer = null;
        if (!state.updateRestarting) return;
        const aEl = $("update-restart-actions");
        const rBtn = $("update-reload-btn");
        const hEl = $("update-restart-hint");
        if (aEl) aEl.hidden = false;
        if (rBtn) rBtn.hidden = false;
        if (hEl) {
            hEl.textContent = "If Sweepy did not reopen automatically, start it again from your terminal or shortcut, then reload.";
            hEl.hidden = false;
        }
    }, 45000);

    waitForServerRestart(oldBootId, depsPendingOnRestart);
}

function renderAccountStrip(session) {
    const strip = $("account-strip");
    if (!strip) {
        return;
    }
    if (!session || !session.logged_in) {
        if (state.lastAccountStripSig !== "out") {
            state.lastAccountStripSig = "out";
            strip.innerHTML = "";
            strip.style.display = "none";
        }
        return;
    }
    const account = session.account || {};
    const tp = account.tp || {};
    const tpText = `${pick(tp.current, 0)}/${pick(tp.max, 0)}`;
    const clkText = `${pick(account.clocks, 0)}`;
    const sig = `in|${tpText}|${clkText}`;
    if (sig === state.lastAccountStripSig && strip.querySelector(".pill-tp strong")) {
        return;
    }
    state.lastAccountStripSig = sig;
    strip.style.display = "flex";
    const tpVal = strip.querySelector(".pill-tp strong");
    const clkVal = strip.querySelector(".pill-clk strong");
    if (tpVal && clkVal) {
        if (tpVal.textContent !== tpText) tpVal.textContent = tpText;
        if (clkVal.textContent !== clkText) clkVal.textContent = clkText;
    } else {
        strip.innerHTML = "";
        strip.append(pill("TP", tpText, "pill-tp"));
        strip.append(pill("CLOCKS", clkText, "pill-clk"));
    }
}

function renderRunner(runner) {
    document.body.dataset.running = runner && runner.running ? "1" : "0";
    if (!runner) return;
    const viewScen = Number(state.selectedScenario || 5);
    const finishState = getRunnerFinishState(state.session, viewScen);
    const finishedInView = finishState.finishedInView;
    const earlyEnd = finishState.earlyEnd;
    const career = activeCareerInfo(state.session);
    const unsupported = Boolean(career && !isSupportedScenario(Number(career.scenario_id || 0), state.session));
    const runnerTurn = Number(pick(runner.turn, 0));
    const careerMatchesView = Boolean(career && Number(career.scenario_id) === viewScen);
    const runnerMatchesView = Boolean(
        (runner.running === true && Number(runner.scenario_id || viewScen) === viewScen) ||
        ((careerMatchesView || finishedInView) && runnerTurn > 0)
    );
    const idleCareerTurn =
        runnerTurn === 0 && careerMatchesView
            ? Number(career.turn || 0)
            : 0;
    const hasData = runnerMatchesView && runnerTurn > 0;
    const displayTurn = runnerMatchesView ? (runnerTurn > 0 ? runnerTurn : idleCareerTurn) : (careerMatchesView ? idleCareerTurn : 0);
    const brain = (state.session && state.session.brain) || {};
    const hasKey = Boolean(brain.has_api_key);
    const online = Boolean(brain.online);
    const dailiesRunning = Boolean(state.dailies && state.dailies.running);
    const rawStatus = String(runner.status || "idle").toUpperCase();
    const status = rawStatus === "FINISHED" && !finishedInView ? "IDLE" : rawStatus;
    const effectiveStatus = (status === "ERROR" && !runner.running && !careerMatchesView && !finishedInView) ? "IDLE" : status;
    const mateBlocked = isCmSupportBlocked(state.session);
    const modeUnavailable = isSelectedModeBrainUnavailable(state.session);
    const loopPhase = String(runner.loop_phase || "").toLowerCase();
    const isLoopResting = Boolean(runner.running === true && (loopPhase === "resting" || loopPhase === "waiting_tp"));
    let badgeText = effectiveStatus;
    let badgeRunning = false;
    let badgeResting = false;
    let badgeFinished = false;
    let badgeError = false;
    let badgeBlocked = false;
    let badgeOffline = false;
    if (state.disconnected) {
        badgeText = "OFFLINE";
        badgeOffline = true;
    } else if (isLoopResting) {
        badgeText = loopPhase === "waiting_tp" ? "WAIT TP" : "RESTING";
        badgeResting = true;
    } else if (runner.running === true) {
        badgeText = effectiveStatus === "IDLE" ? "RUNNING" : effectiveStatus;
        badgeRunning = true;
    } else if (dailiesRunning) {
        badgeText = "DAILIES";
        badgeRunning = true;
    } else if (finishedInView) {
        if (earlyEnd) {
            badgeText = "ENDED";
            badgeError = true;
        } else {
            badgeText = "FINISHED";
            badgeFinished = true;
        }
    } else if (effectiveStatus === "ERROR") {
        badgeText = "ERROR";
        badgeError = true;
    } else if (unsupported) {
        badgeText = "BLOCKED";
        badgeBlocked = true;
    } else if (hasKey && !online) {
        badgeText = "OFFLINE";
        badgeOffline = true;
    } else if (!hasKey || (careerMatchesView && (mateBlocked || modeUnavailable))) {
        badgeText = "BLOCKED";
        badgeBlocked = true;
    }
    const badge = $("hud-runner-badge");
    if (badge) {
        if (badge.textContent !== badgeText) badge.textContent = badgeText;
        badge.classList.toggle("is-running", badgeRunning);
        badge.classList.toggle("is-resting", badgeResting);
        badge.classList.toggle("is-finished", badgeFinished);
        badge.classList.toggle("is-error", badgeError);
        badge.classList.toggle("is-blocked", badgeBlocked);
        badge.classList.toggle("is-offline", badgeOffline);
    }
    const isCompactDock = Boolean(window.innerWidth <= 960);
    const isPhoneDock = Boolean(window.innerWidth <= 679);
    state.lastCompactDock = isCompactDock;
    state.lastPhoneDock = isPhoneDock;
    const isLiveDockAction = Boolean(runner.running === true && !state.disconnected && isCompactDock);
    let dockLabel = badgeText;
    if (isLiveDockAction) {
        const elapsedStr = formatElapsedSec(currentElapsedSeconds(runner));
        dockLabel = formatCompactDockAction(runner, elapsedStr);
    }
    const dockBadge = $("dock-runner-badge");
    if (dockBadge) {
        const dockText = dockBadge.querySelector(".status-text");
        if (dockText) {
            if (dockText.textContent !== dockLabel) dockText.textContent = dockLabel;
            dockText.style.textTransform = isLiveDockAction ? "none" : "";
        } else if (dockBadge.textContent !== dockLabel) {
            dockBadge.textContent = dockLabel;
        }
        const dockInteractive = Boolean(runner.running === true && !state.disconnected && isPhoneDock);
        dockBadge.disabled = !dockInteractive;
        dockBadge.classList.toggle("is-running", badgeRunning);
        dockBadge.classList.toggle("is-resting", badgeResting);
        dockBadge.classList.toggle("is-finished", badgeFinished);
        dockBadge.classList.toggle("is-error", badgeError);
        dockBadge.classList.toggle("is-blocked", badgeBlocked);
        dockBadge.classList.toggle("is-offline", badgeOffline);
        dockBadge.classList.toggle("is-live-action", isLiveDockAction);
        dockBadge.classList.toggle("is-interactive", dockInteractive);
        dockBadge.setAttribute("aria-label", dockInteractive ? ("Open turn log: " + dockLabel) : ("Career status: " + dockLabel));
    }
    const loopRunMeta = $("loop-run-meta");
    const loopRunSep = $("loop-run-sep");
    const loopRunVal = $("hud-loop-run");
    const loopRunIdx = Math.max(1, Number(runner.loop_run_index || 1));
    const showLoopRun = Boolean(
        runner.running && (runner.loop_enabled || loopRunIdx > 1 || Number(runner.loop_runs_completed || 0) > 0)
    ) || Number(runner.loop_runs_completed || 0) > 1;
    if (loopRunMeta) loopRunMeta.hidden = !showLoopRun;
    if (loopRunSep) loopRunSep.hidden = !showLoopRun;
    if (loopRunVal) loopRunVal.textContent = String(loopRunIdx);
    const loopLivePill = $("loop-live-pill");
    if (loopLivePill) {
        const showLive = Boolean(runner.running && (runner.loop_enabled || isLoopResting));
        loopLivePill.hidden = !showLive;
        if (showLive) {
            if (loopPhase === "resting") {
                const remSec = Math.max(0, Math.round(Number(runner.loop_rest_remaining_sec || 0)));
                const mm = Math.floor(remSec / 60);
                const ss = remSec % 60;
                const remTxt = mm > 0 ? `${mm}m ${String(ss).padStart(2, "0")}s` : `${ss}s`;
                loopLivePill.textContent = `Run ${loopRunIdx} · Rest ${remTxt}`;
            } else if (loopPhase === "waiting_tp") {
                loopLivePill.textContent = `Run ${loopRunIdx} · Waiting TP`;
            } else {
                loopLivePill.textContent = `Run ${loopRunIdx} active`;
            }
        }
    }
    const clocks = $("hud-clocks-used");
    if (clocks) {
        clocks.textContent = String(pick(runner.clocks_used, 0));
    }
    const turn = $("hud-turn-val");
    if (turn) {
        let curSpan = turn.querySelector(".turn-cur");
        let maxSpan = turn.querySelector(".turn-max");
        if (!curSpan || !maxSpan) {
            turn.innerHTML = "";
            curSpan = make("span", "turn-cur", "-");
            const sepSpan = make("span", "turn-sep", "/");
            maxSpan = make("span", "turn-max", String(TOTAL_TURNS));
            turn.append(curSpan, sepSpan, maxSpan);
        }
        const curText = displayTurn > 0 ? String(displayTurn) : "-";
        if (curSpan.textContent !== curText) curSpan.textContent = curText;
        curSpan.classList.toggle("is-standby", !(displayTurn > 0));
        const maxText = String(TOTAL_TURNS);
        if (maxSpan.textContent !== maxText) maxSpan.textContent = maxText;
    }
    const currentStats = !runner.running && careerMatchesView && (!hasData || Number(career.turn) > runnerTurn || Boolean(state.session && state.session.account_refreshed === true))
        ? career.stats : null;
    const stats = { ...(hasData ? runner.stats : null), ...currentStats };
    const hpText = $("hud-hp-text");
    if (hpText) {
        const nextHpText = stats.hp != null ? `${pick(stats.hp, 0)} / ${pick(stats.max_hp, 100)}` : "- / -";
        if (hpText.textContent !== nextHpText) hpText.textContent = nextHpText;
    }
    const hpFill = $("hud-hp-fill");
    if (hpFill) {
        const max = Number(pick(stats.max_hp, 100)) || 100;
        const pct = Math.max(0, Math.min(100, (Number(pick(stats.hp, 0)) / max) * 100));
        const nextTransform = `scaleX(${stats.hp != null ? (pct / 100).toFixed(4) : "0"})`;
        if (hpFill.style.transform !== nextTransform) hpFill.style.transform = nextTransform;
        if (hpFill.style.width) hpFill.style.width = "";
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
        const rawAct = (hasData || isLoopResting || loopPhase === "starting") ? sanitizeText(runner.last_action || "") : "";
        const statusPrefixed = /^(ERROR|FINISHED|STOPPED|FAILED|IDLE|WAITING|RUNNING)\b/i.test(rawAct);
        const hist = Array.isArray(runner.history) ? runner.history : [];
        const latest = hist.length ? (hist[0].turn > hist[hist.length - 1].turn ? hist[0] : hist[hist.length - 1]) : null;
        const latestAct = latest ? sanitizeText(latest.action || "") : "";
        const latestDet = latest ? sanitizeText(latest.detail || "") : "";
        const latestTurnStr = latest && Number.isFinite(Number(latest.turn)) ? String(Number(latest.turn)) : "";
        const strippedAct = latestTurnStr ? rawAct.replace(new RegExp("^(?:Turn\\s+|T)" + latestTurnStr + "(?:\\s*\\u00b7\\s*|\\s+)", "i"), "").trim() : rawAct;
        const latestCombined = [latestAct, latestDet].filter(Boolean).join(" · ");
        const repeated = !isLoopResting && loopPhase !== "starting" && Boolean(latest && (
            rawAct === latestAct ||
            rawAct === latestCombined ||
            strippedAct === latestAct ||
            strippedAct === latestCombined
        ));
        const redundant = !runner.running || Boolean(runner.error) || finishedInView || !rawAct || statusPrefixed || repeated;
        const nextLastAct = redundant ? "" : rawAct;
        if (lastAction.textContent !== nextLastAct) lastAction.textContent = nextLastAct;
        lastAction.hidden = redundant;
    }
    const GM_STAT_CAPS = { spd: 1500, sta: 1400, pwr: 1500, gut: 1300, wit: 1300 };
    const isParentMode = state.selectedMode === "parent_farmer";
    const mapping = { spd: "speed", sta: "stamina", pwr: "power", gut: "guts", wit: "wit", sp: "sp", fans: "fans" };
    for (const [key, field] of Object.entries(mapping)) {
        const node = $(`stat-val-${key}`);
        if (node) {
            const rawVal = stats[field];
            let nextText = "-";
            if (rawVal != null) {
                if (key === "fans" || key === "sp") {
                    const num = Number(rawVal);
                    nextText = Number.isFinite(num) ? num.toLocaleString("en-US") : String(rawVal);
                } else {
                    nextText = String(rawVal);
                }
            }
            if (node.textContent !== nextText) node.textContent = nextText;
        }
        const barNode = $(`stat-bar-${key}`);
        if (barNode) {
            const num = Math.max(0, Number(stats[field]) || 0);
            const baseCap = GM_STAT_CAPS[key] || 1500;
            const cap = Math.max(baseCap, num);
            const pct = Math.min(100, (num / cap) * 100);
            const nextPct = `${pct.toFixed(1)}%`;
            if (barNode.style.getPropertyValue("--stat-pct") !== nextPct) {
                barNode.style.setProperty("--stat-pct", nextPct);
            }
            barNode.classList.toggle("is-tier1", isParentMode ? (num >= 600 && num < 1100) : (num >= 1200 && num < baseCap));
            barNode.classList.toggle("is-tier2", isParentMode ? (num >= 1100) : (num >= baseCap));
        }
    }
    renderOverview(runner, state.session);
    syncScenarioArt(state.selectedScenario);

    renderHistory(runnerMatchesView ? (runner.history || []) : []);
    renderResult(runnerMatchesView && !finishedInView ? runner.result : null);
    renderError(careerMatchesView || finishedInView ? runner.error : null);
    updateCareerControls();
    updateDocumentTitle();
}

function updateCareerControls() {
    const runner = state.session && state.session.runner;
    const running = Boolean(runner && runner.running);
    const stopRequested = Boolean(running && ((runner && runner.stop_requested) || state.careerStopRequested));
    const dailiesRunning = Boolean(state.dailies && state.dailies.running);
    const logged = Boolean(state.session && state.session.logged_in);
    const busy = Boolean(state.careerRefreshing || state.careerStarting || state.careerStopping || state.dailiesPending || dailiesRunning);
    const brain = (state.session && state.session.brain) || {};
    const hasKey = Boolean(brain.has_api_key);
    const online = Boolean(brain.online);
    const isInvalidKey = Boolean(hasKey && !online && state.keyError === "Invalid or revoked API key.");
    if (!state.loggingOut) {
        const runActive = Boolean(running || dailiesRunning);
        setInlineConfirmLabels(
            $("logout-btn"),
            "Log out",
            runActive ? "Stop & exit?" : "Confirm?",
            "",
            runActive ? "Stop active run and log out" : "Confirm log out"
        );
    }
    const selectedCount = typeof selectedDailyTasksFromUi === "function" ? selectedDailyTasksFromUi().length : 1;
    const dailyRun = $("util-dailies-run-selected-btn");
    if (dailyRun) {
        dailyRun.disabled = Boolean(busy || running || !logged || selectedCount === 0);
        dailyRun.textContent = state.dailiesStarting
            ? "Starting..."
            : (selectedCount > 0 ? `Run ${selectedCount} ${selectedCount === 1 ? "task" : "tasks"}` : "Run tasks");
        dailyRun.title = running ? "Unavailable while career runs" : (selectedCount === 0 ? "Select a task" : "");
    }
    const zeroHint = $("util-dailies-zero-hint");
    if (zeroHint) {
        zeroHint.hidden = Boolean(dailiesRunning || selectedCount > 0);
    }
    const cooldownSec = state.retryNotBeforeAt > Date.now()
        ? Math.ceil((state.retryNotBeforeAt - Date.now()) / 1000)
        : 0;
    const refreshBtn = $("refresh-career-btn");
    if (refreshBtn) {
        refreshBtn.disabled = Boolean(busy || running || !logged || cooldownSec > 0);
        refreshBtn.textContent = state.careerRefreshing
            ? "Syncing..."
            : (cooldownSec > 0 ? ("Retry in " + cooldownSec + "s") : (state.careerRefreshFlashText || "Refresh"));
        refreshBtn.title = running
            ? "Disabled while running"
            : (dailiesRunning
                ? "Paused while Auto-Dailies is running"
                : (cooldownSec > 0 ? ("Rate limited · retry in " + cooldownSec + "s") : (refreshBtn.dataset.refreshedTitle || "")));
    }
    const utilRefreshBtn = $("util-account-refresh-btn");
    if (utilRefreshBtn) {
        const utilLoading = Boolean(state.careerRefreshing || state.utilVetRefreshing);
        utilRefreshBtn.disabled = Boolean(busy || running || utilLoading || !logged);
        utilRefreshBtn.classList.toggle("is-loading", utilLoading);
        utilRefreshBtn.setAttribute("aria-busy", String(utilLoading));
        if (utilLoading) {
            utilRefreshBtn.textContent = "Syncing...";
        } else if (!state.utilRefreshFlashTimer) {
            utilRefreshBtn.textContent = "Refresh";
        }
        utilRefreshBtn.title = running
            ? "Paused during career run"
            : (dailiesRunning ? "Paused while Auto-Dailies is running" : (utilRefreshBtn.dataset.refreshedTitle || ""));
    }
    document.querySelectorAll(".util-offline-retry").forEach((btn) => {
        btn.disabled = Boolean(busy || running || !logged);
        btn.textContent = state.careerRefreshing ? "Retrying..." : "Retry";
    });
    if (typeof veteranDesk !== "undefined" && veteranDesk.syncRunLock) {
        veteranDesk.syncRunLock();
    }
    const runBtn = $("run-career-btn");
    const stopBtn = $("stop-career-btn");
    if (runBtn) {
        const modeUnavailable = isSelectedModeBrainUnavailable(state.session);
        const careerMatches = activeCareerMatchesSelection(state.session);
        const mateBlocked = isCmSupportBlocked(state.session);

        runBtn.disabled = Boolean(
            running || busy || !logged || !hasKey || !online ||
            modeUnavailable || !careerMatches || mateBlocked || state.delayInvalid || state.loopInvalid
        );
        runBtn.textContent = state.careerStarting ? "Starting..." : "Resume";
        let runTitle = "";
        if (running) {
            runTitle = "Running";
        } else if (dailiesRunning) {
            runTitle = "Paused while Auto-Dailies is running";
        } else if (!hasKey) {
            runTitle = "Add an API key to run";
        } else if (isInvalidKey) {
            runTitle = "Invalid or revoked API key";
        } else if (!online) {
            runTitle = "Brain unreachable";
        } else if (state.selectedMode === "parent_farmer" && state.session && state.session.parent_enabled && !hasParentModelOnBrain(state.session)) {
            runTitle = "Parent Farmer is unavailable on this server";
        } else if (mateBlocked) {
            runTitle = "Choose two different teammates for this support";
        } else if (state.delayInvalid) {
            runTitle = "Fix turn delay (0 to 60s)";
        } else if (state.loopInvalid) {
            runTitle = "Fix loop rest duration (0 to 120 min)";
        }
        runBtn.title = runTitle;
        if (runBtn.disabled && state.delayInvalid) {
            runBtn.setAttribute("aria-describedby", "delay-feedback");
        } else if (runBtn.disabled && state.loopInvalid) {
            runBtn.setAttribute("aria-describedby", "loop-feedback");
        } else if (runBtn.disabled && (dailiesRunning || !hasKey || !online || modeUnavailable || !careerMatches || mateBlocked)) {
            runBtn.setAttribute("aria-describedby", "exec-status-line");
        } else {
            runBtn.removeAttribute("aria-describedby");
        }
    }
    if (stopBtn) {
        stopBtn.disabled = !running || state.careerStopping || stopRequested;
        stopBtn.textContent = (state.careerStopping || stopRequested) ? "Stopping..." : "Stop";
    }
    paintLoopControls(getLoopConfig(state.session), false);
    syncUpdateLockState();
}

function spiritGoddessClass(slot) {
    if (!slot || typeof slot !== "object") {
        return "";
    }
    const sid = Number(slot.spirit_id || 0);
    const eff = Number(slot.effect_group_id || 0);
    if (sid === 9040 || (sid >= 1 && sid <= 8) || (sid >= 100 && sid < 200) || (sid >= 1000 && sid < 2000)) {
        return "is-darley";
    }
    if (sid === 9041 || (sid >= 9 && sid <= 16) || (sid >= 200 && sid < 300) || (sid >= 2000 && sid < 3000)) {
        return "is-godolphin";
    }
    if (sid === 9042 || (sid >= 17 && sid <= 24) || (sid >= 300 && sid < 400) || (sid >= 3000 && sid < 4000)) {
        return "is-byerley";
    }
    if (eff === 1 || eff === 9040 || (eff >= 100 && eff < 200) || (eff >= 1000 && eff < 2000)) {
        return "is-darley";
    }
    if (eff === 2 || eff === 9041 || (eff >= 200 && eff < 300) || (eff >= 2000 && eff < 3000)) {
        return "is-godolphin";
    }
    if (eff === 3 || eff === 9042 || (eff >= 300 && eff < 400) || (eff >= 3000 && eff < 4000)) {
        return "is-byerley";
    }
    return sid > 0 || eff > 0 ? "is-filled" : "";
}

function renderGrandMastersOverview(gmData) {
    const gm = gmData || {};
    const activeG = Number(gm.active_goddess || 0);
    const levels = Array.isArray(gm.venus_levels) ? gm.venus_levels : [0, 0, 0];
    for (let i = 0; i < 3; i += 1) {
        const lvl = Math.max(0, Math.min(5, Number(levels[i] || 0)));
        const fill = $(`gm-fill-${i}`);
        if (fill) {
            const segs = fill.querySelectorAll(".gm-seg");
            if (segs.length) {
                segs.forEach((seg, idx) => {
                    seg.classList.toggle("is-lit", idx < lvl);
                });
            } else {
                fill.style.width = `${(lvl / 5) * 100}%`;
            }
        }
        const lvlNode = $(`gm-lvl-${i}`);
        if (lvlNode) {
            lvlNode.textContent = `Lv ${lvl}`;
            lvlNode.closest(".gm-point").classList.toggle("has-wisdom", activeG === 9040 + i);
        }
    }

    const byNum = new Map();
    for (const item of gm.pyramid || []) {
        if (item && item.num) {
            byNum.set(Number(item.num), item);
        }
    }

    const gMeta = GODDESS_META[activeG];
    const shortByCls = { "is-darley": "Darley", "is-godolphin": "Godolphin", "is-byerley": "Byerley" };
    const apexCls = !gMeta ? spiritGoddessClass(byNum.get(15)) : "";
    const wisdomBadge = $("gm-wisdom-badge");
    if (wisdomBadge) {
        if (gMeta) {
            wisdomBadge.className = `gm-wisdom-badge ${gMeta.cls}`;
            wisdomBadge.textContent = gMeta.name;
        } else if (apexCls) {
            wisdomBadge.className = apexCls === "is-filled" ? "gm-wisdom-badge" : ("gm-wisdom-badge " + apexCls);
            wisdomBadge.textContent = shortByCls[apexCls] ? (shortByCls[apexCls] + " · Ready") : "Ready";
        } else {
            wisdomBadge.className = "gm-wisdom-badge";
            wisdomBadge.textContent = "None";
        }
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
        let baseCount = 0;
        for (const tile of pyHost.querySelectorAll(".gm-tile")) {
            const num = Number(tile.dataset.slotNum || 0);
            const slot = byNum.get(num);
            const gCls = spiritGoddessClass(slot);
            if (gCls && num >= 1 && num <= 8) baseCount += 1;
            const cls = ["gm-tile", num === 15 ? "is-apex" : "", gCls].filter(Boolean).join(" ");
            if (tile.className !== cls) tile.className = cls;
            const gKey = gCls && gCls !== "is-filled" ? gCls.slice(3) : "";
            if (gKey) {
                if (tile.dataset.goddess !== gKey) tile.dataset.goddess = gKey;
            } else if (tile.dataset.goddess) {
                delete tile.dataset.goddess;
            }
            const goddessName = GODDESS_CLASS_LABEL[gCls] || (gCls === "is-filled" ? "Filled" : "Empty");
            const slotLabel = num === 15
                ? `Apex fragment (${goddessName})`
                : `Fragment ${num} (${goddessName})`;
            if (tile.title !== slotLabel) {
                tile.title = slotLabel;
                tile.setAttribute("aria-label", slotLabel);
            }
        }
        const fragCount = $("fragment-count");
        if (fragCount) {
            fragCount.textContent = baseCount + " / 8";
            fragCount.setAttribute("aria-label", baseCount + " of 8 base fragments");
        }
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

    const useRunnerGm = Boolean(
        runner &&
        Number(runner.scenario_id) === 5 &&
        runnerTurn > 0 &&
        runner.gm &&
        (runner.running || (!(session && session.account_refreshed === true) && runnerTurn >= fallbackTurn) || !(career && career.gm))
    );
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
    const oy = window.getComputedStyle(wrap).overflowY;
    if (oy !== "auto" && oy !== "scroll") {
        wrap.classList.remove("has-more-above", "has-more-below");
        return;
    }
    const hasMoreAbove = wrap.scrollTop > 2;
    const hasMoreBelow = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight > 2;
    wrap.classList.toggle("has-more-above", hasMoreAbove);
    wrap.classList.toggle("has-more-below", hasMoreBelow);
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
    const telemetry = document.querySelector("#turn-log-panel .log-telemetry");
    if (telemetry) {
        let countEl = $("hud-turn-count");
        let sepEl = $("hud-turn-count-sep");
        if (history.length > 0) {
            if (!countEl) {
                countEl = make("span", "sec-meta");
                countEl.id = "hud-turn-count";
                sepEl = make("span", "log-meta-sep", "·");
                sepEl.id = "hud-turn-count-sep";
                sepEl.setAttribute("aria-hidden", "true");
                telemetry.prepend(countEl, sepEl);
            }
            const cntText = `${history.length} ${history.length === 1 ? "turn" : "turns"}`;
            if (countEl.textContent !== cntText) countEl.textContent = cntText;
            countEl.hidden = false;
            if (sepEl) sepEl.hidden = false;
        } else {
            if (countEl) countEl.hidden = true;
            if (sepEl) sepEl.hidden = true;
        }
    }
    const signature = history.map((entry) => `${entry.turn}|${entry.kind}|${entry.action}|${pick(entry.detail, "")}`).join("\n");
    if (signature === state.historySig) {
        return;
    }
    state.historySig = signature;
    const pinned = !wrap || wrap.scrollTop < 16;
    const previousHeight = wrap ? wrap.scrollHeight : 0;
    const mobileAnchored = Boolean(wrap && window.getComputedStyle(wrap).overflowY === "visible" && window.scrollY > 40);
    const docBeforeH = mobileAnchored && document.documentElement ? document.documentElement.scrollHeight : 0;
    body.innerHTML = "";
    if (!history.length) {
        const row = make("tr", "log-empty-row");
        const cell = make("td", null, "No turns recorded yet. Resume the career to log actions.");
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
        let action = sanitizeText(pick(entry.action, ""));
        if (kindStr && action.toLowerCase().startsWith(kindStr.toLowerCase() + " · ")) {
            action = action.slice(kindStr.length + 3).trim();
        }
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
    if (mobileAnchored && document.documentElement) {
        const delta = document.documentElement.scrollHeight - docBeforeH;
        if (delta !== 0) {
            window.scrollBy(0, delta);
        }
    } else if (wrap && !pinned) {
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
        if (banner.textContent !== "") banner.textContent = "";
        return;
    }
    banner.style.display = "flex";
    let nextText = "";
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
        nextText = parts.join(" · ");
    } else if (result.reason === "career_complete") {
        const turn = Number(pick(result.turn, 0));
        nextText = turn > 0 ? `Career complete on turn ${turn}.` : "Career complete.";
    } else {
        const reason = String(result.reason || "Complete").replace(/_/g, " ").trim();
        nextText = reason ? `${reason[0].toUpperCase()}${reason.slice(1)}.` : "Career complete.";
    }
    if (banner.textContent !== nextText) banner.textContent = nextText;
}

function renderError(message) {
    const banner = $("hud-error-banner");
    if (!banner) {
        return;
    }
    if (!message) {
        banner.style.display = "none";
        if (banner.dataset.errSig !== "") {
            banner.dataset.errSig = "";
            banner.replaceChildren();
        }
        return;
    }
    const rawStr = sanitizeText(message);
    const needsKeyBtn = isBrainAuthError({ message: rawStr });
    const clean = formatUmaError(rawStr);
    const sig = clean + "|" + (needsKeyBtn ? "1" : "0");
    banner.style.display = "block";
    if (banner.dataset.errSig !== sig) {
        banner.dataset.errSig = sig;
        if (needsKeyBtn) {
            banner.replaceChildren(document.createTextNode(clean + " "));
            const btn = make("button", "text-btn exec-status-action", "Set key");
            btn.type = "button";
            btn.addEventListener("click", (event) => {
                if (event) event.stopPropagation();
                openKeyPopover(Boolean(event && event.detail > 0));
            });
            banner.append(btn);
        } else {
            banner.textContent = clean;
        }
    }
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

function abortQrPoll() {
    if (state.qrAbort) {
        try {
            state.qrAbort.abort();
        } catch (_e) {
        }
        state.qrAbort = null;
    }
    state.qrPollSeq = 0;
}

function abortCredPoll() {
    if (state.credAbort) {
        try {
            state.credAbort.abort();
        } catch (_e) {
        }
        state.credAbort = null;
    }
    state.credPollSeq = 0;
}

function resetPasswordToggle() {
    const passInput = $("steam-pass-input");
    const passToggle = $("steam-pass-toggle");
    if (passInput) {
        passInput.type = "password";
    }
    if (passToggle) {
        passToggle.textContent = "Show";
        passToggle.setAttribute("aria-label", "Show password");
        passToggle.setAttribute("aria-pressed", "false");
    }
}

function focusCredentialsRecoveryField() {
    const userInput = $("steam-user-input");
    const passInput = $("steam-pass-input");
    if (userInput && userInput.value.trim() && passInput) {
        passInput.focus({ preventScroll: true });
        if (typeof passInput.select === "function") passInput.select();
    } else if (userInput) {
        userInput.focus({ preventScroll: true });
        if (typeof userInput.select === "function") userInput.select();
    }
}

function syncLoginKeyboardState() {
    const book = $("login-book");
    if (!book) return;
    const isPreLogin = Boolean(document.body && document.body.classList.contains("pre-login"));
    const vv = window.visualViewport;
    const isCompact = window.innerWidth <= 960 || isCoarsePointer();
    if (!isPreLogin || !isCompact) {
        book.classList.remove("is-kb-open");
        return;
    }
    const active = document.activeElement;
    const focused = Boolean(active && book.contains(active) && (active.tagName === "INPUT" || active.tagName === "TEXTAREA"));
    const curH = vv ? vv.height : window.innerHeight;
    const landscape = window.innerWidth > window.innerHeight;
    if (!focused) {
        if (state.loginBaseLandscape !== landscape || curH > state.loginBaseHeight) {
            state.loginBaseLandscape = landscape;
            state.loginBaseHeight = curH;
        }
        if (state.loginBtnPointerActive) {
            return;
        }
        book.classList.remove("is-kb-open");
        return;
    }
    if (state.loginBaseLandscape !== landscape || !state.loginBaseHeight) {
        state.loginBaseLandscape = landscape;
        state.loginBaseHeight = Math.max(curH, window.innerHeight);
    }
    const kbOpen = Boolean(curH < state.loginBaseHeight * 0.78 || (landscape ? curH <= 300 : (curH <= 460 || window.innerHeight <= 460)));
    book.classList.toggle("is-kb-open", kbOpen);
}

async function startQr(manual, opts) {
    if (state.authConnecting) {
        return;
    }
    const preserveError = Boolean(opts && opts.preserveError);
    if (manual) {
        state.qrRetries = 0;
    }
    abortQrPoll();
    const seq = ++state.authSeq;
    clearTimeout(state.qrTimer);
    state.qrStartInFlight = true;
    const refreshBtn = $("qr-refresh-btn");
    if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.textContent = "Refreshing...";
    }
    setQrHint(QR_HINT_IDLE);
    const box = $("qr-svg-box");
    if (box) {
        box.replaceChildren(make("div", "qr-placeholder", "Loading QR..."));
    }
    if (!preserveError) {
        showAuthError("");
    }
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
        if ((error && error.aborted) || seq !== state.authSeq) {
            return;
        }
        state.qrActive = false;
        state.qrRetries += 1;
        showAuthError(error);
        if (state.qrRetries <= 3) {
            if (box) {
                box.replaceChildren(make("div", "qr-placeholder", "Retrying QR..."));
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
            if (refreshBtn) {
                refreshBtn.textContent = "Refresh QR";
                if (!state.authConnecting) {
                    refreshBtn.disabled = false;
                }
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
        "guard-mode-toggle",
        "guard-poll-retry-btn",
        "cred-login-btn",
        "guard-verify-btn",
        "steam-user-input",
        "steam-pass-input",
        "steam-pass-toggle",
        "steam-guard-input",
        "auth-retry-finalize-btn",
        "auth-finalize-back-btn",
    ];
    for (const id of ids) {
        const el = $(id);
        if (el) {
            el.disabled = state.authConnecting;
        }
    }
    const retryFinBtn = $("auth-retry-finalize-btn");
    if (state.authConnecting) {
        showAuthError("");
        const text = label || "Connecting to Umamusume";
        const finPanel = $("finalize-retry-panel");
        const qrPanel = $("qr-panel");
        const guardPanel = $("guard-panel");
        if (finPanel && !finPanel.hidden) {
            if (retryFinBtn) retryFinBtn.textContent = "Connecting...";
        } else if (qrPanel && !qrPanel.hidden) {
            setQrHint(text, { animated: true, connecting: true });
        } else if (guardPanel && !guardPanel.hidden) {
            const promptNode = $("guard-prompt");
            const codeField = $("guard-code-field");
            const verifyBtn = $("guard-verify-btn");
            const pollRetryBtn = $("guard-poll-retry-btn");
            const modeToggle = $("guard-mode-toggle");
            if (promptNode) {
                promptNode.textContent = "Steam approved.";
            }
            if (codeField) {
                codeField.hidden = true;
            }
            if (verifyBtn) {
                verifyBtn.hidden = true;
            }
            if (pollRetryBtn) {
                pollRetryBtn.hidden = true;
            }
            if (modeToggle) {
                modeToggle.hidden = true;
            }
            setGuardStatus(text, { animated: true, connecting: true, visible: true });
        } else {
            const loginBtn = $("cred-login-btn");
            if (loginBtn) {
                loginBtn.textContent = "Connecting...";
            }
        }
    } else {
        const qrPanel = $("qr-panel");
        if (qrPanel && !qrPanel.hidden && !state.pendingFinalize) {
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
        if (retryFinBtn) {
            retryFinBtn.textContent = "Retry connection";
        }
    }
}

function hideFinalizeRetryPanel() {
    state.pendingFinalize = false;
    const finPanel = $("finalize-retry-panel");
    if (finPanel) {
        finPanel.hidden = true;
    }
}

function showFinalizeRetryPanel(error) {
    state.pendingFinalize = true;
    const box = $("qr-svg-box");
    if (box) {
        box.replaceChildren();
    }
    const tabs = $("auth-mode-tabs");
    const credPanel = $("credentials-panel");
    const qrPanel = $("qr-panel");
    const bootBtn = $("boot-retry-btn");
    const finPanel = $("finalize-retry-panel");
    if (tabs) tabs.hidden = true;
    if (credPanel) credPanel.hidden = true;
    if (qrPanel) qrPanel.hidden = true;
    if (bootBtn) bootBtn.hidden = true;
    if (finPanel) finPanel.hidden = false;
    setAuthConnecting(false);
    syncAuthErrorSlot("auth-error-slot-finalize");
    showAuthError(error || "Could not finish signing in. Try again.");
    const retryBtn = $("auth-retry-finalize-btn");
    if (retryBtn) {
        retryBtn.focus({ preventScroll: true });
    }
}

async function finalizeApprovedLogin(response, seq) {
    if (seq !== undefined && seq !== state.authSeq) {
        return;
    }
    if (!state.pendingFinalize) {
        state.pendingFinalizeFrom = state.authTab || "qr";
    }
    state.qrActive = false;
    state.credPollActive = false;
    clearTimeout(state.qrTimer);
    clearTimeout(state.credTimer);
    abortQrPoll();
    abortCredPoll();
    setAuthConnecting(true, "Connecting to Umamusume");
    try {
        let finalRes = response;
        if (response && response.status === "steam_approved") {
            finalRes = await api("/api/auth/finalize", "POST", {}, 60000);
        }
        await completeSteamApproval(finalRes);
    } catch (error) {
        if (response && response.status === "steam_approved") {
            showFinalizeRetryPanel(error);
            return;
        }
        const credPanel = $("credentials-panel");
        if (credPanel && !credPanel.hidden) {
            resetCredentialsUi();
        } else {
            setAuthConnecting(false);
        }
        showAuthError(error);
    }
}

async function completeSteamApproval(response) {
    state.authSeq += 1;
    state.qrActive = false;
    state.credPollActive = false;
    state.pendingFinalize = false;
    state.pendingFinalizeFrom = "";
    clearTimeout(state.qrTimer);
    clearTimeout(state.credTimer);
    abortQrPoll();
    abortCredPoll();
    hideFinalizeRetryPanel();
    const box = $("qr-svg-box");
    if (box) {
        box.replaceChildren();
    }
    const passInput = $("steam-pass-input");
    if (passInput) {
        passInput.value = "";
    }
    resetPasswordToggle();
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

function setAuthTab(tab, triggerQr, opts) {
    if (state.authConnecting || state.credStartInFlight) {
        return;
    }
    const options = opts || {};
    const preserveError = Boolean(options.preserveError);
    hideFinalizeRetryPanel();
    const bootBtn = $("boot-retry-btn");
    if (bootBtn) bootBtn.hidden = true;
    const hasPwd = Boolean(state.session && state.session.password_auth);
    const chosen = hasPwd && tab === "credentials" ? "credentials" : "qr";
    const changed = state.authTab !== chosen;
    state.authTab = chosen;
    if (chosen === "qr") {
        const guardPanel = $("guard-panel");
        if (state.credPollActive || state.guardCodeInFlight || (guardPanel && !guardPanel.hidden)) {
            resetCredentialsUi({ preserveError });
        }
    } else if (changed || state.qrActive || state.qrStartInFlight) {
        state.authSeq += 1;
        state.qrActive = false;
        state.qrStartInFlight = false;
        clearTimeout(state.qrTimer);
        abortQrPoll();
        const rf = $("qr-refresh-btn");
        if (rf) {
            rf.textContent = "Refresh QR";
            if (!state.authConnecting) {
                rf.disabled = false;
            }
        }
    }
    const tabs = $("auth-mode-tabs");
    const credPanel = $("credentials-panel");
    const qrPanel = $("qr-panel");
    const credBtn = $("auth-tab-credentials");
    const qrBtn = $("auth-tab-qr");
    const guardPanel = $("guard-panel");
    const guardOpen = Boolean(chosen === "credentials" && guardPanel && !guardPanel.hidden);
    if (tabs) {
        tabs.hidden = !hasPwd || guardOpen;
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
        credBtn.setAttribute("aria-selected", String(credOn));
        credBtn.tabIndex = credOn ? 0 : -1;
        qrBtn.classList.toggle("is-active", !credOn);
        qrBtn.classList.remove("btn-brass", "btn-quiet");
        qrBtn.setAttribute("aria-selected", String(!credOn));
        qrBtn.tabIndex = !credOn ? 0 : -1;
    }
    syncAuthErrorSlot();
    if (!preserveError) {
        showAuthError("");
    }
    setCredentialsInvalid(false, false);
    setGuardInvalid(false);
    if (chosen === "qr" && triggerQr && !state.qrActive && !state.qrStartInFlight) {
        startQr(false, { preserveError });
    }
    if (chosen === "credentials" && options.focusInput && !guardOpen) {
        const userInput = $("steam-user-input");
        const passInput = $("steam-pass-input");
        if (userInput && !userInput.value.trim()) {
            userInput.focus({ preventScroll: true });
        } else if (passInput) {
            passInput.focus({ preventScroll: true });
        }
    }
    syncLoginKeyboardState();
}

function resetCredentialsUi(opts) {
    const preserveError = Boolean(opts && opts.preserveError);
    state.authSeq += 1;
    state.credPollActive = false;
    state.credStartInFlight = false;
    state.guardCodeInFlight = false;
    state.authConnecting = false;
    state.guardTypes = [];
    state.guardHint = "";
    state.guardMode = "push";
    clearTimeout(state.credTimer);
    abortCredPoll();
    hideFinalizeRetryPanel();
    setAuthConnecting(false);
    resetPasswordToggle();
    const tabs = $("auth-mode-tabs");
    const hasPwd = Boolean(state.session && state.session.password_auth);
    if (tabs) {
        tabs.hidden = !hasPwd;
    }
    const credForm = $("credentials-form");
    const guardPanel = $("guard-panel");
    const guardInput = $("steam-guard-input");
    const guardBtn = $("guard-verify-btn");
    const guardResetBtn = $("guard-reset-btn");
    const guardModeToggle = $("guard-mode-toggle");
    const guardPollRetry = $("guard-poll-retry-btn");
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
        guardBtn.hidden = false;
        guardBtn.textContent = "Verify";
    }
    if (guardResetBtn) {
        guardResetBtn.disabled = false;
        guardResetBtn.textContent = "Back";
    }
    if (guardModeToggle) {
        guardModeToggle.hidden = true;
        guardModeToggle.disabled = false;
    }
    if (guardPollRetry) {
        guardPollRetry.hidden = true;
        guardPollRetry.disabled = false;
    }
    if (loginBtn) {
        loginBtn.disabled = false;
        loginBtn.textContent = "Sign in";
    }
    syncAuthErrorSlot();
    if (!preserveError) {
        showAuthError("");
    }
}

function applyGuardMode(mode) {
    const types = Array.isArray(state.guardTypes) ? state.guardTypes : [];
    const allowsPush = types.includes("device_confirm") || types.includes("email_confirm");
    const allowsCode = types.includes("device_code") || types.includes("email_code") || types.length === 0;
    const nextMode = mode === "push" && allowsPush ? "push" : "code";
    state.guardMode = nextMode;
    const codeField = $("guard-code-field");
    const verifyBtn = $("guard-verify-btn");
    const resetBtn = $("guard-reset-btn");
    const pollRetryBtn = $("guard-poll-retry-btn");
    const modeToggle = $("guard-mode-toggle");
    const promptNode = $("guard-prompt");
    const guardInput = $("steam-guard-input");
    const userLabel = state.guardUser ? sanitizeText(state.guardUser) : "";
    showAuthError("");
    setGuardInvalid(false);
    syncAuthErrorSlot("auth-error-slot-guard");
    if (nextMode === "push") {
        if (codeField) codeField.hidden = true;
        if (verifyBtn) {
            verifyBtn.hidden = true;
            verifyBtn.disabled = false;
            verifyBtn.textContent = "Verify";
        }
        if (pollRetryBtn) {
            pollRetryBtn.hidden = true;
            pollRetryBtn.disabled = false;
        }
        if (resetBtn) {
            resetBtn.disabled = false;
            resetBtn.textContent = "Back to sign in";
        }
        if (promptNode) {
            if (types.includes("device_confirm")) {
                promptNode.textContent = userLabel
                    ? ("Approve sign-in for " + userLabel + " using the Steam Mobile app.")
                    : "Approve this sign-in using the Steam Mobile app.";
            } else {
                promptNode.textContent = userLabel
                    ? ("Approve sign-in for " + userLabel + " using the confirmation link in your email.")
                    : "Open the confirmation link in your email.";
            }
        }
        if (modeToggle) {
            modeToggle.hidden = !allowsCode;
            modeToggle.disabled = false;
            modeToggle.textContent = "Use code instead";
        }
        abortCredPoll();
        clearTimeout(state.credTimer);
        state.authSeq += 1;
        state.credPollActive = true;
        state.credRetries = 0;
        setGuardStatus("Waiting for approval", { animated: true, visible: true });
        scheduleCredPoll(state.credInterval);
    } else {
        state.credPollActive = false;
        clearTimeout(state.credTimer);
        abortCredPoll();
        state.authSeq += 1;
        if (codeField) codeField.hidden = false;
        if (verifyBtn) {
            verifyBtn.hidden = false;
            verifyBtn.disabled = false;
            verifyBtn.textContent = "Verify";
        }
        if (pollRetryBtn) {
            pollRetryBtn.hidden = true;
            pollRetryBtn.disabled = false;
        }
        if (resetBtn) {
            resetBtn.disabled = false;
            resetBtn.textContent = "Back";
        }
        setGuardStatus("", { visible: false });
        if (promptNode) {
            if (types.includes("email_code")) {
                if (state.guardHint) {
                    promptNode.textContent = userLabel
                        ? ("Enter the code sent to " + state.guardHint + " for " + userLabel + ".")
                        : ("Enter the code sent to " + state.guardHint + ".");
                } else {
                    promptNode.textContent = userLabel
                        ? ("Enter the email code for " + userLabel + ".")
                        : "Enter the code sent to your email.";
                }
            } else {
                promptNode.textContent = userLabel
                    ? ("Enter the code from Steam Mobile for " + userLabel + ".")
                    : "Enter the code from Steam Mobile.";
            }
        }
        if (modeToggle) {
            modeToggle.hidden = !allowsPush;
            modeToggle.disabled = false;
            modeToggle.textContent = "Wait for approval";
        }
        if (guardInput) {
            guardInput.disabled = false;
            guardInput.focus({ preventScroll: true });
        }
    }
    syncLoginKeyboardState();
}

function renderGuardChallenge(res) {
    state.guardTypes = Array.isArray(res.guard_types) ? res.guard_types.slice() : [];
    state.guardHint = res.hint ? String(res.hint) : "";
    state.credInterval = nextPollDelaySec(res.interval, false);
    const tabs = $("auth-mode-tabs");
    const credForm = $("credentials-form");
    const guardPanel = $("guard-panel");
    const guardInput = $("steam-guard-input");
    hideFinalizeRetryPanel();
    if (tabs) {
        tabs.hidden = true;
    }
    if (credForm) {
        credForm.hidden = true;
    }
    if (guardPanel) {
        guardPanel.hidden = false;
    }
    if (guardInput) {
        guardInput.value = "";
        guardInput.disabled = false;
    }
    const allowsPush = state.guardTypes.includes("device_confirm") || state.guardTypes.includes("email_confirm");
    applyGuardMode(allowsPush ? "push" : "code");
}

function scheduleCredPoll(seconds) {
    clearTimeout(state.credTimer);
    state.credTimer = setTimeout(pollCredentials, Math.max(1, seconds) * 1000);
}

async function pollCredentials() {
    if (!state.credPollActive) {
        return;
    }
    const seq = state.authSeq;
    if (state.credPollSeq === seq) {
        return;
    }
    abortCredPoll();
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    state.credAbort = controller;
    state.credPollSeq = seq;
    try {
        const res = await api("/api/auth/credentials/poll", "POST", { defer_login: true }, 30000, controller ? controller.signal : null);
        if (seq !== state.authSeq) {
            return;
        }
        showAuthError("");
        if (res.status === "steam_approved" || res.status === "approved" || res.logged_in === true) {
            await finalizeApprovedLogin(res, seq);
            return;
        }
        if (String(res.status || "").toLowerCase() === "expired") {
            resetCredentialsUi();
            showAuthError("Session expired. Sign in again.");
            focusCredentialsRecoveryField();
            return;
        }
        if (res.had_remote_interaction === true) {
            setGuardStatus("Confirming sign-in", { animated: true, visible: true });
        }
        state.credInterval = nextPollDelaySec(res.interval, res.had_remote_interaction === true);
        state.credRetries = 0;
        scheduleCredPoll(state.credInterval);
    } catch (error) {
        if ((error && error.aborted) || seq !== state.authSeq) {
            return;
        }
        const msg = String((error && error.message) || "");
        if ((error && error.status === 400) || /(expired|no active|invalid.*session)/i.test(msg)) {
            resetCredentialsUi();
            showAuthError("Session expired. Sign in again.");
            focusCredentialsRecoveryField();
            return;
        }
        state.credRetries += 1;
        showAuthError(error);
        if (state.credRetries > 3) {
            state.credPollActive = false;
            setGuardStatus("", { visible: false });
            const pollRetryBtn = $("guard-poll-retry-btn");
            if (pollRetryBtn && !state.authConnecting) {
                pollRetryBtn.hidden = false;
                pollRetryBtn.disabled = false;
            }
            const modeToggle = $("guard-mode-toggle");
            const types = Array.isArray(state.guardTypes) ? state.guardTypes : [];
            const allowsCode = types.includes("device_code") || types.includes("email_code") || types.length === 0;
            if (modeToggle && !state.authConnecting) {
                modeToggle.hidden = !allowsCode;
                modeToggle.disabled = false;
            }
            return;
        }
        scheduleCredPoll(Math.max(3, state.credInterval * state.credRetries));
    } finally {
        if (state.credAbort === controller) {
            state.credAbort = null;
        }
        if (state.credPollSeq === seq) {
            state.credPollSeq = 0;
        }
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
    const passToggle = $("steam-pass-toggle");
    const btn = $("cred-login-btn");
    const credTab = $("auth-tab-credentials");
    const qrTab = $("auth-tab-qr");
    const username = userInput ? userInput.value.trim() : "";
    const password = passInput ? passInput.value : "";
    if (!username || !password) {
        const missingMsg = !username && !password
            ? "Enter your Steam username and password."
            : (!username ? "Enter your Steam username." : "Enter your password.");
        showAuthError(missingMsg);
        setCredentialsInvalid(!username, !password);
        if (!username && userInput) {
            userInput.focus();
        } else if (!password && passInput) {
            passInput.focus();
        }
        return;
    }
    state.guardUser = username;
    resetPasswordToggle();
    showAuthError("");
    setCredentialsInvalid(false, false);
    abortCredPoll();
    const seq = ++state.authSeq;
    state.credStartInFlight = true;
    let shouldRefocus = false;
    if (credForm) {
        credForm.setAttribute("aria-busy", "true");
    }
    for (const el of [credTab, qrTab, userInput, passInput, passToggle, btn]) {
        if (el) el.disabled = true;
    }
    if (btn) {
        btn.textContent = "Signing in...";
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
        if ((error && error.aborted) || seq !== state.authSeq) {
            return;
        }
        showAuthError(error);
        setCredentialsInvalid(true, true);
        shouldRefocus = true;
    } finally {
        state.credStartInFlight = false;
        if (credForm) {
            credForm.removeAttribute("aria-busy");
        }
        if (!state.authConnecting) {
            for (const el of [credTab, qrTab, userInput, passInput, passToggle, btn]) {
                if (el) el.disabled = false;
            }
            if (btn) {
                btn.textContent = "Sign in";
            }
            if (shouldRefocus) {
                focusCredentialsRecoveryField();
            }
        }
    }
}

async function submitGuardCode(event) {
    if (event) {
        event.preventDefault();
    }
    if (state.guardCodeInFlight || state.authConnecting || state.guardMode !== "code") {
        return;
    }
    const guardForm = $("guard-panel");
    const input = $("steam-guard-input");
    const btn = $("guard-verify-btn");
    const modeToggle = $("guard-mode-toggle");
    const code = input ? input.value.replace(/\s+/g, "").toUpperCase() : "";
    if (input) {
        input.value = code;
    }
    if (!code) {
        showAuthError("Enter your Steam Guard code.");
        setGuardInvalid(true);
        if (input) input.focus();
        return;
    }
    showAuthError("");
    setGuardInvalid(false);
    abortCredPoll();
    state.credPollActive = false;
    clearTimeout(state.credTimer);
    const seq = ++state.authSeq;
    state.guardCodeInFlight = true;
    let shouldRefocusGuard = false;
    if (guardForm) {
        guardForm.setAttribute("aria-busy", "true");
    }
    if (input) {
        input.disabled = true;
    }
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Verifying...";
    }
    if (modeToggle) {
        modeToggle.disabled = true;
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
        if ((error && error.aborted) || seq !== state.authSeq) {
            return;
        }
        const msg = String((error && error.message) || "");
        const isExpired = Boolean((error && error.resultCode === 27) || /(expired|no active|invalid.*session|not.*active)/i.test(msg));
        if (isExpired) {
            resetCredentialsUi();
            showAuthError("Session expired. Sign in again.");
            focusCredentialsRecoveryField();
            return;
        }
        showAuthError(error);
        setGuardInvalid(true);
        shouldRefocusGuard = true;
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
            if (modeToggle) {
                modeToggle.disabled = false;
            }
            if (shouldRefocusGuard && input && !input.hidden) {
                input.focus({ preventScroll: true });
                if (typeof input.select === "function") input.select();
            }
        }
    }
}

async function pollQr() {
    if (!state.qrActive) {
        return;
    }
    const seq = state.authSeq;
    if (state.qrPollSeq === seq) {
        return;
    }
    abortQrPoll();
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    state.qrAbort = controller;
    state.qrPollSeq = seq;
    try {
        const response = await api("/api/auth/qr/poll", "POST", { defer_login: true }, 120000, controller ? controller.signal : null);
        if (seq !== state.authSeq) {
            return;
        }
        showAuthError("");
        if (response.status === "steam_approved" || response.status === "approved" || response.logged_in === true) {
            await finalizeApprovedLogin(response, seq);
            return;
        }
        const qrState = String(response.status || "pending").toLowerCase();
        if (qrState === "expired" || qrState === "refused") {
            state.qrActive = false;
            clearTimeout(state.qrTimer);
            const box = $("qr-svg-box");
            if (box) {
                box.replaceChildren(make("div", "qr-placeholder", qrState === "refused" ? "Sign-in declined" : "QR expired"));
            }
            setQrHint(qrState === "refused" ? "Sign-in declined, refreshing" : "QR expired, refreshing", { animated: true });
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
        if ((error && error.aborted) || seq !== state.authSeq) {
            return;
        }
        state.qrRetries += 1;
        if (state.qrRetries > 3) {
            state.qrActive = false;
            const box = $("qr-svg-box");
            if (box) {
                box.replaceChildren(make("div", "qr-placeholder", "QR unavailable"));
            }
            showAuthError(error);
            setQrHint("QR unavailable");
            return;
        }
        showAuthError(error);
        scheduleQrPoll(state.qrInterval * state.qrRetries);
    } finally {
        if (state.qrAbort === controller) {
            state.qrAbort = null;
        }
        if (state.qrPollSeq === seq) {
            state.qrPollSeq = 0;
        }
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
        logoutBtn.textContent = "Logging out...";
    }
    state.authSeq += 1;
    state.qrActive = false;
    state.qrStartInFlight = false;
    state.credPollActive = false;
    state.pendingFinalize = false;
    state.pendingFinalizeFrom = "";
    clearTimeout(state.qrTimer);
    clearTimeout(state.credTimer);
    abortQrPoll();
    abortCredPoll();
    closeUtilitiesPicker();
    closeUpdatePopover(false);
    if (!isUpdateBusy()) {
        state.updateAwaitingPermission = false;
        state.updateResumePollUntil = 0;
        clearUpdatePollTimer();
    }
    const passInput = $("steam-pass-input");
    if (passInput) {
        passInput.value = "";
    }
    resetPasswordToggle();
    resetCredentialsUi();
    try {
        await api("/api/logout", "POST", {});
        bumpSessionEpoch();
        saveSteamToken("");
        saveBrainKey("");
        saveDeviceState(null);
        const keyInput = $("key-input");
        if (keyInput) {
            keyInput.value = "";
            keyInput.removeAttribute("aria-invalid");
        }
        resetKeyRevealToggle();
        clearDelayFeedback();
        state.careerStopRequested = false;
        state.userPickedParentYear = false;
        state.suppressNextSkillSuggest = false;
        state.parentModeScrollAnchor = null;
        const fFilt = $("parent-folio-filters");
        if (fFilt) fFilt.style.minHeight = "";
        state.goddessFilterLocked = "";
        if (document.body) {
            delete document.body.dataset.goddessHover;
            delete document.body.dataset.inPlanner;
        }
        document.querySelectorAll(".gm-point").forEach((pt) => {
            pt.setAttribute("aria-pressed", "false");
            pt.classList.remove("is-filter-locked");
        });
        clearTimeout(state.topbarCopyTimer);
        state.topbarCopyTimer = null;
        clearTimeout(state.utilCopyTimer);
        state.utilCopyTimer = null;
        renderTrainerIdentity(null);
        state.keyError = "";
        state.keyNotice = "";
        state.keyEditorOpen = false;
        state.keyPromptDismissed = false;
        setFeedback("key-feedback", "", "");
        state.parentSaveError = "";
        state.parentConfirmedConfig = null;
        state.parentCalRenderSig = "";
        state.parentEventsError = "";
        state.parentEventsLockedMemo = null;
        state.cmConfig = null;
        state.cmConfirmedConfig = null;
        state.pendingCmMode = null;
        state.mateQuery = "";
        state.utilitiesFolio = "ledger";
        state.utilVetRefreshing = false;
        state.utilRefreshSeq += 1;
        clearTimeout(state.utilRefreshFlashTimer);
        state.utilRefreshFlashTimer = null;
        state.dailiesUiError = "";
        state.dailiesStarting = false;
        state.dailiesStopping = false;
        state.dailiesRunTotal = 0;
        state.dailiesReconnecting = false;
        setBanner("util-account-feedback", "", "");
        setBanner("util-dailies-error", "", "");
        const utilRefreshBtn = $("util-account-refresh-btn");
        if (utilRefreshBtn) {
            delete utilRefreshBtn.dataset.refreshedTitle;
            utilRefreshBtn.title = "";
            utilRefreshBtn.textContent = "Refresh";
            utilRefreshBtn.classList.remove("is-loading");
            utilRefreshBtn.removeAttribute("aria-busy");
        }
        state.lastTrainee = null;
        state.lastRaceSummarySig = "";
        state.lastCharaSubSig = "";
        state.lastAccountStripSig = "";
        state.lastFreshRefreshAt = 0;
        state.retryNotBeforeAt = 0;
        syncRetryCooldownTimer();
        syncReconnectTimer();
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
            showAuthError(error);
        }
    } finally {
        state.loggingOut = false;
        if (logoutBtn) {
            logoutBtn.disabled = false;
            setInlineConfirmLabels(logoutBtn, "Log out", "Confirm?", "", "Confirm log out");
        }
    }
}

async function saveKey() {
    if (state.savingKey) {
        return;
    }
    const input = $("key-input");
    const revealBtn = $("key-reveal-btn");
    const saveBtn = $("key-save-btn");
    const recheckBtn = $("key-recheck-btn");
    const key = input ? input.value.trim() : "";
    if (!key) {
        return;
    }
    state.savingKey = true;
    state.keyError = "";
    state.keyNotice = "";
    let failed = false;
    if (input) {
        input.disabled = true;
        input.removeAttribute("aria-invalid");
    }
    if (revealBtn) revealBtn.disabled = true;
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";
    }
    if (recheckBtn) recheckBtn.disabled = true;
    setFeedback("key-feedback", "Saving...", "");
    try {
        await api("/api/config/brain", "POST", { api_key: key });
        bumpSessionEpoch();
        saveBrainKey(key);
        if (input) {
            input.value = "";
            input.removeAttribute("aria-invalid");
        }
        resetKeyRevealToggle();
        state.keyError = "";
        state.keyNotice = "";
        state.savingKey = false;
        if (input) input.disabled = false;
        if (revealBtn) revealBtn.disabled = false;
        if (saveBtn) saveBtn.textContent = "Save";
        closeKeyPopover(true);
        await refreshSession();
    } catch (error) {
        failed = true;
        state.keyError = formatKeyError(error);
        state.keyNotice = "";
        if (input) {
            input.setAttribute("aria-invalid", "true");
        }
    } finally {
        state.savingKey = false;
        if (input) input.disabled = false;
        if (revealBtn) revealBtn.disabled = false;
        if (saveBtn) saveBtn.textContent = "Save";
        renderKeyStatus(state.session);
        updateCareerStatusLine(state.session);
        updateCareerControls();
        if (failed && input) {
            input.focus({ preventScroll: true });
        }
    }
}

async function recheckKeyStatus() {
    if (state.recheckingKey || state.savingKey) {
        return;
    }
    const recheckBtn = $("key-recheck-btn");
    let invalidAuth = false;
    state.recheckingKey = true;
    state.keyError = "";
    state.keyNotice = "";
    if (recheckBtn) {
        recheckBtn.disabled = true;
        recheckBtn.textContent = "Checking...";
    }
    setFeedback("key-feedback", "Checking connection...", "");
    try {
        const savedKey = readBrainKey();
        if (savedKey) {
            await api("/api/config/brain", "POST", { api_key: savedKey });
            bumpSessionEpoch();
            await refreshSession(false);
        } else {
            await refreshSession(false);
        }
        const brain = (state.session && state.session.brain) || {};
        if (brain.online) {
            state.keyError = "";
            state.keyNotice = "";
            if (state.keyEditorOpen) {
                state.recheckingKey = false;
                if (recheckBtn) recheckBtn.textContent = "Recheck";
                closeKeyPopover(true);
                return;
            }
        } else {
            state.keyError = "Still unreachable.";
        }
    } catch (error) {
        if (isBrainAuthError(error)) {
            invalidAuth = true;
            saveBrainKey("");
            state.keyError = "Invalid or revoked API key.";
            const inp = $("key-input");
            if (inp) inp.setAttribute("aria-invalid", "true");
        } else {
            state.keyError = formatKeyError(error) || "Still unreachable.";
        }
    } finally {
        state.recheckingKey = false;
        if (recheckBtn) recheckBtn.textContent = "Recheck";
        renderKeyStatus(state.session);
        updateCareerStatusLine(state.session);
        updateCareerControls();
        syncReconnectTimer();
        const editor = $("keybar-editor") || $("key-popover");
        if (editor && !editor.hidden) {
            if (invalidAuth) {
                const inp = $("key-input");
                if (inp && !inp.disabled) {
                    inp.focus({ preventScroll: true });
                    if (typeof inp.select === "function") inp.select();
                }
            } else if (recheckBtn && !recheckBtn.hidden && !recheckBtn.disabled) {
                recheckBtn.focus({ preventScroll: true });
            }
        }
    }
}

function formatHhMm(dateObj) {
    const d = dateObj || new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
}

async function refreshCareer(opts) {
    const options = opts && typeof opts === "object" ? opts : {};
    const fallbackError = options.fallbackError || STATUS_REFRESH_FAILED;
    const silentCareerStatus = Boolean(options.silentCareerStatus);
    const manual = Boolean(options.manual);
    if (!state.session || !state.session.logged_in) {
        return { ok: false, skipped: "logged_out" };
    }
    if (state.careerRefreshing || state.careerStarting || state.careerStopping || state.dailiesPending) {
        return { ok: false, skipped: "busy" };
    }
    if ((state.session.runner && state.session.runner.running) || (state.session.dailies && state.session.dailies.running)) {
        return { ok: false, skipped: "running" };
    }
    const prevCareer = activeCareerInfo(state.session);
    const prevKey = `${prevCareer ? prevCareer.single_mode_chara_id : ""}|${prevCareer ? prevCareer.turn : 0}|${state.session.runner ? state.session.runner.turn : 0}`;
    state.careerRefreshing = true;
    clearTimeout(state.careerRefreshFlashTimer);
    state.careerRefreshFlashTimer = null;
    state.careerRefreshFlashText = "";
    updateCareerControls();
    try {
        const session = await refreshSession(true);
        if (!session || !session.logged_in) {
            return { ok: false, skipped: "logged_out" };
        }
        if ((session.runner && session.runner.running) || (session.dailies && session.dailies.running)) {
            return { ok: false, skipped: "running" };
        }
        if (session.account_refreshed === false) {
            const retrySec = Number(session.retry_after_seconds || 0);
            const errMsg = retrySec > 0
                ? `Try again in ${Math.ceil(retrySec)}s.`
                : (session.refresh_error ? formatUmaError(String(session.refresh_error)) : fallbackError);
            if (!silentCareerStatus && !state.disconnected) {
                setStatus(errMsg, "error", "refresh_error");
            }
            return { ok: false, error: errMsg };
        }
        if (manual) {
            const nextCareer = activeCareerInfo(session);
            const nextKey = `${nextCareer ? nextCareer.single_mode_chara_id : ""}|${nextCareer ? nextCareer.turn : 0}|${session.runner ? session.runner.turn : 0}`;
            const refreshBtn = $("refresh-career-btn");
            if (refreshBtn) {
                refreshBtn.dataset.refreshedTitle = `Refreshed ${formatHhMm()}`;
            }
            state.careerRefreshFlashText = "Synced";
            clearTimeout(state.careerRefreshFlashTimer);
            state.careerRefreshFlashTimer = setTimeout(() => {
                state.careerRefreshFlashTimer = null;
                state.careerRefreshFlashText = "";
                updateCareerControls();
            }, 1800);
        }
        return { ok: true };
    } catch (error) {
        const errMsg = (error && error.message) ? formatUmaError(error.message) : fallbackError;
        if (!silentCareerStatus && !state.disconnected) {
            setStatus(errMsg, "error", "refresh_error");
        }
        return { ok: false, error: errMsg };
    } finally {
        state.careerRefreshing = false;
        updateCareerControls();
    }
}

async function startCareer() {
    if (typeof flushParentExtraInput === "function") {
        flushParentExtraInput();
    }

    if (typeof closeUtilitiesPicker === "function") {
        closeUtilitiesPicker();
    }
    if (state.careerStarting || state.careerStopping || state.careerRefreshing || state.dailiesPending ||
        (state.dailies && state.dailies.running) ||
        (state.session && state.session.runner && state.session.runner.running) ||
        !activeCareerMatchesSelection(state.session) ||
        isSelectedModeBrainUnavailable(state.session) ||
        state.delayInvalid ||
        state.loopInvalid) {
        return;
    }
    state.careerStarting = true;
    const errBanner = $("hud-error-banner");
    if (errBanner && errBanner.style.display !== "none" && errBanner.textContent.trim()) {
        errBanner.dataset.retrying = "1";
    }
    updateCareerControls();
    renderGrimoireNav(state.session);
    renderParentPanel(state.session);
    renderCmPanel(state.session);
    try {
        if (state.settingWrites.size) await Promise.all(state.settingWrites.values());
        if (!state.session || !state.session.logged_in ||
            (state.session.runner && state.session.runner.running) ||
            (state.dailies && state.dailies.running) ||
            !activeCareerMatchesSelection(state.session) ||
            isSelectedModeBrainUnavailable(state.session) ||
            isCmSupportBlocked(state.session) ||
            state.delayInvalid ||
            state.loopInvalid) return;
        state.careerStopRequested = false;
        const payload = {
            scenario_id: Number(state.selectedScenario),
            mode: String(state.selectedMode),
            burn_clocks: false,
            loop_config: getLoopConfig(state.session),
        };
        if (state.session.cm_enabled && state.selectedMode === "ace_factory") {
            const cmCfg = normalizeCmConfigClient(getCmConfig(state.session), state.session, true);
            payload.cm_mode = true;
            payload.cm_config = cmCfg;
        }
        if (state.session.parent_enabled && state.selectedMode === "parent_farmer") {
            payload.parent_config = getParentConfig(state.session);
        }
        if (state.selectedMode === "scoremaxxer") {
            payload.score_config = getScoreConfig(state.session);
        }
        const response = await api("/api/career/run", "POST", payload);
        if (!state.session || !state.session.logged_in) return;
        bumpSessionEpoch();
        applySession({ ...state.session, account: response.account || state.session.account, runner: response.runner, account_refreshed: false });
        if (response.runner.running) {
            startRunnerPolling();
        } else {
            state.careerStarting = false;
            await refreshCareer();
        }
    } catch (error) {
        const failMsg = `Run failed: ${sanitizeText((error && error.message) || "Unable to start career.")}`;
        bumpSessionEpoch();
        await refreshSession(false).catch(() => markDisconnected());
        const useErrBanner = activeCareerMatchesSelection(state.session);
        if (useErrBanner) {
            renderError(failMsg);
        } else {
            setStatus(failMsg, "error", "run_error");
        }
        if (window.innerWidth <= 960 && window.scrollY > 40) {
            const errTarget = useErrBanner ? $("hud-error-banner") : $("exec-status-line");
            if (errTarget) {
                errTarget.scrollIntoView({ behavior: scrollBehaviorMode(), block: "nearest" });
            }
        }
    } finally {
        state.careerStarting = false;
        if (errBanner) delete errBanner.dataset.retrying;
        updateCareerControls();
        renderGrimoireNav(state.session);
        renderParentPanel(state.session);
        renderCmPanel(state.session);
    }
}

async function stopCareer() {
    if (!state.session || !state.session.runner || !state.session.runner.running || state.careerStopping || state.session.runner.stop_requested || state.careerStopRequested) return;
    state.careerStopping = true;
    state.careerStopRequested = true;
    updateCareerControls();
    try {
        const response = await api("/api/career/runner/stop", "POST", {});
        if (!state.session || !state.session.logged_in) return;
        const nextRunner = response.runner ? { ...response.runner } : { ...(state.session.runner || {}) };
        if (nextRunner.running && nextRunner.stop_requested === undefined) {
            nextRunner.stop_requested = true;
        }
        state.careerStopRequested = Boolean(nextRunner.running && nextRunner.stop_requested);
        bumpSessionEpoch();
        applySession({ ...state.session, account: response.account || state.session.account, runner: nextRunner, account_refreshed: false });
        if (!nextRunner.running) {
            state.careerStopping = false;
            state.careerStopRequested = false;
            await refreshCareer();
        }
    } catch (error) {
        state.careerStopRequested = Boolean(state.session && state.session.runner && state.session.runner.stop_requested);
        setStatus(`Stop failed: ${error.message}`, "error", "stop_error");
    } finally {
        state.careerStopping = false;
        updateCareerControls();
    }
}

function setDelayFeedback(message) {
    const node = $("delay-feedback");
    const clean = message ? sanitizeText(message) : "";
    if (node) {
        node.textContent = clean;
        node.hidden = !clean;
        node.classList.toggle("err", Boolean(clean));
    }
    const minEl = $("turn-delay-min");
    const maxEl = $("turn-delay-max");
    for (const el of [minEl, maxEl]) {
        if (!el) continue;
        if (clean) {
            el.setAttribute("aria-describedby", "delay-feedback");
        } else {
            el.removeAttribute("aria-describedby");
        }
    }
}

function clearDelayFeedback() {
    const minEl = $("turn-delay-min");
    const maxEl = $("turn-delay-max");
    if (minEl) minEl.removeAttribute("aria-invalid");
    if (maxEl) maxEl.removeAttribute("aria-invalid");
    state.delayInvalid = false;
    setDelayFeedback("");
    updateCareerControls();
}

function paintDelay(delay, forceValues) {
    const config = delay || {};
    const min = $("turn-delay-min");
    const max = $("turn-delay-max");
    if (!min || !max) {
        return;
    }
    if (forceValues || (!state.delayInvalid && document.activeElement !== min)) {
        min.value = Number(pick(config.restore_min, pick(config.min, 1.6))).toFixed(1);
    }
    if (forceValues || (!state.delayInvalid && document.activeElement !== max)) {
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
    const delay = (state.session && state.session.turn_delay) || {};
    if (delay.disabled) return;
    const minEl = $("turn-delay-min");
    const maxEl = $("turn-delay-max");
    if (!minEl || !maxEl) return;
    const min = minEl.valueAsNumber;
    const max = maxEl.valueAsNumber;
    const minBad = !Number.isFinite(min) || min < 0 || min > 60;
    const maxBad = !Number.isFinite(max) || max < 0 || max > 60;
    if (minBad || maxBad) {
        if (minBad) minEl.setAttribute("aria-invalid", "true");
        else minEl.removeAttribute("aria-invalid");
        if (maxBad) maxEl.setAttribute("aria-invalid", "true");
        else maxEl.removeAttribute("aria-invalid");
        state.delayInvalid = true;
        setDelayFeedback("Delay must be 0 to 60s.");
        updateCareerControls();
        return;
    }
    if (min > max) {
        minEl.setAttribute("aria-invalid", "true");
        maxEl.setAttribute("aria-invalid", "true");
        state.delayInvalid = true;
        setDelayFeedback("Min delay cannot exceed max delay.");
        updateCareerControls();
        return;
    }
    clearDelayFeedback();
    paintDelay({ min, max, disabled: false }, true);
    return saveTurnDelay({ min, max, disabled: false });
}

function paintTemptFate(on) {
    const btn = $("tempt-fate-btn");
    if (btn) {
        const nextOn = Boolean(on);
        const wasOn = btn.getAttribute("aria-checked") === "true";
        btn.dataset.enabled = String(nextOn);
        if (nextOn || nextOn !== wasOn) {
            disarmSwitchConfirm(btn);
        }
        setToggle("tempt-fate-btn", nextOn);
    }
    const minEl = $("turn-delay-min");
    const maxEl = $("turn-delay-max");
    if (minEl && maxEl) {
        const isOff = Boolean(on);
        minEl.disabled = isOff;
        maxEl.disabled = isOff;
        const ctrl = minEl.closest(".delay-ctrl");
        if (ctrl) ctrl.classList.toggle("is-inactive", isOff);
    }
}

async function toggleTemptFate() {
    const button = $("tempt-fate-btn");
    if (!button) return;
    const currentlyOn = button.dataset.enabled === "true";
    if (currentlyOn) {
        disarmSwitchConfirm(button);
        return saveTurnDelay({ disabled: false });
    }
    armSwitchConfirm(
        button,
        "Tempt fate",
        "Confirm 140ms?",
        isCoarsePointer() ? 4000 : 3000,
        () => {
            clearDelayFeedback();
            saveTurnDelay({ disabled: true });
        },
        "Tap again to enable turbo pacing"
    );
}

async function saveTurnDelay(body) {
    const seq = ++state.temptSeq;
    state.pendingTempt = body.disabled;
    clearDelayFeedback();
    paintTemptFate(body.disabled);
    try {
        const saved = await saveSetting("/api/settings/turn-delay", body);
        if (seq !== state.temptSeq) return;
        const delay = saved.turn_delay || saved;
        if (state.session) state.session.turn_delay = delay;
        paintTemptFate(Boolean(delay.disabled));
        paintDelay(delay, true);
        clearDelayFeedback();
    } catch (error) {
        if (seq === state.temptSeq) {
            const delay = (state.session && state.session.turn_delay) || {};
            paintTemptFate(Boolean(delay.disabled));
            paintDelay(delay, true);
            setDelayFeedback(`Delay update failed: ${sanitizeText((error && error.message) || "Could not save.")}`);
        }
    } finally {
        if (seq === state.temptSeq) state.pendingTempt = null;
    }
}

function setLoopFeedback(message) {
    const node = $("loop-feedback");
    const clean = message ? sanitizeText(message) : "";
    if (node) {
        node.textContent = clean;
        node.hidden = !clean;
        node.classList.toggle("err", Boolean(clean));
    }
    const minEl = $("loop-rest-min");
    const maxEl = $("loop-rest-max");
    for (const el of [minEl, maxEl]) {
        if (!el) continue;
        if (clean) el.setAttribute("aria-describedby", "loop-feedback");
        else el.removeAttribute("aria-describedby");
    }
}

function clearLoopFeedback() {
    const minEl = $("loop-rest-min");
    const maxEl = $("loop-rest-max");
    if (minEl) minEl.removeAttribute("aria-invalid");
    if (maxEl) maxEl.removeAttribute("aria-invalid");
    state.loopInvalid = false;
    setLoopFeedback("");
}

function formatRestMinutes(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return "1";
    return Number.isInteger(num) ? String(num) : String(Math.round(num * 100) / 100);
}

function paintLoopControls(loopCfg, forceValues) {
    const cfg = loopCfg || defaultLoopConfig();
    const enabled = Boolean(cfg.enabled);
    const running = Boolean(state.session && state.session.runner && state.session.runner.running === true);
    const locked = Boolean(running || state.careerStarting);
    const loopRow = $("loop-modifier-row");
    if (loopRow) {
        loopRow.dataset.loopOn = enabled ? "1" : "0";
    }
    const btn = $("loop-mode-btn");
    if (btn) {
        btn.dataset.enabled = String(enabled);
        setToggle("loop-mode-btn", enabled);
        btn.disabled = Boolean(state.careerStarting);
        btn.title = running && enabled
            ? "Click to finish the current career without starting another"
            : "Automatically finish each career, rest, and start the next run with the same setup";
    }
    const idleCap = $("loop-idle-caption");
    if (idleCap) {
        idleCap.hidden = enabled;
    }
    const restWrap = $("loop-rest-wrap");
    if (restWrap) {
        restWrap.hidden = !enabled;
    }
    const group = $("loop-settings-group");
    if (group) {
        group.hidden = !enabled;
    }
    const minEl = $("loop-rest-min");
    const maxEl = $("loop-rest-max");
    if (minEl && maxEl) {
        if (forceValues || (!state.loopInvalid && document.activeElement !== minEl)) {
            minEl.value = formatRestMinutes(cfg.rest_min_minutes);
        }
        if (forceValues || (!state.loopInvalid && document.activeElement !== maxEl)) {
            maxEl.value = formatRestMinutes(cfg.rest_max_minutes);
        }
        minEl.disabled = !enabled || locked;
        maxEl.disabled = !enabled || locked;
        const restCtrl = minEl.closest(".delay-ctrl");
        if (restCtrl) restCtrl.classList.toggle("is-inactive", !enabled || locked);
    }
    const tpHost = $("loop-tp-policy");
    if (tpHost) {
        const curTp = cfg.tp_refill || "stop";
        for (const tpBtn of tpHost.querySelectorAll('button[role="radio"]')) {
            const sel = tpBtn.dataset.tp === curTp;
            tpBtn.setAttribute("aria-checked", String(sel));
            tpBtn.tabIndex = sel ? 0 : -1;
            tpBtn.disabled = !enabled || locked;
        }
        const bottlesRaw = state.session && state.session.account_summary ? state.session.account_summary.toughness_30 : null;
        const hasBottlesCount = bottlesRaw !== null && bottlesRaw !== undefined && Number.isFinite(Number(bottlesRaw));
        const bottlesPill = $("loop-bottles-pill");
        if (bottlesPill) {
            bottlesPill.hidden = !enabled || !hasBottlesCount;
            bottlesPill.textContent = hasBottlesCount ? `${Number(bottlesRaw)} Toughness 30` : "";
        }
        const tpNote = $("loop-tp-note");
        if (tpNote) {
            const bottlesLbl = hasBottlesCount ? ` (${Number(bottlesRaw)} left)` : "";
            let txt = "";
            let tone = "";
            if (curTp === "stop") {
                txt = "Pauses loop when TP drops below 30";
            } else if (curTp === "wait") {
                txt = "Waits for natural TP recovery to 30";
            } else if (curTp === "bottles") {
                txt = `Toughness 30 only${bottlesLbl} · Chocolates never used`;
                tone = "is-safe";
            } else if (curTp === "bottles_carats") {
                txt = `Toughness 30${bottlesLbl}, then 10 Carats · Chocolates never used`;
                tone = "is-warn";
            } else if (curTp === "carats") {
                txt = "Refills 30 TP for 10 Carats · Chocolates never used";
                tone = "is-warn";
            }
            tpNote.textContent = txt;
            tpNote.hidden = !enabled || !txt;
            tpNote.classList.toggle("is-safe", tone === "is-safe");
            tpNote.classList.toggle("is-warn", tone === "is-warn");
        }
    }
}

async function saveLoopConfig(patch) {
    const prev = getLoopConfig(state.session);
    const next = {
        ...prev,
        ...patch,
    };
    const seq = ++state.loopSeq;
    state.loopConfig = next;
    if (state.session) state.session.loop_config = next;
    paintLoopControls(next, true);
    try {
        const res = await saveSetting("/api/settings/loop", next);
        if (seq !== state.loopSeq) return;
        const confirmed = getLoopConfig({ loop_config: (res && res.loop_config) || next });
        state.loopConfig = confirmed;
        if (state.session) state.session.loop_config = confirmed;
        clearLoopFeedback();
        paintLoopControls(confirmed, true);
        updateCareerControls();
    } catch (error) {
        if (seq === state.loopSeq) {
            state.loopConfig = prev;
            if (state.session) state.session.loop_config = prev;
            paintLoopControls(prev, true);
            setLoopFeedback(`Loop save failed: ${sanitizeText((error && error.message) || "Could not save.")}`);
        }
    }
}

function toggleLoopMode() {
    if (state.careerStarting) return;
    const cur = getLoopConfig(state.session);
    clearLoopFeedback();
    return saveLoopConfig({ enabled: !cur.enabled });
}

function setLoopRestRange() {
    const cur = getLoopConfig(state.session);
    if (!cur.enabled) return;
    const minEl = $("loop-rest-min");
    const maxEl = $("loop-rest-max");
    if (!minEl || !maxEl) return;
    const min = minEl.valueAsNumber;
    const max = maxEl.valueAsNumber;
    const minBad = !Number.isFinite(min) || min < 0 || min > 120;
    const maxBad = !Number.isFinite(max) || max < 0 || max > 120;
    if (minBad || maxBad) {
        if (minBad) minEl.setAttribute("aria-invalid", "true");
        else minEl.removeAttribute("aria-invalid");
        if (maxBad) maxEl.setAttribute("aria-invalid", "true");
        else maxEl.removeAttribute("aria-invalid");
        state.loopInvalid = true;
        setLoopFeedback("Rest must be 0 to 120 min.");
        updateCareerControls();
        return;
    }
    if (min > max) {
        minEl.setAttribute("aria-invalid", "true");
        maxEl.setAttribute("aria-invalid", "true");
        state.loopInvalid = true;
        setLoopFeedback("Min rest cannot exceed max rest.");
        updateCareerControls();
        return;
    }
    clearLoopFeedback();
    updateCareerControls();
    return saveLoopConfig({ rest_min_minutes: min, rest_max_minutes: max });
}


function applySession(session) {
    const nextBootId = session && typeof session.boot_id === "string" ? session.boot_id.trim() : "";
    if (state.bootId && nextBootId && nextBootId !== state.bootId) {
        state.updateReloading = true;
        window.location.reload();
        return;
    }
    state.sessionApplySeq += 1;
    if (nextBootId && !state.bootId) {
        state.bootId = nextBootId;
    }
    if (session && typeof session.update_token === "string" && session.update_token.trim()) {
        state.updateToken = session.update_token.trim();
    }
    const oldCareer = activeCareerInfo(state.session);
    const newCareer = activeCareerInfo(session);
    if (!session.logged_in || (oldCareer && oldCareer.single_mode_chara_id) !== (newCareer && newCareer.single_mode_chara_id)) {
        selectCareerPage("overview");
        state.parentAptOverride = null;
        state.parentAptOverrideCard = "";
        state.parentAutoNote = "";
        state.parentSaveError = "";
        state.parentEvRenderSig = "";
        state.userPickedParentYear = false;
        clearDelayFeedback();
        if (!session.logged_in) {
            state.lastTrainee = null;
        }
        closeParentTurnModal(false);
        closeParentSkillSuggest(false);
    }
    state.session = session;
    const sessRunner = session && session.runner;
    if (!sessRunner || !sessRunner.running || sessRunner.stop_requested === false) {
        state.careerStopRequested = false;
    } else if (sessRunner.stop_requested === true) {
        state.careerStopRequested = true;
    } else if (state.careerStopRequested) {
        sessRunner.stop_requested = true;
    }
    const retryAfterSec = Number(session.retry_after_seconds || 0);
    state.retryNotBeforeAt = retryAfterSec > 0 ? Date.now() + retryAfterSec * 1000 : 0;
    syncRetryCooldownTimer();
    state.cmCatalog = session.cm_catalog || state.cmCatalog;
    state.parentCatalog = session.parent_catalog || state.parentCatalog;
    state.veterans = Array.isArray(session.veterans) ? session.veterans : [];
    if (session.cm_config) {
        state.cmConfig = session.cm_config;
        state.cmConfirmedConfig = { ...defaultCmConfig(), ...session.cm_config };
    }
    if (session.parent_config && state.parentPendingSaves === 0) {
        state.parentConfig = session.parent_config;
        state.parentConfirmedConfig = cloneParentConfig(session.parent_config);
    }
    if (session.score_config && state.scorePendingSaves === 0) {
        state.scoreConfig = session.score_config;
        state.scoreConfirmedConfig = cloneScoreConfig(session.score_config);
    }
    if (session.loop_config) {
        state.loopConfig = session.loop_config;
    }
    if (session.account_summary && session.account_refreshed !== false) {
        const utilRefreshBtn = $("util-account-refresh-btn");
        if (utilRefreshBtn) {
            utilRefreshBtn.dataset.refreshedTitle = `Refreshed ${formatHhMm()}`;
        }
    }
    if (state.pendingTempt !== null && session.turn_delay) {
        session.turn_delay.disabled = state.pendingTempt;
    }
    if (session.dailies_config && !state.dailiesSave) {
        state.dailiesConfig = session.dailies_config;
    }
    state.dailies = session.dailies || null;
    if (!state.dailies || !state.dailies.running) stopDailiesPolling();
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
    renderTrainerIdentity(session);
    if (session && session.update && typeof session.update === "object") {
        applyUpdateSnapshot(session.update);
    } else {
        renderUpdateUi();
    }
    if (logged) {
        if (
            !state.updateStartupCheckScheduled &&
            !state.updateRestarting &&
            (!state.update || state.update.state === "idle")
        ) {
            state.updateStartupCheckScheduled = true;
            state.updateStartupTimer = setTimeout(() => {
                state.updateStartupTimer = null;
                if (state.session && state.session.logged_in && !state.updateRestarting) {
                    fetchUpdateStatus().then((snap) => {
                        if (
                            !state.updateStartupFollowupScheduled &&
                            state.session &&
                            state.session.logged_in &&
                            !state.updateRestarting &&
                            (!snap || snap.state === "idle")
                        ) {
                            state.updateStartupFollowupScheduled = true;
                            state.updateStartupTimer = setTimeout(() => {
                                state.updateStartupTimer = null;
                                if (state.session && state.session.logged_in && !state.updateRestarting) {
                                    fetchUpdateStatus();
                                }
                            }, 5000);
                        }
                    });
                }
            }, 3000);
        }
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
        paintLoopControls(getLoopConfig(session), false);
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
        closeUpdatePopover(false);
        if (!isUpdateBusy()) {
            clearUpdatePollTimer();
        }
    }
    updateDocumentTitle();
    syncReconnectTimer();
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
    const dailiesRunning = Boolean(previous && previous.dailies && previous.dailies.running);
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
        if (previous !== state.session || dailiesRunning !== Boolean(state.dailies && state.dailies.running)) {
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

async function pollRunnerOnce() {
    if (state.updating || state.updateRestarting) {
        return;
    }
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
        if (state.careerStopping || !state.session || !state.session.logged_in || state.session.runner !== runner || !response.runner) return;
        if (!response.runner.running || response.runner.stop_requested === false) {
            state.careerStopRequested = false;
        } else if (response.runner.stop_requested === true) {
            state.careerStopRequested = true;
        } else if (state.careerStopRequested) {
            response.runner.stop_requested = true;
        }
        state.session.runner = response.runner;
        state.session.account = response.account || state.session.account;
        state.session.account_refreshed = false;
        const aceMeta = response.ace_meta || (response.runner && response.runner.ace_meta);
        if (aceMeta) {
            state.session.ace_meta = aceMeta;
        }
        const activeScenario = activeScenarioId(state.session);
        if (!response.runner.running || (activeScenario !== null && activeScenario !== state.selectedScenario)) {
            bumpSessionEpoch();
            applySession({ ...state.session, account_refreshed: false });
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
             (runner.race_history && runner.race_history.length) !== (response.runner.race_history && response.runner.race_history.length) ||
             (runner.support_card_ids && runner.support_card_ids.length) !== (response.runner.support_card_ids && response.runner.support_card_ids.length))) {
            renderParentPanel(state.session);
        }
    } catch (_e) {
        markDisconnected();
    } finally {
        state.runnerPollInFlight = false;
    }
}

function startRunnerPolling() {
    if (state.runnerTimer) {
        return;
    }
    state.runnerTimer = setInterval(pollRunnerOnce, 1200);
}

const GM_GODDESS_NAMES = ["darley", "godolphin", "byerley"];

function syncGoddessFilter(hoverName) {
    const active = state.goddessFilterLocked || hoverName || "";
    if (active) {
        document.body.dataset.goddessHover = active;
    } else {
        delete document.body.dataset.goddessHover;
    }
    document.querySelectorAll(".gm-point").forEach((pt, idx) => {
        const name = pt.dataset.goddess || GM_GODDESS_NAMES[idx] || "";
        const isLocked = Boolean(name && state.goddessFilterLocked === name);
        pt.setAttribute("aria-pressed", String(isLocked));
        pt.classList.toggle("is-filter-locked", isLocked);
    });
}

function clearGoddessFilterLock() {
    if (!state.goddessFilterLocked) return false;
    state.goddessFilterLocked = "";
    syncGoddessFilter("");
    return true;
}

function selectCareerPage(page, fromUser) {
    const book = $("dashboard-book");
    if (book) book.dataset.pane = page;
    for (const btn of document.querySelectorAll(".career-pages button")) {
        const active = btn.dataset.page === page;
        btn.setAttribute("role", "tab");
        btn.setAttribute("aria-selected", String(active));
        btn.removeAttribute("aria-pressed");
        btn.tabIndex = active ? 0 : -1;
    }
    if (page === "log") {
        syncTurnLogFade();
        requestAnimationFrame(syncTurnLogFade);
    }
    if (fromUser && window.innerHeight <= 500) {
        const pagesBar = document.querySelector(".career-pages");
        if (pagesBar && window.getComputedStyle(pagesBar).display !== "none") {
            const tbH = fixedTopbarHeight();
            const barTop = window.scrollY + pagesBar.getBoundingClientRect().top - tbH - 4;
            if (barTop > window.scrollY) {
                window.scrollTo({ top: Math.max(0, Math.round(barTop)), behavior: scrollBehaviorMode() });
            }
        }
    }
}

function dismissSweepyOverlay() {
    if (state.updateRestarting) {
        return true;
    }
    let disarmedAny = false;
    for (const [btn, ctrl] of inlineConfirmControls.entries()) {
        if (ctrl && ctrl.armed) {
            disarmInlineConfirm(btn);
            disarmedAny = true;
        }
    }
    for (const [btn, ctrl] of switchConfirmControls.entries()) {
        if (ctrl && ctrl.armed) {
            disarmSwitchConfirm(btn);
            disarmedAny = true;
        }
    }
    if (disarmedAny) {
        return true;
    }
    const picker = $("daily-picker");
    if (picker && picker.open) {
        const anchor = state.pickerAnchor;
        picker.close();
        if (anchor && typeof anchor.focus === "function") {
            anchor.focus({ preventScroll: true });
        }
        return true;
    }

    if (state.parentModalTurn) {
        closeParentTurnModal(true);
        return true;
    }
    const updatePopover = $("update-popover");
    if (state.updatePopoverOpen || (updatePopover && !updatePopover.hidden)) {
        closeUpdatePopover(true);
        return true;
    }
    const keyEditor = $("keybar-editor") || $("key-popover");
    if (state.keyEditorOpen || (keyEditor && !keyEditor.hidden)) {
        if (!state.savingKey) {
            closeKeyPopover(true);
        }
        return true;
    }
    const suggest = $("parent-skill-suggest");
    if (suggest && !suggest.hidden) {
        closeParentSkillSuggest(true);
        return true;
    }
    if (typeof veteranDesk !== "undefined" && veteranDesk && typeof veteranDesk.dismiss === "function" && veteranDesk.dismiss()) {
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
    if (state.selectedTab !== "utilities" && clearGoddessFilterLock()) {
        return true;
    }
    const finPanel = $("finalize-retry-panel");
    if (
        !state.authConnecting &&
        state.pendingFinalize &&
        document.body &&
        document.body.classList.contains("pre-login") &&
        finPanel && !finPanel.hidden
    ) {
        const prevFrom = state.pendingFinalizeFrom || defaultAuthTab(state.session);
        hideFinalizeRetryPanel();
        resetCredentialsUi();
        setAuthTab(prevFrom === "credentials" ? "credentials" : "qr", prevFrom !== "credentials");
        return true;
    }
    const credPanel = $("credentials-panel");
    const guardPanel = $("guard-panel");
    if (
        !state.authConnecting &&
        document.body &&
        document.body.classList.contains("pre-login") &&
        credPanel && !credPanel.hidden &&
        guardPanel && !guardPanel.hidden
    ) {
        resetCredentialsUi();
        focusCredentialsRecoveryField();
        return true;
    }
    return false;
}

function dismissSweepyPanel() {
    if (dismissSweepyOverlay()) {
        return true;
    }
    if (!state.session || !state.session.logged_in) {
        return false;
    }
    const planner = $("open-planner");
    if (state.selectedTab !== "utilities" && planner && !planner.hidden && planner.hasAttribute("data-back")) {
        window.scrollTo({ top: 0, behavior: scrollBehaviorMode() });
        return true;
    }
    const book = $("dashboard-book");
    const pages = document.querySelector(".career-pages");
    if (
        state.selectedTab !== "utilities" &&
        book &&
        book.dataset.standby === "0" &&
        pages &&
        window.getComputedStyle(pages).display !== "none" &&
        book.dataset.pane &&
        book.dataset.pane !== "overview"
    ) {
        selectCareerPage("overview");
        const overviewTab = pages.querySelector('[data-page="overview"]');
        if (overviewTab && typeof overviewTab.focus === "function") {
            overviewTab.focus({ preventScroll: true });
        }
        return true;
    }
    if (state.selectedTab === "utilities") {
        selectScenario(activeScenarioId(state.session) || state.selectedScenario || 5);
        return state.selectedTab !== "utilities";
    }
    return false;
}
window.dismissSweepyPanel = dismissSweepyPanel;

function updatePlannerShortcut() {
    const button = $("open-planner");
    if (!button) return;
    if (button.hasAttribute("data-back")) {
        button.textContent = "↑ Career";
        button.title = "Return to Career overview";
        return;
    }
    if (state.selectedMode === "parent_farmer") {
        const split = countParentOptionalRacesSplit(state.session);
        const shortLabel = window.innerWidth <= 390 ? "Plan" : "Planner";
        button.textContent = split.upcoming > 0 ? `${shortLabel} (${split.upcoming}) ↓` : `${shortLabel} ↓`;
        if (split.upcoming > 0 && split.past > 0) {
            button.title = `${split.upcoming} upcoming · ${split.past} completed optional races`;
        } else if (split.past > 0 && split.upcoming === 0) {
            button.title = `0 upcoming · ${split.past} completed optional races`;
        } else {
            button.title = "Jump to Parent Farmer";
        }
        return;
    }
    if (state.selectedMode === "scoremaxxer") {
        const scfg = getScoreConfig(state.session);
        const narrowed = countNarrowedFilterRows(scfg);
        if (scfg.purchase_mode === "whitelist" && scfg.skill_whitelist.length > 0) {
            button.textContent = `Skills (${scfg.skill_whitelist.length}) ↓`;
        } else if (scfg.purchase_mode === "auto" && narrowed > 0) {
            button.textContent = `Skills (${narrowed}) ↓`;
        } else {
            button.textContent = "Skills ↓";
        }
        button.title = summarizeScoreSkillConfig(scfg, narrowed);
        return;
    }
    button.textContent = "Setup ↓";
    button.title = "Jump to setup";
}

function syncPlannerScrollState() {
    const planner = $("open-planner");
    const key = (state.selectedMode === "parent_farmer" || state.selectedMode === "scoremaxxer") ? "parent" : "cm";
    const panel = $(key + "-panel");
    const panelVisible = Boolean(
        state.selectedTab !== "utilities" &&
        panel &&
        panel.style.display !== "none" &&
        !panel.inert
    );
    const topbarH = fixedTopbarHeight();
    const isBack = Boolean(panelVisible && panel.getBoundingClientRect().top <= topbarH + 48);
    const prevBack = planner ? planner.hasAttribute("data-back") : false;
    if (planner) {
        planner.toggleAttribute("data-back", isBack);
    }
    if (document.body) {
        document.body.dataset.inPlanner = isBack ? "1" : "0";
    }
    const hideBackBtn = window.scrollY < 40 || (!isBack && window.scrollY < 120);
    for (const back of document.querySelectorAll(".back-career")) {
        back.hidden = hideBackBtn;
    }
    if (prevBack !== isBack) {
        updatePlannerShortcut();
        const suggest = $("parent-skill-suggest");
        if (suggest && !suggest.hidden) {
            requestAnimationFrame(positionParentSkillSuggest);
        }
    }
}

function bindStatic() {
    const careerPagesHost = document.querySelector(".career-pages");
    if (careerPagesHost) {
        for (const page of careerPagesHost.querySelectorAll("button")) {
            page.addEventListener("click", () => selectCareerPage(page.dataset.page, true));
        }
        bindTablistKeys(careerPagesHost);
    }
    const planner = $("open-planner");
    const scrollBehavior = () => (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
    const backToCareer = () => {
        window.scrollTo({ top: 0, behavior: scrollBehavior() });
        planner.focus({ preventScroll: true });
    };
    planner.addEventListener("click", () => {
        if (planner.hasAttribute("data-back")) return backToCareer();
        const key = (state.selectedMode === "parent_farmer" || state.selectedMode === "scoremaxxer") ? "parent" : "cm";
        const targetPanel = $(key + "-panel");
        if (targetPanel) {
            scrollToPlannerPanel(targetPanel);
            const titleEl = $(key + "-title");
            if (titleEl) titleEl.focus({ preventScroll: true });
        }
    });
    for (const back of document.querySelectorAll(".back-career")) {
        back.addEventListener("click", backToCareer);
    }
    syncPlannerScrollState();
    const bindViewerIdCopy = (btn, timerKey) => {
        if (!btn) return;
        btn.addEventListener("click", () => {
            const vid = btn.dataset.viewerId || "";
            if (!vid || btn.disabled) return;
            copyTextToClipboard(vid).then((ok) => {
                if (!ok) return;
                clearTimeout(state[timerKey]);
                btn.textContent = "Copied";
                btn.classList.add("is-copied");
                state[timerKey] = setTimeout(() => {
                    state[timerKey] = null;
                    btn.classList.remove("is-copied");
                    if (btn.dataset.baseLabel) {
                        btn.textContent = btn.dataset.baseLabel;
                    }
                }, 1500);
            });
        });
    };
    bindViewerIdCopy($("topbar-trainer"), "topbarCopyTimer");
    bindViewerIdCopy($("util-trainer-id-btn"), "utilCopyTimer");
    bindInlineConfirm($("logout-btn"), "Log out", "Confirm?", 3000, logout);
    bindTablistKeys($("auth-mode-tabs"));
    $("qr-refresh-btn").addEventListener("click", () => startQr(true));
    $("auth-tab-credentials").addEventListener("click", (event) => {
        setAuthTab("credentials", false, { focusInput: Boolean(event && event.detail > 0 && !isCoarsePointer()) });
    });
    $("auth-tab-qr").addEventListener("click", () => setAuthTab("qr", true));
    $("credentials-form").addEventListener("submit", submitCredentialsLogin);
    $("guard-panel").addEventListener("submit", submitGuardCode);
    $("guard-reset-btn").addEventListener("click", () => {
        resetCredentialsUi();
        focusCredentialsRecoveryField();
    });
    const guardModeToggle = $("guard-mode-toggle");
    if (guardModeToggle) {
        guardModeToggle.addEventListener("click", () => {
            if (state.authConnecting || state.guardCodeInFlight) return;
            applyGuardMode(state.guardMode === "push" ? "code" : "push");
        });
    }
    const guardPollRetryBtn = $("guard-poll-retry-btn");
    if (guardPollRetryBtn) {
        guardPollRetryBtn.addEventListener("click", () => {
            if (state.authConnecting) return;
            guardPollRetryBtn.hidden = true;
            showAuthError("");
            state.credPollActive = true;
            state.credRetries = 0;
            setGuardStatus("Waiting for approval", { animated: true, visible: true });
            pollCredentials();
        });
    }
    const retryFinBtn = $("auth-retry-finalize-btn");
    if (retryFinBtn) {
        retryFinBtn.addEventListener("click", () => {
            if (state.authConnecting || !state.pendingFinalize) return;
            finalizeApprovedLogin({ status: "steam_approved" });
        });
    }
    const backFinBtn = $("auth-finalize-back-btn");
    if (backFinBtn) {
        backFinBtn.addEventListener("click", () => {
            if (state.authConnecting) return;
            const prevFrom = state.pendingFinalizeFrom || defaultAuthTab(state.session);
            hideFinalizeRetryPanel();
            resetCredentialsUi();
            setAuthTab(prevFrom === "credentials" ? "credentials" : "qr", prevFrom !== "credentials");
        });
    }
    const bootRetryBtn = $("boot-retry-btn");
    if (bootRetryBtn) {
        bootRetryBtn.addEventListener("click", async () => {
            if (state.bootRetrying) return;
            state.bootRetrying = true;
            bootRetryBtn.disabled = true;
            bootRetryBtn.textContent = "Retrying...";
            try {
                await bootstrapSession();
            } finally {
                state.bootRetrying = false;
                bootRetryBtn.textContent = "Retry";
                if (!bootRetryBtn.hidden) {
                    bootRetryBtn.disabled = false;
                }
            }
        });
    }
    const steamPassToggle = $("steam-pass-toggle");
    if (steamPassToggle) {
        steamPassToggle.addEventListener("click", () => {
            const passInput = $("steam-pass-input");
            if (!passInput || steamPassToggle.disabled) return;
            const showing = passInput.type === "text";
            passInput.type = showing ? "password" : "text";
            steamPassToggle.textContent = showing ? "Show" : "Hide";
            steamPassToggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
            steamPassToggle.setAttribute("aria-pressed", String(!showing));
        });
    }
    const steamUserInput = $("steam-user-input");
    if (steamUserInput) {
        steamUserInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                const passInput = $("steam-pass-input");
                if (passInput && !passInput.value) {
                    event.preventDefault();
                    passInput.focus({ preventScroll: true });
                }
            }
        });
    }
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
            const clean = guardCodeInput.value.replace(/\s+/g, "").toUpperCase();
            if (guardCodeInput.value !== clean) {
                guardCodeInput.value = clean;
            }
            showAuthError("");
            setGuardInvalid(false);
        });
    }
    const loginBook = $("login-book");
    if (loginBook) {
        loginBook.addEventListener("pointerdown", (event) => {
            if (event.target && event.target.closest && event.target.closest("button")) {
                state.loginBtnPointerActive = true;
                clearTimeout(state.loginKbTimer);
                state.loginKbTimer = setTimeout(() => {
                    state.loginBtnPointerActive = false;
                    syncLoginKeyboardState();
                }, 320);
            }
        });
        loginBook.addEventListener("focusin", () => {
            clearTimeout(state.loginKbTimer);
            syncLoginKeyboardState();
        });
        loginBook.addEventListener("focusout", () => {
            clearTimeout(state.loginKbTimer);
            state.loginKbTimer = setTimeout(() => {
                state.loginBtnPointerActive = false;
                syncLoginKeyboardState();
            }, state.loginBtnPointerActive ? 220 : 0);
        });
    }
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", () => {
            syncLoginKeyboardState();
            positionKeyPopover();
            positionUpdatePopover();
        }, { passive: true });
        window.visualViewport.addEventListener("scroll", () => {
            syncLoginKeyboardState();
            positionKeyPopover();
            positionUpdatePopover();
        }, { passive: true });
    }
    window.addEventListener("resize", syncLoginKeyboardState, { passive: true });

    $("key-save-btn").addEventListener("click", saveKey);
    const keyRevealBtn = $("key-reveal-btn");
    if (keyRevealBtn) {
        keyRevealBtn.addEventListener("click", () => {
            const inp = $("key-input");
            if (!inp || keyRevealBtn.disabled) return;
            const showing = inp.type === "text";
            inp.type = showing ? "password" : "text";
            keyRevealBtn.textContent = showing ? "Show" : "Hide";
            keyRevealBtn.setAttribute("aria-label", showing ? "Show API key" : "Hide API key");
            keyRevealBtn.setAttribute("aria-pressed", String(!showing));
        });
    }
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
            keyInput.removeAttribute("aria-invalid");
            if (state.keyError) {
                state.keyError = "";
                renderKeyStatus(state.session);
            }
        });
        keyInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                saveKey();
            }
        });
    }
    const keyEditorNode = $("keybar-editor") || $("key-popover");
    if (keyEditorNode) {
        keyEditorNode.addEventListener("keydown", (event) => {
            delete keyEditorNode.dataset.openVia;
            if (event.key === "Tab") {
                const focusables = Array.from(
                    keyEditorNode.querySelectorAll('input:not([disabled]):not([hidden]), button:not([disabled]):not([hidden]), a[href]:not([hidden]), [tabindex]:not([tabindex="-1"])')
                ).filter((el) => el.offsetParent !== null && !el.hidden);
                if (!focusables.length) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                const active = document.activeElement;
                if (event.shiftKey) {
                    if (active === first || active === keyEditorNode || !keyEditorNode.contains(active)) {
                        event.preventDefault();
                        last.focus({ preventScroll: true });
                    }
                } else if (active === last || active === keyEditorNode || !keyEditorNode.contains(active)) {
                    event.preventDefault();
                    first.focus({ preventScroll: true });
                }
            }
        });
    }
    $("refresh-career-btn").addEventListener("click", () => {
        refreshCareer({ manual: true });
    });
    $("run-career-btn").addEventListener("click", startCareer);
    $("stop-career-btn").addEventListener("click", stopCareer);
    for (const delayId of ["turn-delay-min", "turn-delay-max"]) {
        const delayEl = $(delayId);
        if (!delayEl) continue;
        delayEl.addEventListener("change", setTurnDelay);
        delayEl.addEventListener("input", () => {
            if (!state.delayInvalid) {
                delayEl.removeAttribute("aria-invalid");
                return;
            }
            const minEl = $("turn-delay-min");
            const maxEl = $("turn-delay-max");
            const minVal = minEl ? minEl.valueAsNumber : NaN;
            const maxVal = maxEl ? maxEl.valueAsNumber : NaN;
            const minBad = !Number.isFinite(minVal) || minVal < 0 || minVal > 60;
            const maxBad = !Number.isFinite(maxVal) || maxVal < 0 || maxVal > 60;
            if (minBad || maxBad) {
                if (minEl) {
                    if (minBad) minEl.setAttribute("aria-invalid", "true");
                    else minEl.removeAttribute("aria-invalid");
                }
                if (maxEl) {
                    if (maxBad) maxEl.setAttribute("aria-invalid", "true");
                    else maxEl.removeAttribute("aria-invalid");
                }
                setDelayFeedback("Delay must be 0 to 60s.");
            } else if (minVal > maxVal) {
                if (minEl) minEl.setAttribute("aria-invalid", "true");
                if (maxEl) maxEl.setAttribute("aria-invalid", "true");
                setDelayFeedback("Min delay cannot exceed max delay.");
            } else {
                clearDelayFeedback();
            }
        });
        delayEl.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                delayEl.blur();
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                clearDelayFeedback();
                paintDelay((state.session && state.session.turn_delay) || {}, true);
                delayEl.blur();
            }
        });
    }
    const temptFateBtn = $("tempt-fate-btn");
    if (temptFateBtn) {
        temptFateBtn.addEventListener("click", toggleTemptFate);
    }
    const loopModeBtn = $("loop-mode-btn");
    if (loopModeBtn) {
        loopModeBtn.addEventListener("click", toggleLoopMode);
    }
    for (const restId of ["loop-rest-min", "loop-rest-max"]) {
        const restEl = $(restId);
        if (!restEl) continue;
        restEl.addEventListener("change", setLoopRestRange);
        restEl.addEventListener("input", () => {
            if (!state.loopInvalid) {
                restEl.removeAttribute("aria-invalid");
                return;
            }
            const minEl = $("loop-rest-min");
            const maxEl = $("loop-rest-max");
            const minVal = minEl ? minEl.valueAsNumber : NaN;
            const maxVal = maxEl ? maxEl.valueAsNumber : NaN;
            const minBad = !Number.isFinite(minVal) || minVal < 0 || minVal > 120;
            const maxBad = !Number.isFinite(maxVal) || maxVal < 0 || maxVal > 120;
            if (minBad || maxBad) {
                if (minEl) {
                    if (minBad) minEl.setAttribute("aria-invalid", "true");
                    else minEl.removeAttribute("aria-invalid");
                }
                if (maxEl) {
                    if (maxBad) maxEl.setAttribute("aria-invalid", "true");
                    else maxEl.removeAttribute("aria-invalid");
                }
                setLoopFeedback("Rest must be 0 to 120 min.");
            } else if (minVal > maxVal) {
                if (minEl) minEl.setAttribute("aria-invalid", "true");
                if (maxEl) maxEl.setAttribute("aria-invalid", "true");
                setLoopFeedback("Min rest cannot exceed max rest.");
            } else {
                clearLoopFeedback();
                updateCareerControls();
            }
        });
        restEl.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                restEl.blur();
            } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                clearLoopFeedback();
                paintLoopControls(getLoopConfig(state.session), true);
                updateCareerControls();
                restEl.blur();
            }
        });
    }
    const loopTpHost = $("loop-tp-policy");
    if (loopTpHost) {
        for (const tpBtn of loopTpHost.querySelectorAll('button[role="radio"]')) {
            tpBtn.addEventListener("click", () => {
                if (tpBtn.disabled || tpBtn.getAttribute("aria-checked") === "true") return;
                const policy = tpBtn.dataset.tp || "stop";
                saveLoopConfig({ tp_refill: policy });
            });
        }
        loopTpHost.addEventListener("keydown", (event) => {
            if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) return;
            const radios = Array.from(loopTpHost.querySelectorAll('button[role="radio"]'));
            const cur = radios.indexOf(document.activeElement);
            if (cur === -1 || !radios.length) return;
            event.preventDefault();
            let nextIdx = cur;
            if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIdx = (cur + 1) % radios.length;
            else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIdx = (cur - 1 + radios.length) % radios.length;
            else if (event.key === "Home") nextIdx = 0;
            else if (event.key === "End") nextIdx = radios.length - 1;
            const target = radios[nextIdx];
            if (target && !target.disabled) {
                target.focus();
                if (target.getAttribute("aria-checked") !== "true") {
                    saveLoopConfig({ tp_refill: target.dataset.tp || "stop" });
                }
            }
        });
    }
    const toggleKeyPopover = (event) => {
        const editor = $("keybar-editor") || $("key-popover");
        const currentlyOpen = Boolean(editor && !editor.hidden);
        if (currentlyOpen) {
            if (!state.savingKey) {
                closeKeyPopover(false);
            }
            return;
        }
        const viaPointer = Boolean(event && event.detail > 0);
        openKeyPopover(viaPointer);
    };
    const keyStatusBadge = $("key-status-badge");
    if (keyStatusBadge) {
        if (!keyStatusBadge.hasAttribute("aria-expanded")) {
            keyStatusBadge.setAttribute("aria-expanded", "false");
        }
        keyStatusBadge.addEventListener("click", toggleKeyPopover);
    }
    initUpdateChannel();
    const updateBadge = $("update-badge");
    const updatePopoverNode = $("update-popover");
    if (updateBadge) {
        updateBadge.addEventListener("click", (event) => {
            if (state.updateRestarting) return;
            const currentlyOpen = Boolean(updatePopoverNode && !updatePopoverNode.hidden);
            if (currentlyOpen) {
                closeUpdatePopover(false);
                return;
            }
            openUpdatePopover(Boolean(event && event.detail > 0));
        });
    }
    const updateNotesNode = $("update-notes");
    if (updateNotesNode) {
        updateNotesNode.addEventListener("scroll", syncUpdateNotesScrollState, { passive: true });
    }
    const updateCloseBtn = $("update-close-btn");
    if (updateCloseBtn) {
        updateCloseBtn.addEventListener("click", () => closeUpdatePopover(true));
    }
    const updatePrimaryBtn = $("update-primary-btn");
    if (updatePrimaryBtn) {
        updatePrimaryBtn.addEventListener("click", handleUpdatePrimaryAction);
    }
    const updateCancelBtn = $("update-cancel-btn");
    if (updateCancelBtn) {
        updateCancelBtn.addEventListener("click", handleUpdateCancel);
    }
    const updateDismissBtn = $("update-dismiss-btn");
    if (updateDismissBtn) {
        updateDismissBtn.addEventListener("click", handleUpdateDismiss);
    }
    const updateReloadBtn = $("update-reload-btn");
    if (updateReloadBtn) {
        updateReloadBtn.addEventListener("click", () => window.location.reload());
    }
    if (updatePopoverNode) {
        updatePopoverNode.addEventListener("keydown", (event) => {
            delete updatePopoverNode.dataset.openVia;
            if (event.key === "Tab") {
                syncUpdateNotesScrollState();
            }
        });
    }
    const updateRestartOverlayNode = $("update-restart-overlay");
    if (updateRestartOverlayNode) {
        updateRestartOverlayNode.addEventListener("keydown", (event) => {
            if (event.key !== "Tab" || updateRestartOverlayNode.hidden) return;
            const focusables = Array.from(
                updateRestartOverlayNode.querySelectorAll('button:not([disabled]):not([hidden]), a[href]:not([hidden]), [tabindex]:not([tabindex="-1"])')
            ).filter((el) => el.offsetParent !== null && !el.hidden && !el.closest("[hidden]"));
            event.preventDefault();
            if (!focusables.length) {
                updateRestartOverlayNode.focus({ preventScroll: true });
                return;
            }
            const active = document.activeElement;
            const idx = focusables.indexOf(active);
            let nextIdx;
            if (event.shiftKey) {
                nextIdx = idx <= 0 ? (focusables.length - 1) : (idx - 1);
            } else {
                nextIdx = (idx === -1 || idx >= focusables.length - 1) ? 0 : (idx + 1);
            }
            focusables[nextIdx].focus({ preventScroll: true });
        });
    }
    document.addEventListener("click", (event) => {
        const pop = $("update-popover");
        if (!pop || pop.hidden || state.updateRestarting) {
            return;
        }
        const target = event.target;
        if (
            !pop.contains(target) &&
            (!updateBadge || !updateBadge.contains(target))
        ) {
            closeUpdatePopover(false);
        }
    });
    document.addEventListener("focusin", (event) => {
        const pop = $("update-popover");
        if (!pop || pop.hidden || state.updateRestarting) {
            return;
        }
        const target = event.target;
        if (
            target &&
            !pop.contains(target) &&
            (!updateBadge || !updateBadge.contains(target))
        ) {
            closeUpdatePopover(false);
        }
    });
    window.addEventListener("focus", () => {
        if (state.updateRestarting) {
            triggerImmediateHealthProbe();
            return;
        }
        if (
            state.session &&
            state.session.logged_in &&
            (
                state.updateAwaitingPermission ||
                (state.update && (state.update.stage === "awaiting_permission" || state.update.action === "open_settings"))
            )
        ) {
            startUpdatePermissionResumePolling(5000);
        }
    });
    syncStandbySwitchButton(state.session);
    document.addEventListener("click", (event) => {
        const editor = $("keybar-editor") || $("key-popover");
        if (!editor || editor.hidden || state.savingKey) {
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
    document.addEventListener("focusin", (event) => {
        const editor = $("keybar-editor") || $("key-popover");
        if (!editor || editor.hidden || state.savingKey) {
            return;
        }
        const target = event.target;
        if (
            target &&
            !editor.contains(target) &&
            (!keyStatusBadge || !keyStatusBadge.contains(target))
        ) {
            closeKeyPopover(false);
        }
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !event.defaultPrevented && dismissSweepyOverlay()) event.preventDefault();
    });
    const dockRunnerBadge = $("dock-runner-badge");
    if (dockRunnerBadge) {
        dockRunnerBadge.addEventListener("click", () => {
            const r = state.session && state.session.runner;
            if (r && r.running === true && !state.disconnected && window.innerWidth <= 679) {
                selectCareerPage("log", true);
            }
        });
    }



    const parentAutoDefs = [
        ["parent-auto-g1-btn", 100, "G1"],
        ["parent-auto-g2-btn", 200, "G1-G2"],
        ["parent-auto-g3-btn", 300, "G1-G3"],
    ];
    for (const [btnId, maxGrade, baseLabel] of parentAutoDefs) {
        const autoBtn = $(btnId);
        if (autoBtn) {
            bindInlineConfirm(autoBtn, baseLabel, "Replace?", 3500, () => autoSelectParentRaces(maxGrade), {
                shouldConfirm: () => getFutureParentOptionalCount(state.session) > 0,
                onArm: () => {
                    for (const [otherId] of parentAutoDefs) {
                        if (otherId !== btnId) disarmInlineConfirm($(otherId));
                    }
                },
            });
        }
    }
    bindInlineConfirm($("parent-sched-clear-btn"), "Clear", "Clear?", 3000, () => {
        const cfg = getParentConfig(state.session);
        const career = activeCareerInfo(state.session);
        const careerActive = Boolean(career && career.active === true);
        const curTurn = careerActive ? getParentCurrentTurn(state.session) : 0;
        const nextSched = {};
        if (careerActive && curTurn > 0) {
            const histTurns = new Set([...getParentRaceHistoryByProgram(state.session).values()].map((r) => Number(r.turn)));
            for (const [k, v] of Object.entries(cfg.race_schedule || {})) {
                const tn = Number(k);
                if (tn < curTurn && histTurns.has(tn)) nextSched[k] = v;
            }
        }
        state.parentAutoNote = "";
        saveParentConfig({ race_schedule: nextSched, schedule_preset: "none" });
    });
    const parentStatsBtn = $("parent-sched-stats");
    if (parentStatsBtn) {
        parentStatsBtn.addEventListener("click", () => {
            const firstStreakTurn = Number(parentStatsBtn.dataset.firstStreakTurn || 0);
            if (!firstStreakTurn) return;
            const targetYear = firstStreakTurn <= 24 ? "junior" : (firstStreakTurn <= 48 ? "classic" : "senior");
            if (state.parentYearView !== "planned" && state.parentYearView !== targetYear) {
                state.userPickedParentYear = true;
                state.parentYearView = targetYear;
                state.parentCalRenderSig = "";
                renderParentPanel(state.session);
            }
            const grid = $("parent-calendar-grid");
            let el = grid && grid.querySelector(`[data-turn="${firstStreakTurn}"]:not(:disabled)`);
            if (!el && state.parentCalSearch) {
                state.parentCalSearch = "";
                const searchInp = $("parent-race-search");
                if (searchInp) searchInp.value = "";
                const searchReset = $("parent-race-search-reset");
                if (searchReset) searchReset.hidden = true;
                state.parentCalRenderSig = "";
                renderParentPanel(state.session);
                el = grid && grid.querySelector(`[data-turn="${firstStreakTurn}"]:not(:disabled)`);
            }
            if (el) {
                el.scrollIntoView({ behavior: scrollBehaviorMode(), block: "center" });
                el.focus({ preventScroll: true });
            }
        });
    }
    bindParentShop();
    bindInlineConfirm($("parent-filter-reset-btn"), "All Any", "Set all Any?", 3000, () => {
        saveActiveSkillConfig({ filter_masks: [...PARENT_FULL_MASKS], filter_preset: "all" });
        const matchBtn = $("parent-filter-match-uma-btn");
        const nextFocus = (matchBtn && !matchBtn.disabled)
            ? matchBtn
            : document.querySelector("#parent-filter-rows .ink-opt:not(:disabled)");
        if (nextFocus) nextFocus.focus({ preventScroll: true });
    });
    const parentMatchBtn = $("parent-filter-match-uma-btn");
    if (parentMatchBtn) {
        parentMatchBtn.addEventListener("click", () => {
            const cfg = getActiveSkillConfig(state.session);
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
            saveActiveSkillConfig({ filter_masks: nextMasks });
        });
    }
    const parentSearch = $("parent-race-search");
    const parentSearchReset = $("parent-race-search-reset");
    if (parentSearch) {
        let raceSearchTimer = null;
        parentSearch.addEventListener("input", (event) => {
            const val = event.target.value || "";
            if (parentSearchReset) parentSearchReset.hidden = !val;
            if (state.parentAutoNote) state.parentAutoNote = "";
            clearTimeout(raceSearchTimer);
            raceSearchTimer = setTimeout(() => {
                state.parentCalSearch = val;
                renderParentPanel(state.session);
            }, 100);
        });
        parentSearch.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && parentSearch.value) {
                event.preventDefault();
                event.stopPropagation();
                clearTimeout(raceSearchTimer);
                parentSearch.value = "";
                state.parentCalSearch = "";
                if (parentSearchReset) parentSearchReset.hidden = true;
                renderParentPanel(state.session);
            }
        });
        if (parentSearchReset) {
            parentSearchReset.addEventListener("click", () => {
                clearTimeout(raceSearchTimer);
                parentSearch.value = "";
                state.parentCalSearch = "";
                parentSearchReset.hidden = true;
                renderParentPanel(state.session);
                parentSearch.focus({ preventScroll: true });
            });
        }
    }
    const renderParentEventsNow = () => {
        if (!state.session) return;
        const locked = Boolean((state.session.runner && state.session.runner.running === true) || state.careerStarting);
        renderParentEventsBlock(state.session, getParentConfig(state.session), locked);
    };
    const parentSkillSearch = $("parent-skill-search");
    const parentSkillReset = $("parent-skill-search-reset");
    const parentSkillField = parentSkillSearch ? parentSkillSearch.closest(".parent-skill-search-field") : null;
    const parentSkillSuggest = $("parent-skill-suggest");
    if (parentSkillSearch) {
        let skillSearchTimer = null;
        parentSkillSearch.addEventListener("input", (event) => {
            const val = event.target.value || "";
            if (parentSkillReset) parentSkillReset.hidden = !val;
            clearTimeout(skillSearchTimer);
            skillSearchTimer = setTimeout(() => {
                state.parentSkillSearch = val;
                state.parentSkillFocused = true;
                state.parentSkillActiveIdx = -1;
                renderParentEventsNow();
            }, 100);
        });
        parentSkillSearch.addEventListener("keydown", (event) => {
            if (!parentSkillSuggest || parentSkillSuggest.hidden) {
                if (event.key === "Escape" && parentSkillSearch.value) {
                    event.preventDefault();
                    event.stopPropagation();
                    clearTimeout(skillSearchTimer);
                    parentSkillSearch.value = "";
                    state.parentSkillSearch = "";
                    if (parentSkillReset) parentSkillReset.hidden = true;
                    renderParentEventsNow();
                    return;
                }
                if (event.key === "ArrowDown" && !state.parentSkillFocused) {
                    event.preventDefault();
                    state.parentSkillFocused = true;
                    renderParentEventsNow();
                }
                return;
            }
            const opts = Array.from(parentSkillSuggest.querySelectorAll('[role="option"]')).filter((b) => !b.disabled);
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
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
        parentSkillSearch.addEventListener("click", () => {
            if (!parentSkillSearch.disabled && !state.parentSkillFocused) {
                state.suppressNextSkillSuggest = false;
                state.parentSkillFocused = true;
                renderParentEventsNow();
            }
        });
        if (parentSkillReset) {
            parentSkillReset.addEventListener("click", () => {
                clearTimeout(skillSearchTimer);
                parentSkillSearch.value = "";
                state.parentSkillSearch = "";
                parentSkillReset.hidden = true;
                state.parentSkillActiveIdx = -1;
                renderParentEventsNow();
                parentSkillSearch.focus({ preventScroll: true });
            });
        }
    }
    const handleSuggestFocusIn = () => {
        if (state.suppressNextSkillSuggest) {
            state.suppressNextSkillSuggest = false;
            return;
        }
        if (!state.parentSkillFocused) {
            state.parentSkillFocused = true;
            renderParentEventsNow();
        }
    };
    const handleSuggestFocusOut = (event) => {
        const rel = event.relatedTarget;
        if (rel && ((parentSkillField && parentSkillField.contains(rel)) || (parentSkillSuggest && parentSkillSuggest.contains(rel)))) {
            return;
        }
        if (state.parentSkillFocused) {
            closeParentSkillSuggest(false);
            renderParentEventsNow();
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

    const parentDeckToggle = $("parent-deck-skills-toggle");
    if (parentDeckToggle) {
        parentDeckToggle.addEventListener("click", () => {
            state.parentDeckSkillsOpen = !state.parentDeckSkillsOpen;
            renderParentEventsNow();
        });
    }
    const parentEvSearch = $("parent-event-search");
    const parentEvSearchReset = $("parent-event-search-reset");
    if (parentEvSearch) {
        let evSearchTimer = null;
        parentEvSearch.addEventListener("input", (event) => {
            const val = event.target.value || "";
            if (parentEvSearchReset) parentEvSearchReset.hidden = !val;
            clearTimeout(evSearchTimer);
            evSearchTimer = setTimeout(() => {
                state.parentEvSearch = val;
                state.parentEvLimit = 24;
                renderParentEventsNow();
            }, 100);
        });
        parentEvSearch.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && parentEvSearch.value) {
                event.preventDefault();
                event.stopPropagation();
                clearTimeout(evSearchTimer);
                parentEvSearch.value = "";
                state.parentEvSearch = "";
                state.parentEvLimit = 24;
                if (parentEvSearchReset) parentEvSearchReset.hidden = true;
                renderParentEventsNow();
            }
        });
        if (parentEvSearchReset) {
            parentEvSearchReset.addEventListener("click", () => {
                clearTimeout(evSearchTimer);
                parentEvSearch.value = "";
                state.parentEvSearch = "";
                state.parentEvLimit = 24;
                parentEvSearchReset.hidden = true;
                renderParentEventsNow();
                parentEvSearch.focus({ preventScroll: true });
            });
        }
    }
    const parentEvSkillOnly = $("parent-ev-skill-only-btn");
    if (parentEvSkillOnly) {
        parentEvSkillOnly.addEventListener("click", () => {
            state.parentEvSkillOnly = !state.parentEvSkillOnly;
            renderParentEventsNow();
        });
    }
    bindInlineConfirm($("parent-ev-clear-btn"), "Clear skills", "Clear?", 3000, () => {
        state.suppressNextSkillSuggest = true;
        closeParentSkillSuggest(false);
        saveParentConfig({ target_skills: [] });
        const inp = $("parent-skill-search");
        if (inp && !inp.disabled) inp.focus({ preventScroll: true });
    });
    bindInlineConfirm($("parent-ev-unpin-all-btn"), "Unpin all", "Unpin?", 3000, () => {
        saveParentConfig({ event_locks: {} });
        const actTab = document.querySelector('#parent-ev-tabs [aria-selected="true"]:not(:disabled)');
        if (actTab) actTab.focus({ preventScroll: true });
    });
    const parentModalBackdrop = $("parent-turn-modal");
    if (parentModalBackdrop) {
        let modalPointerDownOnBackdrop = false;
        parentModalBackdrop.addEventListener("pointerdown", (event) => {
            modalPointerDownOnBackdrop = event.target === parentModalBackdrop;
        });
        parentModalBackdrop.addEventListener("click", (event) => {
            const hit = modalPointerDownOnBackdrop && event.target === parentModalBackdrop;
            modalPointerDownOnBackdrop = false;
            if (hit) {
                closeParentTurnModal(true);
            }
        });
        document.addEventListener("keydown", (event) => {
            if (!state.parentModalTurn || parentModalBackdrop.hidden) return;
            const dialogBox = parentModalBackdrop.querySelector(".parent-modal");
            if (!dialogBox) return;
            if (event.key === "Tab") {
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
                return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
                const listHost = $("parent-modal-list");
                const active = document.activeElement;
                if (!listHost || !active || !listHost.contains(active) || !active.classList.contains("parent-pick-card")) {
                    return;
                }
                const cards = Array.from(listHost.querySelectorAll("button.parent-pick-card:not(:disabled)"));
                if (!cards.length) return;
                event.preventDefault();
                const cur = cards.indexOf(active);
                let nextIdx = 0;
                if (event.key === "Home") nextIdx = 0;
                else if (event.key === "End") nextIdx = cards.length - 1;
                else if (event.key === "ArrowDown") nextIdx = cur >= 0 ? (cur + 1) % cards.length : 0;
                else nextIdx = cur > 0 ? cur - 1 : cards.length - 1;
                cards[nextIdx].focus({ preventScroll: true });
                cards[nextIdx].scrollIntoView({ block: "nearest" });
            }
        });
    }
    const parentModalClose = $("parent-modal-close-btn");
    if (parentModalClose) {
        parentModalClose.addEventListener("click", () => closeParentTurnModal(true));
    }
    bindInlineConfirm($("parent-modal-clear-btn"), "Remove", "Remove?", 3000, () => {
        const running = Boolean((state.session && state.session.runner && state.session.runner.running === true) || state.careerStarting);
        const t = state.parentModalTurn;
        const isPast = Boolean(t && activeCareerInfo(state.session) && Number(t) < getParentCurrentTurn(state.session));
        if (!t || running || isPast) return;
        const cfg = getParentConfig(state.session);
        const nextSched = { ...(cfg.race_schedule || {}) };
        delete nextSched[String(t)];
        state.parentAutoNote = "";
        closeParentTurnModal(false);
        saveParentConfig({ race_schedule: nextSched });
        focusParentCalendarTurn(t);
    });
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
        syncPlannerScrollState();
        updatePlannerShortcut();
        const compactPhone = Boolean(window.innerWidth <= 520);
        if (state.session && state.keyLastCompactPhone !== compactPhone) {
            renderKeyStatus(state.session);
        }
        const editor = $("keybar-editor") || $("key-popover");
        if (editor && !editor.hidden) {
            positionKeyPopover();
        }
        const updPop = $("update-popover");
        if (updPop && !updPop.hidden) {
            positionUpdatePopover();
        }
        const isCompactDock = Boolean(window.innerWidth <= 960);
        const isPhoneDock = Boolean(window.innerWidth <= 679);
        if (
            state.session &&
            state.session.runner &&
            state.session.runner.running === true &&
            (state.lastCompactDock !== isCompactDock || state.lastPhoneDock !== isPhoneDock)
        ) {
            renderRunner(state.session.runner);
        }
    }, { passive: true });
    window.addEventListener("scroll", () => {
        syncPlannerScrollState();
        const editor = $("keybar-editor") || $("key-popover");
        if (editor && !editor.hidden) {
            positionKeyPopover(true);
        }
        const updPop = $("update-popover");
        if (updPop && !updPop.hidden) {
            positionUpdatePopover(true);
        }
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

    const gmPoints = Array.from(document.querySelectorAll(".gm-point"));
    const toggleGoddessLock = (gName) => {
        state.goddessFilterLocked = state.goddessFilterLocked === gName ? "" : gName;
        syncGoddessFilter("");
    };
    const canHover = Boolean(window.matchMedia && window.matchMedia("(hover: hover)").matches);
    gmPoints.forEach((point, idx) => {
        const gName = point.dataset.goddess || GM_GODDESS_NAMES[idx];
        if (!gName) {
            return;
        }
        point.addEventListener("click", () => {
            toggleGoddessLock(gName);
        });
        point.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                toggleGoddessLock(gName);
            } else if (event.key === "Escape" && state.goddessFilterLocked) {
                event.preventDefault();
                event.stopPropagation();
                clearGoddessFilterLock();
            }
        });
        if (canHover) {
            point.addEventListener("mouseenter", () => {
                if (!state.goddessFilterLocked) {
                    syncGoddessFilter(gName);
                }
            });
            point.addEventListener("mouseleave", () => {
                if (!state.goddessFilterLocked) {
                    syncGoddessFilter("");
                }
            });
        }
    });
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

async function bootstrapSession() {
    const startedAt = Date.now();
    const statusNode = document.querySelector(".loading-status");
    let phase = "Initializing";
    const loadingClock = setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        if (seconds >= 1 && statusNode) statusNode.classList.add("is-live");
        if (seconds >= 4 && statusNode) statusNode.textContent = phase + " · " + seconds + "s";
    }, 1000);
    const bootBtn = $("boot-retry-btn");
    if (bootBtn) bootBtn.hidden = true;
    hideFinalizeRetryPanel();
    try {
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
                restoreError = (error && error.message) || "Could not restore saved session.";
                session = await refreshSession();
            }
        }
        phase = session.logged_in ? "Loading account" : "Opening sign-in";
        if (statusNode) statusNode.textContent = phase;
        session = await pushBrainKey(session);
        if (!session.logged_in) {
            if (restoreError) {
                if (/(expired|invalid|revoked|rejected|unauthorized|token)/i.test(restoreError)) {
                    saveSteamToken("");
                    restoreError = "Saved session expired. Sign in again.";
                } else {
                    restoreError = formatAuthError(restoreError);
                }
            }
            const nextTab = defaultAuthTab(session);
            setAuthTab(nextTab, nextTab === "qr", { preserveError: Boolean(restoreError) });
            if (restoreError) {
                showAuthError(restoreError);
            }
        }
        startRunnerPolling();
        if (alreadySignedIn && !session.runner?.running && !session.dailies?.running) {
            refreshCareer();
        }
    } catch (_error) {
        markDisconnected();
        document.body.classList.add("pre-login");
        document.body.dataset.view = "login";
        const loginView = $("login-view");
        if (loginView) {
            loginView.classList.add("active");
            loginView.style.display = "flex";
        }
        const dashView = $("dashboard-view");
        if (dashView) {
            dashView.classList.remove("active");
        }
        const tabs = $("auth-mode-tabs");
        const credPanel = $("credentials-panel");
        const qrPanel = $("qr-panel");
        const finPanel = $("finalize-retry-panel");
        if (tabs) tabs.hidden = true;
        if (credPanel) credPanel.hidden = true;
        if (qrPanel) qrPanel.hidden = true;
        if (finPanel) finPanel.hidden = true;
        if (bootBtn) {
            bootBtn.hidden = false;
            bootBtn.disabled = false;
            bootBtn.textContent = "Retry";
        }
        syncAuthErrorSlot("auth-error-slot-sheet");
        showAuthError("Could not connect to Sweepy. Check that the server is running.");
    } finally {
        clearInterval(loadingClock);
        hideLoading();
    }
}

async function init() {
    const appShell = $("app");
    const loadingNode = $("loading-screen");
    if (appShell && loadingNode && !loadingNode.hidden) {
        appShell.inert = true;
    }
    if (!state.staticBound) {
        state.staticBound = true;
        state.parentMinApt = readParentMinApt();
        bindStatic();
        bindUtilitiesEvents();
        loadPortraitManifest();
    }
    await bootstrapSession();
}

document.addEventListener("DOMContentLoaded", init);

document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
        syncReconnectTimer();
        return;
    }
    if (state.updating || state.updateRestarting) {
        triggerImmediateHealthProbe();
        return;
    }
    if (state.authConnecting) {
        return;
    }
    if (state.credPollActive && state.credPollSeq !== state.authSeq) {
        clearTimeout(state.credTimer);
        pollCredentials();
        return;
    }
    if (state.qrActive && state.qrPollSeq !== state.authSeq) {
        clearTimeout(state.qrTimer);
        pollQr();
        return;
    }
    if (state.session && state.session.logged_in) {
        if (state.session.runner && state.session.runner.running && !state.runnerPollInFlight && !state.careerStopping) {
            pollRunnerOnce();
        } else if (state.dailies && state.dailies.running) {
            fetchUtilitiesDailiesStatus();
        } else if (
            state.disconnected ||
            (state.session.brain && state.session.brain.has_api_key && !state.session.brain.online && state.keyError !== "Invalid or revoked API key.")
        ) {
            refreshSession(false).catch(() => markDisconnected());
        }
        const awaitingPerm = Boolean(
            state.updateAwaitingPermission ||
            (state.update && (state.update.stage === "awaiting_permission" || state.update.action === "open_settings"))
        );
        if (awaitingPerm) {
            startUpdatePermissionResumePolling(5000);
        } else if (
            state.updatePopoverOpen ||
            (state.update && (
                UPDATE_POLL_STATES.has(state.update.state) ||
                state.update.stage === "awaiting_user_action" ||
                state.update.stage === "awaiting_foreground"
            ))
        ) {
            fetchUpdateStatus();
        }
    }
    syncReconnectTimer();
});

const UTILITIES_FOLIOS = [
    { id: "ledger", panelId: "utilities-left-ledger", label: "Account" },
    { id: "veterans", panelId: "veterans", label: "Veterans" },
    { id: "dailies", panelId: "utilities-left-dailies", label: "Dailies" },
];

const DAILY_TASK_LABELS = {
    daily_races: "Daily Races",
    daily_legend_race: "Legend Race",
    club: "Club Shoes",
    team_stadium: "Team Trials",
};

const DAILY_RACE_NAMES = {
    1: "Monies Easy",
    2: "Monies Normal",
    3: "Monies Hard",
    4: "Monies Extreme",
    5: "Support Pts Easy",
    6: "Support Pts Normal",
    7: "Support Pts Hard",
    8: "Support Pts Extreme",
};

const CLUB_SHOE_KEYS = {
    "1": "sprint",
    "4": "mile",
    "7": "medium",
    "10": "long",
    "13": "dirt",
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
        if (el.textContent !== "") el.textContent = "";
        return;
    }
    el.setAttribute("role", kind === "error" ? "alert" : "status");
    el.className = kind === "error" ? "banner error" : "banner";
    el.style.display = "block";
    const clean = sanitizeText(text);
    if (el.textContent !== clean) {
        el.textContent = clean;
    }
}

function closeUtilitiesPicker() {
    const picker = $("daily-picker");
    if (picker && picker.open) {
        picker.close();
    }
    if (picker) {
        picker.classList.remove("is-sheet");
        picker.removeAttribute("aria-modal");
    }
    const listEl = $("daily-options");
    if (listEl) {
        listEl.style.maxHeight = "";
    }
    if (state.pickerAnchor) {
        state.pickerAnchor.setAttribute("aria-expanded", "false");
        state.pickerAnchor = null;
    }
}

function syncUtilitiesTopbarStatus(session) {
    const careerRunning = Boolean(session && session.runner && session.runner.running === true);
    const d = state.dailies || (session && session.dailies) || {};
    const dailiesRunning = Boolean(d.running);
    const anyRunning = Boolean(careerRunning || dailiesRunning);
    const isDailies = state.utilitiesFolio === "dailies";
    const resultEntries = Object.entries(d.results || {}).filter(([task]) => DAILY_TASK_LABELS[task]);
    const failedCount = resultEntries.filter(([, info]) => info && info.ok === false).length;
    const rawErr = d.error ? sanitizeText(d.error) : "";
    const hasDailyErr = Boolean(!anyRunning && (failedCount > 0 || rawErr || state.dailiesUiError));
    const refreshBtn = $("util-account-refresh-btn");
    const badge = $("utilities-status-badge");
    if (refreshBtn) {
        refreshBtn.hidden = anyRunning;
    }
    if (badge) {
        if (anyRunning) {
            badge.hidden = false;
            let text = "CAREER RUNNING";
            if (!careerRunning) {
                text = isDailies
                    ? (state.dailiesReconnecting ? "RECONNECTING" : (state.dailiesStopping ? "STOPPING" : "RUNNING"))
                    : "DAILIES RUNNING";
            }
            if (badge.textContent !== text) badge.textContent = text;
            badge.className = "status-mark is-running";
        } else if (hasDailyErr) {
            badge.hidden = false;
            const errText = failedCount > 0 ? `${failedCount} FAILED` : "ERROR";
            if (badge.textContent !== errText) badge.textContent = errText;
            badge.className = "status-mark is-error";
        } else {
            badge.hidden = true;
        }
    }
}

function renderUtilitiesPanel(session) {
    const panel = $("utilities-panel");
    if (!panel) {
        return;
    }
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
                    closeUtilitiesPicker();
                    if (state.utilitiesFolio !== f.id) {
                        if (state.utilRefreshFlashTimer) {
                            clearTimeout(state.utilRefreshFlashTimer);
                            state.utilRefreshFlashTimer = null;
                            const rf = $("util-account-refresh-btn");
                            if (rf && !state.careerRefreshing && !state.utilVetRefreshing) {
                                rf.textContent = "Refresh";
                            }
                        }
                        if (!state.disconnected) {
                            setBanner("util-account-feedback", "", "");
                        }
                    }
                    state.utilitiesFolio = f.id;
                    renderUtilitiesPanel(state.session);
                    if (f.id === "dailies") {
                        fetchUtilitiesDailiesStatus();
                    }
                });
                tabsHost.append(btn);
                const linkedPanel = $(f.panelId);
                if (linkedPanel) {
                    linkedPanel.setAttribute("aria-labelledby", btn.id);
                }
            }
            bindTablistKeys(tabsHost);
        }
        Array.from(tabsHost.children).forEach((btn, idx) => {
            const f = UTILITIES_FOLIOS[idx];
            if (!f) return;
            const active = state.utilitiesFolio === f.id;
            btn.classList.toggle("is-active", active);
            btn.setAttribute("aria-selected", String(active));
            btn.tabIndex = active ? 0 : -1;
            btn.disabled = false;
            btn.title = "";
        });
    }
    const ledgerView = $("utilities-left-ledger");
    const dailiesView = $("utilities-left-dailies");
    if (ledgerView) {
        ledgerView.hidden = isDailies || isVeterans;
        $("veterans").hidden = !isVeterans;
        $("util-account-hero").hidden = isVeterans || isDailies;
        if (isVeterans && state.selectedTab === "utilities") veteranDesk.load();
    }
    if (dailiesView) {
        dailiesView.hidden = !isDailies;
    }
    syncUtilitiesTopbarStatus(session);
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
            if (noteEl.textContent !== cleanNote) {
                noteEl.textContent = cleanNote;
            }
            if (noteEl.title !== cleanNote) {
                noteEl.title = cleanNote;
            }
        }
        const dd = row.querySelector("dd");
        if (dd) {
            dd.className = r.isErr ? "is-err" : (r.isGold ? "is-gold" : "");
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
    renderTrainerIdentity(session);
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
            isAccent: vetMax > 0 && Number(counts.veterans || 0) >= Math.max(1, vetMax - 5),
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
        { label: "Goddess statues", value: fmtNum(s.goddess_statues), dtNote: "", isGold: false },
        { label: "Alarm clocks", value: fmtNum(s.clocks), dtNote: "", isGold: false, isErr: Number(s.clocks || 0) === 0 },
        { label: "Carrot jelly", value: fmtNum(s.carrot_jelly), dtNote: "", isGold: false },
        { label: "Mini carrot jelly", value: fmtNum(s.carrot_jelly_mini), dtNote: "", isGold: false },
        { label: "Toughness 30", value: fmtNum(s.toughness_30), dtNote: "", isGold: false },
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
            isGold: Number(rp.current || 0) >= Number(rp.max || 5),
        },
        { label: "Daily Races", value: fmtNum(s.daily_race_tickets), dtNote: "", isGold: false },
        {
            label: "Legend Race",
            value: fmtNum(s.daily_legend_tickets),
            denom: "",
            dtNote: Number(s.legend_race_tickets || 0) > 0 ? `${fmtNum(s.legend_race_tickets)} event in-game` : "",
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
            dtNote: "",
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
    const legSel = $("util-legend-select");
    if (legSel) {
        cfg.daily_legend_race_id = Number(legSel.value);
    }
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

function activeDailyTaskFromSnapshot(d) {
    const step = String((d && d.step) || "");
    const key = step.split("/")[0];
    if (key.startsWith("circle")) return "club";
    if (key === "daily_race" || key === "daily_race_skip") return "daily_races";
    if (DAILY_TASK_LABELS[key]) return key;
    return "";
}

function renderDailyProgress(d) {
    const host = $("util-daily-progress");
    if (!host) return;
    host.hidden = !d.running;
    if (!d.running) return;
    const step = d.step || "";
    const task = activeDailyTaskFromSnapshot(d);
    const hist = Array.isArray(d.history) ? d.history : [];
    const last = hist.length ? hist[hist.length - 1] : null;
    const label = DAILY_TASK_LABELS[task] || (step ? "Account" : (last && DAILY_TASK_LABELS[last.task]));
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
    const d = state.dailies || (session && session.dailies) || {};
    const cfg = state.dailiesConfig || d.config || (session && session.dailies_config) || {};
    const dailiesRunning = Boolean(d.running);
    const activeTask = dailiesRunning ? activeDailyTaskFromSnapshot(d) : "";
    const balances = session && session.account_summary;
    const clubId = balances && balances.counts ? balances.counts.club_id : undefined;
    const noClub = clubId !== undefined && clubId !== null && Number(clubId) === 0;

    syncUtilitiesTopbarStatus(session);

    paintDailiesHumanize(cfg.humanize_timings !== false);
    const humanBtn = $("util-dailies-humanize-btn");
    if (humanBtn) {
        humanBtn.disabled = dailiesRunning || state.dailiesPending;
    }
    const ridSel = $("util-daily-race-select");
    if (ridSel && document.activeElement !== ridSel) {
        ridSel.value = String(cfg.daily_race_id || 4);
    }
    const shoeSel = $("util-club-shoe-select");
    if (shoeSel) {
        if (document.activeElement !== shoeSel) {
            shoeSel.value = String(cfg.club_shoe_id || 1);
        }
        const shoes = balances && balances.shoes ? balances.shoes : null;
        for (const opt of shoeSel.options) {
            const sKey = CLUB_SHOE_KEYS[String(opt.value)];
            opt.dataset.pickerDetail = sKey && shoes && shoes[sKey] != null ? fmtNum(shoes[sKey]) : "";
        }
    }
    const ttStr = $("util-tt-strength");
    if (ttStr && document.activeElement !== ttStr) {
        ttStr.value = String(cfg.tt_opponent_strength || 2);
    }
    const legend = $("util-legend-select");
    const tasks = session && session.daily_tasks;
    for (const input of document.querySelectorAll("[data-daily-task]")) {
        const taskKey = String(input.dataset.dailyTask || "");
        const unavailable = Boolean(tasks && !tasks.includes(taskKey));
        input.disabled = unavailable || dailiesRunning || state.dailiesPending || (taskKey === "club" && noClub);
        const row = input.closest(".daily-task");
        if (row) {
            row.hidden = unavailable;
            row.classList.toggle("is-active-task", Boolean(dailiesRunning && activeTask && taskKey === activeTask));
        }
    }
    updateCareerControls();
    const races = (session && session.daily_legends) || [];
    if (legend) {
        if (legend.options.length !== races.length || races.some((r, i) => legend.options[i].value !== String(r.id) || legend.options[i].text !== sanitizeText(r.name))) {
            legend.length = 0;
            for (const race of races) {
                legend.add(new Option(sanitizeText(race.name), String(race.id)));
            }
        }
        for (let i = 0; i < races.length && i < legend.options.length; i += 1) {
            const dist = Number(races[i] && races[i].distance);
            if (Number.isFinite(dist) && dist > 0) {
                const bracket = dist < 1600 ? "Sprint" : (dist < 2000 ? "Mile" : (dist < 2500 ? "Medium" : "Long"));
                legend.options[i].dataset.pickerDetail = `${bracket} ${dist}m`;
            } else {
                legend.options[i].dataset.pickerDetail = "";
            }
        }
        legend.value = String(cfg.daily_legend_race_id || 10026);
        if (legend.selectedIndex < 0) legend.value = "10026";
        if (legend.selectedIndex < 0 && legend.options.length > 0) legend.selectedIndex = 0;
    }
    const controlsLocked = dailiesRunning || state.dailiesPending;
    for (const select of document.querySelectorAll(".daily-task select")) {
        syncCustomSelect(select, { disabled: controlsLocked || (select === shoeSel && noClub), isLegend: select === legend });
    }
    const picker = $("daily-picker");
    if (picker && picker.open && (dailiesRunning || (state.pickerAnchor && (state.pickerAnchor.disabled || state.pickerAnchor.offsetParent === null)))) {
        closeUtilitiesPicker();
    }

    const balanceRows = [
        ["daily_races", balances ? balances.daily_race_tickets : null],
        ["daily_legend_race", balances ? balances.daily_legend_tickets : null],
        ["team_stadium", balances && balances.rp ? balances.rp.current : null],
    ];
    for (const [key, amount] of balanceRows) {
        const inp = document.querySelector(`[data-daily-task="${key}"]`);
        const label = inp ? inp.closest("label") : null;
        if (!label) continue;
        let quantity = label.querySelector(".daily-balance");
        if (amount == null) {
            if (quantity) quantity.remove();
            continue;
        }
        if (!quantity) {
            quantity = make("small", "daily-balance");
            label.append(quantity);
        }
        quantity.textContent = amount + (key === "team_stadium" ? " RP" : " left");
        quantity.title = key === "team_stadium" ? "RP left" : "Tickets left";
        quantity.classList.toggle("is-empty", Number(amount) <= 0);
    }
    const clubInp = document.querySelector('[data-daily-task="club"]');
    const clubLabel = clubInp ? clubInp.closest("label") : null;
    if (clubLabel) {
        let clubBal = clubLabel.querySelector(".daily-balance");
        if (noClub) {
            if (!clubBal) {
                clubBal = make("small", "daily-balance is-empty");
                clubLabel.append(clubBal);
            }
            clubBal.textContent = "No club";
            clubBal.classList.add("is-empty");
            clubBal.title = "Not in a club";
        } else if (clubId !== undefined && clubId !== null && Number(clubId) > 0) {
            if (!clubBal) {
                clubBal = make("small", "daily-balance");
                clubLabel.append(clubBal);
            }
            clubBal.textContent = "Donates all";
            clubBal.classList.remove("is-empty");
            clubBal.title = "Collects received shoes, donates all shoe types (up to 10/day), and requests selected shoe";
        } else if (clubBal) {
            clubBal.remove();
        }
    }

    const stopBtn = $("util-dailies-stop-btn");
    const runSelBtn = $("util-dailies-run-selected-btn");
    if (stopBtn) {
        stopBtn.hidden = !dailiesRunning;
        if (runSelBtn) runSelBtn.hidden = dailiesRunning;
        stopBtn.disabled = !dailiesRunning || state.dailiesPending || state.dailiesStopping;
        stopBtn.textContent = state.dailiesStopping ? "Stopping..." : "Stop";
    }
    renderDailyProgress(d);

    const logTitle = document.querySelector("#utilities-left-dailies .util-pane-log .sec-title");
    if (logTitle) {
        logTitle.textContent = dailiesRunning ? "Live run" : "Last run";
    }

    const resultEntries = Object.entries(d.results || {}).filter(([task]) => DAILY_TASK_LABELS[task]);
    const failedEntries = resultEntries.filter(([, info]) => info && info.ok === false);
    const summaryMeta = $("util-dailies-summary-meta");
    if (summaryMeta) {
        const resCount = resultEntries.length;
        if (dailiesRunning) {
            const totalTasks = Number(d.total_tasks || state.dailiesRunTotal || 0);
            const seconds = Math.floor(d.elapsed_sec || 0);
            const clockStr = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
            summaryMeta.textContent = totalTasks > 0
                ? `${resCount} / ${totalTasks} · ${clockStr}`
                : clockStr;
            summaryMeta.classList.remove("is-err");
        } else if (resCount > 0) {
            const failCount = failedEntries.length;
            const okCount = resCount - failCount;
            const dur = d.elapsed_sec ? formatDailyDuration(d.elapsed_sec) : "";
            const stLower = String(d.status || "").toLowerCase();
            summaryMeta.classList.toggle("is-err", failCount > 0);
            if (failCount > 0) {
                const bits = [];
                if (stLower === "stopped") bits.push("Stopped");
                if (okCount > 0) bits.push(`${okCount} ok`);
                bits.push(`${failCount} failed`);
                if (dur) bits.push(dur);
                summaryMeta.textContent = bits.join(" · ");
            } else {
                const pfx = stLower === "stopped" ? "Stopped · " : "";
                const cWord = resCount === 1 ? "task" : "tasks";
                summaryMeta.textContent = dur ? `${pfx}${resCount} ${cWord} · ${dur}` : `${pfx}${resCount} ${cWord}`;
            }
        } else {
            summaryMeta.textContent = "";
            summaryMeta.classList.remove("is-err");
        }
    }

    const rawDailyErr = d.error ? sanitizeText(d.error) : "";
    let matchedFailTask = "";
    if (rawDailyErr && failedEntries.length > 0) {
        const errLower = rawDailyErr.toLowerCase();
        for (const [task, info] of failedEntries) {
            const sum = sanitizeText((info && info.summary) || "");
            const lbl = String(DAILY_TASK_LABELS[task] || "").toLowerCase();
            if (
                (sum && (sum === rawDailyErr || rawDailyErr.includes(sum) || sum.includes(rawDailyErr))) ||
                (lbl && errLower.includes(lbl))
            ) {
                matchedFailTask = task;
                break;
            }
        }
        if (!matchedFailTask && failedEntries.length === 1 && String(d.status || "").toLowerCase() === "error") {
            const [onlyTask, onlyInfo] = failedEntries[0];
            const sumWords = sanitizeText((onlyInfo && onlyInfo.summary) || "").toLowerCase().match(/[a-z0-9]{4,}/g) || [];
            if (sumWords.some((w) => errLower.includes(w))) {
                matchedFailTask = onlyTask;
            }
        }
    }
    const diagMatch = matchedFailTask ? rawDailyErr.match(/\((?:HTTP\s*\d+|\d+)\)/i) : null;
    const diagCode = diagMatch ? diagMatch[0] : "";
    let bannerText = state.dailiesUiError || rawDailyErr;
    if (!bannerText && failedEntries.length > 0) {
        if (failedEntries.length === 1) {
            const [failTask, failInfo] = failedEntries[0];
            const taskLbl = DAILY_TASK_LABELS[failTask] || failTask;
            const failSum = sanitizeText((failInfo && failInfo.summary) || "");
            bannerText = failSum ? `${taskLbl} failed: ${failSum}` : `${taskLbl} failed.`;
        } else {
            const names = failedEntries.map(([t]) => DAILY_TASK_LABELS[t] || t).join(", ");
            bannerText = `${failedEntries.length} daily tasks failed (${names}).`;
        }
    }
    setBanner("util-dailies-error", bannerText, "error");
    const dailyErrNode = $("util-dailies-error");
    if (dailyErrNode) {
        dailyErrNode.hidden = !bannerText;
    }

    const resultsHost = $("util-dailies-results");
    if (resultsHost) {
        resultsHost.setAttribute("aria-live", "polite");
        resultsHost.innerHTML = "";
        resultsHost.closest(".util-pane-log").hidden = !resultEntries.length && !dailiesRunning;
        for (const [task, info] of resultEntries) {
            const isFail = Boolean(info && info.ok === false);
            let sumText = sanitizeText((info && info.summary) || "");
            if (task === "daily_races") {
                sumText = sumText.replace(/^Skipped race (\d+)\s*[x×]\s*(\d+)$/i, (m, id, cnt) => (DAILY_RACE_NAMES[Number(id)] ? "Skipped " + DAILY_RACE_NAMES[Number(id)] + " × " + cnt : m));
            }
            if (task === "team_stadium" && !isFail && !/\b(?:pts|best|score)\b/i.test(sumText) && Array.isArray(d.history)) {
                let bestScore = 0;
                for (const h of d.history) {
                    if (h && h.task === "team_stadium" && typeof h.detail === "string") {
                        const m = h.detail.match(/^score\s+(\d+)$/i);
                        if (m) {
                            const sc = Number(m[1]);
                            if (Number.isFinite(sc) && sc > bestScore) bestScore = sc;
                        }
                    }
                }
                if (bestScore > 0) {
                    sumText = sumText ? sumText + " · Best " + fmtNum(bestScore) : "Best " + fmtNum(bestScore);
                }
            }
            if (isFail && diagCode && task === matchedFailTask && !sumText.toLowerCase().includes(diagCode.toLowerCase())) {
                sumText = sumText ? `${sumText} ${diagCode}` : diagCode;
            }
            const isSettled = /^(?:settled|finished)\b/i.test(sumText);
            const isNoopText = /^(?:closed|no tickets|no rp left|no cleared race|not in a club|selected race not cleared|selected legend unavailable|weekly tally)/i.test(sumText);
            const isSkip = !isFail && !isSettled && Boolean(
                info && (
                    info.skipped === true ||
                    (info.ok === true && (info.runs === 0 || info.matches === 0)) ||
                    isNoopText
                )
            );
            const row = make("div", `util-result-row${isFail ? " is-err" : (isSkip ? " is-skip" : " is-ok")}`);
            const nameEl = make("span", "util-result-name has-glyph");
            const glyph = make("span", "util-result-glyph", isFail ? "×" : (isSkip ? "-" : "✓"));
            glyph.setAttribute("aria-hidden", "true");
            nameEl.append(glyph, document.createTextNode(DAILY_TASK_LABELS[task] || task));
            row.append(nameEl);
            const sumEl = make("span", "util-result-summary");
            if (isFail) {
                const detailTxt = sumText.replace(/^failed\s*(?:[:·-]\s*)?/i, "").trim();
                sumEl.append(make("span", "util-result-status", "Failed"));
                if (detailTxt) sumEl.append(" · ", document.createTextNode(detailTxt));
            } else {
                sumEl.textContent = sumText;
            }
            row.append(sumEl);
            resultsHost.append(row);
        }
    }
    syncUpdateLockState();
}

function applyDailies(snapshot, started = false) {
    if (!state.session || !state.session.logged_in || !snapshot) return;
    const wasRunning = Boolean(state.dailies && state.dailies.running);
    const isNowRunning = Boolean(snapshot.running);
    state.dailiesStarting = false;
    state.dailiesReconnecting = false;
    if (!isNowRunning) {
        state.dailiesStopping = false;
        state.dailiesRunTotal = 0;
    } else if (Number(snapshot.total_tasks || 0) > 0) {
        state.dailiesRunTotal = Number(snapshot.total_tasks);
    }
    if (snapshot.error) {
        state.dailiesUiError = "";
    }
    state.session.dailies = state.dailies = snapshot;
    renderUtilitiesDailies(state.session);
    if (isNowRunning !== wasRunning) {
        updateCareerControls();
        updateCareerStatusLine(state.session);
        renderRunner(state.session.runner);
        renderCmPanel(state.session);
    }
    updateDocumentTitle();
    syncReconnectTimer();
    if (!wasRunning && isNowRunning && started && (window.innerWidth < 600 || window.innerHeight <= 500) && state.selectedTab === "utilities" && state.utilitiesFolio === "dailies") {
        const progressEl = $("util-daily-progress") || document.querySelector("#utilities-left-dailies .util-pane-log");
        if (progressEl) {
            progressEl.scrollIntoView({ behavior: scrollBehaviorMode(), block: "nearest" });
        }
    }
    if (isNowRunning) {
        ensureDailiesPolling();
    } else {
        stopDailiesPolling();
        if (wasRunning || started) {
            bumpSessionEpoch();
            if (snapshot.status === "stopped") {
                refreshCareer({ fallbackError: "Couldn't refresh account.", silentCareerStatus: true }).then((res) => {
                    if (res && !res.ok && !res.skipped && state.selectedTab === "utilities" && state.utilitiesFolio === "dailies") {
                        state.dailiesUiError = res.error || "Couldn't refresh account.";
                        renderUtilitiesDailies(state.session);
                    }
                });
            } else {
                refreshSession().then((s) => {
                    if (s && s.account_summary) {
                        state.lastFreshRefreshAt = Date.now();
                        if (state.selectedTab === "utilities" && state.utilitiesFolio === "veterans") {
                            veteranDesk.load();
                        }
                    }
                }).catch(() => markDisconnected());
            }
        }
    }
}

async function fetchUtilitiesDailiesStatus() {
    if (state.updating || state.updateRestarting) return;
    if (!state.session || !state.session.logged_in || state.dailiesPollInFlight || state.dailiesPending) return;
    const previous = state.dailies;
    state.dailiesPollInFlight = true;
    try {
        const res = await api("/api/utilities/dailies", "GET", null, 6000);
        if (previous === state.dailies && !state.dailiesPending) applyDailies(res.dailies);
    } catch (_e) {
        if (state.updating || state.updateRestarting) return;
        if (state.dailies && state.dailies.running) {
            state.dailiesReconnecting = true;
            syncUtilitiesTopbarStatus(state.session);
            const prog = $("util-daily-progress");
            if (prog) {
                prog.classList.add("is-waiting");
                prog.replaceChildren(
                    make("strong", "", "Reconnecting"),
                    make("span", "", "No update from Sweepy. Retrying...")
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
    const prevCfg = Object.assign(
        {},
        state.dailiesConfig || (state.dailies && state.dailies.config) || (state.session && state.session.dailies_config) || {}
    );
    const cfg = Object.assign(readDailiesConfigForm(), patch || {});
    state.dailiesConfig = cfg;
    renderUtilitiesDailies(state.session);
    const save = (state.dailiesSave || Promise.resolve()).then(async () => {
        if (cfg !== state.dailiesConfig) return;
        try {
            const res = await api("/api/utilities/dailies/config", "POST", { config: cfg });
            if (cfg === state.dailiesConfig && res.dailies_config) {
                if (state.dailiesUiError && state.dailiesUiError.startsWith("Config save failed:")) {
                    state.dailiesUiError = "";
                }
                state.dailiesConfig = res.dailies_config;
                if (state.session) state.session.dailies_config = res.dailies_config;
                renderUtilitiesDailies(state.session);
            }
        } catch (error) {
            if (cfg === state.dailiesConfig) {
                state.dailiesConfig = prevCfg;
                state.dailiesUiError = `Config save failed: ${sanitizeText((error && error.message) || "Could not save.")}`;
                renderUtilitiesDailies(state.session);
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
    if (state.dailiesPending || (state.dailies && state.dailies.running) ||
        state.careerStarting || state.careerStopping || state.careerRefreshing ||
        !state.session || !state.session.logged_in || (state.session.runner && state.session.runner.running)) return;
    const tasks = selectedDailyTasksFromUi();
    if (tasks.length === 0) {
        state.dailiesUiError = "Select a task.";
        renderUtilitiesDailies(state.session);
        return;
    }
    const cfg = readDailiesConfigForm();
    state.dailiesUiError = "";
    state.dailiesRunTotal = tasks.length;
    await sendDailiesCommand("run", { tasks, config: cfg });
}

async function sendDailiesCommand(command, payload) {
    if (state.dailiesPending) return;
    closeUtilitiesPicker();
    state.dailiesPending = true;
    state.dailiesStarting = command === "run";
    if (command === "stop") {
        state.dailiesStopping = true;
    }
    state.dailiesUiError = "";
    renderUtilitiesDailies(state.session);
    try {
        if (command === "run" && state.dailiesSave) await state.dailiesSave;
        if (!state.session || !state.session.logged_in) {
            state.dailiesPending = false;
            state.dailiesStarting = false;
            if (command === "stop") state.dailiesStopping = false;
            return;
        }
        const res = await api(`/api/utilities/dailies/${command}`, "POST", payload);
        state.dailiesPending = false;
        applyDailies(res.dailies, command === "run");
    } catch (error) {
        state.dailiesPending = false;
        state.dailiesStarting = false;
        if (command === "stop") state.dailiesStopping = false;
        state.dailiesUiError = sanitizeText((error && error.message) || "Command failed.");
        renderUtilitiesDailies(state.session);
        fetchUtilitiesDailiesStatus();
    }
}

function addLegendIcon(button, name) {
    const icon = make("img", "legend-icon");
    icon.alt = "";
    icon.loading = "lazy";
    icon.decoding = "async";
    icon.src = `/assets/sweepy_art/legend_${slugifyPortraitName(name)}.webp`;
    icon.onerror = () => icon.remove();
    button.prepend(icon);
}

function normalizePickerText(str) {
    return String(str || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}

function bindUtilitiesPicker() {
    const dialog = $("daily-picker");
    const pickerTitle = $("daily-picker-title");
    const search = $("daily-search");
    const searchWrap = search ? search.closest(".daily-search-wrap") : null;
    const searchClear = $("daily-search-clear");
    const closeBtn = $("daily-picker-close");
    const list = $("daily-options");
    const empty = $("daily-no-results");
    if (!dialog || !search || !list || !empty) return;
    let anchor = null;

    const SEARCHABLE_IDS = new Set([
        "util-legend-select",
        "vet-target",
        "vet-spark",
        "cm-preset-select",
        "cm-track-select",
        "cm-course-select",
    ]);

    function pickerKindForSelect(selectId) {
        if (selectId === "vet-spark") return "spark";
        if (selectId === "vet-target") return "trainee";
        if (selectId === "cm-preset-select") return "preset";
        if (selectId === "cm-track-select") return "track";
        if (selectId === "cm-course-select") return "course";
        return "opponent";
    }

    function highlightChoiceText(span, fullText, normQuery) {
        span.replaceChildren();
        if (!normQuery) {
            span.textContent = fullText;
            return;
        }
        let normStr = "";
        const origStarts = [];
        const origEnds = [];
        for (let i = 0; i < fullText.length; i += 1) {
            const ch = fullText[i];
            const piece = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            for (let j = 0; j < piece.length; j += 1) {
                normStr += piece[j];
                origStarts.push(i);
                origEnds.push(i + 1);
            }
        }
        const at = normStr.indexOf(normQuery);
        if (at === -1) {
            span.textContent = fullText;
            return;
        }
        const startIdx = origStarts[at];
        const endIdx = origEnds[Math.min(origEnds.length - 1, at + normQuery.length - 1)];
        span.append(
            document.createTextNode(fullText.slice(0, startIdx)),
            make("mark", "", fullText.slice(startIdx, endIdx)),
            document.createTextNode(fullText.slice(endIdx))
        );
    }

    function positionPicker(fromViewport) {
        if (!dialog.open || !anchor) return;
        const rect = anchor.getBoundingClientRect();
        if (anchor.disabled || (rect.width === 0 && rect.height === 0)) {
            dialog.close();
            return;
        }
        const view = window.visualViewport;
        const viewTop = view ? view.offsetTop : 0;
        const viewLeft = view ? view.offsetLeft : 0;
        const viewW = view ? view.width : window.innerWidth;
        const viewH = view ? view.height : window.innerHeight;
        const viewRight = viewLeft + viewW;
        const viewBottom = viewTop + viewH;
        const insets = readSafeAreaInsets();
        const padL = Math.max(8, Math.ceil(insets.left));
        const padR = Math.max(8, Math.ceil(insets.right));
        const padB = Math.max(8, Math.ceil(insets.bottom));
        const topbar = document.querySelector(".topbar");
        const tbRect = topbar ? topbar.getBoundingClientRect() : null;
        const topbarBottom = tbRect && tbRect.height > 0 && tbRect.bottom > 0 ? tbRect.bottom : 0;
        const safeTop = Math.max(viewTop + Math.max(8, Math.ceil(insets.top)), topbarBottom + 4);
        const focusInside = dialog.contains(document.activeElement);
        if (!focusInside && document.activeElement !== search && !fromViewport && (rect.bottom <= topbarBottom || rect.top >= viewBottom)) {
            dialog.close();
            return;
        }

        list.style.maxHeight = "";
        const isSheetViewport = viewW <= 600 || viewH <= 500;
        if (isSheetViewport) {
            dialog.classList.add("is-sheet");
            if (searchWrap) searchWrap.hidden = false;
            const tbPos = topbar ? window.getComputedStyle(topbar).position : "";
            const sheetSafeTop = tbPos === "fixed" || tbPos === "sticky"
                ? safeTop
                : (viewTop + Math.max(8, Math.ceil(insets.top)));
            const sheetTop = sheetSafeTop + 4;
            const sheetMaxH = Math.max(120, viewBottom - sheetTop - Math.max(10, padB));
            const maxWidth = Math.max(160, viewW - padL - padR);
            let sheetWidth;
            let sheetLeft;
            if (viewW <= 600) {
                sheetWidth = maxWidth;
                sheetLeft = viewLeft + padL;
            } else {
                sheetWidth = Math.min(maxWidth, Math.min(360, Math.max(292, Math.ceil(rect.width))));
                sheetLeft = Math.max(viewLeft + padL, Math.min(rect.left, viewRight - sheetWidth - padR));
            }
            dialog.style.left = Math.round(sheetLeft) + "px";
            dialog.style.width = Math.round(sheetWidth) + "px";
            dialog.style.top = Math.round(sheetTop) + "px";
            dialog.style.maxHeight = Math.floor(sheetMaxH) + "px";
            return;
        }

        dialog.classList.remove("is-sheet");
        if (searchWrap) searchWrap.hidden = search.hidden;
        const pane = anchor.closest(".util-pane");
        const hasDetail = Boolean(list.querySelector("small"));
        const minWidth = search.hidden ? (hasDetail ? 196 : 176) : (pane ? 284 : 292);
        const maxWidth = Math.max(160, viewW - padL - padR);
        const width = Math.min(maxWidth, Math.max(minWidth, Math.ceil(rect.width)));
        dialog.style.width = width + "px";

        const desiredLeft = rect.left;
        const rightBound = viewRight - padR;
        let left = desiredLeft + width > rightBound
            ? (rect.right - width)
            : desiredLeft;
        left = Math.max(viewLeft + padL, Math.min(left, rightBound - width));
        dialog.style.left = Math.round(left) + "px";

        const headerH = searchWrap && !searchWrap.hidden ? searchWrap.offsetHeight : 0;
        const firstRow = list.querySelector(".daily-choice:not([hidden])");
        const rowH = firstRow ? Math.ceil(firstRow.getBoundingClientRect().height) : 36;
        const desiredListH = search.hidden
            ? Math.max(304, rowH * 8 + 4)
            : Math.max(352, rowH * 8 + 4);
        const neededH = headerH + Math.min(list.scrollHeight + 4, desiredListH);
        const availBelow = Math.max(0, viewBottom - rect.bottom - Math.max(12, padB));
        const availAbove = Math.max(0, rect.top - safeTop - 4);
        const up = availBelow < Math.min(360, neededH) && availAbove > availBelow;
        const totalAvail = Math.max(0, viewBottom - safeTop - Math.max(16, padB + 8));
        const preferred = up ? availAbove : availBelow;
        const maxH = Math.min(totalAvail, Math.max(preferred, Math.min(120, totalAvail)));
        dialog.style.maxHeight = Math.floor(maxH) + "px";
        const listCap = Math.max(96, Math.floor(Math.min(maxH - headerH - 2, desiredListH)));
        list.style.maxHeight = listCap + "px";

        const h = dialog.offsetHeight;
        let top = up ? (rect.top - h - 4) : (rect.bottom + 4);
        if (top + h > viewBottom - padB) {
            top = viewBottom - h - padB;
        }
        if (top < safeTop) {
            top = safeTop;
        }
        dialog.style.top = Math.round(top) + "px";
    }

    let pickerScrollBound = false;
    const onPickerScroll = (event) => {
        if (!dialog.open) {
            setPickerScrollListening(false);
            return;
        }
        if (!dialog.contains(event.target)) {
            positionPicker(false);
        }
    };
    const setPickerScrollListening = (active) => {
        const want = Boolean(active);
        if (want === pickerScrollBound) return;
        pickerScrollBound = want;
        if (want) {
            document.addEventListener("scroll", onPickerScroll, { capture: true, passive: true });
        } else {
            document.removeEventListener("scroll", onPickerScroll, true);
        }
    };

    const onViewportChange = () => {
        if (dialog.open) positionPicker(true);
    };
    window.addEventListener("resize", onViewportChange, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", onViewportChange, { passive: true });
        window.visualViewport.addEventListener("scroll", onViewportChange, { passive: true });
    }
    let swallowTimer = null;
    let swallowHandler = null;
    const clearSwallow = () => {
        if (swallowTimer !== null) {
            clearTimeout(swallowTimer);
            swallowTimer = null;
        }
        if (swallowHandler) {
            document.removeEventListener("click", swallowHandler, true);
            swallowHandler = null;
        }
    };
    document.addEventListener("pointerdown", (event) => {
        clearSwallow();
        if (!dialog.open) return;
        let hitBackdrop = false;
        if (event.target === dialog) {
            const dr = dialog.getBoundingClientRect();
            hitBackdrop = event.clientX < dr.left || event.clientX > dr.right || event.clientY < dr.top || event.clientY > dr.bottom;
        }
        if (hitBackdrop || (!dialog.contains(event.target) && (!anchor || !anchor.contains(event.target)))) {
            const returnTo = anchor;
            dialog.close();
            if (hitBackdrop && returnTo && typeof returnTo.focus === "function") {
                returnTo.focus({ preventScroll: true });
            }
            const hitOtherSelect = Boolean(event.target && event.target.closest && event.target.closest("button.line-select"));
            if (!hitOtherSelect) {
                swallowHandler = (clickEvent) => {
                    clickEvent.preventDefault();
                    clickEvent.stopPropagation();
                    clearSwallow();
                };
                document.addEventListener("click", swallowHandler, true);
                swallowTimer = setTimeout(clearSwallow, 400);
            }
        }
    });
    document.addEventListener("focusin", (event) => {
        if (dialog.open && !dialog.contains(event.target) && event.target !== anchor) {
            dialog.close();
        }
    });
    dialog.addEventListener("cancel", (event) => {
        if (document.activeElement === search && search.value) {
            event.preventDefault();
            search.value = "";
            filterOptions();
            return;
        }
        const returnTo = anchor;
        if (returnTo && typeof returnTo.focus === "function") {
            requestAnimationFrame(() => returnTo.focus({ preventScroll: true }));
        }
    });
    dialog.onclose = () => {
        if (!dialog.open) {
            setPickerScrollListening(false);
            dialog.classList.remove("is-sheet");
            dialog.removeAttribute("aria-modal");
            list.style.maxHeight = "";
            if (anchor) anchor.setAttribute("aria-expanded", "false");
            state.pickerAnchor = null;
        }
    };
    const filterOptions = () => {
        const rawQuery = search.value.trim();
        const normQuery = normalizePickerText(rawQuery);
        if (searchClear) searchClear.hidden = !search.value;
        for (const row of list.children) {
            const labelStr = row.dataset.label || row.textContent;
            const detailStr = row.dataset.detail || "";
            const normHay = row.dataset.normHay || normalizePickerText(labelStr + " " + detailStr);
            const matched = !normQuery || normHay.includes(normQuery);
            row.hidden = !matched;
            const span = row.querySelector("span");
            if (span && matched) highlightChoiceText(span, labelStr, normQuery);
        }
        const count = list.querySelectorAll("button:not([hidden])").length;
        empty.hidden = count > 0;
        positionPicker(true);
        list.scrollTop = 0;
    };
    search.oninput = filterOptions;
    if (searchClear) {
        searchClear.addEventListener("click", () => {
            search.value = "";
            filterOptions();
            search.focus({ preventScroll: true });
        });
    }
    if (closeBtn) {
        closeBtn.addEventListener("click", () => {
            const returnTo = anchor;
            dialog.close();
            if (returnTo && typeof returnTo.focus === "function") {
                returnTo.focus({ preventScroll: true });
            }
        });
    }
    dialog.onkeydown = (event) => {
        const rows = [...list.querySelectorAll("button:not([hidden])")];
        const index = rows.indexOf(document.activeElement);
        const activeRow = rows.find((r) => r.getAttribute("aria-selected") === "true") || null;

        if (event.key === "Tab") {
            const stops = [];
            if (!search.hidden && search.offsetParent !== null) stops.push(search);
            if (searchClear && !searchClear.hidden && !searchClear.disabled && searchClear.offsetParent !== null) stops.push(searchClear);
            if (closeBtn && !closeBtn.hidden && !closeBtn.disabled && closeBtn.offsetParent !== null) stops.push(closeBtn);
            const listTarget = (index >= 0 ? rows[index] : (activeRow || rows[0])) || null;
            if (listTarget) stops.push(listTarget);
            event.preventDefault();
            if (!stops.length) return;
            const curIdx = stops.indexOf(document.activeElement);
            let nextIdx;
            if (curIdx === -1) {
                nextIdx = event.shiftKey ? stops.length - 1 : 0;
            } else {
                nextIdx = event.shiftKey
                    ? (curIdx - 1 + stops.length) % stops.length
                    : (curIdx + 1) % stops.length;
            }
            const nextEl = stops[nextIdx];
            if (nextEl) {
                nextEl.focus({ preventScroll: true });
                if (list.contains(nextEl)) nextEl.scrollIntoView({ block: "nearest" });
            }
            return;
        }
        if (event.key === "Enter" && event.target === search) {
            event.preventDefault();
            if (search.value.trim()) {
                if (rows.length) rows[0].click();
            } else if (activeRow) {
                activeRow.click();
            } else {
                const returnTo = anchor;
                dialog.close();
                if (returnTo) returnTo.focus({ preventScroll: true });
            }
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (event.target === search && search.value) {
                search.value = "";
                filterOptions();
                return;
            }
            const returnTo = anchor;
            dialog.close();
            if (returnTo) returnTo.focus({ preventScroll: true });
            return;
        }
        if ((event.key === "Home" || event.key === "End") && (search.hidden || event.target !== search)) {
            if (!rows.length) return;
            event.preventDefault();
            const target = event.key === "Home" ? rows[0] : rows[rows.length - 1];
            target.focus({ preventScroll: true });
            target.scrollIntoView({ block: "nearest" });
            return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!rows.length) return;
            if (index === -1) {
                if (!search.value.trim() && activeRow) {
                    const actIdx = rows.indexOf(activeRow);
                    const nextIdx = event.key === "ArrowDown"
                        ? (actIdx + 1) % rows.length
                        : (actIdx - 1 + rows.length) % rows.length;
                    const pickRow = rows[nextIdx] || activeRow;
                    pickRow.focus({ preventScroll: true });
                    pickRow.scrollIntoView({ block: "nearest" });
                    return;
                }
                const firstOrLast = event.key === "ArrowDown" ? rows[0] : rows[rows.length - 1];
                if (firstOrLast) {
                    firstOrLast.focus({ preventScroll: true });
                    firstOrLast.scrollIntoView({ block: "nearest" });
                }
                return;
            }
            const next = index + (event.key === "ArrowDown" ? 1 : -1);
            if (next < 0 && !search.hidden) {
                search.focus({ preventScroll: true });
            } else {
                const target = rows[(next + rows.length) % rows.length];
                if (target) {
                    target.focus({ preventScroll: true });
                    target.scrollIntoView({ block: "nearest" });
                }
            }
            return;
        }
        if (event.key && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            if (search.hidden) {
                if (!rows.length) return;
                const ch = normalizePickerText(event.key);
                if (!ch) return;
                const start = index >= 0 ? index + 1 : 0;
                for (let offset = 0; offset < rows.length; offset += 1) {
                    const candidate = rows[(start + offset) % rows.length];
                    const normLbl = normalizePickerText(candidate.dataset.label || candidate.textContent);
                    if (normLbl.startsWith(ch)) {
                        event.preventDefault();
                        candidate.focus({ preventScroll: true });
                        candidate.scrollIntoView({ block: "nearest" });
                        return;
                    }
                }
            } else if (event.target !== search) {
                event.preventDefault();
                search.focus({ preventScroll: true });
                search.value += event.key;
                filterOptions();
            }
        }
    };

    for (const select of document.querySelectorAll(".daily-task select, #veterans select, #cm-panel select.cm-select")) {
        const triggerClasses = ["line-select"];
        if (select.classList.contains("cm-select")) triggerClasses.push("cm-select");
        if (select.classList.contains("cm-select-sm")) triggerClasses.push("cm-select-sm");
        const trigger = make("button", triggerClasses.join(" "));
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
        trigger.setAttribute("aria-haspopup", "listbox");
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
        trigger.addEventListener("keydown", (event) => {
            if (!dialog.open && !trigger.disabled && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                event.preventDefault();
                trigger.click();
            }
        });
        trigger.onclick = () => {
            if (dialog.open) {
                const same = anchor === trigger;
                dialog.close();
                if (same) return;
            }
            if (anchor) anchor.setAttribute("aria-expanded", "false");
            anchor = trigger;
            state.pickerAnchor = trigger;
            trigger.setAttribute("aria-expanded", "true");
            dialog.setAttribute("aria-label", label);
            const searchable = SEARCHABLE_IDS.has(select.id);
            search.hidden = !searchable;
            if (pickerTitle) {
                pickerTitle.textContent = label;
                pickerTitle.hidden = searchable;
                pickerTitle.style.marginRight = "auto";
                pickerTitle.style.paddingLeft = "4px";
            }
            if (searchWrap) searchWrap.hidden = !searchable;
            const kind = pickerKindForSelect(select.id);
            const pendingPairs = select.dataset.pendingPairs === "1";
            search.setAttribute("aria-label", "Find " + kind);
            search.placeholder = pendingPairs ? "Choose trainee for Pairs" : ("Find " + kind);
            empty.textContent = "No matching " + kind + "s";
            search.value = "";
            if (searchClear) searchClear.hidden = true;
            empty.hidden = true;
            list.replaceChildren();
            for (const option of select.options) {
                if (option.disabled) continue;
                if (pendingPairs && option.value === "") continue;
                const fullOpt = String(option.textContent || "");
                const sepIdx = fullOpt.indexOf(" · ");
                const rawName = sepIdx >= 0 ? fullOpt.slice(0, sepIdx) : fullOpt;
                const rawDetail = sepIdx >= 0 ? fullOpt.slice(sepIdx + 3) : "";
                const name = sanitizeText(rawName);
                const rawDetailClean = rawDetail ? sanitizeText(rawDetail) : "";
                const extraDetail = option.dataset && option.dataset.pickerDetail ? sanitizeText(option.dataset.pickerDetail) : "";
                const detail = rawDetailClean && extraDetail ? rawDetailClean + " · " + extraDetail : (rawDetailClean || extraDetail);
                const row = make("button", "daily-choice");
                row.type = "button";
                row.setAttribute("role", "option");
                row.dataset.label = name;
                row.dataset.detail = detail;
                row.dataset.normHay = normalizePickerText(name + " " + detail);
                row.setAttribute("aria-selected", String(option.selected));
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
            const current = list.querySelector('[aria-selected="true"]') || list.firstElementChild;
            const vv = window.visualViewport;
            const openViewW = vv ? vv.width : window.innerWidth;
            const openViewH = vv ? vv.height : window.innerHeight;
            const openAsSheet = Boolean(openViewW <= 600 || openViewH <= 500);
            dialog.classList.toggle("is-sheet", openAsSheet);
            dialog.setAttribute("aria-modal", "true");
            if (searchWrap) searchWrap.hidden = !searchable && !openAsSheet;
            if (openAsSheet && typeof dialog.showModal === "function") {
                dialog.showModal();
            } else {
                dialog.show();
            }
            setPickerScrollListening(true);
            positionPicker(false);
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

    const savedDailyTasks = readSavedDailyTasks();
    const dailyTaskBoxes = Array.from(document.querySelectorAll("[data-daily-task]"));
    if (savedDailyTasks !== null) {
        const savedSet = new Set(savedDailyTasks);
        for (const box of dailyTaskBoxes) {
            box.checked = savedSet.has(String(box.dataset.dailyTask || ""));
        }
    }
    const persistCheckedTasks = () => {
        const checkedKeys = dailyTaskBoxes
            .filter((b) => b.checked)
            .map((b) => String(b.dataset.dailyTask || ""))
            .filter(Boolean);
        saveDailyTasks(checkedKeys);
    };
    for (const box of dailyTaskBoxes) {
        box.addEventListener("change", () => {
            persistCheckedTasks();
            if (state.dailiesUiError === "Select a task." && selectedDailyTasksFromUi().length > 0) {
                state.dailiesUiError = "";
                renderUtilitiesDailies(state.session);
            } else {
                updateCareerControls();
            }
        });
    }

    const refreshBtn = $("util-account-refresh-btn");
    if (refreshBtn) {
        const flashUpdated = (folio) => {
            refreshBtn.dataset.refreshedTitle = `Refreshed ${formatHhMm()}`;
            refreshBtn.title = refreshBtn.dataset.refreshedTitle;
            refreshBtn.textContent = "Updated";
            const live = $("util-refresh-live");
            if (live) {
                live.textContent = folio === "veterans" ? "Veterans updated." : "Account updated.";
            }
            clearTimeout(state.utilRefreshFlashTimer);
            state.utilRefreshFlashTimer = setTimeout(() => {
                state.utilRefreshFlashTimer = null;
                if (!state.careerRefreshing && !state.utilVetRefreshing && refreshBtn.textContent === "Updated") {
                    refreshBtn.textContent = "Refresh";
                }
            }, 1800);
        };
        refreshBtn.addEventListener("click", async () => {
            if (refreshBtn.disabled) return;
            const reqFolio = state.utilitiesFolio;
            const reqSeq = ++state.utilRefreshSeq;
            clearTimeout(state.utilRefreshFlashTimer);
            state.utilRefreshFlashTimer = null;
            setBanner("util-account-feedback", "", "");
            let flashed = false;
            try {
                if (reqFolio === "veterans") {
                    state.utilVetRefreshing = true;
                    updateCareerControls();
                    let vetRes;
                    try {
                        vetRes = await veteranDesk.load(true);
                    } finally {
                        state.utilVetRefreshing = false;
                    }
                    if (reqSeq !== state.utilRefreshSeq || state.utilitiesFolio !== reqFolio || state.selectedTab !== "utilities") {
                        return;
                    }
                    if (vetRes && vetRes.ok === true) {
                        flashUpdated("veterans");
                        flashed = true;
                    } else if (vetRes && !vetRes.skipped && vetRes.error) {
                        setBanner("util-account-feedback", vetRes.error, "error");
                    }
                    return;
                }
                const res = await refreshCareer({
                    fallbackError: "Couldn't refresh account.",
                    silentCareerStatus: true,
                });
                if (reqSeq !== state.utilRefreshSeq || state.utilitiesFolio !== reqFolio || state.selectedTab !== "utilities") {
                    return;
                }
                if (res && res.ok) {
                    flashUpdated(reqFolio);
                    flashed = true;
                } else if (!res || !res.skipped) {
                    const errMsg = (res && res.error)
                        || (state.session && state.session.refresh_error ? String(state.session.refresh_error) : "Couldn't refresh account.");
                    setBanner("util-account-feedback", errMsg, "error");
                }
            } catch (error) {
                if (reqSeq === state.utilRefreshSeq && state.utilitiesFolio === reqFolio && state.selectedTab === "utilities") {
                    setBanner("util-account-feedback", `Refresh failed: ${error.message}`, "error");
                }
            } finally {
                if (!flashed && reqSeq === state.utilRefreshSeq && !state.utilRefreshFlashTimer) {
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
            el.addEventListener("change", () => {
                const row = el.closest(".daily-task");
                const box = row ? row.querySelector("[data-daily-task]") : null;
                if (box && !box.checked && !box.disabled) {
                    box.checked = true;
                    persistCheckedTasks();
                    if (state.dailiesUiError === "Select a task.") {
                        state.dailiesUiError = "";
                    }
                    updateCareerControls();
                }
                saveDailiesConfigPatch({});
            });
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

const veteranDesk = (() => {
    let db, roster, selected, pinned, generation = 0, loading = false;
    let catalogEpoch = 0, loadedCatalogEpoch = -1;
    let visible = [], lastSummaryStamp = "", ranked = false, fixed = null, allCopies = false;
    let cleanup = false, reviewing = false, sending = false, pendingPairs = false, rosterSession;
    let uql, query, comparing = null, compareMain = false, manualPin = null, expanded = null;
    let sortDir = "desc", undoMark = null;
    let sortByWhitesCount = false;
    let rosterMin = 1, pairsMin = 1;
    let mathOpen = false;
    let savedMobileScrollY = 0;
    let activeRowEl = null;
    let mobileSheetTriggerEl = null;
    let pendingListMore = null;
    let lastSheetKey = null;
    let lastRosterRendered = 48;
    let lastCleanupRendered = 48;
    let lastPairsRendered = 48;
    let lastRosterFilterKey = "";
    let lastCleanupFilterKey = "";
    let lastPairsFilterKey = "";
    let cleanupEligibleCount = 0;
    let planRevealedForPairs = false;
    let pinClearedNotice = "";
    let cleanNoticeState = null;
    let loadError = "";
    let lastAiCompileErr = "";
    let lastCompiledLocally = false;
    let lastLocalUqlText = "";
    let reviewRows = [];
    let allStatusOptions = [];
    let allSortOptions = [];
    let transferArmUntil = 0;
    let transferArmTimer = null;
    let transferConfirmUntil = 0;
    let transferConfirmTimer = null;
    let rawDebounceTimer = null;
    let dbGroupSets = new Map();
    let relationPairCache = new Map();
    let relationTripleCache = new Map();
    const expandedTids = new Set();
    const UQL_SEALED = false;
    const SAVED_UQL_KEY = "sweepy.uql.saved.v1";
    const uqlEnabled = () => !UQL_SEALED && state.session?.uql_enabled === true && typeof createVeteranUql === "function";
    const compact = matchMedia("(max-width: 800px)");
    const narrowPhone = matchMedia("(max-width: 640px)");
    const stackedPair = matchMedia("(max-width: 560px)");
    const isTouchOrCompact = () => Boolean(window.matchMedia && window.matchMedia("(max-width: 960px), (pointer: coarse)").matches);
    const queries = {cleanup: "", roster: "", pairs: ""};
    const aiStates = {cleanup: null, roster: null, pairs: null};
    let activeUqlController = null;
    let uqlBusy = false;
    let uqlNetError = "";
    let uqlNetStatus = 0;
    let uqlCooldownUntil = 0;
    let uqlCooldownTimer = null;
    let copyUqlTimer = null;
    let exportBusy = false;
    let exportNoticeTimer = null;
    let savedQueries = loadSavedQueries();
    const PAGE_SIZE = 48;
    let rosterCardCounts = new Map();
    let rosterSourceCounts = new Map();
    let listObserver = null;
    let cleanupObserver = null;
    const isRunLocked = () => Boolean(state.session?.runner?.running || state.dailies?.running || state.session?.dailies?.running);
    const runLockLabel = () => {
        if (state.session?.runner?.running) return "Transfers paused · Career running";
        if (state.dailies?.running || state.session?.dailies?.running) return "Transfers paused · Dailies running";
        return "";
    };
    const modeName = () => cleanup ? "cleanup" : ranked ? "pairs" : "roster";
    const cooldownRemaining = () => Math.max(0, Math.ceil((uqlCooldownUntil - Date.now()) / 1000));
    function summaryStamp() {
        const summary = state.session && state.session.account_summary;
        const counts = summary && summary.counts;
        const vetCount = counts && counts.veterans != null ? counts.veterans : "";
        const loadedAt = (summary && summary.account_loaded_at) || (typeof state !== "undefined" && state.lastFreshRefreshAt) || "";
        return String(vetCount) + "|" + String(loadedAt) + "|" + String(rosterSession || "");
    }
    function syncBookAttributes() {
        const section = $("veterans");
        if (section) {
            section.classList.toggle("is-cleanup", cleanup);
            section.classList.toggle("is-reviewing", cleanup && reviewing);
        }
        const book = $("utilities-book");
        if (book) {
            book.dataset.vetMode = modeName();
            book.dataset.vetReview = cleanup && reviewing ? "1" : "0";
        }
    }
    function clearTransferArm() {
        if (transferArmTimer !== null) {
            clearInterval(transferArmTimer);
            transferArmTimer = null;
        }
        transferArmUntil = 0;
    }
    function transferArmRemaining() {
        return Math.max(0, Math.ceil((transferArmUntil - Date.now()) / 1000));
    }
    function armTransfer() {
        clearTransferArm();
        transferArmUntil = Date.now() + 1500;
        transferArmTimer = setInterval(() => {
            if (Date.now() >= transferArmUntil) {
                clearTransferArm();
            }
            if (cleanup && reviewing) {
                syncTransferButton(get("transfer"), checked.size, isRunLocked(), analyzeTransferRisk());
            }
        }, 200);
    }
    function clearTransferConfirm() {
        if (transferConfirmTimer !== null) {
            clearTimeout(transferConfirmTimer);
            transferConfirmTimer = null;
        }
        transferConfirmUntil = 0;
    }
    function armTransferConfirm() {
        clearTransferConfirm();
        transferConfirmUntil = Date.now() + 4000;
        transferConfirmTimer = setTimeout(() => {
            transferConfirmTimer = null;
            transferConfirmUntil = 0;
            if (cleanup && reviewing) updateTransferButtons();
        }, 4050);
    }
    function clearRawDebounce() {
        if (rawDebounceTimer !== null) {
            clearTimeout(rawDebounceTimer);
            rawDebounceTimer = null;
        }
    }
    function disconnectListObserver() {
        if (listObserver) {
            listObserver.disconnect();
            listObserver = null;
        }
    }
    function clearListMore() {
        disconnectListObserver();
        pendingListMore = null;
    }
    function listUsesWindowScroll(listEl) {
        if (!listEl) return true;
        const ov = getComputedStyle(listEl).overflowY;
        if (ov === "visible" || ov === "clip") return true;
        const atelier = listEl.closest(".util-atelier");
        if (atelier && getComputedStyle(atelier).overflowY !== "hidden") return true;
        return false;
    }
    function viewportTopClearance() {
        const bar = document.querySelector(".topbar");
        if (!bar) return 0;
        const cs = getComputedStyle(bar);
        if (cs.display === "none") return 0;
        if (cs.position === "fixed" || cs.position === "sticky") {
            const rect = bar.getBoundingClientRect();
            if (rect.height > 0 && rect.bottom > 0) return Math.ceil(rect.bottom);
        }
        return 0;
    }
    function scrollElementIntoView(el, pad = 8) {
        if (!el) return;
        const minTop = viewportTopClearance() + pad;
        const rect = el.getBoundingClientRect();
        if (rect.top < minTop || rect.bottom > window.innerHeight - pad) {
            const targetTop = Math.max(0, window.scrollY + rect.top - minTop);
            window.scrollTo({top: targetTop, behavior: "instant"});
            const after = el.getBoundingClientRect();
            if (after.top < minTop || after.bottom > window.innerHeight - pad) {
                el.scrollIntoView({block: "nearest", behavior: "instant"});
            }
        }
    }
    function attachListObserver(list, moreBtn, onMore) {
        disconnectListObserver();
        pendingListMore = {list, moreBtn, onMore};
        if (typeof IntersectionObserver !== "function") return;
        if ($("veterans")?.classList.contains("has-sheet")) return;
        const rootEl = listUsesWindowScroll(list) ? null : list;
        listObserver = new IntersectionObserver(entries => {
            if ($("veterans")?.classList.contains("has-sheet")) return;
            if (entries.some(e => e.isIntersecting)) {
                clearListMore();
                moreBtn.remove();
                onMore();
            }
        }, {root: rootEl, rootMargin: "320px"});
        listObserver.observe(moreBtn);
    }
    function reconnectListObserver() {
        if (!pendingListMore) return;
        const {list, moreBtn, onMore} = pendingListMore;
        if (!moreBtn || !moreBtn.isConnected || !list || !list.isConnected) {
            pendingListMore = null;
            return;
        }
        attachListObserver(list, moreBtn, onMore);
    }
    function getFocusableElements(root) {
        if (!root) return [];
        return Array.from(
            root.querySelectorAll('button:not([disabled]):not([hidden]), [href], input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), textarea:not([disabled]):not([hidden]), summary, [tabindex]:not([tabindex="-1"])')
        ).filter(el => {
            if (el.closest("[hidden], [inert]")) return false;
            const parentDetails = el.closest("details");
            if (parentDetails && !parentDetails.open && !el.closest("summary")) return false;
            return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
        });
    }
    function syncMobileSheetA11y(sheet, isDialog, labelText) {
        if (!sheet) return;
        if (isDialog) {
            sheet.setAttribute("role", "dialog");
            sheet.setAttribute("aria-modal", "true");
            sheet.setAttribute("aria-label", labelText || "Lineage");
            sheet.tabIndex = -1;
        } else {
            sheet.removeAttribute("role");
            sheet.removeAttribute("aria-modal");
            sheet.setAttribute("aria-label", "Lineage");
            sheet.removeAttribute("tabindex");
        }
    }
    function disconnectCleanupObserver() {
        if (cleanupObserver) {
            cleanupObserver.disconnect();
            cleanupObserver = null;
        }
    }
    function resizePromptBox() {
        const codeEl = get("code");
        if (!codeEl || !codeEl.offsetWidth) return;
        if (!codeEl.value) {
            codeEl.style.height = "";
            return;
        }
        codeEl.style.height = "auto";
        const minH = isTouchOrCompact() ? 38 : 34;
        codeEl.style.height = Math.max(minH, codeEl.scrollHeight) + "px";
    }
    function clearUqlCooldownTimer() {
        if (uqlCooldownTimer !== null) {
            clearInterval(uqlCooldownTimer);
            uqlCooldownTimer = null;
        }
    }
    function syncAskButton(uqlOn, typedVal, compiledLocally, promptUnchanged) {
        const askBtn = get("ask");
        if (!askBtn) return;
        const rem = cooldownRemaining();
        const ready = Boolean(uqlOn && !uqlBusy && typedVal && !compiledLocally && !promptUnchanged && rem <= 0);
        askBtn.hidden = !uqlOn || uqlBusy || !typedVal || compiledLocally || promptUnchanged;
        askBtn.disabled = !ready;
        askBtn.textContent = rem > 0 ? "Wait " + rem + "s" : "Find";
    }
    function syncSavedButton(uqlOn) {
        const savedBtn = get("saved-btn");
        if (!savedBtn) return;
        const count = savedQueries.length;
        const show = Boolean(uqlOn && !reviewing && count > 0 && !uqlBusy);
        savedBtn.hidden = !show;
        savedBtn.disabled = !show;
        savedBtn.textContent = count > 0 ? "Saved (" + count + ")" : "Saved";
        const hints = get("hints");
        savedBtn.setAttribute("aria-expanded", String(Boolean(show && hints && !hints.hidden)));
    }
    function syncEditorControls(uqlOn, activeAi, typedVal, compiledLocally) {
        const promptUnchanged = Boolean(activeAi && typedVal === activeAi.prompt && !activeAi.refusal);
        const stopBtn = get("stop");
        if (stopBtn) {
            stopBtn.hidden = !uqlOn || !uqlBusy;
            stopBtn.disabled = !uqlOn;
        }
        syncAskButton(uqlOn, typedVal, compiledLocally, promptUnchanged);
        syncSavedButton(uqlOn);
        resizePromptBox();
    }
    function startUqlCooldown(secs) {
        clearUqlCooldownTimer();
        const s = Math.max(1, Math.ceil(Number(secs) || 0));
        uqlCooldownUntil = Date.now() + s * 1000;
        uqlNetError = "Wait " + s + "s before your next prompt.";
        uqlNetStatus = 429;
        uqlCooldownTimer = setInterval(() => {
            const rem = cooldownRemaining();
            const typedVal = get("code") ? get("code").value.trim() : "";
            const activeAi = aiStates[modeName()];
            if (rem <= 0) {
                clearUqlCooldownTimer();
                uqlCooldownUntil = 0;
                syncEditorControls(uqlEnabled(), activeAi, typedVal, lastCompiledLocally);
                if (uqlNetStatus === 429) {
                    uqlNetError = "";
                    uqlNetStatus = 0;
                    renderUqlBar(lastAiCompileErr, lastCompiledLocally, lastLocalUqlText);
                }
                return;
            }
            syncEditorControls(uqlEnabled(), activeAi, typedVal, lastCompiledLocally);
            if (uqlNetStatus === 429) {
                uqlNetError = "Wait " + rem + "s before your next prompt.";
                const stEl = get("uql-status");
                if (stEl && !stEl.hidden) {
                    const msgSpan = stEl.querySelector("span");
                    if (msgSpan) msgSpan.textContent = uqlNetError;
                    else stEl.textContent = uqlNetError;
                } else {
                    renderUqlBar(lastAiCompileErr, lastCompiledLocally, lastLocalUqlText);
                }
            }
        }, 500);
    }
    const targetValue = () => query?.target || (get("target") ? get("target").value : "");
    function loadSavedQueries() {
        try {
            const raw = localStorage.getItem(SAVED_UQL_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter(item => item && typeof item.text === "string" && item.text.trim()).slice(0, 12);
        } catch (err) {
            return [];
        }
    }
    function persistSavedQueries() {
        try {
            localStorage.setItem(SAVED_UQL_KEY, JSON.stringify(savedQueries.slice(0, 12)));
        } catch (err) {}
    }
    function looksLikeRawUql(text) {
        const s = String(text || "").trim();
        if (!s) return false;
        if (/^(?:where\s+|not\s*\(|spark_sum\s*\(|optional_(?:any_|main_)?white\b|lineage_white\b|support_card\s*\(|has_support_card\s*\(|overlaps\s*\(|has_all\s*\(|contains\s*\(|has\s+(?:all|any)\s*\(|characters\s+(?:not\s+)?in\b|target\s*==?|owned\s+legacy\s*=|sort\s+by\b|(?:main|gp[12]?|p[12]|left|right)\s+(?:has\b|does\s+not\s+have\b|in\s*\(|[=<>!]|[a-z0-9_ ]{1,32}\s*=))/i.test(s)) return true;
        if (/(?:>=|<=|!=|<>|==|\bbetween\s+\d+\s+and\s+\d+|\bilike\b|\blike\s+['"]|\bdoes\s+not\s+have\b|\bhas\s+all\b|\bhas\s+any\b)/i.test(s)) return true;
        return false;
    }
    function abortUqlRequest() {
        if (activeUqlController) {
            activeUqlController.abort();
            activeUqlController = null;
        }
        uqlBusy = false;
    }
    function clearCopyUqlTimer() {
        if (copyUqlTimer !== null) {
            clearTimeout(copyUqlTimer);
            copyUqlTimer = null;
        }
        const btn = get("uql-copy-btn");
        if (btn) btn.textContent = "Copy";
    }
    function activeUqlForSave() {
        const mode = modeName();
        const ai = aiStates[mode];
        const codeEl = get("code");
        const typed = codeEl ? codeEl.value.trim() : "";
        if (ai) {
            const rawEl = get("uql-raw");
            const liveUql = String((ai.tweakOpen && rawEl ? rawEl.value.trim() : ai.uql) || "").trim();
            if (!liveUql) return null;
            return {
                text: ai.originalUql && liveUql !== ai.originalUql ? liveUql : (ai.prompt || liveUql),
                uql: liveUql,
                mode,
            };
        }
        if (typed && lastCompiledLocally) return {text: typed, uql: typed, mode};
        return null;
    }
    function isCurrentSaved() {
        const item = activeUqlForSave();
        if (!item || !item.uql) return false;
        const key = item.uql.toLowerCase();
        return savedQueries.some(s => String(s.uql || s.text || "").toLowerCase() === key);
    }
    function toggleSaveCurrent() {
        if (lastAiCompileErr) return;
        const item = activeUqlForSave();
        if (!item || !item.uql) return;
        const key = item.uql.toLowerCase();
        const idx = savedQueries.findIndex(s => String(s.uql || s.text || "").toLowerCase() === key);
        if (idx >= 0) savedQueries.splice(idx, 1);
        else savedQueries.unshift({text: item.text, uql: item.uql, mode: item.mode});
        savedQueries = savedQueries.slice(0, 12);
        persistSavedQueries();
        syncSavedButton(uqlEnabled());
        renderUqlBar(lastAiCompileErr, lastCompiledLocally, lastLocalUqlText);
        resizePromptBox();
    }
    function resizeUqlRaw() {
        const rawEl = get("uql-raw");
        if (rawEl && rawEl.offsetWidth) {
            rawEl.style.height = "auto";
            const minH = isTouchOrCompact() ? 44 : 0;
            rawEl.style.height = Math.max(minH, rawEl.scrollHeight) + "px";
        }
    }
    function formatUqlError(status, detail, isNetwork) {
        const cleaned = cleanText(detail || "");
        const looksTransport = !cleaned || /^(?:failed to fetch|load failed|networkerror|typeerror|translation failed\s*\(http|http\s+\d+|aborterror)/i.test(cleaned);
        if (status === 401) {
            return !looksTransport ? cleaned : "API key needed or invalid.";
        }
        if (status === 403) {
            return !looksTransport ? cleaned : "API key cannot access bourbonGPT.";
        }
        if (status === 429) {
            return !looksTransport ? cleaned : "Too many prompts. Wait a moment and try again.";
        }
        if (status >= 500) {
            return "bourbonGPT is temporarily unavailable. Try again.";
        }
        if (isNetwork) {
            return "Could not reach bourbonGPT. Check your connection and try again.";
        }
        return !looksTransport ? cleaned : "Could not translate that prompt. Try again.";
    }
    function syncUqlActions(ai, tweakBtn, copyBtn, pinBtn, revertBtn, compileErr, localUql) {
        const hasAi = Boolean(ai && (ai.uql || ai.tweakOpen));
        const liveUql = hasAi ? String(ai.uql || "").trim() : String(localUql || "").trim();
        const hasLiveUql = Boolean(liveUql);
        const isEdited = Boolean(hasAi && ai.originalUql && ai.uql !== ai.originalUql);
        if (revertBtn) {
            revertBtn.hidden = !isEdited;
            revertBtn.disabled = !isEdited;
        }
        if (tweakBtn) {
            tweakBtn.hidden = !hasAi;
            tweakBtn.textContent = hasAi && ai.tweakOpen ? "Done" : "Edit";
            tweakBtn.classList.toggle("is-active", Boolean(hasAi && ai.tweakOpen));
            tweakBtn.setAttribute("aria-expanded", String(Boolean(hasAi && ai.tweakOpen)));
            tweakBtn.disabled = !hasAi;
        }
        if (copyBtn) {
            copyBtn.disabled = !hasLiveUql;
            if (copyUqlTimer === null) copyBtn.textContent = "Copy";
        }
        if (pinBtn) {
            const saved = Boolean(hasLiveUql && isCurrentSaved());
            pinBtn.disabled = !hasLiveUql || Boolean(compileErr);
            pinBtn.textContent = saved ? "Unsave" : "Save";
            pinBtn.setAttribute("aria-label", saved ? "Remove saved query" : "Save query");
            pinBtn.setAttribute("aria-pressed", String(saved));
        }
    }
    function renderUqlBar(compileErr, compiledLocally = false, localUqlText = "") {
        const bar = get("uql-bar");
        const lblEl = bar ? bar.querySelector(".vet-uql-lbl") : null;
        const previewEl = get("uql-preview");
        const statusEl = get("uql-status");
        const actionsEl = get("uql-actions");
        const revertBtn = get("uql-revert-btn");
        const tweakBtn = get("uql-tweak-btn");
        const pinBtn = get("uql-pin-btn");
        const copyBtn = get("uql-copy-btn");
        const drawerEl = get("uql-drawer");
        function showDrawer(open) {
            bar.classList.toggle("is-editing", open);
            if (drawerEl) drawerEl.hidden = !open;
        }
        const rawEl = get("uql-raw");
        if (!bar || !statusEl || !actionsEl) return;
        const uqlOn = uqlEnabled();
        const ai = aiStates[modeName()];
        const codeEl = get("code");
        const typedVal = codeEl ? codeEl.value.trim() : "";
        const showLocal = Boolean(compiledLocally && !ai && localUqlText);
        const show = uqlOn && !reviewing && (uqlBusy || Boolean(uqlNetError) || Boolean(ai) || showLocal);
        bar.hidden = !show;
        bar.setAttribute("aria-busy", String(Boolean(uqlBusy)));
        if (!show) {
            if (lblEl) lblEl.hidden = false;
            if (previewEl) {
                previewEl.hidden = true;
                previewEl.textContent = "";
            }
            showDrawer(false);
            return;
        }
        if (lblEl) lblEl.hidden = false;
        statusEl.classList.remove("is-error", "is-cached");
        statusEl.replaceChildren();
        statusEl.hidden = true;
        actionsEl.hidden = true;
        if (previewEl) {
            previewEl.hidden = true;
            previewEl.textContent = "";
        }
        showDrawer(false);
        if (uqlBusy) {
            statusEl.textContent = "Loading...";
            statusEl.hidden = false;
            return;
        }
        if (uqlNetError) {
            const hasAiQuery = Boolean(ai && (ai.uql || ai.tweakOpen));
            if (lblEl) lblEl.hidden = !hasAiQuery;
            statusEl.classList.add("is-error");
            statusEl.append(make("span", "", uqlNetError));
            if (uqlNetStatus === 401) {
                const openKeyBtn = button("Open API key", () => {
                    const badge = $("key-status-badge");
                    if (badge) badge.click();
                });
                openKeyBtn.className = "text-btn vet-uql-key-btn";
                statusEl.append(" ", openKeyBtn);
            }
            statusEl.hidden = false;
            if (hasAiQuery) {
                if (previewEl && !ai.tweakOpen && ai.uql) {
                    previewEl.textContent = ai.uql;
                    previewEl.hidden = false;
                }
                actionsEl.hidden = false;
                syncUqlActions(ai, tweakBtn, copyBtn, pinBtn, revertBtn, compileErr, "");
                if (drawerEl && rawEl) {
                    showDrawer(ai.tweakOpen);
                    if (ai.tweakOpen) {
                        if (document.activeElement !== rawEl && rawEl.value.trim() !== ai.uql) rawEl.value = ai.uql;
                        resizeUqlRaw();
                    }
                }
            }
            return;
        }
        if (ai && (ai.refusal || (!ai.uql && !ai.tweakOpen))) {
            if (lblEl) lblEl.hidden = true;
            statusEl.classList.add("is-error");
            let msg = cleanText(ai.answer || "Could not build a parent filter from that prompt.");
            if (ranked && /\b1[0-8]\s*(?:\*|★|stars?)(?!\w)/i.test(ai.prompt || "")) {
                msg += " For 10★-18★ pairs, try Speed >= 12.";
            }
            statusEl.textContent = msg;
            statusEl.hidden = false;
            return;
        }
        if (ai && (ai.uql || ai.tweakOpen)) {
            const isEdited = Boolean(ai.originalUql && ai.uql !== ai.originalUql);
            const promptChanged = Boolean(typedVal && ai.prompt && typedVal !== ai.prompt);
            if (compileErr) {
                statusEl.classList.add("is-error");
                statusEl.textContent = cleanText(compileErr);
                statusEl.hidden = false;
            } else if (isEdited) {
                statusEl.classList.add("is-cached");
                statusEl.textContent = "Edited";
                statusEl.hidden = false;
            } else if (promptChanged) {
                statusEl.textContent = "Showing previous filter";
                statusEl.hidden = false;
            } else if (ai.cached) {
                statusEl.classList.add("is-cached");
                statusEl.textContent = "Cached";
                statusEl.hidden = false;
            }
            if (previewEl && !ai.tweakOpen && ai.uql) {
                previewEl.textContent = ai.uql;
                previewEl.hidden = false;
            }
            actionsEl.hidden = false;
            syncUqlActions(ai, tweakBtn, copyBtn, pinBtn, revertBtn, compileErr, "");
            if (drawerEl && rawEl) {
                showDrawer(ai.tweakOpen);
                if (ai.tweakOpen) {
                    if (document.activeElement !== rawEl && rawEl.value.trim() !== ai.uql) rawEl.value = ai.uql;
                    resizeUqlRaw();
                }
            }
            return;
        }
        if (showLocal) {
            actionsEl.hidden = false;
            syncUqlActions(null, tweakBtn, copyBtn, pinBtn, revertBtn, "", localUqlText);
        }
    }
    function applyAiResult(mode, promptText, data) {
        const hasUql = typeof data?.uql === "string" && data.uql.trim().length > 0;
        const cleanUql = hasUql ? data.uql.trim() : "";
        clearCopyUqlTimer();
        clearRawDebounce();
        clearUqlCooldownTimer();
        uqlCooldownUntil = 0;
        uqlNetError = "";
        uqlNetStatus = 0;
        const nextAi = {
            prompt: promptText,
            uql: cleanUql,
            originalUql: cleanUql,
            lastValidQuery: null,
            refusal: Boolean(data?.refusal) || !hasUql || data?.valid === false,
            answer: typeof data?.answer === "string" ? data.answer : "",
            cached: Boolean(data?.cached),
            wasCached: Boolean(data?.cached),
            tweakOpen: false,
        };
        aiStates[mode] = nextAi;
        queries[mode] = promptText;
        if (modeName() === mode) {
            const codeEl = get("code");
            if (codeEl && codeEl.value.trim() !== promptText) codeEl.value = promptText;
            const rawEl = get("uql-raw");
            if (rawEl) rawEl.value = cleanUql;
            resizePromptBox();
            selected = expanded = comparing = null;
            if (get("list")) get("list").scrollTop = 0;
            if (get("removals")) get("removals").scrollTop = 0;
            render();
        }
    }
    async function translateUql(promptText, tweakFeedback) {
        const cleanPrompt = String(promptText || "").trim();
        if (!cleanPrompt || !uqlEnabled()) return;
        const mode = modeName();
        const prevAi = aiStates[mode];
        abortUqlRequest();
        const controller = new AbortController();
        activeUqlController = controller;
        uqlBusy = true;
        uqlNetError = "";
        uqlNetStatus = 0;
        hideHints();
        render();
        const payload = {prompt: cleanPrompt};
        if (tweakFeedback && prevAi && prevAi.uql) {
            payload.previous_uql = prevAi.uql;
            payload.feedback = String(tweakFeedback).trim();
        }
        async function fallbackJson() {
            const r = await sweepyRequest("/api/uql/translate", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify(payload),
                signal: controller.signal,
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) {
                const err = new Error(formatUqlError(r.status, d.detail || d.error || "", false));
                err.status = r.status;
                err.retryAfter = Number(d.retry_after || r.headers.get("Retry-After") || 0);
                throw err;
            }
            return d;
        }
        try {
            const resp = await sweepyRequest("/api/uql/stream", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify(payload),
                signal: controller.signal,
            });
            const ctype = (resp.headers.get("content-type") || "").toLowerCase();
            if (resp.ok && ctype.includes("application/json")) {
                const data = await resp.json();
                if (activeUqlController !== controller) return;
                uqlBusy = false;
                activeUqlController = null;
                applyAiResult(mode, cleanPrompt, data);
                return;
            }
            if (resp.status === 404 || resp.status === 405 || resp.status === 501 || (resp.ok && !resp.body)) {
                const data = await fallbackJson();
                if (activeUqlController !== controller) return;
                uqlBusy = false;
                activeUqlController = null;
                applyAiResult(mode, cleanPrompt, data);
                return;
            }
            if (!resp.ok || !resp.body) {
                const errObj = await resp.json().catch(() => ({}));
                const err = new Error(formatUqlError(resp.status, errObj.detail || errObj.error || "", false));
                err.status = resp.status;
                err.retryAfter = Number(errObj.retry_after || resp.headers.get("Retry-After") || 0);
                throw err;
            }
            const reader = resp.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let buf = "";
            let finalData = null;
            let streamErr = "";
            let streamStatus = 0;
            function processLine(rawLine) {
                const line = rawLine.trim();
                if (!line.startsWith("data:")) return;
                const jsonStr = line.slice(5).trim();
                if (!jsonStr) return;
                let ev;
                try { ev = JSON.parse(jsonStr); } catch (err) { return; }
                if (!ev || typeof ev !== "object") return;
                if (ev.type === "done" && ev.response) {
                    finalData = ev.response;
                } else if (ev.type === "error") {
                    streamStatus = Number(ev.status || 0);
                    streamErr = formatUqlError(streamStatus, ev.detail || "", false);
                }
            }
            while (true) {
                const {value, done} = await reader.read();
                if (done) {
                    if (buf.trim()) processLine(buf);
                    break;
                }
                buf += decoder.decode(value, {stream: true});
                let nl = buf.indexOf("\n");
                while (nl >= 0) {
                    processLine(buf.slice(0, nl));
                    buf = buf.slice(nl + 1);
                    nl = buf.indexOf("\n");
                }
            }
            if (activeUqlController !== controller) return;
            uqlBusy = false;
            activeUqlController = null;
            if (streamErr) {
                uqlNetError = streamErr;
                uqlNetStatus = streamStatus;
                render();
                return;
            }
            if (finalData) {
                applyAiResult(mode, cleanPrompt, finalData);
                return;
            }
            uqlNetError = "Filter request ended unexpectedly. Try again.";
            uqlNetStatus = 0;
            render();
        } catch (err) {
            if (activeUqlController !== controller) return;
            activeUqlController = null;
            uqlBusy = false;
            if (err && err.name === "AbortError") {
                render();
                return;
            }
            if (err && err.status === 429 && err.retryAfter > 0) {
                startUqlCooldown(err.retryAfter);
                render();
                return;
            }
            uqlNetStatus = Number(err && err.status ? err.status : 0);
            uqlNetError = formatUqlError(uqlNetStatus, err && err.message ? err.message : "", !uqlNetStatus);
            render();
        }
    }
    const cleanText = text => String(text || "")
        .replace(/\s*[\u2013\u2014]\s*/g, " - ")
        .replace(/\s{2,}/g, " ")
        .replace(/^\s*-\s+|\s+-\s*$/g, "")
        .trim();
    const formatSkillLabel = label => cleanText(label).replace(/ ([☆○◎♪♡\u2665★]+)$/, "\u00a0$1");
    function compareUql(a, b) {
        if (query?.ordered) {
            for (let i = 0; i < a.priority.length; i++) {
                const diff = b.priority[i] - a.priority[i];
                if (diff) return diff;
            }
        }
        return 0;
    }
    const checked = new Set();
    let cleanupRows = [];
    const charaId = id => Number(id) > 9999 ? Math.floor(Number(id) / 100) : Number(id);
    const isWhite = f => f.type >= 4;
    const sparkOrder = f => f.type === 6 ? 3.5 : f.type;
    const sparkTier = f => f.type === 6 ? 3.5 : f.type >= 4 ? 4 : f.type;
    const sumStars = sparks => sparks.reduce((s, f) => s + f.stars, 0);
    const scenarios = {1: "URA Finale", 2: "Unity Cup", 3: "Grand Live", 4: "Trackblazer", 5: "Grand Masters"};
    const RANK_LABELS = (() => {
        const list = "G G+ F F+ E E+ D D+ C C+ B B+ A A+ S S+ SS SS+".split(" ");
        for (const grade of ["UG", "UF", "UE", "UD", "UC", "UB", "UA", "US"]) {
            for (let i = 0; i < 10; i++) list.push(grade + (i || ""));
        }
        return list;
    })();
    function formatRankLabel(rawRank) {
        if (typeof rawRank === "string") {
            const cleaned = cleanText(rawRank);
            if (!cleaned) return "";
            if (/^\d+$/.test(cleaned)) {
                const idx = Number(cleaned) - 1;
                return idx >= 0 && idx < RANK_LABELS.length ? RANK_LABELS[idx] : "";
            }
            return cleaned;
        }
        const n = Number(rawRank);
        if (!Number.isInteger(n) || n < 1 || n > RANK_LABELS.length) return "";
        return RANK_LABELS[n - 1];
    }
    const get = key => $("vet-" + key);
    const button = (text, action) => {
        const b = make("button", "text-btn", text);
        b.type = "button";
        b.onclick = action;
        return b;
    };
    function hideHints() {
        const hints = get("hints");
        const code = get("code");
        if (hints) hints.hidden = true;
        if (code) code.removeAttribute("aria-activedescendant");
        const savedBtn = get("saved-btn");
        if (savedBtn) savedBtn.setAttribute("aria-expanded", "false");
    }

    const hasSparks = v => [v, ...v.parents].every(p => [1, 2].every(type =>
        p.sparks.some(f => f.type === type && f.stars >= 1 && f.stars <= 3)));

    function syncScrollbar() {
        const section = $("veterans");
        const listEl = get("list");
        if (!section || !listEl) return;
        const sb = Math.max(0, listEl.offsetWidth - listEl.clientWidth);
        section.style.setProperty("--sb", sb + "px");
    }

    function countActiveFilters() {
        const status = get("status") ? get("status").value : "";
        const scope = get("scope") ? get("scope").value : "line";
        const min = get("min") ? Number(get("min").value) : 1;
        const spark = get("spark") ? Number(get("spark").value) : 0;
        return (status ? 1 : 0) + (scope === "own" ? 1 : 0) + (min > 1 ? 1 : 0) + (spark ? 1 : 0);
    }

    function syncFilterButton() {
        const filterBtn = get("filter");
        const filterPanel = get("filters");
        if (!filterBtn || !filterPanel) return;
        const activeCount = countActiveFilters();
        const isOpen = !filterPanel.hidden;
        filterBtn.textContent = !isOpen && activeCount ? "Filters (" + activeCount + ")" : "Filters";
        filterBtn.classList.toggle("has-active", activeCount > 0);
    }

    function syncModeSelectOptions() {
        const statusEl = get("status");
        if (statusEl && allStatusOptions.length) {
            const desired = cleanup
                ? allStatusOptions.filter(o => o.value !== "locked" && o.value !== "keep")
                : allStatusOptions;
            const currentVals = [...statusEl.options].map(o => o.value).join("|");
            const desiredVals = desired.map(o => o.value).join("|");
            if (currentVals !== desiredVals) {
                const prev = statusEl.value;
                statusEl.length = 0;
                for (const opt of desired) statusEl.add(new Option(opt.text, opt.value));
                if (desired.some(o => o.value === prev)) statusEl.value = prev;
                else statusEl.value = "";
            }
        }
        const sortEl = get("sort");
        if (sortEl && allSortOptions.length) {
            const wantAffinity = !cleanup && (ranked || Boolean(targetValue()));
            const desired = ranked
                ? [{value: "affinity", text: "Affinity"}, ...allSortOptions.filter(o => ["stars", "white", "g1", "rating"].includes(o.value))]
                : wantAffinity
                ? [...allSortOptions, {value: "affinity", text: "Affinity"}]
                : allSortOptions;
            const currentVals = [...sortEl.options].map(o => o.value).join("|");
            const desiredVals = desired.map(o => o.value).join("|");
            if (currentVals !== desiredVals) {
                const prev = sortEl.value;
                sortEl.length = 0;
                for (const opt of desired) sortEl.add(new Option(opt.text, opt.value));
                if (desired.some(o => o.value === prev)) sortEl.value = prev;
                else sortEl.value = ranked ? "affinity" : "rating";
            }
        }
        syncAffinitySortOption();
    }

    function syncAffinitySortOption() {
        const sortEl = get("sort");
        if (!sortEl) return false;
        const wantAffinity = !cleanup && (ranked || Boolean(targetValue()));
        const existing = sortEl.querySelector('[value="affinity"]');
        if (wantAffinity && !existing) {
            sortEl.add(new Option("Affinity", "affinity"));
            return true;
        }
        if (!wantAffinity && existing) {
            const wasAffinity = sortEl.value === "affinity";
            existing.remove();
            if (wasAffinity) sortEl.value = "rating";
            return true;
        }
        return false;
    }

    function renderNameTags(nameEl, v) {
        for (const old of nameEl.querySelectorAll(".vet-tag-prot, .vet-tag-mark, .vet-outfit")) old.remove();
        if (v.protected) nameEl.append(make("small", "vet-tag-prot", v.protected));
        if (v.mark) nameEl.append(make("small", "vet-tag-mark", v.mark));
        if (v.outfit) nameEl.append(make("small", "vet-outfit", v.outfit));
    }

    function makeNameNode(v) {
        const name = make("span", "vet-name", v.name);
        name.dataset.tid = String(v.tid);
        renderNameTags(name, v);
        return name;
    }

    function branch(raw) {
        const id = Math.floor(raw.card_id / 100);
        const name = cleanText(db.base[id] || db.names[raw.card_id] || "Unknown Uma");
        const ids = raw.factor_id_array?.length ? raw.factor_id_array : (raw.factor_info_array || []).map(f => f.factor_id);
        const sparks = ids.map(Number).filter(Boolean).map(code => {
            const group = Math.floor(code / 100);
            const entry = db.factors[group] || ["Spark " + group, 0];
            return {group, label: cleanText(entry[0]), type: entry[1], stars: code % 100};
        });
        const g1Group = k => (db.g1_groups && db.g1_groups[k] != null) ? Number(db.g1_groups[k]) : k;
        const wins = [...new Set((raw.win_saddle_id_array || []).map(Number))].filter(k => db.g1[k]);
        const winSet = new Set(wins);
        const winGroupSet = new Set(wins.map(g1Group));
        return {id, name, sparks, wins, winSet, winGroupSet, position: Number(raw.position_id || 0), card: Number(raw.card_id),
            saddles: (raw.win_saddle_id_array || []).map(Number), complete: !!db.groups[id] && Array.isArray(raw.win_saddle_id_array)};
    }

    function total(parts) {
        const groups = new Map();
        for (const part of parts) {
            for (const spark of part.sparks) {
                const prev = groups.get(spark.group);
                if (prev) prev.stars += spark.stars;
                else groups.set(spark.group, {...spark});
            }
        }
        return [...groups.values()].sort((a, b) => sparkOrder(a) - sparkOrder(b) || b.stars - a.stars || a.label.localeCompare(b.label));
    }

    function readVeteran(raw) {
        const v = branch(raw);
        v.raw = raw;
        const parents = raw.parents || [];
        v.parents = [10, 20].map(pos => parents.find(p => Number(p.position_id) === pos)).filter(Boolean).map(branch);
        v.complete = v.complete && v.parents.length === 2 && v.parents.every(p => p.complete);
        v.line = total([v, ...v.parents]);
        v.whites = v.sparks.filter(isWhite);
        v.whiteStars = sumStars(v.whites);
        v.lineWhites = v.line.filter(isWhite);
        v.lineWhiteStars = sumStars(v.lineWhites);
        v.blue = sumStars(v.line.filter(f => f.type === 1));
        v.pink = sumStars(v.line.filter(f => f.type === 2));
        v.raceBonus = v.parents.reduce((sum, p) => sum + 3 * shared(v, p).length, 0);
        v.score = Number(raw.rank_score || 0);
        v.rank = formatRankLabel(raw.rank);
        v.tid = Number(raw.trained_chara_id);
        v.card = Number(raw.card_id);
        v.locked = Number(raw.is_locked) === 1;
        v.protected = cleanText(raw.protected || (v.locked ? "Locked" : ""));
        v.created = raw.create_time;
        const statSpark = v.sparks.find(f => f.type === 1);
        v.stat = statSpark ? statSpark.stars : 0;
        v.statGroup = statSpark ? statSpark.group : undefined;
        const aptitude = v.sparks.find(f => f.type === 2);
        v.apt = aptitude?.stars || 0;
        v.aptGroup = aptitude?.group;
        v.scenario = scenarios[raw.scenario_id] || "";
        v.outfit = cleanText((db.names[v.card] || "").match(/^\[(.*?)\]/)?.[1] || "");
        v.key = ["sweepy.veteran", v.tid, v.card, v.score, raw.create_time || ""].join(".");
        try { v.mark = localStorage.getItem(v.key) || ""; } catch (err) { v.mark = ""; }
        return v;
    }

    function buildGroupSets() {
        dbGroupSets = new Map();
        relationPairCache = new Map();
        relationTripleCache = new Map();
        if (!db || !db.groups) return;
        for (const [id, list] of Object.entries(db.groups)) {
            dbGroupSets.set(Number(id), new Set(list));
        }
    }

    function relations(id, ...others) {
        if (others.length === 1) {
            const a = Number(id), b = Number(others[0]);
            const key = a < b ? a * 100000 + b : b * 100000 + a;
            if (relationPairCache.has(key)) return relationPairCache.get(key);
            const setB = dbGroupSets.get(b);
            let sum = 0;
            if (setB) {
                for (const k of (db.groups[a] || [])) {
                    if (setB.has(k)) sum += db.points[k];
                }
            }
            relationPairCache.set(key, sum);
            return sum;
        }
        if (others.length === 2) {
            const nums = [Number(id), Number(others[0]), Number(others[1])].sort((x, y) => x - y);
            const key = nums[0] + ":" + nums[1] + ":" + nums[2];
            if (relationTripleCache.has(key)) return relationTripleCache.get(key);
            const setB = dbGroupSets.get(nums[1]);
            const setC = dbGroupSets.get(nums[2]);
            let sum = 0;
            if (setB && setC) {
                for (const k of (db.groups[nums[0]] || [])) {
                    if (setB.has(k) && setC.has(k)) sum += db.points[k];
                }
            }
            relationTripleCache.set(key, sum);
            return sum;
        }
        return (db.groups[id] || []).reduce((sum, k) =>
            sum + (others.every(other => dbGroupSets.get(Number(other))?.has(k)) ? db.points[k] : 0), 0);
    }
    function g1GroupId(k) {
        return (db.g1_groups && db.g1_groups[k] != null) ? Number(db.g1_groups[k]) : k;
    }
    function shared(a, b) {
        const bGroupSet = b.winGroupSet || new Set(b.wins.map(g1GroupId));
        const seen = new Set();
        const out = [];
        for (const k of a.wins) {
            const g = g1GroupId(k);
            if (bGroupSet.has(g) && !seen.has(g)) {
                seen.add(g);
                out.push(k);
            }
        }
        return out;
    }
    function branchScore(v, target) {
        if (!target || !v.complete || !db.groups[target]) return null;
        const direct = relations(v.id, target);
        const ancestors = v.parents.map((gp, idx) => ({
            name: gp.name,
            tag: "GP" + (gp.position ? gp.position / 10 : idx + 1),
            sameAsTarget: gp.id === target,
            base: gp.id === target ? 0 : relations(v.id, target, gp.id),
            races: 3 * shared(v, gp).length,
        }));
        return {direct, ancestors, total: direct + ancestors.reduce((sum, g) => sum + g.base + g.races, 0)};
    }
    function pairScore(a, b) {
        if (!a.scoreLine || !b.scoreLine || a.id === b.id) return null;
        return a.scoreLine.total + b.scoreLine.total + relations(a.id, b.id) + 3 * shared(a, b).length;
    }
    function compatGlyph(score) {
        return score >= 151 ? "◎" : score >= 51 ? "○" : "△";
    }
    function scoreView(lead, target) {
        const [a, b] = lead;
        const score = b ? pairScore(a, b) : a.scoreLine?.total;
        if (score == null) {
            const incomplete = lead.some(p => !p.complete);
            return make("p", "vet-pair-info", incomplete ? "Incomplete lineage - refresh to sync" : "Affinity unavailable");
        }
        const details = make("details", "vet-math");
        details.open = mathOpen;
        details.ontoggle = () => { mathOpen = details.open; };
        const top = make("summary");
        const totalStrong = make("strong", "");
        if (b) totalStrong.append(make("span", "vet-compat-glyph", compatGlyph(score)), " ", String(score));
        else totalStrong.textContent = String(score);
        const hasSelfGp = lead.some(p => p.scoreLine.ancestors.some(g => g.sameAsTarget));
        top.append(make("span", "", (b ? "Affinity with " : "1-parent affinity with ") + cleanText(db.base[target]) + (hasSelfGp ? " · self GP" : "")), totalStrong);
        details.append(top);
        const table = make("table");
        const header = table.createTHead().insertRow();
        for (const name of ["Relationship", "Base", "G1 pts", "Total"]) header.append(make("th", "", name));
        const body = table.createTBody();
        const row = (label, base, races, cls = "", tag = "") => {
            const tr = body.insertRow();
            if (cls) tr.className = cls;
            const labelCell = make("td", "");
            if (tag) labelCell.append(make("span", "vet-gp-tag", tag), " ");
            labelCell.append(label);
            const g1Cell = races === null ? make("td", "vet-absent", "-") : make("td", "", String(races));
            tr.append(labelCell, make("td", "", String(base)), g1Cell, make("td", "", String(base + (races || 0))));
        };
        for (const [pi, part] of lead.entries()) {
            row(part.name, part.scoreLine.direct, null, "vet-direct", b ? "P" + (pi + 1) : "");
            for (const gp of part.scoreLine.ancestors) row(gp.name + (gp.sameAsTarget ? " · same as trainee" : ""), gp.base, gp.races, "vet-gp", gp.tag);
        }
        if (b) row("Between parents", relations(a.id, b.id), 3 * shared(a, b).length, "vet-direct");
        details.append(table);
        return details;
    }

    function portrait(v) {
        const initial = String((v && v.name) || "").trim()[0] || "?";
        const avatar = db && db.avatars ? db.avatars[v.id] : "";
        if (!avatar) return make("span", "vet-initial", initial);
        const img = make("img", "vet-icon");
        img.src = "/assets/sweepy_art/" + avatar;
        img.loading = "lazy";
        img.decoding = "async";
        img.alt = "";
        img.onerror = () => { img.replaceWith(make("span", "vet-initial", initial)); };
        return img;
    }
    const artwork = v => state.portraitManifest?.[slugifyPortraitName(v.name)];
    function figure(v) {
        const entry = artwork(v);
        if (!entry) return portrait(v);
        const art = make("img", "vet-figure");
        art.alt = "";
        art.src = entry.file;
        art.decoding = "async";
        art.onerror = () => {
            art.parentElement?.classList.remove("has-figure");
            art.replaceWith(portrait(v));
        };
        return art;
    }
    function bust(v) {
        const wrap = make("span", "vet-bust");
        const art = db?.avatars?.[v.id] ? portrait(v) : figure(v);
        art.loading = "lazy";
        wrap.append(art);
        return wrap;
    }
    function illustration(v) {
        const group = make("div", "vet-illustration");
        group.setAttribute("aria-hidden", "true");
        const image = figure(v);
        group.classList.toggle("has-figure", image.classList.contains("vet-figure"));
        group.append(image);
        return group;
    }
    function addIcon(row, id) {
        id = charaId(id);
        if (!db || !db.avatars || !db.avatars[id]) return;
        const img = portrait({id});
        img.className = "legend-icon";
        img.onerror = () => {
            img.remove();
            row.classList.remove("has-icon");
        };
        row.prepend(img);
    }
    function updatePickers() {
        for (const select of document.querySelectorAll("#veterans select")) {
            const trigger = select.nextElementSibling;
            const opt = select.selectedOptions && select.selectedOptions[0];
            if (!trigger || trigger.tagName !== "BUTTON" || !opt) continue;
            const parentText = select.parentElement && select.parentElement.firstChild ? select.parentElement.firstChild.textContent : "";
            const label = select.getAttribute("aria-label") || parentText;
            const rawValue = opt.textContent;
            const isTarget = select.id === "vet-target";
            const defaultSort = select.id === "vet-sort" && !cleanup && select.value === "rating";
            const displayText = isTarget && !select.value && narrowPhone.matches ? "Trainee"
                : defaultSort && narrowPhone.matches ? "Sort" : rawValue;
            const avatarFile = isTarget && select.value && db && db.avatars ? (db.avatars[charaId(select.value)] || "") : "";
            const stamp = select.value + "|" + displayText + "|" + avatarFile;
            trigger.setAttribute("aria-label", label + ", " + rawValue);
            if (trigger.dataset.value !== stamp) {
                trigger.dataset.value = stamp;
                trigger.replaceChildren(make("span", "vet-picker-text", displayText));
                if (isTarget && select.value) addIcon(trigger, select.value);
            }
            if (select.closest("#vet-filters")) {
                const activeFilter = select.id === "vet-scope" ? select.value !== "line"
                    : select.id === "vet-min" ? Number(select.value) > 1
                    : Boolean(select.value);
                trigger.classList.toggle("is-filtered", activeFilter);
            }
        }
    }
    function sparkNode(f, isRare = false) {
        const el = make("span", "spark spark-" + f.type + (isRare ? " is-rare-spark" : ""), formatSkillLabel(f.label));
        if (f.group != null) el.dataset.group = String(f.group);
        el.append(make("b", "", f.stars + "★"));
        return el;
    }
    function renderCleanNotice() {
        const el = get("clean-notice");
        if (!el) return;
        el.classList.remove("is-info", "is-success", "is-warn", "is-error");
        el.replaceChildren();
        if (!cleanup) {
            el.hidden = true;
            return;
        }
        if (undoMark && undoMark.mode === "cleanup") {
            const {v, prevMark, wasChecked} = undoMark;
            el.classList.add("is-info");
            el.append(make("span", "", "Marked " + v.name + " as Keep"), " ");
            const undoBtn = button("Undo", () => {
                v.mark = prevMark;
                if (wasChecked) checked.add(v);
                try {
                    if (v.mark) localStorage.setItem(v.key, v.mark);
                    else localStorage.removeItem(v.key);
                } catch (err) {
                    undoMark = null;
                    cleanNoticeState = {tone: "warn", text: "Storage unavailable. Marks last until reload.", allowRefresh: false};
                    render();
                    return;
                }
                undoMark = null;
                cleanNoticeState = null;
                render();
                const restored = $("veterans")?.querySelector('[data-focus-key="keep-' + v.tid + '"]');
                if (restored) restored.focus({preventScroll: true});
            });
            undoBtn.className = "text-btn vet-undo-btn";
            el.append(undoBtn);
            el.hidden = false;
            return;
        }
        if (cleanNoticeState && cleanNoticeState.text) {
            el.classList.add("is-" + (cleanNoticeState.tone || "info"));
            el.append(make("span", "", cleanNoticeState.text));
            if (cleanNoticeState.allowRefresh) {
                const refBtn = button("Refresh", () => { load(true); });
                refBtn.className = "text-btn vet-refresh-inline-btn";
                el.append(" ", refBtn);
            }
            el.hidden = false;
            return;
        }
        if (roster && !rosterSession) {
            el.classList.add("is-warn");
            el.append(make("span", "", "Refresh before transferring again."));
            const refBtn = button("Refresh", () => { load(true); });
            refBtn.className = "text-btn vet-refresh-inline-btn";
            el.append(" ", refBtn);
            el.hidden = false;
            return;
        }
        el.hidden = true;
    }
    function renderUndoNotice() {
        if (cleanup) {
            renderCleanNotice();
            return;
        }
        const notice = get("notice");
        if (!notice || !undoMark || undoMark.mode !== "roster") return;
        const {v, prevMark, wasChecked} = undoMark;
        const label = prevMark === "keep" ? "Keep" : "Review";
        notice.replaceChildren(make("span", "", "Removed " + label + " from " + v.name), " ");
        const undoBtn = button("Undo", () => {
            v.mark = prevMark;
            if (wasChecked) checked.add(v);
            try {
                if (v.mark) localStorage.setItem(v.key, v.mark);
                else localStorage.removeItem(v.key);
            } catch (err) {
                undoMark = null;
                render();
                if (get("notice")) get("notice").textContent = "Storage unavailable. Marks last until reload.";
                return;
            }
            undoMark = null;
            if (get("notice")) get("notice").textContent = "";
            selected = v;
            render();
            const restored = $("veterans")?.querySelector('[data-focus-key="' + prevMark + "-" + v.tid + '"]');
            if (restored) restored.focus({preventScroll: true});
        });
        undoBtn.className = "text-btn vet-undo-btn";
        notice.append(undoBtn);
    }
    function updateCleanupEligibleText() {
        const eligibleEl = get("eligible");
        if (!eligibleEl || !roster) return;
        if (reviewing) {
            eligibleEl.textContent = checked.size + " selected";
            return;
        }
        const gameProtected = roster.filter(v => v.protected).length;
        const localKeep = roster.filter(v => !v.protected && v.mark === "keep").length;
        const pinnedCount = roster.filter(v => !v.protected && v.mark !== "keep" && (v === manualPin || v === fixed)).length;
        const parts = [
            cleanupRows.length !== cleanupEligibleCount
                ? cleanupRows.length + " of " + cleanupEligibleCount + " eligible"
                : cleanupEligibleCount + " eligible",
        ];
        if (gameProtected) parts.push(gameProtected + " protected");
        if (localKeep > 0) parts.push(localKeep + " kept");
        if (pinnedCount > 0) parts.push(pinnedCount + " pinned");
        eligibleEl.textContent = parts.join(" · ");
    }
    function mark(v, label) {
        const key = label.toLowerCase();
        const b = button(label, () => {
            const prevMark = v.mark;
            const wasChecked = checked.has(v);
            const focusKey = key + "-" + v.tid;
            const section = $("veterans");
            const wasSiblingsOpen = Boolean(section && section.querySelector(".vet-siblings:not([hidden])"));
            v.mark = v.mark === key ? "" : key;
            if (v.mark === "keep") checked.delete(v);
            let storageFailed = false;
            try {
                if (v.mark) localStorage.setItem(v.key, v.mark);
                else localStorage.removeItem(v.key);
            } catch (err) {
                storageFailed = true;
            }
            const status = get("status") ? get("status").value : "";
            const canPatchInPlace = !cleanup && status !== "keep" && status !== "review" && !query;
            if (canPatchInPlace) {
                showCheckedCount();
                if (section) {
                    for (const btn of section.querySelectorAll('[data-focus-key="keep-' + v.tid + '"]')) {
                        btn.setAttribute("aria-pressed", String(v.mark === "keep"));
                    }
                    for (const btn of section.querySelectorAll('[data-focus-key="review-' + v.tid + '"]')) {
                        btn.setAttribute("aria-pressed", String(v.mark === "review"));
                    }
                    for (const nameEl of section.querySelectorAll('.vet-name[data-tid="' + v.tid + '"]')) {
                        renderNameTags(nameEl, v);
                    }
                }
                if (storageFailed && get("notice")) get("notice").textContent = "Storage unavailable. Marks last until reload.";
                return;
            }
            if (cleanup && !reviewing && key === "keep" && v.mark === "keep") {
                const removals = get("removals");
                const rowEl = removals ? removals.querySelector('.vet-clean-row[data-tid="' + v.tid + '"]') : null;
                if (rowEl && removals) {
                    const nextSibling = rowEl.nextElementSibling;
                    const prevSibling = rowEl.previousElementSibling;
                    rowEl.remove();
                    const idx = cleanupRows.indexOf(v);
                    if (idx >= 0) cleanupRows.splice(idx, 1);
                    cleanupEligibleCount = Math.max(0, cleanupEligibleCount - 1);
                    lastCleanupRendered = Math.max(PAGE_SIZE, lastCleanupRendered - 1);
                    expandedTids.delete(v.tid);
                    undoMark = storageFailed ? null : {v, prevMark, wasChecked, mode: "cleanup"};
                    cleanNoticeState = storageFailed ? {tone: "warn", text: "Storage unavailable. Marks last until reload.", allowRefresh: false} : null;
                    if (!cleanupRows.length && !removals.querySelector(".vet-clean-row")) {
                        removals.replaceChildren(make("p", "vet-empty", cleanupEligibleCount ? "No matching veterans." : "No eligible veterans."));
                    }
                    updateCleanupEligibleText();
                    updateTransferButtons();
                    renderCleanNotice();
                    const nextTarget = (nextSibling && nextSibling.classList.contains("vet-clean-row") ? nextSibling : prevSibling && prevSibling.classList.contains("vet-clean-row") ? prevSibling : null);
                    const noticeEl = get("clean-notice");
                    if (noticeEl && !noticeEl.hidden && (idx <= 1 || !nextTarget)) {
                        scrollElementIntoView(noticeEl, 8);
                    }
                    const focusBtn = (nextTarget && nextTarget.querySelector('[data-focus-key^="keep-"]')) || noticeEl?.querySelector(".vet-undo-btn") || get("batch");
                    if (focusBtn) focusBtn.focus({preventScroll: true});
                    return;
                }
                undoMark = {v, prevMark, wasChecked, mode: "cleanup"};
            } else if (!cleanup && !ranked && ((status === "keep" && prevMark === "keep" && v.mark !== "keep") || (status === "review" && prevMark === "review" && v.mark !== "review"))) {
                undoMark = {v, prevMark, wasChecked, mode: "roster"};
            } else {
                undoMark = null;
            }
            cleanNoticeState = null;
            render();
            if (storageFailed) {
                undoMark = null;
                if (cleanup) {
                    cleanNoticeState = {tone: "warn", text: "Storage unavailable. Marks last until reload.", allowRefresh: false};
                    renderCleanNotice();
                } else if (get("notice")) {
                    get("notice").textContent = "Storage unavailable. Marks last until reload.";
                }
            }
            if (wasSiblingsOpen && section) {
                const toggle = section.querySelector('.vet-alt button[aria-expanded="false"]');
                if (toggle) toggle.click();
            }
            const nextFocus = section
                ? (section.querySelector('[data-focus-key="' + focusKey + '"]') || (undoMark ? section.querySelector(".vet-undo-btn") : null))
                : null;
            if (nextFocus) nextFocus.focus({preventScroll: true});
        });
        b.dataset.focusKey = key + "-" + v.tid;
        b.setAttribute("aria-pressed", String(v.mark === key));
        return b;
    }
    function dockSheet() {
        const sheet = get("sheet");
        if (sheet && sheet.parentElement === get("list")) {
            const desk = sheet.closest(".vet-desk");
            if (desk) desk.append(sheet);
        }
    }
    function closeMobileSheet(activeKey) {
        const trigger = mobileSheetTriggerEl;
        mobileSheetTriggerEl = null;
        expanded = comparing = null;
        renderSheet();
        window.scrollTo({top: savedMobileScrollY, behavior: "instant"});
        const row = (activeKey ? get("list")?.querySelector('[data-id="' + activeKey + '"]') : null)
            || (trigger && trigger.isConnected ? trigger : null)
            || (activeRowEl && activeRowEl.isConnected ? activeRowEl : null);
        if (row) {
            row.focus({preventScroll: true});
        }
        reconnectListObserver();
    }
    function choose(v, first) {
        if (!compact.matches && !comparing && selected === v && (!ranked || pinned === first)) {
            return;
        }
        comparing = null;
        if (ranked) pinned = first;
        selected = v;
        const key = ranked ? pinned.tid + "-" + v.tid : String(v.tid);
        const openingMobile = compact.matches && expanded !== key;
        if (openingMobile) {
            savedMobileScrollY = window.scrollY;
            mobileSheetTriggerEl = get("list")?.querySelector('.vet-row[data-id="' + key + '"]') || document.activeElement;
        }
        expanded = openingMobile ? key : null;
        renderSheet();
        const sheet = get("sheet");
        if (expanded && sheet) {
            window.scrollTo({top: 0, behavior: "instant"});
            (sheet.querySelector(".vet-sheet-exit-btn") || sheet).focus({preventScroll: true});
        } else if (compact.matches) {
            mobileSheetTriggerEl = null;
            window.scrollTo({top: savedMobileScrollY, behavior: "instant"});
            get("list")?.querySelector('[data-id="' + key + '"]')?.focus({preventScroll: true});
            reconnectListObserver();
        } else if (sheet && sheet.getBoundingClientRect().top < viewportTopClearance() + 4) {
            sheet.scrollIntoView({block: "start"});
        }
    }
    function fix(part) {
        const unpinning = fixed === part;
        expanded = comparing = null;
        manualPin = fixed = pinned = unpinning ? null : part;
        if (fixed) checked.delete(fixed);
        selected = unpinning ? part : null;
        if (get("list")) get("list").scrollTop = 0;
        render();
        const section = $("veterans");
        const usesWindowScroll = listUsesWindowScroll(get("list"));
        if (compact.matches || usesWindowScroll) {
            const anchor = section ? (section.querySelector(".vet-columns") || get("count")) : null;
            if (anchor) {
                anchor.scrollIntoView({block: "start", behavior: "instant"});
                scrollElementIntoView(anchor, 0);
            }
        }
        if (compact.matches) {
            const targetFocus = unpinning
                ? (get("list")?.querySelector('[data-id="' + part.tid + '"]') || get("list")?.querySelector('.vet-row[tabindex="0"], .vet-row'))
                : get("context")?.querySelector(".vet-unpin");
            if (targetFocus) targetFocus.focus({preventScroll: true});
        } else if (section) {
            const targetFocus = section.querySelector('[data-focus-key="pin-' + part.tid + '"]')
                || get("context")?.querySelector(".vet-unpin")
                || get("list")?.querySelector('.vet-row[tabindex="0"], .vet-row');
            if (targetFocus) targetFocus.focus({preventScroll: true});
        }
    }
    function startingGains(lead) {
        const members = lead.flatMap(v => [v, ...v.parents]);
        const stats = new Map();
        const tVal = targetValue();
        const grades = db.aptitudes[tVal] || db.aptitudes[charaId(tVal)];
        const box = make("div", "vet-gains");
        const rail = make("div", "vet-sparks vet-gains-rail");
        for (const member of members) {
            for (const f of member.sparks) {
                if (f.type === 1 && f.stars >= 1 && f.stars <= 3) {
                    stats.set(f.label, (stats.get(f.label) || 0) + [0, 5, 12, 21][f.stars]);
                }
            }
        }
        let hasBlue = false;
        for (const [label, points] of stats) {
            hasBlue = true;
            rail.append(make("span", "spark-1 vet-gain-item", cleanText(label) + " +" + points));
        }
        const combined = total(members);
        const pinkSparks = combined.filter(f => f.type === 2);
        if (hasBlue && pinkSparks.length) {
            const sep = make("span", "vet-gain-sep", "·");
            sep.setAttribute("aria-hidden", "true");
            rail.append(sep);
        }
        for (const f of pinkSparks) {
            const node = sparkNode(f);
            node.classList.add("vet-gain-item");
            if (grades?.[f.group]) {
                const base = grades[f.group];
                const start = Math.min(7, base + Math.min(4, Math.ceil(f.stars / 3)));
                if (start > base) node.append(make("strong", "", APT_GRADES[base] + " → " + APT_GRADES[start]));
                else if (base === 7) node.append(make("strong", "", "S chance"));
            }
            rail.append(node);
        }
        if (rail.childNodes.length) {
            box.append(make("span", "field-lbl", "Starting bonuses"), rail);
        }
        return box;
    }
    function mainSparks(part) {
        const group = make("span", "vet-sparks");
        for (const f of part.sparks) if (f.type === 1 || f.type === 2) group.append(sparkNode(f));
        return group;
    }
    function family(v) {
        const group = make("span", "vet-family");
        for (const p of v.parents) {
            const face = portrait(p);
            face.title = p.name;
            if (face.tagName === "IMG") face.alt = p.name;
            group.append(face);
        }
        return group;
    }
    function runLabel(v) {
        return fmtNum(v.score) + (v.sameRating ? " · #" + v.tid : "");
    }
    function changesFor(a, b, own = false) {
        const changes = new Map();
        for (const [part, key] of [[a, "left"], [b, "right"]]) {
            for (const member of own ? [part] : [part, ...part.parents]) {
                for (const f of member.sparks) {
                    if (!changes.has(f.group)) changes.set(f.group, {label: f.label, type: f.type, left: 0, right: 0, leftCount: 0, rightCount: 0, leftMain: 0, rightMain: 0});
                    const entry = changes.get(f.group);
                    entry[key] += f.stars;
                    entry[key + "Count"]++;
                    if (member === part) entry[key + "Main"] += f.stars;
                }
            }
        }
        return [...changes.values()].filter(f => f.left !== f.right || f.leftCount !== f.rightCount || f.leftMain !== f.rightMain)
            .sort((x, y) => sparkOrder(x) - sparkOrder(y) || Math.abs(y.left - y.right) - Math.abs(x.left - x.right) || Math.abs(y.leftMain - y.rightMain) - Math.abs(x.leftMain - x.rightMain) || x.label.localeCompare(y.label));
    }
    function delta(value, unit = "") {
        return make("span", value > 0 ? "vet-plus" : "vet-minus", (value > 0 ? "+" : "−") + Math.abs(value) + unit);
    }
    function compareRuns(v, other, choices = []) {
        const wrap = make("div", "vet-comparison");
        const heads = make("div", "vet-heads");
        const title = make("div", "vet-versus");
        let mainOnly = !cleanup && compareMain;
        const backBtn = button("\u2190 Lineage", () => {
            comparing = null;
            renderSheet();
            get("sheet")?.querySelector(".vet-switch")?.focus({preventScroll: true});
        });
        backBtn.classList.add("vet-switch");
        title.append(backBtn);
        const alternate = make("div", "vet-alt");
        let index = choices.indexOf(other);
        const picker = make("div", "vet-siblings");
        picker.hidden = true;
        const closePicker = focusOpen => {
            picker.hidden = true;
            open.setAttribute("aria-expanded", "false");
            if (focusOpen) open.focus({preventScroll: true});
        };
        const open = button("", () => {
            picker.hidden = !picker.hidden;
            open.setAttribute("aria-expanded", String(!picker.hidden));
            if (picker.hidden) return;
            picker.replaceChildren();
            const targetId = charaId(targetValue());
            for (const [i, x] of choices.entries()) {
                const row = button("", () => {
                    swap(i - index);
                    open.focus({preventScroll: true});
                });
                const metaParts = [x.whites.length + " white"];
                const aff = !cleanup && targetId ? branchScore(x, targetId) : null;
                if (aff) metaParts.push(aff.total + " aff");
                if (x.protected) metaParts.push(x.protected);
                if (x.mark) metaParts.push(x.mark);
                row.append(make("span", "", runLabel(x)), mainSparks(x), family(x), make("span", "vet-sibling-meta", metaParts.join(" · ")));
                row.setAttribute("aria-pressed", String(x === other));
                picker.append(row);
            }
            const curRow = picker.querySelector('[aria-pressed="true"]') || picker.firstElementChild;
            if (curRow) curRow.focus({preventScroll: true});
        });
        open.setAttribute("aria-label", "Choose copy");
        open.setAttribute("aria-expanded", "false");
        open.onkeydown = event => {
            if (event.key === "Escape" && !picker.hidden) {
                event.preventDefault();
                event.stopPropagation();
                closePicker(true);
            }
        };
        picker.onkeydown = event => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closePicker(true);
                return;
            }
            const btns = [...picker.querySelectorAll("button")];
            if (!btns.length) return;
            const cur = btns.indexOf(document.activeElement);
            if (event.key === "ArrowDown") {
                event.preventDefault();
                btns[(cur + 1) % btns.length].focus({preventScroll: true});
            } else if (event.key === "ArrowUp") {
                event.preventDefault();
                btns[(cur - 1 + btns.length) % btns.length].focus({preventScroll: true});
            } else if (event.key === "Home") {
                event.preventDefault();
                btns[0].focus({preventScroll: true});
            } else if (event.key === "End") {
                event.preventDefault();
                btns[btns.length - 1].focus({preventScroll: true});
            }
        };
        const swap = step => {
            closePicker(false);
            index = (index + step + choices.length) % choices.length;
            comparing = other = choices[index];
            renderComparison();
        };
        if (choices.length > 1) {
            const prev = button("‹", () => swap(-1));
            const next = button("›", () => swap(1));
            prev.setAttribute("aria-label", "Previous copy");
            next.setAttribute("aria-label", "Next copy");
            alternate.append(prev, open, next);
        } else alternate.hidden = true;
        title.append(alternate);
        const changesHead = make("div", "vet-changes-head");
        const seg = make("div", "vet-seg");
        seg.setAttribute("role", "group");
        seg.setAttribute("aria-label", "Comparison scope");
        const line = button("Whole line", () => showChanges(false));
        const own = button("Main only", () => showChanges(true));
        seg.append(line, own);
        changesHead.append(seg);
        const table = make("table", "vet-changes");
        table.setAttribute("aria-label", "Spark differences");
        const races = make("div", "vet-race-changes");
        title.insertBefore(changesHead, alternate);
        wrap.append(title, picker, table, heads, races);
        function showChanges(main) {
            mainOnly = main;
            if (!cleanup) compareMain = main;
            line.setAttribute("aria-pressed", String(!main));
            own.setAttribute("aria-pressed", String(main));
            const changes = changesFor(v, other, main);
            table.replaceChildren();
            if (!changes.length) {
                const row = table.insertRow();
                const cell = row.insertCell();
                cell.colSpan = 4;
                cell.textContent = "Same spark totals";
                return;
            }
            const heading = table.createTHead().insertRow();
            for (const label of ["Spark", runLabel(v), runLabel(other), "Diff"]) heading.append(make("th", "", label));
            const body = table.createTBody();
            let prevTier = null;
            for (const f of changes) {
                const tr = body.insertRow();
                const tier = sparkTier(f);
                if (prevTier !== null && tier !== prevTier) tr.classList.add("is-tier-start");
                prevTier = tier;
                tr.append(make("td", "spark-" + f.type, formatSkillLabel(f.label)));
                const split = f.leftCount !== f.rightCount && f.left && f.right;
                const mainShift = !main && f.left === f.right && f.leftCount === f.rightCount && f.leftMain !== f.rightMain;
                for (const [value, n, m] of [[f.left, f.leftCount, f.leftMain], [f.right, f.rightCount, f.rightMain]]) {
                    const td = tr.insertCell();
                    if (value) {
                        td.textContent = value + "★";
                        if (split) td.append(make("small", "", n + "×"));
                        else if (mainShift) td.append(make("small", "", "Main " + m + "★"));
                    } else {
                        td.className = "vet-absent";
                        td.textContent = "-";
                    }
                }
                const diff = tr.insertCell();
                if (f.left !== f.right) diff.append(delta(f.left - f.right, "★"));
                if (split) diff.append(delta(f.leftCount - f.rightCount, "×"));
                else if (mainShift) diff.append(delta(f.leftMain - f.rightMain, "★M"));
            }
        }
        function renderComparison() {
            if (choices.length > 1) open.textContent = "Copy " + (index + 1) + " of " + choices.length;
            heads.replaceChildren();
            for (const x of [v, other]) {
                const col = make("div", "vet-side");
                const tags = make("div", "vet-tags");
                const facts = [x.scenario, x.whites.length + " white", x.wins.length + " G1"].filter(Boolean);
                if (x.protected) facts.push(x.protected);
                const affinity = !cleanup && branchScore(x, charaId(targetValue()));
                if (affinity) facts.push(affinity.total + " affinity");
                const ratingHead = make("strong", "", runLabel(x));
                if (x.rank) ratingHead.append(" ", make("span", "vet-rank-badge", x.rank));
                col.append(ratingHead, mainSparks(x), make("span", "vet-facts", facts.join(" · ")));
                const branchEl = make("div", "vet-branch");
                for (const [i, p] of x.parents.entries()) {
                    branchEl.append(ancestor(p, "GP" + (p.position ? p.position / 10 : i + 1)));
                }
                col.append(branchEl);
                if (!cleanup) {
                    tags.append(mark(x, "Keep"), mark(x, "Review"));
                    if (x === other) {
                        const inspectBtn = button("Open", () => {
                            comparing = null;
                            selected = other;
                            if (compact.matches) expanded = String(other.tid);
                            render();
                            get("sheet")?.querySelector(".vet-switch, .vet-tags button")?.focus({preventScroll: true});
                        });
                        inspectBtn.classList.add("vet-compare-inspect");
                        tags.append(inspectBtn);
                        if (!fixed && !query?.legacy) {
                            const pinBtn = button("Pin", () => fix(other));
                            pinBtn.dataset.focusKey = "pin-" + other.tid;
                            pinBtn.setAttribute("aria-label", "Pin " + other.name + " " + runLabel(other) + " as parent");
                            tags.append(pinBtn);
                        }
                    }
                    col.append(tags);
                }
                heads.append(col);
            }
            showChanges(mainOnly);
            races.replaceChildren();
            const extraIds = v.wins.filter(k => !(other.winGroupSet ? other.winGroupSet.has(g1GroupId(k)) : other.winSet.has(k)) && db.g1[k]);
            const missingIds = other.wins.filter(k => !(v.winGroupSet ? v.winGroupSet.has(g1GroupId(k)) : v.winSet.has(k)) && db.g1[k]);
            const nameCounts = new Map();
            for (const k of [...extraIds, ...missingIds]) {
                const label = cleanText(db.g1[k]);
                nameCounts.set(label, (nameCounts.get(label) || 0) + 1);
            }
            const sortWins = ids => ids.map(k => {
                const rawName = db.g1[k];
                const label = cleanText(rawName);
                const turns = db.dates[rawName] || db.dates[label];
                const turn = turns && turns.length ? turns[0] : 999;
                return {
                    text: nameCounts.get(label) > 1 ? label + " (#" + k + ")" : label,
                    turn,
                    k,
                };
            }).sort((a, b) => a.turn - b.turn || a.text.localeCompare(b.text) || a.k - b.k).map(e => e.text);
            const extra = sortWins(extraIds);
            const missing = sortWins(missingIds);
            if (extra.length || missing.length) {
                races.append(make("h4", "", "G1 wins"));
                if (extra.length) {
                    const group = make("div", "vet-race-group");
                    group.append(make("span", "vet-race-label", "Only in " + runLabel(v)));
                    for (const name of extra) group.append(make("span", "vet-plus", "+ " + name));
                    races.append(group);
                }
                if (missing.length) {
                    const group = make("div", "vet-race-group");
                    group.append(make("span", "vet-race-label", "Only in " + runLabel(other)));
                    for (const name of missing) group.append(make("span", "vet-minus", "− " + name));
                    races.append(group);
                }
            }
        }
        renderComparison();
        return wrap;
    }
    function ancestor(p, tag = "") {
        const row = make("div", "vet-ancestor");
        const copy = make("div");
        const heading = make("span", "vet-ancestor-name");
        if (tag) heading.append(make("span", "vet-gp-tag", tag), " ");
        heading.append(p.name);
        copy.append(heading, mainSparks(p));
        row.append(portrait(p), copy);
        return row;
    }
    function syncContextUnpin() {
        const context = get("context");
        if (!context) return;
        context.querySelector(".vet-unpin")?.remove();
        if (fixed && !query?.legacy) {
            const unpin = button("Unpin", () => fix(fixed));
            unpin.className = "text-btn vet-unpin";
            unpin.dataset.focusKey = "pin-" + fixed.tid;
            unpin.setAttribute("aria-label", "Unpin " + fixed.name);
            const fixedEl = context.querySelector(".vet-fixed");
            if (fixedEl) fixedEl.after(unpin);
            else context.append(unpin);
        }
    }
    function renderSheet() {
        dockSheet();
        const host = get("sheet");
        if (!host) return;
        const v = selected;
        const key = !v ? null : ranked ? pinned.tid + "-" + v.tid : String(v.tid);
        const sameTarget = Boolean(key && key === lastSheetKey && !comparing);
        const prevSheetScroll = sameTarget ? host.scrollTop : 0;
        const prevWinListOpen = sameTarget && Boolean(host.querySelector(".vet-win-list")?.open);
        const prevExtraSparksOpen = sameTarget && Boolean(host.querySelector('.vet-breakdown button[aria-expanded="true"]'));
        lastSheetKey = key;
        host.replaceChildren();
        const inline = compact.matches;
        const section = $("veterans");
        let active = null;
        const listEl = get("list");
        if (listEl) {
            if (activeRowEl && activeRowEl.isConnected) {
                activeRowEl.setAttribute("aria-selected", "false");
                activeRowEl.tabIndex = -1;
            }
            activeRowEl = null;
            if (key) {
                const candidate = listEl.querySelector('.vet-row[data-id="' + key + '"]');
                if (candidate && (!inline || expanded === key)) {
                    active = candidate;
                    active.setAttribute("aria-selected", "true");
                    active.tabIndex = 0;
                    activeRowEl = active;
                }
            }
            if (!activeRowEl) {
                const firstRow = listEl.querySelector(".vet-row");
                if (firstRow) firstRow.tabIndex = 0;
            }
        }
        syncContextUnpin();
        if (inline) {
            if (!active) {
                setSheetOpen(false);
                syncMobileSheetA11y(host, false);
                expanded = null;
                return;
            }
            setSheetOpen(true);
            disconnectListObserver();
            active.after(host);
        } else {
            setSheetOpen(false);
            syncMobileSheetA11y(host, false);
        }
        if (!v && !pinned) {
            syncMobileSheetA11y(host, false);
            return;
        }
        const target = charaId(targetValue());
        const pair = pinned && v && pinned !== v;
        const lead = pair ? [pinned, v] : [v || pinned];
        const single = !pair && !fixed && !ranked;
        const copies = single ? v.outfitRuns.filter(x => x !== v) : [];
        if (!copies.includes(comparing)) comparing = null;
        if (inline) {
            const exitBar = make("div", "vet-sheet-exit");
            const subject = pair ? pinned.name + " and " + v.name : lead[0].name;
            syncMobileSheetA11y(host, true, subject + " lineage");
            let exitBtn;
            if (comparing) {
                exitBtn = button("\u2190 Lineage", () => {
                    comparing = null;
                    renderSheet();
                    get("sheet")?.querySelector(".vet-sheet-exit-btn")?.focus({preventScroll: true});
                });
                exitBtn.setAttribute("aria-label", "Back to lineage for " + lead[0].name);
            } else {
                const exitTarget = ranked ? "pairs" : "roster";
                exitBtn = button(ranked ? "\u2190 Pairs" : "\u2190 Roster", () => {
                    closeMobileSheet(key);
                });
                exitBtn.setAttribute("aria-label", "Back to " + exitTarget + " from " + subject);
            }
            exitBtn.className = "text-btn vet-sheet-exit-btn";
            const pScore = pair ? pairScore(pinned, v) : null;
            const caption = pair
                ? pinned.name + " + " + v.name + (pScore != null ? " · " + pScore : "")
                : lead[0].name + " · " + runLabel(lead[0]);
            exitBar.append(exitBtn, make("span", "vet-sheet-exit-meta", caption));
            host.append(exitBar);
        }
        const names = make("div", "vet-names");
        for (const part of lead) {
            const col = make("div", "vet-identity");
            const person = make("div", "vet-person");
            const title = make("div", /\S{13}/.test(part.name) ? "vet-long-name" : "");
            const unique = part.sparks.find(f => f.type === 3);
            if (comparing) {
                if (part.outfit) title.append(make("div", "vet-edition", part.outfit));
                title.append(make("h3", "", part.name));
                if (unique && !pair) title.append(make("div", "vet-unique", formatSkillLabel(unique.label)));
            } else {
                const meta = [part.outfit, !inline || !pair ? part.scenario : "", part.protected].filter(Boolean);
                const edition = make("div", "vet-edition", meta.join(" · "));
                const ratingEl = make("span", "vet-rating", runLabel(part));
                if (part.rank) ratingEl.append(" ", make("span", "vet-rank-badge", part.rank));
                edition.prepend(ratingEl);
                title.append(edition, make("h3", "", part.name));
                if (unique) {
                    const skill = make("div", "vet-unique", formatSkillLabel(unique.label));
                    skill.append(make("span", "vet-unique-stars", unique.stars + "★"));
                    title.append(skill);
                }
                title.append(mainSparks(part));
            }
            person.append(title, illustration(part));
            col.append(person);
            if (!comparing) {
                const tags = make("div", "vet-tags");
                tags.append(mark(part, "Keep"), mark(part, "Review"));
                if (part === fixed) {
                    if (query?.legacy) tags.append(make("span", "", "Legacy"));
                    else {
                        const unpin = button("Unpin", () => fix(part));
                        unpin.dataset.focusKey = "pin-" + part.tid;
                        tags.append(unpin);
                    }
                } else if (!query?.legacy) {
                    const pin = button(pair ? "Pin" : "Pin as parent", () => fix(part));
                    pin.dataset.focusKey = "pin-" + part.tid;
                    pin.setAttribute("aria-label", "Pin " + part.name + " as parent");
                    tags.append(pin);
                }
                if (copies.length) {
                    const toggle = button("Compare (" + copies.length + ")", () => {
                        compareMain = false;
                        comparing = v.better || copies[0];
                        renderSheet();
                        get("sheet")?.querySelector(".vet-switch")?.focus({preventScroll: true});
                    });
                    toggle.classList.add("vet-switch");
                    tags.append(toggle);
                }
                col.append(tags);
            }
            names.append(col);
        }
        const pedigree = make("div", "vet-pedigree");
        if (comparing) pedigree.classList.add("vet-comparing");
        pedigree.append(names);
        host.append(pedigree);
        if (comparing) {
            host.append(compareRuns(v, comparing, copies));
            host.scrollTop = 0;
            return;
        }
        if (lead.some(x => x.parents.length)) {
            const branches = make("div", "vet-branches");
            for (const part of lead) {
                const line = make("div", "vet-branch");
                if (pair && part.parents.length) {
                    const head = make("span", "field-lbl vet-branch-head", part.name + " · GPs");
                    head.hidden = !stackedPair.matches;
                    line.append(head);
                }
                for (const [i, p] of part.parents.entries()) {
                    line.append(ancestor(p, "GP" + (p.position ? p.position / 10 : i + 1)));
                }
                branches.append(line);
            }
            pedigree.append(branches);
        }
        const outcome = make("div", "vet-outcome");
        if (target) outcome.append(scoreView(lead, target));
        if (lead.every(hasSparks)) outcome.append(startingGains(lead));
        if (outcome.childElementCount) host.append(outcome);
        const parts = pair ? lead : [lead[0], ...lead[0].parents];
        const sources = parts.map(p => new Map((pair ? p.line : p.sparks).map(f => [f.group, f.stars])));
        const groups = pair ? total(lead.map(x => ({sparks: x.line}))) : lead[0].line;
        const factors = make("div", "vet-breakdown");
        const table = make("table");
        const heading = table.createTHead().insertRow();
        heading.append(make("th", "", pair ? "Combined sparks" : "Lineage sparks"));
        for (const [i, p] of parts.entries()) {
            const th = make("th");
            th.title = p.name;
            th.textContent = pair ? p.name : p === lead[0] ? "Main" : "GP" + (p.position ? p.position / 10 : i);
            if (pair) th.classList.add("vet-pair-col");
            th.setAttribute("aria-label", p.name);
            heading.append(th);
        }
        heading.append(make("th", "", "Total"));
        const sparkVal = get("spark") ? Number(get("spark").value) : 0;
        const focus = f => query?.groups.has(f.group) || f.group === sparkVal;
        const ordered = [...groups].sort((a, b) => Number(focus(b)) - Number(focus(a)));
        const extra = [];
        const body = table.createTBody();
        let whites = 0;
        let prevTier = null;
        for (const f of ordered) {
            const tr = body.insertRow();
            const tier = sparkTier(f);
            if (prevTier !== null && tier !== prevTier) tr.classList.add("is-tier-start");
            prevTier = tier;
            tr.append(make("td", "spark-" + f.type, formatSkillLabel(f.label)));
            for (const column of sources) {
                const n = column.get(f.group);
                tr.append(make("td", n ? "" : "vet-absent", n ? n + "★" : "-"));
            }
            tr.append(make("td", "", f.stars + "★"));
            if (isWhite(f) && !focus(f) && ++whites > 4) {
                tr.hidden = !prevExtraSparksOpen;
                extra.push(tr);
            }
        }
        if (groups.length) factors.append(table);
        else factors.textContent = "No sparks recorded";
        if (extra.length) {
            const label = "Show " + extra.length + " more sparks";
            const toggle = button(prevExtraSparksOpen ? "Show fewer sparks" : label, () => {
                const expand = extra[0].hidden;
                for (const tr of extra) tr.hidden = !expand;
                toggle.textContent = expand ? "Show fewer sparks" : label;
                toggle.setAttribute("aria-expanded", String(expand));
            });
            toggle.setAttribute("aria-expanded", String(prevExtraSparksOpen));
            factors.append(toggle);
        }
        host.append(factors);
        const races = pair ? shared(pinned, v) : lead[0].wins;
        const dates = make("dl", "vet-races");
        const seenRaces = new Map();
        let raceTotal = 0;
        for (const k of races) {
            const rawName = db.g1[k];
            if (!rawName) continue;
            raceTotal++;
            const label = cleanText(rawName);
            const prev = seenRaces.get(label);
            if (prev) prev.count++;
            else seenRaces.set(label, {turns: db.dates[rawName] || db.dates[label] || [], count: 1});
        }
        const titles = [...seenRaces.entries()]
            .sort((a, b) => ((a[1].turns[0] || 999) - (b[1].turns[0] || 999)) || a[0].localeCompare(b[0]));
        for (const [name, info] of titles) {
            dates.append(make("dt", "", info.count > 1 ? name + " ×" + info.count : name), make("dd", "", info.turns.map(parentFullTurnLabel).join(" · ")));
        }
        const wins = pair ? "Shared G1 wins" : "G1 wins";
        if (raceTotal) {
            const details = make("details", "vet-win-list");
            details.open = prevWinListOpen;
            details.append(make("summary", "field-lbl", wins + " (" + raceTotal + ")"), dates);
            host.append(details);
        } else host.append(make("h4", "field-lbl", wins + " (0)"));
        host.scrollTop = sameTarget ? prevSheetScroll : 0;
    }
    function renderPairs(list, spark, min, aiCompileErr) {
        clearListMore();
        const sort = get("sort") ? get("sort").value : "affinity";
        const scope = get("scope") ? get("scope").value : "line";
        const whiteStarsOf = v => scope === "own" ? v.whiteStars : v.lineWhiteStars;
        const whiteCountOf = v => scope === "own" ? v.whites.length : v.lineWhites.length;
        function comparePairs(x, y) {
            const uqlDiff = compareUql(x, y);
            if (uqlDiff) return uqlDiff;
            if (sort === "stars") {
                return ((y.a.stars || 0) + (y.b.stars || 0)) - ((x.a.stars || 0) + (x.b.stars || 0))
                    || y.score - x.score
                    || (y.a.score + y.b.score) - (x.a.score + x.b.score);
            }
            if (sort === "white") {
                return (whiteStarsOf(y.a) + whiteStarsOf(y.b)) - (whiteStarsOf(x.a) + whiteStarsOf(x.b))
                    || (whiteCountOf(y.a) + whiteCountOf(y.b)) - (whiteCountOf(x.a) + whiteCountOf(x.b))
                    || y.score - x.score
                    || (y.a.score + y.b.score) - (x.a.score + x.b.score);
            }
            if (sort === "g1") {
                return shared(y.a, y.b).length - shared(x.a, x.b).length
                    || (y.a.wins.length + y.b.wins.length) - (x.a.wins.length + x.b.wins.length)
                    || y.score - x.score
                    || (y.a.score + y.b.score) - (x.a.score + x.b.score);
            }
            if (sort === "rating") {
                return (y.a.score + y.b.score) - (x.a.score + x.b.score)
                    || y.score - x.score;
            }
            return y.score - x.score
                || (y.a.blue + y.b.blue + y.a.pink + y.b.pink) - (x.a.blue + x.b.blue + x.a.pink + x.b.pink)
                || (whiteStarsOf(y.a) + whiteStarsOf(y.b)) - (whiteStarsOf(x.a) + whiteStarsOf(x.b))
                || (y.a.score + y.b.score) - (x.a.score + x.b.score);
        }
        const candidates = get("error").hidden && !aiCompileErr ? visible.filter(v => v.complete) : [];
        const pairs = [];
        const best = new Map();
        for (let i = 0; i < candidates.length; i++) {
            const a = fixed || candidates[i];
            for (let j = fixed ? 0 : i + 1; j < candidates.length; j++) {
                const b = candidates[j];
                if (a.id === b.id) continue;
                if (spark && a.sparkStars + b.sparkStars < min) continue;
                const score = pairScore(a, b);
                if (score == null) continue;
                const priority = query?.match(a, b, score);
                let candidate = priority === null ? null : {a, b, score, priority};
                if (query?.directional) {
                    const reversed = query.match(b, a, score);
                    const other = reversed === null ? null : {a: b, b: a, score, priority: reversed};
                    if (other && (!candidate || comparePairs(other, candidate) < 0)) candidate = other;
                }
                if (!candidate) continue;
                if (allCopies) {
                    pairs.push(candidate);
                } else {
                    const key = Math.min(a.card, b.card) + ":" + Math.max(a.card, b.card);
                    const other = best.get(key);
                    if (!other || comparePairs(candidate, other) < 0) {
                        best.set(key, candidate);
                    }
                }
            }
            if (fixed) break;
        }
        if (!allCopies) pairs.push(...best.values());
        pairs.sort(comparePairs);
        const current = pairs.find(p => p.a === pinned && p.b === selected) || pairs[0];
        pinned = current?.a || fixed;
        selected = current?.b;
        get("count").textContent = fmtNum(pairs.length) + (pairs.length === 1 ? " pair" : " pairs");
        const seg = make("div", "vet-seg");
        seg.setAttribute("role", "group");
        seg.setAttribute("aria-label", "Pair copies");
        const bestBtn = button("Best only", () => {
            if (!allCopies) return;
            expanded = null;
            allCopies = false;
            get("list").scrollTop = 0;
            render();
        });
        bestBtn.setAttribute("aria-label", "Best result for each pair");
        bestBtn.setAttribute("aria-pressed", String(!allCopies));
        const allBtn = button("All copies", () => {
            if (allCopies) return;
            expanded = null;
            allCopies = true;
            get("list").scrollTop = 0;
            render();
        });
        allBtn.setAttribute("aria-pressed", String(allCopies));
        seg.append(bestBtn, allBtn);
        get("context").replaceChildren(seg);
        if (fixed) get("context").prepend(make("span", "vet-fixed", fixed.name + " · " + runLabel(fixed)));
        syncContextUnpin();
        const missing = visible.filter(v => !v.complete).length;
        if (missing) get("notice").textContent = missing + (missing === 1 ? " incomplete record" : " incomplete records") + " excluded. Refresh to sync.";
        const filterKey = [targetValue(), sort, spark, min, scope, get("status")?.value || "", allCopies, fixed?.tid || "", queries.pairs, aiStates.pairs?.uql || ""].join("|");
        if (filterKey !== lastPairsFilterKey) {
            lastPairsFilterKey = filterKey;
            lastPairsRendered = PAGE_SIZE;
        }
        if (!pairs.length) {
            if (!get("error").hidden || aiCompileErr) return;
            list.append(make("p", "vet-empty", fixed ? "No matching partner. Unpin or clear filters." : "No valid pairs. Try fewer filters."));
            return;
        }
        let shown = 0;
        const initial = current ? pairs.indexOf(current) + 1 : 0;
        const minTarget = Math.max(PAGE_SIZE, lastPairsRendered, initial);
        function buildPairRow(p) {
            const row = button("", () => choose(p.b, p.a));
            row.className = "vet-row vet-duo";
            row.dataset.id = p.a.tid + "-" + p.b.tid;
            row.setAttribute("role", "option");
            row.setAttribute("aria-selected", "false");
            row.tabIndex = -1;
            for (const parent of [p.a, p.b]) {
                const runner = make("span", "vet-runner");
                const copy = make("span", "vet-copy");
                copy.append(makeNameNode(parent), mainSparks(parent));
                runner.append(portrait(parent), copy);
                row.append(runner, make("span", "vet-score", runLabel(parent)));
            }
            const valEl = make("span", "vet-value");
            valEl.append(make("span", "vet-compat-glyph", compatGlyph(p.score)), " ", String(p.score));
            row.append(valEl);
            const matches = make("span", "vet-match vet-sparks");
            const keys = spark ? [spark] : [...(query?.groups || [])];
            for (const group of keys) {
                const stars = spark ? p.a.sparkStars + p.b.sparkStars :
                    [p.a, p.b].reduce((n, x) => n + (x.line.find(f => f.group === group)?.stars || 0), 0);
                if (stars && db.factors[group]) matches.append(sparkNode({group, label: db.factors[group][0], type: db.factors[group][1], stars}));
            }
            if (matches.childElementCount) row.append(matches);
            return row;
        }
        function appendPairsChunk(minUntil = 0) {
            const until = Math.min(pairs.length, Math.max(shown + PAGE_SIZE, minUntil));
            const frag = document.createDocumentFragment();
            for (; shown < until; shown++) {
                frag.append(buildPairRow(pairs[shown]));
            }
            lastPairsRendered = Math.max(lastPairsRendered, shown);
            list.append(frag);
            if (shown < pairs.length) {
                const rem = pairs.length - shown;
                const onMorePairs = () => {
                    appendPairsChunk();
                    syncScrollbar();
                };
                const moreBtn = button("Show more (" + rem + ")", () => {
                    clearListMore();
                    moreBtn.remove();
                    onMorePairs();
                });
                moreBtn.className = "text-btn vet-more-btn";
                list.append(moreBtn);
                attachListObserver(list, moreBtn, onMorePairs);
            }
            syncScrollbar();
        }
        appendPairsChunk(minTarget);
    }
    function acceptRoster(data) {
        const prevCheckedKeys = new Set([...checked].map(v => v.key));
        const prevCheckedTids = new Set([...checked].map(v => v.tid));
        const prevReviewKeys = new Set(reviewRows.map(v => v.key));
        const prevComparingKey = comparing ? comparing.key : null;
        const prevExpanded = expanded;
        const wasReviewing = reviewing;
        const prevSelectedKey = selected ? selected.key : null;
        const prevPinnedKey = pinned ? pinned.key : null;
        const prevManualPinKey = manualPin ? manualPin.key : null;
        const prevUndoKey = undoMark && undoMark.v ? undoMark.v.key : null;
        rosterSession = data.roster_session;
        roster = data.veterans.map(readVeteran);
        loadError = "";
        uql = uqlEnabled() ? createVeteranUql(db, roster) : null;
        const outfits = new Map();
        const owners = new Map();
        rosterCardCounts = new Map();
        rosterSourceCounts = new Map();
        for (const v of roster) {
            if (!outfits.has(v.card)) outfits.set(v.card, []);
            outfits.get(v.card).push(v);
            rosterCardCounts.set(v.card, (rosterCardCounts.get(v.card) || 0) + 1);
            for (const f of v.line) {
                if (!owners.has(f.group)) owners.set(f.group, []);
                owners.get(f.group).push(v);
                rosterSourceCounts.set(f.group, (rosterSourceCounts.get(f.group) || 0) + 1);
            }
        }
        for (const runs of outfits.values()) runs.sort((a, b) => b.score - a.score || b.tid - a.tid);
        for (const v of roster) {
            const copies = outfits.get(v.card);
            v.outfitRuns = copies;
            v.sameRating = copies.some(x => x !== v && x.score === v.score);
            v.copies = copies.length;
            v.top = copies[0];
            v.rare = v.line.filter(f => owners.get(f.group).length === 1);
            v.rareSet = new Set(v.rare.map(f => f.group));
            v.cautions = [];
            if (!v.complete || !hasSparks(v) || v.line.some(f => !f.type)) v.cautions.push("Incomplete data");
            if (v.copies === 1) v.cautions.push("Only copy");
            else if (v.score === v.top.score) v.cautions.push("Best rating");
            if (v.stat === 3 || v.apt === 3) v.cautions.push("3★ " + [v.stat === 3 && "stat", v.apt === 3 && "aptitude"].filter(Boolean).join(" & "));
            if (v.blue >= 8 || v.pink >= 8) v.cautions.push(Math.max(v.blue, v.pink) + "★ " + (v.blue >= v.pink ? "blue" : "pink") + " line");
            if (v.rare.length) v.cautions.push("Only source of " + v.rare[0].label + (v.rare.length > 1 ? " +" + (v.rare.length - 1) : ""));
            if (v.whiteStars && copies.every(x => x === v || x.whiteStars < v.whiteStars)) v.cautions.push("Best white stars");
            v.better = copies.filter(x => x.score > v.score && x.statGroup === v.statGroup && x.stat >= v.stat && x.aptGroup === v.aptGroup && x.apt >= v.apt &&
                x.whiteStars >= v.whiteStars && x.whites.length >= v.whites.length && x.blue >= v.blue && x.pink >= v.pink &&
                x.raceBonus >= v.raceBonus && x.wins.length >= v.wins.length && x.complete && hasSparks(x) &&
                v.sparks.every(f => f.type !== 3 || x.sparks.some(g => g.group === f.group && g.stars >= f.stars)) &&
                v.whites.every(f => x.whites.some(g => g.group === f.group && g.stars >= f.stars)))
                .sort((a, b) => b.score - a.score)[0];
        }
        const available = get("spark");
        if (available) {
            const oldSpark = available.value;
            available.length = 1;
            for (const [id, [name]] of Object.entries(db.factors).filter(([key]) => owners.has(Number(key)))
                .sort((a, b) => a[1][1] - b[1][1] || a[1][0].localeCompare(b[1][0]))) {
                available.add(new Option(cleanText(name), id));
            }
            if (owners.has(Number(oldSpark))) available.value = oldSpark;
        }
        const counts = state.session?.account_summary?.counts;
        if (counts) counts.veterans = roster.length;
        selected = prevSelectedKey ? (roster.find(v => v.key === prevSelectedKey) || null) : null;
        pinned = prevPinnedKey ? (roster.find(v => v.key === prevPinnedKey) || null) : null;
        manualPin = prevManualPinKey ? (roster.find(v => v.key === prevManualPinKey) || null) : null;
        fixed = query?.legacy || manualPin;
        comparing = prevComparingKey ? (roster.find(v => v.key === prevComparingKey) || null) : null;
        expanded = (selected || pinned) ? prevExpanded : null;
        const liveTids = new Set(roster.map(v => v.tid));
        for (const tid of [...expandedTids]) {
            if (!liveTids.has(tid)) expandedTids.delete(tid);
        }
        checked.clear();
        for (const v of roster) {
            if ((prevCheckedKeys.has(v.key) || prevCheckedTids.has(v.tid)) && eligibleForTransfer(v)) {
                checked.add(v);
            }
        }
        if (wasReviewing && checked.size > 0) {
            reviewing = true;
            reviewRows = roster.filter(v => (prevReviewKeys.has(v.key) || checked.has(v)) && eligibleForTransfer(v));
        } else {
            reviewing = false;
            reviewRows = [];
            clearTransferArm();
            clearTransferConfirm();
        }
        if (prevUndoKey) {
            const refreshedUndoVet = roster.find(v => v.key === prevUndoKey);
            if (refreshedUndoVet) undoMark.v = refreshedUndoVet;
            else undoMark = null;
        }
        lastSummaryStamp = summaryStamp();
        if (get("notice") && get("notice").textContent === "Loading veterans...") get("notice").textContent = "";
        syncExportButton();
        render();
    }
    function clearExportNoticeTimer() {
        if (exportNoticeTimer !== null) {
            clearTimeout(exportNoticeTimer);
            exportNoticeTimer = null;
        }
    }
    function syncExportButton(label = "UmaDump") {
        const btn = get("export");
        if (!btn) return;
        btn.disabled = exportBusy || !roster || !roster.length;
        btn.textContent = exportBusy ? "Exporting..." : label;
    }
    async function exportUmaDump() {
        if (exportBusy || !roster || !roster.length) return;
        clearExportNoticeTimer();
        exportBusy = true;
        syncExportButton();
        try {
            const res = await api("/api/export/veterans");
            const payload = res && Array.isArray(res.json) ? res.json : [];
            const filename = String((res && res.filename) || "trained_chara_data_umadump.json");
            const text = JSON.stringify(payload, null, 2);
            if (window.SweepyAndroid && typeof window.SweepyAndroid.saveJson === "function") {
                window.SweepyAndroid.saveJson(filename, text);
            } else {
                const blob = new Blob([text], {type: "application/json;charset=utf-8"});
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.href = url;
                link.download = filename;
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => { URL.revokeObjectURL(url); }, 1000);
            }
            exportBusy = false;
            syncExportButton("Exported");
            exportNoticeTimer = setTimeout(() => {
                exportNoticeTimer = null;
                syncExportButton("UmaDump");
            }, 1600);
        } catch (e) {
            exportBusy = false;
            syncExportButton("UmaDump");
            const msg = e && e.message ? cleanText(e.message) : "Export failed.";
            if (get("notice")) get("notice").textContent = "Could not export UmaDump. " + msg;
        }
    }
    function eligibleForTransfer(v) {
        return !v.protected && v.mark !== "keep" && v !== manualPin && v !== fixed;
    }
    function analyzeTransferRisk() {
        const empty = {
            warnings: [],
            lastCopyTids: new Set(),
            lastSparkTids: new Set(),
            lastSparkGroupIds: new Set(),
            threeStarMainCount: 0,
            highLineCount: 0,
            threeStarMainTids: new Set(),
            highLineTids: new Set(),
            hasRisk: false,
            riskCount: 0,
        };
        if (!checked.size) return empty;
        const selCards = new Map();
        const selSources = new Map();
        for (const v of checked) {
            selCards.set(v.card, (selCards.get(v.card) || 0) + 1);
            for (const f of v.line) {
                selSources.set(f.group, (selSources.get(f.group) || 0) + 1);
            }
        }
        const lastCopyCards = new Map();
        const lastSparkGroups = new Map();
        const lastCopyTids = new Set();
        const lastSparkTids = new Set();
        const lastSparkGroupIds = new Set();
        const threeStarMainTids = new Set();
        const highLineTids = new Set();
        let threeStarMainCount = 0;
        let highLineCount = 0;
        for (const v of checked) {
            if ((rosterCardCounts.get(v.card) || 0) <= (selCards.get(v.card) || 0)) {
                const label = v.outfit ? v.name + " (" + v.outfit + ")" : v.name;
                lastCopyCards.set(v.card, label);
                lastCopyTids.add(v.tid);
            }
            for (const f of v.line) {
                if ((rosterSourceCounts.get(f.group) || 0) <= (selSources.get(f.group) || 0)) {
                    lastSparkGroups.set(f.group, f.label);
                    lastSparkGroupIds.add(f.group);
                    lastSparkTids.add(v.tid);
                }
            }
            if (v.stat === 3 || v.apt === 3) {
                threeStarMainCount++;
                threeStarMainTids.add(v.tid);
            }
            if (v.blue >= 8 || v.pink >= 8) {
                highLineCount++;
                highLineTids.add(v.tid);
            }
        }
        const warnings = [];
        if (lastCopyCards.size) {
            const items = [...lastCopyCards.values()].sort((a, b) => a.localeCompare(b));
            warnings.push({kind: "copy", tone: "danger", title: "Last outfit copy", items});
        }
        if (lastSparkGroups.size) {
            const items = [...lastSparkGroups.values()].sort((a, b) => a.localeCompare(b));
            warnings.push({kind: "spark", tone: "danger", title: "Last source of a spark", items});
        }
        const riskCount = warnings.length + (threeStarMainTids.size > 0 ? 1 : 0) + (highLineTids.size > 0 ? 1 : 0);
        const hasRisk = riskCount > 0;
        return {warnings, lastCopyTids, lastSparkTids, lastSparkGroupIds, threeStarMainCount, highLineCount, threeStarMainTids, highLineTids, hasRisk, riskCount};
    }
    function transferWarnings() {
        return analyzeTransferRisk().warnings;
    }
    function syncReviewRowRiskCues(risk) {
        const removals = get("removals");
        if (!removals || !reviewing) return;
        const checkedTids = new Set([...checked].map(v => v.tid));
        for (const row of removals.querySelectorAll(".vet-clean-row")) {
            const tid = Number(row.dataset.tid);
            const included = checkedTids.has(tid);
            const meta = row.querySelector(".vet-clean-meta");
            if (meta) {
                meta.querySelector(".vet-risk-cue")?.remove();
                if (included) {
                    const cues = [];
                    if (risk.lastCopyTids.has(tid)) cues.push("Last copy");
                    if (risk.lastSparkTids.has(tid)) cues.push("Last spark");
                    if (risk.threeStarMainTids.has(tid)) cues.push("3★ main");
                    if (risk.highLineTids.has(tid)) cues.push("8-9★ line");
                    if (cues.length) {
                        meta.append(make("span", "vet-risk-cue", " · " + cues.join(" · ")));
                    }
                }
            }
            const extra = row.querySelector(".vet-clean-extra");
            if (extra && extra.childElementCount) {
                const v = roster ? roster.find(x => x.tid === tid) : null;
                for (const sp of extra.querySelectorAll(".spark[data-group]")) {
                    const g = Number(sp.dataset.group);
                    const isRare = Boolean((included && risk.lastSparkGroupIds.has(g)) || (v && v.rareSet && v.rareSet.has(g)));
                    sp.classList.toggle("is-rare-spark", isRare);
                }
            }
        }
    }
    function capacity() {
        const max = Number(state.session?.account_summary?.counts?.veterans_max);
        return roster && Number.isFinite(max) && max > 0 ? max : 0;
    }
    function syncTransferButton(transferBtn, count, busy, risk) {
        if (!transferBtn) return;
        const armRem = transferArmRemaining();
        const armed = armRem > 0;
        const confirming = transferConfirmUntil > Date.now() && risk.hasRisk && count > 0;
        const lockMsg = runLockLabel();
        transferBtn.hidden = !reviewing;
        transferBtn.disabled = !count || busy || loading || sending || !rosterSession || armed;
        transferBtn.classList.toggle("is-armed", confirming);
        transferBtn.classList.toggle("is-arming", Boolean(armed && count > 0 && !busy && !loading && !sending && rosterSession));
        if (lockMsg) transferBtn.setAttribute("aria-description", lockMsg);
        else transferBtn.removeAttribute("aria-description");
        if (sending) {
            transferBtn.textContent = "Transferring...";
        } else if (armed && count > 0 && !busy && !loading && rosterSession) {
            transferBtn.textContent = "Wait " + armRem + "s...";
        } else if (confirming) {
            transferBtn.textContent = "Confirm transfer (" + count + ")";
        } else {
            transferBtn.textContent = "Transfer " + count;
        }
    }
    function updateTransferButtons() {
        const count = checked.size;
        showCheckedCount();
        const busy = isRunLocked();
        const lockMsg = runLockLabel();
        const lockNoteEl = get("clean-lock-note");
        if (lockNoteEl) {
            const topStatusBadge = $("utilities-status-badge");
            const topNoticeEl = get("notice");
            const topShowsRunLock = Boolean(
                (topStatusBadge && (busy || (!topStatusBadge.hidden && /running/i.test(topStatusBadge.textContent || "")))) ||
                (topNoticeEl && !topNoticeEl.hidden && /running/i.test(topNoticeEl.textContent || ""))
            );
            const showLockNote = Boolean(lockMsg && !topShowsRunLock && count === 0);
            lockNoteEl.hidden = !showLockNote;
            lockNoteEl.textContent = showLockNote ? lockMsg : "";
        }
        const filterPending = uqlBusy || rawDebounceTimer !== null || Boolean(lastAiCompileErr) || !get("error").hidden;
        const batch = get("batch");
        if (batch) {
            batch.disabled = filterPending;
            const shownCount = cleanupRows.length;
            const allShownChecked = shownCount > 0 && cleanupRows.every(v => checked.has(v));
            const isFiltered = shownCount < cleanupEligibleCount;
            const scopeWord = isFiltered ? "shown" : "all";
            batch.hidden = reviewing || !shownCount;
            batch.textContent = (allShownChecked ? "Deselect " : "Select ") + scopeWord + " (" + shownCount + ")";
            batch.onclick = () => {
                undoMark = null;
                cleanNoticeState = null;
                renderCleanNotice();
                const addAll = !cleanupRows.every(v => checked.has(v));
                const byTid = new Map();
                for (const v of cleanupRows) {
                    byTid.set(v.tid, v);
                    if (addAll) checked.add(v);
                    else checked.delete(v);
                }
                const removals = get("removals");
                if (removals) {
                    for (const row of removals.querySelectorAll(".vet-clean-row")) {
                        const v = byTid.get(Number(row.dataset.tid));
                        if (!v) continue;
                        const on = checked.has(v);
                        row.classList.toggle("is-checked", on);
                        const lbl = row.querySelector(".vet-check");
                        if (lbl) lbl.classList.toggle("is-checked", on);
                        const box = row.querySelector('input[type="checkbox"]');
                        if (box) box.checked = on;
                    }
                }
                updateTransferButtons();
            };
        }
        const maximum = capacity();
        const free = maximum - roster.length;
        const risk = analyzeTransferRisk();
        const alerts = risk.warnings;
        const hvParts = [];
        if (risk.threeStarMainCount) hvParts.push(risk.threeStarMainCount + " with a 3★ main spark");
        if (risk.highLineCount) hvParts.push(risk.highLineCount + " with an 8-9★ line");
        const space = get("space");
        if (space) {
            const showSpace = Boolean(reviewing && count && (alerts.length || hvParts.length));
            const spaceSig = showSpace ? JSON.stringify({alerts, hvParts}) : "";
            space.hidden = !showSpace;
            if (space.dataset.sig !== spaceSig) {
                const openKinds = new Set();
                for (const d of space.querySelectorAll("details.vet-loss-detail[open]")) {
                    if (d.dataset.lossKind) openKinds.add(d.dataset.lossKind);
                }
                space.replaceChildren();
                space.dataset.sig = spaceSig;
                if (showSpace) {
                    for (const alert of alerts) {
                        const details = make("details", "vet-loss-detail");
                        details.dataset.lossKind = alert.kind;
                        if (openKinds.has(alert.kind)) details.open = true;
                        const summary = make("summary", "vet-loss-summary");
                        summary.append(make("strong", "", alert.title + " (" + alert.items.length + ")"));
                        const body = make("div", "vet-loss-list", alert.items.join(", "));
                        details.append(summary, body);
                        space.append(details);
                    }
                    if (hvParts.length) {
                        space.append(make("div", "vet-loss-note", "Includes " + hvParts.join(" · ")));
                    }
                }
            }
        }
        const confirmEl = get("confirm");
        const warningEl = get("warning");
        if (confirmEl) {
            confirmEl.hidden = !reviewing;
            confirmEl.classList.toggle("is-empty", Boolean(reviewing && count === 0));
            confirmEl.setAttribute("role", reviewing && count === 0 ? "status" : "alert");
        }
        if (warningEl) {
            warningEl.textContent = !reviewing
                ? ""
                : count === 0
                ? "No veterans selected"
                : "Transfer " + count + (count === 1 ? " veteran?" : " veterans?");
        }
        if (reviewing) {
            updateCleanupEligibleText();
            syncReviewRowRiskCues(risk);
        }
        const finalBar = get("final");
        const cancelBtn = get("cancel");
        const reviewBtn = get("review");
        const backBtn = get("back");
        const transferBtn = get("transfer");
        const unifiedFinal = Boolean(finalBar && reviewBtn && finalBar.contains(reviewBtn));
        if (cancelBtn) {
            cancelBtn.textContent = backBtn ? "Clear" : (reviewing ? "Back" : "Clear");
            cancelBtn.hidden = backBtn ? (reviewing || !count) : (!reviewing && !count);
        }
        if (backBtn) {
            backBtn.textContent = "Back";
            backBtn.hidden = !reviewing;
        }
        if (reviewBtn) {
            reviewBtn.hidden = reviewing || !count;
            reviewBtn.disabled = !count || busy || !rosterSession || loading || filterPending;
            if (lockMsg) reviewBtn.setAttribute("aria-description", lockMsg);
            else reviewBtn.removeAttribute("aria-description");
            reviewBtn.textContent = "Review transfer (" + count + ")";
        }
        syncTransferButton(transferBtn, count, busy, risk);
        if (finalBar) {
            finalBar.hidden = unifiedFinal ? (!count && !reviewing) : !reviewing;
            const summaryHost = get("final-summary");
            if (summaryHost) {
                summaryHost.replaceChildren();
                if (count) {
                    const deltaText = maximum > 0
                        ? (free < 0
                            ? roster.length + " → " + (roster.length - count) + " / " + maximum
                            : free + " → " + (free + count) + " free slots")
                        : roster.length + " → " + (roster.length - count) + " veterans";
                    let countLabel = count + " selected";
                    if (!reviewing) {
                        const shownChecked = cleanupRows.filter(v => checked.has(v)).length;
                        const hiddenChecked = Math.max(0, count - shownChecked);
                        if (hiddenChecked > 0) countLabel = count + " selected (" + hiddenChecked + " hidden)";
                    }
                    const mainSummary = reviewing ? deltaText : countLabel + " · " + deltaText;
                    summaryHost.append(make("span", "vet-final-delta", mainSummary));
                    if (!reviewing && risk.riskCount) {
                        summaryHost.append(make("span", "vet-final-warn", risk.riskCount + (risk.riskCount === 1 ? " warning" : " warnings")));
                    }
                    const reason = busy ? (state.session?.runner?.running ? "Paused · Career running" : "Paused · Dailies running")
                        : !rosterSession ? "Refresh before transferring"
                        : loading ? "Syncing roster..." : "";
                    if (reason) {
                        const reasonEl = make("span", "vet-final-reason" + (busy ? " is-run-lock" : ""), reason);
                        summaryHost.append(reasonEl);
                    }
                } else if (reviewing) {
                    summaryHost.append(make("span", "vet-final-delta", "0 selected"));
                }
            }
        }
    }
    function populateCleanupExtra(extra, v, risk) {
        extra.replaceChildren();
        const metaParts = [v.scenario, v.created, reviewing ? "" : "#" + v.tid].filter(Boolean);
        if (metaParts.length || v.better) {
            const metaLine = make("small", "vet-extra-meta", metaParts.join(" · "));
            if (v.better) {
                if (metaParts.length) metaLine.append(" · ");
                metaLine.append(make("span", "vet-better-note", "Higher rated copy · " + runLabel(v.better)));
            }
            extra.append(metaLine);
        }
        const included = checked.has(v);
        const isRareSpark = f => Boolean((reviewing && included && risk && risk.lastSparkGroupIds.has(f.group)) || (v.rareSet && v.rareSet.has(f.group)));
        const sortSparks = list => [...list].sort((a, b) => sparkOrder(a) - sparkOrder(b) || b.stars - a.stars || a.label.localeCompare(b.label));
        const mainGroup = make("div", "vet-extra-group");
        mainGroup.append(make("span", "vet-extra-label", "Main"));
        const mainRow = make("div", "vet-sparks");
        for (const f of sortSparks(v.sparks)) mainRow.append(sparkNode(f, isRareSpark(f)));
        mainGroup.append(mainRow);
        extra.append(mainGroup);
        for (const [i, p] of v.parents.entries()) {
            const gpGroup = make("div", "vet-extra-group");
            const gpHead = make("span", "vet-extra-label vet-extra-gp");
            gpHead.append(portrait(p), make("span", "vet-gp-tag", "GP" + (p.position ? p.position / 10 : i + 1)), " ", p.name);
            const gpRow = make("div", "vet-sparks");
            for (const f of sortSparks(p.sparks)) gpRow.append(sparkNode(f, isRareSpark(f)));
            gpGroup.append(gpHead, gpRow);
            extra.append(gpGroup);
        }
    }
    function buildCleanupRow(v, spark, scope, risk) {
        const isChecked = checked.has(v);
        const row = make("div", "vet-clean-row" + (isChecked ? " is-checked" : "") + (reviewing && !isChecked ? " is-excluded" : ""));
        row.dataset.tid = String(v.tid);
        const input = make("input");
        input.type = "checkbox";
        input.checked = isChecked;
        input.setAttribute("aria-label", "Select " + v.name + " " + v.score);
        const checkBox = make("span", "check-box");
        checkBox.setAttribute("aria-hidden", "true");
        const body = make("div", "vet-clean-body");
        const head = make("div", "vet-clean-head");
        const nameEl = make("span", "vet-name", v.name);
        if (!reviewing && v.mark === "review") nameEl.append(make("small", "vet-tag-mark", "review"));
        if (v.outfit) nameEl.append(make("small", "vet-outfit", v.outfit));
        const metaEl = make("span", "vet-clean-meta", runLabel(v) + " · " + v.wins.length + " G1");
        if (reviewing && isChecked && risk) {
            const cues = [];
            if (risk.lastCopyTids.has(v.tid)) cues.push("Last copy");
            if (risk.lastSparkTids.has(v.tid)) cues.push("Last spark");
            if (risk.threeStarMainTids.has(v.tid)) cues.push("3★ main");
            if (risk.highLineTids.has(v.tid)) cues.push("8-9★ line");
            if (cues.length) metaEl.append(make("span", "vet-risk-cue", " · " + cues.join(" · ")));
        } else if (!reviewing) {
            if (v.better) {
                metaEl.append(make("span", "vet-outclassed-cue", " · Other copy +" + fmtNum(v.better.score - v.score)));
            } else {
                const cue = v.copies === 1 ? "Only copy"
                    : (v.stat === 3 || v.apt === 3) ? "3★ main"
                    : (v.blue >= 8 || v.pink >= 8) ? Math.max(v.blue, v.pink) + "★ line"
                    : v.rare.length ? "Only source" : "";
                if (cue) metaEl.append(make("span", "vet-caution-cue", " · " + cue));
            }
        }
        head.append(nameEl, metaEl);
        const sparksEl = make("div", "vet-sparks vet-clean-sparks");
        const match = sparksForRow(v, spark, scope);
        for (const f of v.sparks) {
            if ((f.type === 1 || f.type === 2) && f.group !== match?.group) sparksEl.append(sparkNode(f));
        }
        if (match) sparksEl.append(sparkNode(match));
        sparksEl.append(make("span", "vet-white", v.whites.length + " white"));
        body.append(head, sparksEl);
        let checkContainer;
        if (reviewing) {
            const hitLabel = make("label", "vet-check-box-hit" + (isChecked ? " is-checked" : ""));
            hitLabel.append(input, checkBox);
            const info = make("div", "vet-check-info");
            info.append(bust(v), body);
            checkContainer = [hitLabel, info];
            input.onchange = () => {
                const on = input.checked;
                if (on) checked.add(v);
                else checked.delete(v);
                row.classList.toggle("is-checked", on);
                row.classList.toggle("is-excluded", !on);
                hitLabel.classList.toggle("is-checked", on);
                clearTransferConfirm();
                updateTransferButtons();
            };
        } else {
            const label = make("label", "vet-check" + (isChecked ? " is-checked" : ""));
            label.append(input, checkBox, bust(v), body);
            checkContainer = [label];
            input.onchange = () => {
                const on = input.checked;
                if (on) checked.add(v);
                else checked.delete(v);
                row.classList.toggle("is-checked", on);
                label.classList.toggle("is-checked", on);
                updateTransferButtons();
            };
        }
        const actions = make("div", "vet-clean-actions");
        const extra = make("div", "vet-clean-extra");
        const isOpen = expandedTids.has(v.tid);
        extra.hidden = !isOpen;
        if (isOpen) populateCleanupExtra(extra, v, risk);
        const infoBtn = button("Sparks", () => {
            const open = extra.hidden;
            extra.hidden = !open;
            infoBtn.setAttribute("aria-expanded", String(open));
            if (open) {
                expandedTids.add(v.tid);
                if (!extra.childElementCount) populateCleanupExtra(extra, v, analyzeTransferRisk());
            } else {
                expandedTids.delete(v.tid);
            }
        });
        infoBtn.className = "text-btn vet-sparks-toggle";
        infoBtn.setAttribute("aria-expanded", String(isOpen));
        actions.append(infoBtn);
        if (!reviewing) actions.append(mark(v, "Keep"));
        row.append(...checkContainer, actions, extra);
        return row;
    }
    function renderCleanup(aiCompileErr = "") {
        disconnectCleanupObserver();
        syncBookAttributes();
        const section = get("cleanup");
        if (section) section.classList.toggle("is-reviewing", reviewing);
        const list = get("removals");
        const usesWindowScroll = listUsesWindowScroll(list);
        const scroll = usesWindowScroll ? window.scrollY : list.scrollTop;
        const min = Number(get("min").value);
        const scope = get("scope").value;
        const status = get("status").value;
        const spark = Number(get("spark").value);
        const sort = get("sort").value;
        const eligible = roster.filter(eligibleForTransfer);
        cleanupEligibleCount = eligible.length;
        const rows = [];
        if (reviewing) {
            if (!reviewRows.length && checked.size) {
                reviewRows = eligible.filter(v => checked.has(v));
            }
            for (const v of reviewRows) {
                if (eligibleForTransfer(v)) rows.push(v);
            }
        } else if (!aiCompileErr && get("error").hidden) {
            for (const v of eligible) {
                if (status === "copies" && v.copies < 2) continue;
                if (status === "review" && v.mark !== "review") continue;
                if (status === "locked" || status === "keep") continue;
                const sparks = scope === "own" ? v.sparks : v.line;
                v.sparkStars = sparks.find(f => f.group === spark)?.stars || 0;
                if (!spark && min > 1 && !sparks.some(f => (f.type === 1 || f.type === 2) && f.stars >= min)) continue;
                if (spark && v.sparkStars < min) continue;
                v.stars = sparks.reduce((s, f) => s + f.stars, 0);
                if (query) {
                    const affinity = fixed ? pairScore(fixed, v) : v.scoreLine?.total;
                    v.priority = query.match(v, null, affinity);
                    if (!v.priority) continue;
                }
                rows.push(v);
            }
        }
        const dir = sortDir === "asc" ? -1 : 1;
        rows.sort((a, b) => {
            if (!reviewing) {
                const priority = compareUql(a, b);
                if (priority) return priority;
            }
            if (sort === "name") return dir * a.name.localeCompare(b.name) || b.score - a.score;
            if (sort === "new") return dir * (b.tid - a.tid);
            if (sort === "white") {
                const aWS = scope === "own" ? a.whiteStars : a.lineWhiteStars;
                const bWS = scope === "own" ? b.whiteStars : b.lineWhiteStars;
                const aWC = scope === "own" ? a.whites.length : a.lineWhites.length;
                const bWC = scope === "own" ? b.whites.length : b.lineWhites.length;
                return dir * (bWS - aWS || bWC - aWC) || b.score - a.score;
            }
            if (sort === "stars") return dir * (b.stars - a.stars) || b.score - a.score;
            if (sort === "g1") return dir * (b.wins.length - a.wins.length) || b.score - a.score;
            return dir * (b.score - a.score);
        });
        cleanupRows = rows;
        const filterKey = [reviewing ? "1" : "0", sort, sortDir, status, scope, min, spark, queries.cleanup, aiStates.cleanup?.uql || ""].join("|");
        const sameView = filterKey === lastCleanupFilterKey;
        if (!sameView) {
            lastCleanupFilterKey = filterKey;
            lastCleanupRendered = PAGE_SIZE;
        }
        updateCleanupEligibleText();
        if (get("notice")) get("notice").textContent = "";
        renderCleanNotice();
        const risk = reviewing ? analyzeTransferRisk() : null;
        list.replaceChildren();
        if (!rows.length && get("error").hidden && !aiCompileErr) {
            const emptyText = !eligible.length
                ? "No eligible veterans."
                : "No matching veterans.";
            list.append(make("p", "vet-empty", emptyText));
        } else {
            let shown = 0;
            const minTarget = sameView ? Math.max(PAGE_SIZE, lastCleanupRendered) : PAGE_SIZE;
            function appendCleanupChunk(minUntil = 0) {
                const until = Math.min(rows.length, Math.max(shown + PAGE_SIZE, minUntil));
                const frag = document.createDocumentFragment();
                for (; shown < until; shown++) {
                    frag.append(buildCleanupRow(rows[shown], spark, scope, risk));
                }
                lastCleanupRendered = Math.max(lastCleanupRendered, shown);
                list.append(frag);
                if (shown < rows.length) {
                    const rem = rows.length - shown;
                    const moreBtn = button("Show more (" + rem + ")", () => {
                        disconnectCleanupObserver();
                        moreBtn.remove();
                        appendCleanupChunk();
                    });
                    moreBtn.className = "text-btn vet-more-btn";
                    list.append(moreBtn);
                    if (typeof IntersectionObserver === "function") {
                        const rootEl = listUsesWindowScroll(list) ? null : list;
                        cleanupObserver = new IntersectionObserver(entries => {
                            if (entries.some(e => e.isIntersecting)) {
                                disconnectCleanupObserver();
                                moreBtn.remove();
                                appendCleanupChunk();
                            }
                        }, {root: rootEl, rootMargin: "320px"});
                        cleanupObserver.observe(moreBtn);
                    }
                }
            }
            appendCleanupChunk(minTarget);
        }
        if (sameView) {
            if (usesWindowScroll) window.scrollTo({top: scroll, behavior: "instant"});
            else list.scrollTop = scroll;
        } else {
            list.scrollTop = 0;
        }
        updateTransferButtons();
    }
    function focusTransferNotice() {
        const cleanEl = get("clean-notice");
        const vetEl = get("notice");
        if (cleanEl) cleanEl.tabIndex = -1;
        if (vetEl) vetEl.tabIndex = -1;
        if (cleanup && cleanEl && !cleanEl.hidden) {
            cleanEl.focus({preventScroll: true});
            scrollElementIntoView(cleanEl, 8);
            return;
        }
        if (vetEl) {
            vetEl.focus({preventScroll: true});
            if (!$("veterans").hidden) scrollElementIntoView(vetEl, 8);
        }
    }
    function formatTransferError(rawMsg, skipRefreshHint = false) {
        const msg = cleanText(rawMsg || "Transfer failed.");
        if (skipRefreshHint || /refresh/i.test(msg)) return msg;
        return msg + " Refresh before retrying.";
    }
    async function transfer() {
        if (!reviewing || !cleanup || !checked.size || sending || loading || get("transfer").disabled || transferArmUntil > Date.now()) return;
        undoMark = null;
        clearTransferArm();
        clearTransferConfirm();
        for (const v of checked) {
            try {
                if (localStorage.getItem(v.key) === "keep") v.mark = "keep";
            } catch (err) {}
            if (!eligibleForTransfer(v)) {
                checked.delete(v);
                reviewing = false;
                reviewRows = [];
                cleanNoticeState = {tone: "warn", text: "Selection changed. Review it again.", allowRefresh: false};
                render();
                focusTransferNotice();
                return;
            }
        }
        const veterans = Array.from(checked, v => ({
            trained_chara_id: v.tid, card_id: v.card, rank_score: v.score, create_time: v.created
        }));
        const epoch = generation;
        sending = true;
        if (typeof syncUpdateLockState === "function") syncUpdateLockState();
        $("veterans").inert = true;
        cleanNoticeState = {tone: "info", text: "Transferring and checking roster...", allowRefresh: false};
        renderCleanNotice();
        get("transfer").disabled = true;
        get("transfer").textContent = "Transferring...";
        let transferOk = false;
        try {
            const data = await api("/api/utilities/veterans/transfer", "POST", {
                roster_session: rosterSession, confirmed: true, veterans
            }, 90000);
            if (epoch !== generation) return;
            reviewing = false;
            reviewRows = [];
            const n = data.transferred.length;
            cleanNoticeState = {
                tone: n === veterans.length ? "success" : "warn",
                text: n === veterans.length ? "Transferred " + n + "." :
                    data.partial_error ? "Transferred " + n + " of " + veterans.length + ". " + cleanText(data.partial_error) :
                    "Transferred " + n + " of " + veterans.length + ". Remaining veterans kept.",
                allowRefresh: false,
            };
            acceptRoster(data);
            transferOk = true;
        } catch (error) {
            if (epoch !== generation) return;
            reviewing = false;
            reviewRows = [];
            const status = Number(error && error.status ? error.status : 0);
            const rawMsg = error && error.message ? error.message : "Transfer failed.";
            const isRunBusy = /career|dailies|running|active run/i.test(rawMsg);
            if (!isRunBusy && (status === 409 || /session|stale|changed|mismatch|refresh/i.test(rawMsg))) {
                rosterSession = null;
            }
            cleanNoticeState = {
                tone: "error",
                text: formatTransferError(rawMsg, isRunBusy),
                allowRefresh: !isRunBusy,
            };
            render();
        } finally {
            if (epoch === generation) {
                sending = false;
                if (typeof syncUpdateLockState === "function") syncUpdateLockState();
                $("veterans").inert = false;
                if (cleanup) updateTransferButtons();
                focusTransferNotice();
                if (transferOk && loadedCatalogEpoch !== catalogEpoch) {
                    const vetSection = $("veterans");
                    if (vetSection && !vetSection.hidden && state.selectedTab === "utilities") {
                        load(false, true);
                    }
                }
            }
        }
    }

    function sparksForRow(v, spark, scope) {
        const pool = scope === "own" ? v.sparks : v.line;
        if (spark) return pool.find(f => f.group === spark && (scope !== "own" || f.type > 2));
        return pool.find(f => f.type > 2 && query?.groups.has(f.group));
    }
    function showCheckedCount() {
        const cleanBtn = get("clean");
        if (cleanBtn) cleanBtn.textContent = checked.size ? "Cleanup (" + checked.size + ")" : "Cleanup";
    }
    function syncSortHeaders(activeCol, metricLabel, hideCols = false) {
        const ratingBtn = get("rating");
        const metricBtn = get("metric");
        const orderedLock = Boolean(query && query.ordered);
        if (ratingBtn) {
            ratingBtn.hidden = Boolean(hideCols);
            if ("disabled" in ratingBtn) ratingBtn.disabled = ranked || orderedLock;
            const isRating = !ranked && !orderedLock && activeCol === "rating";
            ratingBtn.classList.toggle("is-sorted-desc", isRating && sortDir === "desc");
            ratingBtn.classList.toggle("is-sorted-asc", isRating && sortDir === "asc");
            ratingBtn.removeAttribute("aria-sort");
            ratingBtn.setAttribute("aria-label", isRating
                ? "Rating, sorted " + (sortDir === "asc" ? "ascending" : "descending")
                : "Rating");
        }
        if (metricBtn) {
            metricBtn.hidden = Boolean(hideCols);
            if ("disabled" in metricBtn) metricBtn.disabled = ranked || orderedLock;
            const isMetric = !ranked && !orderedLock && activeCol === "metric";
            const pairsActive = ranked && !orderedLock && get("sort")?.value === "affinity";
            metricBtn.classList.toggle("is-sorted-desc", pairsActive || (isMetric && sortDir === "desc"));
            metricBtn.classList.toggle("is-sorted-asc", isMetric && sortDir === "asc");
            metricBtn.removeAttribute("aria-sort");
            const lbl = metricLabel || metricBtn.textContent || "Metric";
            metricBtn.setAttribute("aria-label", pairsActive
                ? lbl + ", sorted descending"
                : isMetric
                ? lbl + ", sorted " + (sortDir === "asc" ? "ascending" : "descending")
                : lbl);
        }
    }
    function renderInitialLoadError() {
        const errText = "Could not load veterans. " + cleanText(loadError);
        const list = cleanup ? get("removals") : get("list");
        if (list) {
            const box = make("div", "vet-empty");
            box.append(make("span", "", errText), " ", button("Retry", () => { load(true); }));
            list.replaceChildren(box);
        }
        const notice = get("notice");
        if (notice) {
            notice.replaceChildren(make("span", "", errText), " ", button("Retry", () => { load(true); }));
        }
    }
    function render() {
        dockSheet();
        showCheckedCount();
        syncBookAttributes();
        const section = $("veterans");
        if (!section) return;
        for (const [key, active] of [["roster", !cleanup && !ranked], ["find", ranked], ["clean", cleanup]]) {
            const btn = get(key);
            if (btn) {
                btn.classList.toggle("is-active", active);
                btn.setAttribute("aria-pressed", String(active));
            }
        }
        const uqlOn = uqlEnabled();
        const editor = get("editor");
        const code = get("code");
        if (editor && code) {
            editor.hidden = reviewing || !uqlOn;
            editor.setAttribute("aria-disabled", String(!uqlOn));
            editor.setAttribute("aria-busy", String(Boolean(uqlBusy)));
            code.disabled = !uqlOn;
            code.readOnly = uqlBusy || !uqlOn;
            code.tabIndex = uqlOn ? 0 : -1;
            code.setAttribute("aria-disabled", String(!uqlOn));
            if (!uqlOn) {
                abortUqlRequest();
                clearRawDebounce();
                code.value = "";
                code.style.height = "";
                queries.cleanup = queries.pairs = queries.roster = "";
                aiStates.cleanup = aiStates.pairs = aiStates.roster = null;
                uqlNetError = "";
                uqlNetStatus = 0;
                if (get("hints")) {
                    hideHints();
                    get("hints").replaceChildren();
                }
            }
        }
        const plan = section.querySelector(".vet-plan");
        const desk = section.querySelector(".vet-desk");
        const tools = section.querySelector(".vet-tools");
        if (plan) plan.hidden = cleanup && !planRevealedForPairs;
        if (desk) desk.hidden = cleanup;
        if (tools) tools.hidden = cleanup && reviewing;
        if (get("cleanup")) get("cleanup").hidden = !cleanup;
        if (get("filter")) get("filter").hidden = cleanup && reviewing;
        if (cleanup) {
            setSheetOpen(false);
            syncMobileSheetA11y(get("sheet"), false);
            clearListMore();
        }
        const sortLabel = section.querySelector('.vet-sort-lbl, label[for="vet-sort"], label[for="vet-sort-trigger"]');
        const sortTrigger = get("sort")?.nextElementSibling;
        if (sortTrigger) sortTrigger.hidden = cleanup && reviewing;
        if (sortLabel) sortLabel.hidden = cleanup && reviewing;
        const cleanDirBtn = get("clean-dir");
        if (cleanDirBtn) {
            cleanDirBtn.hidden = !cleanup || reviewing;
            cleanDirBtn.textContent = sortDir === "asc" ? "↑" : "↓";
            cleanDirBtn.setAttribute("aria-label", sortDir === "asc" ? "Sort ascending, toggle direction" : "Sort descending, toggle direction");
        }
        const maximum = capacity();
        const capEl = get("capacity");
        if (capEl) {
            capEl.textContent = maximum ? fmtNum(roster.length) + " / " + fmtNum(maximum) : "";
            capEl.classList.toggle("is-at-cap", Boolean(maximum > 0 && roster.length >= maximum));
            capEl.classList.toggle("is-near-cap", Boolean(maximum > 0 && roster.length < maximum && maximum - roster.length <= 10));
        }
        const maxStars = (get("scope").value === "line" ? 9 : 3) * ((ranked || manualPin) && get("spark").value ? 2 : 1);
        const minimum = get("min");
        if (minimum) {
            const desiredMin = Math.min(maxStars, ranked ? pairsMin : rosterMin);
            if (minimum.length > maxStars) minimum.length = maxStars;
            for (let n = minimum.length + 1; n <= maxStars; n++) minimum.add(new Option(n + "★+", n));
            minimum.value = String(desiredMin);
            if (Number(minimum.value) > maxStars) minimum.value = String(maxStars);
        }
        syncModeSelectOptions();
        updatePickers();
        syncFilterButton();
        if (!roster) {
            syncEditorControls(uqlOn, null, code ? code.value.trim() : "", false);
            syncSortHeaders("", "");
            if (loadError) renderInitialLoadError();
            return;
        }
        const error = get("error");
        query = null;
        error.hidden = true;
        error.textContent = "";
        if (code) code.removeAttribute("aria-invalid");
        const targetInput = get("target");
        const targetButton = targetInput ? targetInput.nextElementSibling : null;
        if (targetButton) {
            targetButton.disabled = false;
            targetButton.removeAttribute("aria-description");
        }
        const activeMode = modeName();
        const activeAi = aiStates[activeMode];
        const typedVal = code ? code.value.trim() : "";
        let compiledLocally = false;
        let aiCompileErr = "";
        const rawEl = get("uql-raw");
        if (rawEl) rawEl.removeAttribute("aria-invalid");
        if (uqlOn && uql && !reviewing) {
            if (activeAi && activeAi.uql) {
                try {
                    query = uql.compile(activeAi.uql, targetInput.value);
                    activeAi.lastValidQuery = query;
                } catch (e) {
                    aiCompileErr = e.message;
                    if (rawEl && activeAi.tweakOpen) rawEl.setAttribute("aria-invalid", "true");
                    query = activeAi.lastValidQuery || {match: () => null, groups: new Set()};
                }
            } else if (activeAi && activeAi.tweakOpen && activeAi.originalUql) {
                aiCompileErr = "Filter is empty. Revert or enter a condition.";
                if (rawEl) rawEl.setAttribute("aria-invalid", "true");
                query = activeAi.lastValidQuery || {match: () => null, groups: new Set()};
            } else if (typedVal && !activeAi) {
                try {
                    query = uql.compile(typedVal, targetInput.value);
                    compiledLocally = true;
                } catch (e) {
                    if (looksLikeRawUql(typedVal)) {
                        error.textContent = e.message;
                        error.hidden = false;
                        code.setAttribute("aria-invalid", "true");
                        query = {match: () => null, groups: new Set()};
                    }
                }
            }
        }
        lastAiCompileErr = aiCompileErr;
        lastCompiledLocally = compiledLocally;
        lastLocalUqlText = compiledLocally ? typedVal : "";
        syncEditorControls(uqlOn, activeAi, typedVal, compiledLocally);
        renderUqlBar(aiCompileErr, compiledLocally, lastLocalUqlText);
        if (syncAffinitySortOption()) updatePickers();
        const uqlLockedTarget = Boolean(query?.target && String(query.target) !== String(targetInput.value));
        if (uqlLockedTarget && targetButton) {
            targetButton.dataset.value = "uql:" + query.target;
            targetButton.replaceChildren(make("span", "vet-picker-text", cleanText(db.base[query.target] || db.names[query.target])));
            addIcon(targetButton, query.target);
            targetButton.disabled = true;
            targetButton.setAttribute("aria-description", "Set by active query");
        }
        const targetClear = get("target-clear");
        if (targetClear) {
            targetClear.hidden = cleanup || !targetInput.value || uqlLockedTarget;
        }
        const sortHidden = (cleanup && reviewing) || query?.ordered === true;
        if (sortTrigger) sortTrigger.hidden = sortHidden;
        if (sortLabel) sortLabel.hidden = sortHidden;
        if (cleanDirBtn) cleanDirBtn.hidden = !cleanup || reviewing || query?.ordered === true;
        fixed = query?.legacy || manualPin;
        if (!cleanup && fixed && fixed.id === charaId(targetValue())) fixed = null;
        if (fixed) checked.delete(fixed);
        if (cleanup && query) for (const v of roster) v.scoreLine = branchScore(v, charaId(targetValue()));
        if (cleanup) {
            const cleanActiveFilters = countActiveFilters();
            if (get("reset")) get("reset").hidden = reviewing || (!cleanActiveFilters && get("sort").value === "rating" && sortDir === "asc");
            renderCleanup(aiCompileErr);
            return;
        }
        renderCleanNotice();
        const min = Number(get("min").value);
        const scope = get("scope").value;
        const status = get("status").value;
        const target = charaId(targetValue());
        const sort = get("sort").value;
        const list = get("list");
        const metric = ranked ? "affinity" : sortByWhitesCount ? "whites" : ["stars", "white", "g1", "affinity"].includes(sort) ? sort : target ? "affinity" : "whites";
        const metricLabel = {affinity: "Affinity", stars: "Stars", white: "White ★", g1: "G1 wins", whites: "Whites"}[metric];
        if (get("metric")) get("metric").textContent = metricLabel;
        const activeSortCol = query?.ordered ? "" : ranked ? "" : (sortByWhitesCount || metric === sort) ? "metric" : sort === "rating" ? "rating" : "";
        list.parentElement.dataset.sort = query?.ordered ? "" : ranked ? (sort === "affinity" ? "metric" : sort) : (sortByWhitesCount || metric === sort) ? "metric" : sort;
        list.parentElement.classList.toggle("vet-ranking", ranked);
        syncSortHeaders(activeSortCol, metricLabel, Boolean(ranked && !target));
        const usesWindowScroll = listUsesWindowScroll(list);
        const oldTop = usesWindowScroll ? window.scrollY : list.scrollTop;
        list.replaceChildren();
        activeRowEl = null;
        if (manualPin && manualPin.id === target && !query?.target) {
            pinClearedNotice = "Unpinned " + manualPin.name + " - trainee cannot parent herself.";
            manualPin = null;
            fixed = query?.legacy || null;
        }
        const spark = Number(get("spark").value);
        if (!ranked) pinned = fixed;
        if (fixed) {
            const fixedSparks = scope === "own" ? fixed.sparks : fixed.line;
            fixed.sparkStars = fixedSparks.find(f => f.group === spark)?.stars || 0;
            fixed.scoreLine = branchScore(fixed, target);
            fixed.stars = fixedSparks.reduce((s, f) => s + f.stars, 0);
        }
        visible = [];
        for (const v of roster) {
            if ((target && v.id === target) || v === fixed || v.id === fixed?.id) continue;
            if ((status === "locked" && !v.protected) || (status === "copies" && v.copies < 2)) continue;
            if (["keep", "review"].includes(status) && v.mark !== status) continue;
            const sparks = scope === "own" ? v.sparks : v.line;
            v.sparkStars = sparks.find(f => f.group === spark)?.stars || 0;
            v.scoreLine = branchScore(v, target);
            if (!spark && min > 1 && !sparks.some(f => (f.type === 1 || f.type === 2) && f.stars >= min)) continue;
            if (!ranked && spark && (fixed ? v.sparkStars + fixed.sparkStars : v.sparkStars) < min) continue;
            v.stars = sparks.reduce((s, f) => s + f.stars, 0);
            visible.push(v);
        }
        if (get("notice")) {
            if (pinClearedNotice) {
                get("notice").textContent = pinClearedNotice;
                pinClearedNotice = "";
            } else if (undoMark && undoMark.mode === "roster") {
                renderUndoNotice();
            } else {
                get("notice").textContent = "";
            }
        }
        const activeFilters = countActiveFilters();
        syncFilterButton();
        if (get("reset")) {
            const defaultRosterSort = target && get("sort")?.querySelector('[value="affinity"]') ? "affinity" : "rating";
            get("reset").hidden = ranked
                ? (!activeFilters && !fixed && !allCopies && sort === "affinity")
                : (!activeFilters && !fixed && !sortByWhitesCount && sort === defaultRosterSort && sortDir === "desc");
        }
        if (get("minimum-label")) get("minimum-label").textContent = (ranked || fixed) && spark ? "Pair minimum" : "Minimum";
        if (ranked && !target) {
            clearListMore();
            setSheetOpen(false);
            syncMobileSheetA11y(get("sheet"), false);
            expanded = null;
            mobileSheetTriggerEl = null;
            pinned = fixed || null;
            selected = null;
            get("count").textContent = "Choose trainee";
            get("sheet").replaceChildren();
            get("context").replaceChildren();
            const promptBox = make("div", "vet-empty");
            const chooseBtn = button("Choose trainee", () => {
                pendingPairs = true;
                if (targetInput) targetInput.dataset.pendingPairs = "1";
                targetButton?.click();
            });
            promptBox.append(make("span", "", "Select a trainee to rank parent pairs."), " ", chooseBtn);
            list.append(promptBox);
            syncScrollbar();
            return;
        }
        if (ranked) {
            renderPairs(list, spark, min, aiCompileErr);
            if (!usesWindowScroll) list.scrollTop = oldTop;
            renderSheet();
            syncScrollbar();
            return;
        }
        get("context").replaceChildren();
        if (fixed) get("context").append(make("span", "vet-fixed", fixed.name + " · " + runLabel(fixed)));
        syncContextUnpin();
        for (const v of visible) v.affinity = fixed ? pairScore(fixed, v) : v.scoreLine?.total;
        if (query) visible = visible.filter(v => {
            v.priority = fixed
                ? (query.match(fixed, v, v.affinity) || (query.directional ? query.match(v, fixed, v.affinity) : null))
                : query.match(v, null, v.affinity);
            return v.priority !== null;
        });
        const dir = sortDir === "asc" ? -1 : 1;
        visible.sort((a, b) => {
            const priority = compareUql(a, b);
            if (priority) return priority;
            const aAff = a.affinity != null ? a.affinity : -1;
            const bAff = b.affinity != null ? b.affinity : -1;
            if (query?.ordered && a.affinity !== b.affinity) return bAff - aAff;
            if (sortByWhitesCount) {
                const aWC = scope === "own" ? a.whites.length : a.lineWhites.length;
                const bWC = scope === "own" ? b.whites.length : b.lineWhites.length;
                const aWS = scope === "own" ? a.whiteStars : a.lineWhiteStars;
                const bWS = scope === "own" ? b.whiteStars : b.lineWhiteStars;
                return dir * (bWC - aWC || bWS - aWS) || b.score - a.score;
            }
            if (sort === "name") return dir * a.name.localeCompare(b.name) || b.score - a.score;
            if (sort === "new") return dir * (b.tid - a.tid);
            if (sort === "white") {
                const aWS = scope === "own" ? a.whiteStars : a.lineWhiteStars;
                const bWS = scope === "own" ? b.whiteStars : b.lineWhiteStars;
                const aWC = scope === "own" ? a.whites.length : a.lineWhites.length;
                const bWC = scope === "own" ? b.whites.length : b.lineWhites.length;
                return dir * (bWS - aWS || bWC - aWC) || b.score - a.score;
            }
            if (sort === "stars") return dir * (b.stars - a.stars) || b.score - a.score;
            if (sort === "g1") return dir * (b.wins.length - a.wins.length) || b.score - a.score;
            if (sort === "affinity") {
                if (a.affinity == null && b.affinity == null) return b.score - a.score;
                if (a.affinity == null) return 1;
                if (b.affinity == null) return -1;
                return dir * (bAff - aAff) || b.score - a.score;
            }
            return dir * (b.score - a.score);
        });
        if (!visible.includes(selected)) { selected = visible[0]; comparing = null; }
        get("count").textContent = visible.length === roster.length
            ? (capacity() ? "Veteran" : roster.length + (roster.length === 1 ? " veteran" : " veterans"))
            : visible.length + " of " + roster.length;
        const rosterFilterKey = [target, sort, sortDir, sortByWhitesCount ? "1" : "0", status, scope, min, spark, fixed?.tid || "", queries.roster, aiStates.roster?.uql || ""].join("|");
        const sameRosterView = rosterFilterKey === lastRosterFilterKey;
        if (!sameRosterView) {
            lastRosterFilterKey = rosterFilterKey;
            lastRosterRendered = PAGE_SIZE;
        }
        clearListMore();
        if (!visible.length && get("error").hidden && !aiCompileErr) {
            const emptyMsg = !roster.length ? "No veterans. Try Refresh." : "No matching veterans.";
            list.append(make("p", "vet-empty", emptyMsg));
        } else {
            let shown = 0;
            const selIdx = selected ? visible.indexOf(selected) + 1 : 0;
            const minTarget = Math.max(sameRosterView ? lastRosterRendered : PAGE_SIZE, selIdx);
            function buildRosterRow(v) {
                const row = button("", () => choose(v));
                row.className = "vet-row";
                row.dataset.id = String(v.tid);
                row.setAttribute("role", "option");
                row.setAttribute("aria-selected", "false");
                row.tabIndex = -1;
                const copy = make("div", "vet-copy");
                const name = makeNameNode(v);
                const line = make("div", "vet-sparks");
                const match = sparksForRow(v, spark, scope);
                for (const f of v.sparks.filter(f => (f.type === 1 || f.type === 2) && f.group !== match?.group)) line.append(sparkNode(f));
                if (match) line.append(sparkNode(match));
                if (compact.matches && metric === "affinity" && !match) line.append(make("span", "vet-white", v.whites.length + " white"));
                if (!line.children.length) line.textContent = v.scenario || "No sparks";
                copy.append(name, line);
                const runner = make("div", "vet-runner");
                runner.append(bust(v), copy);
                const value = {
                    stars: v.stars,
                    white: scope === "own" ? v.whiteStars : v.lineWhiteStars,
                    g1: v.wins.length,
                    affinity: v.affinity,
                    whites: scope === "own" ? v.whites.length : v.lineWhites.length,
                }[metric];
                const stat = make("span", "vet-value");
                if (value == null) {
                    stat.textContent = "N/A";
                    stat.title = "Incomplete lineage";
                } else if (fixed && metric === "affinity") {
                    stat.append(make("span", "vet-compat-glyph", compatGlyph(value)), " ", fmtNum(value));
                } else {
                    stat.textContent = fmtNum(value);
                }
                row.append(runner, family(v), make("span", "vet-score", runLabel(v)), stat);
                return row;
            }
            function appendRosterChunk(minUntil = 0) {
                const until = Math.min(visible.length, Math.max(shown + PAGE_SIZE, minUntil));
                const frag = document.createDocumentFragment();
                for (; shown < until; shown++) {
                    frag.append(buildRosterRow(visible[shown]));
                }
                lastRosterRendered = Math.max(lastRosterRendered, shown);
                list.append(frag);
                if (shown < visible.length) {
                    const rem = visible.length - shown;
                    const onMoreRoster = () => {
                        appendRosterChunk();
                        syncScrollbar();
                    };
                    const moreBtn = button("Show more (" + rem + ")", () => {
                        clearListMore();
                        moreBtn.remove();
                        onMoreRoster();
                    });
                    moreBtn.className = "text-btn vet-more-btn";
                    list.append(moreBtn);
                    attachListObserver(list, moreBtn, onMoreRoster);
                }
            }
            appendRosterChunk(minTarget);
        }
        if (sameRosterView) {
            if (usesWindowScroll) window.scrollTo({top: oldTop, behavior: "instant"});
            else list.scrollTop = oldTop;
        } else if (!usesWindowScroll) {
            list.scrollTop = 0;
        }
        renderSheet();
        syncScrollbar();
    }
    function view(mode) {
        if (sending) return;
        const targetEl = get("target");
        if (mode === "pairs" && !targetEl.value && !(query?.target && !cleanup) && !(uqlEnabled() && /\btarget\s*=/i.test(queries.pairs))) {
            pendingPairs = true;
            if (targetEl) targetEl.dataset.pendingPairs = "1";
            const plan = $("veterans")?.querySelector(".vet-plan");
            if (cleanup && plan && plan.hidden) {
                plan.hidden = false;
                planRevealedForPairs = true;
            }
            targetEl?.nextElementSibling?.click();
            return;
        }
        clearCopyUqlTimer();
        clearRawDebounce();
        clearTransferArm();
        clearTransferConfirm();
        expanded = comparing = null;
        undoMark = null;
        cleanNoticeState = null;
        sortByWhitesCount = false;
        reviewRows = [];
        planRevealedForPairs = false;
        mobileSheetTriggerEl = null;
        setSheetOpen(false);
        syncMobileSheetA11y(get("sheet"), false);
        if (cleanup !== (mode === "cleanup")) {
            filters(false);
        }
        if (uqlEnabled()) {
            abortUqlRequest();
            uqlNetError = "";
            uqlNetStatus = 0;
            queries[modeName()] = get("code").value;
            if (mode === "pairs" && !targetEl.value && query?.target && !queries.pairs) {
                queries.pairs = get("code").value;
                if (aiStates[modeName()]) aiStates.pairs = {...aiStates[modeName()]};
            }
            get("code").value = queries[mode];
            resizePromptBox();
        } else {
            queries.cleanup = queries.pairs = queries.roster = "";
            aiStates.cleanup = aiStates.pairs = aiStates.roster = null;
            get("code").value = "";
        }
        cleanup = mode === "cleanup";
        ranked = mode === "pairs";
        reviewing = false;
        selected = null;
        syncModeSelectOptions();
        if (ranked && get("sort")) get("sort").value = "affinity";
        sortDir = cleanup && get("sort")?.value !== "name" ? "asc" : "desc";
        if (get("notice")) get("notice").textContent = "";
        if (get("list")) get("list").scrollTop = 0;
        render();
    }
    function filters(open) {
        const panel = get("filters");
        const btn = get("filter");
        if (panel) panel.hidden = !open;
        if (btn) btn.setAttribute("aria-expanded", String(open));
        $("veterans")?.classList.toggle("filters-open", Boolean(open));
        syncFilterButton();
    }
    function reset(full = false) {
        clearCopyUqlTimer();
        clearRawDebounce();
        clearTransferArm();
        clearTransferConfirm();
        expanded = comparing = null;
        undoMark = null;
        cleanNoticeState = null;
        sortDir = (!full && cleanup) ? "asc" : "desc";
        sortByWhitesCount = false;
        mobileSheetTriggerEl = null;
        setSheetOpen(false);
        syncMobileSheetA11y(get("sheet"), false);
        if (!full && cleanup) {
            query = null;
            abortUqlRequest();
            uqlNetError = "";
            uqlNetStatus = 0;
            aiStates.cleanup = null;
            rosterMin = 1;
            if (get("code")) get("code").value = queries.cleanup = "";
            if (get("uql-raw")) get("uql-raw").value = "";
            hideHints();
            for (const id of ["status", "scope", "min", "sort", "spark"]) {
                if (get(id)) get(id).selectedIndex = 0;
            }
            resizePromptBox();
            if (get("notice")) get("notice").textContent = "";
            if (get("removals")) get("removals").scrollTop = 0;
            filters(false);
            render();
            return;
        }
        if (!full && ranked) {
            allCopies = false;
            pinned = fixed = manualPin = null;
            selected = null;
            query = null;
            pairsMin = 1;
            abortUqlRequest();
            uqlNetError = "";
            uqlNetStatus = 0;
            aiStates.pairs = null;
            if (get("code")) get("code").value = queries.pairs = "";
            if (get("uql-raw")) get("uql-raw").value = "";
            hideHints();
            for (const id of ["status", "scope", "min", "spark"]) {
                if (get(id)) get(id).selectedIndex = 0;
            }
            if (get("sort")) {
                syncModeSelectOptions();
                get("sort").value = "affinity";
            }
            resizePromptBox();
            if (get("notice")) get("notice").textContent = "";
            if (get("list")) get("list").scrollTop = 0;
            filters(false);
            render();
            return;
        }
        if (!full && !cleanup && !ranked) {
            pinned = fixed = manualPin = null;
            selected = null;
            query = null;
            rosterMin = 1;
            abortUqlRequest();
            uqlNetError = "";
            uqlNetStatus = 0;
            aiStates.roster = null;
            if (get("code")) get("code").value = queries.roster = "";
            if (get("uql-raw")) get("uql-raw").value = "";
            hideHints();
            for (const id of ["status", "scope", "min", "spark"]) {
                if (get(id)) get(id).selectedIndex = 0;
            }
            const sortEl = get("sort");
            if (sortEl) {
                const hasTarget = Boolean(get("target") && get("target").value);
                if (hasTarget && sortEl.querySelector('[value="affinity"]')) sortEl.value = "affinity";
                else sortEl.selectedIndex = 0;
            }
            resizePromptBox();
            if (get("notice")) get("notice").textContent = "";
            if (get("list")) get("list").scrollTop = 0;
            filters(false);
            render();
            return;
        }
        ranked = allCopies = cleanup = reviewing = pendingPairs = planRevealedForPairs = false;
        reviewRows = [];
        rosterMin = 1;
        pairsMin = 1;
        if (!roster) checked.clear();
        selected = pinned = fixed = manualPin = null;
        query = null;
        abortUqlRequest();
        uqlNetError = "";
        uqlNetStatus = 0;
        aiStates.cleanup = aiStates.pairs = aiStates.roster = null;
        if (get("code")) get("code").value = queries.cleanup = queries.pairs = queries.roster = "";
        if (get("uql-raw")) get("uql-raw").value = "";
        if (get("target")) delete get("target").dataset.pendingPairs;
        hideHints();
        for (const id of ["status", "target", "scope", "min", "spark"]) {
            if (get(id)) get(id).selectedIndex = 0;
        }
        syncModeSelectOptions();
        if (get("sort")) get("sort").selectedIndex = 0;
        resizePromptBox();
        if (get("notice")) get("notice").textContent = "";
        if (get("list")) get("list").scrollTop = 0;
        filters(false);
        render();
    }
    function dismiss() {
        const section = $("veterans");
        const utilPanel = $("utilities-panel");
        if (!section || section.hidden || (utilPanel && (utilPanel.hidden || utilPanel.inert || utilPanel.style.display === "none"))) {
            return false;
        }
        const openSiblings = section.querySelector(".vet-siblings:not([hidden])");
        if (openSiblings) {
            openSiblings.hidden = true;
            const toggle = openSiblings.parentElement?.querySelector('.vet-alt button[aria-expanded="true"]');
            if (toggle) {
                toggle.setAttribute("aria-expanded", "false");
                toggle.focus({preventScroll: true});
            }
            return true;
        }
        if (uqlBusy) {
            abortUqlRequest();
            render();
            return true;
        }
        const curAi = aiStates[modeName()];
        if (curAi && curAi.tweakOpen) {
            clearRawDebounce();
            const rawEl = get("uql-raw");
            if (rawEl) {
                const edited = rawEl.value.trim();
                if (!edited && curAi.originalUql) {
                    curAi.uql = curAi.originalUql;
                    rawEl.value = curAi.uql;
                } else if (edited) {
                    curAi.uql = edited;
                }
                curAi.cached = Boolean(curAi.wasCached && curAi.uql === curAi.originalUql);
            }
            curAi.tweakOpen = false;
            render();
            get("uql-tweak-btn")?.focus({preventScroll: true});
            return true;
        }
        const hints = get("hints");
        if (hints && !hints.hidden) {
            hideHints();
            return true;
        }
        const filterPanel = get("filters");
        if (filterPanel && !filterPanel.hidden) {
            filters(false);
            get("filter")?.focus({preventScroll: true});
            return true;
        }
        if (cleanup) {
            const openExtras = [...section.querySelectorAll(".vet-clean-extra:not([hidden])")];
            if (openExtras.length) {
                let focusBtn = null;
                for (const ex of openExtras) {
                    ex.hidden = true;
                    const row = ex.closest(".vet-clean-row");
                    if (row) {
                        expandedTids.delete(Number(row.dataset.tid));
                        const btn = row.querySelector(".vet-sparks-toggle");
                        if (btn) {
                            btn.setAttribute("aria-expanded", "false");
                            focusBtn = btn;
                        }
                    }
                }
                if (focusBtn) focusBtn.focus({preventScroll: true});
                return true;
            }
        }
        if (cleanup && reviewing && !sending) {
            if (transferConfirmUntil > Date.now()) {
                clearTransferConfirm();
                updateTransferButtons();
                get("transfer")?.focus({preventScroll: true});
                return true;
            }
            clearTransferArm();
            clearTransferConfirm();
            reviewing = false;
            reviewRows = [];
            render();
            const revBtn = get("review");
            const returnFocus = (revBtn && !revBtn.hidden && !revBtn.disabled ? revBtn : null)
                || (get("batch") && !get("batch").hidden ? get("batch") : null)
                || get("clean");
            returnFocus?.focus({preventScroll: true});
            return true;
        }
        if (!cleanup && comparing !== null) {
            comparing = null;
            renderSheet();
            (compact.matches ? get("sheet")?.querySelector(".vet-sheet-exit-btn") : get("sheet")?.querySelector(".vet-switch"))?.focus({preventScroll: true});
            return true;
        }
        if (compact.matches && !cleanup && expanded) {
            const prevKey = expanded;
            closeMobileSheet(prevKey);
            return true;
        }
        return false;
    }
    function bindEditor() {
        const code = get("code"), hints = get("hints"), editor = get("editor");
        if (!code || !hints) return;
        let active = -1;
        function applySavedItem(item) {
            if (sending) return;
            const uqlStr = String(item.uql || item.text || "").trim();
            const isPairOnly = /\b(?:p1|p2)\b/i.test(uqlStr);
            const wantMode = isPairOnly ? "pairs" : (["cleanup", "pairs", "roster"].includes(item.mode) ? item.mode : modeName());
            const curMode = modeName();
            if (wantMode === "pairs") {
                const targetEl = get("target");
                const hasTarget = Boolean((targetEl && targetEl.value) || /\btarget\s*=/i.test(uqlStr));
                if (!hasTarget) {
                    if (item.uql && item.uql !== item.text) {
                        aiStates.pairs = {
                            prompt: item.text,
                            uql: item.uql,
                            originalUql: item.uql,
                            lastValidQuery: null,
                            refusal: false,
                            answer: "",
                            cached: false,
                            wasCached: false,
                            tweakOpen: false,
                        };
                        queries.pairs = item.text;
                    } else {
                        aiStates.pairs = null;
                        queries.pairs = uqlStr;
                    }
                    hideHints();
                    pendingPairs = true;
                    if (targetEl) targetEl.dataset.pendingPairs = "1";
                    const plan = $("veterans")?.querySelector(".vet-plan");
                    if (cleanup && plan && plan.hidden) {
                        plan.hidden = false;
                        planRevealedForPairs = true;
                    }
                    targetEl?.nextElementSibling?.click();
                    return;
                }
            }
            if (wantMode !== curMode) {
                clearCopyUqlTimer();
                clearTransferArm();
                clearTransferConfirm();
                abortUqlRequest();
                undoMark = null;
                cleanNoticeState = null;
                sortByWhitesCount = false;
                reviewRows = [];
                planRevealedForPairs = false;
                mobileSheetTriggerEl = null;
                setSheetOpen(false);
                syncMobileSheetA11y(get("sheet"), false);
                if (cleanup !== (wantMode === "cleanup")) {
                    filters(false);
                }
                cleanup = wantMode === "cleanup";
                ranked = wantMode === "pairs";
                reviewing = false;
                syncModeSelectOptions();
                if (ranked && get("sort")) get("sort").value = "affinity";
                sortDir = cleanup && get("sort")?.value !== "name" ? "asc" : "desc";
            }
            const mode = modeName();
            uqlNetError = "";
            uqlNetStatus = 0;
            clearRawDebounce();
            if (item.uql && item.uql !== item.text) {
                aiStates[mode] = {
                    prompt: item.text,
                    uql: item.uql,
                    originalUql: item.uql,
                    lastValidQuery: null,
                    refusal: false,
                    answer: "",
                    cached: false,
                    wasCached: false,
                    tweakOpen: false,
                };
                code.value = item.text;
                queries[mode] = item.text;
                const rawEl = get("uql-raw");
                if (rawEl) rawEl.value = item.uql;
            } else {
                aiStates[mode] = null;
                code.value = uqlStr;
                queries[mode] = uqlStr;
            }
            resizePromptBox();
            hideHints();
            selected = expanded = comparing = null;
            if (get("list")) get("list").scrollTop = 0;
            if (get("removals")) get("removals").scrollTop = 0;
            render();
        }
        function suggest(forceShow = false) {
            active = -1;
            hints.replaceChildren();
            hints.hidden = true;
            code.removeAttribute("aria-activedescendant");
            const savedBtn = get("saved-btn");
            if (savedBtn) savedBtn.setAttribute("aria-expanded", "false");
            if (!uqlEnabled() || !uql || uqlBusy) return;
            if (!forceShow && (document.activeElement !== code || code.value.trim())) return;
            if (!savedQueries.length) return;
            for (const item of savedQueries) {
                const option = button(item.text, () => applySavedItem(item));
                option.tabIndex = -1;
                option.setAttribute("role", "option");
                option.id = "vet-option-" + hints.querySelectorAll('[role="option"]').length;
                const row = make("div", "vet-hint-row");
                const del = button("×", e => {
                    e.stopPropagation();
                    const key = String(item.uql || item.text || "").toLowerCase();
                    savedQueries = savedQueries.filter(s => String(s.uql || s.text || "").toLowerCase() !== key);
                    persistSavedQueries();
                    syncSavedButton(uqlEnabled());
                    renderUqlBar(lastAiCompileErr, lastCompiledLocally, lastLocalUqlText);
                    suggest(forceShow);
                });
                del.className = "text-btn vet-hint-del";
                del.setAttribute("aria-label", "Remove saved query " + item.text);
                del.tabIndex = -1;
                row.append(option, del);
                hints.append(row);
            }
            hints.hidden = !hints.childElementCount;
            if (savedBtn) savedBtn.setAttribute("aria-expanded", String(!hints.hidden));
        }
        code.onfocus = code.onclick = () => {
            if (!uqlEnabled()) {
                code.blur();
                hideHints();
                return;
            }
            if (!code.value.trim()) suggest(false);
        };
        if (editor) {
            editor.addEventListener("focusout", e => {
                if (e.relatedTarget && !editor.contains(e.relatedTarget)) {
                    hideHints();
                }
            });
        }
        const savedBtn = get("saved-btn");
        if (savedBtn) {
            savedBtn.onclick = () => {
                if (!uqlEnabled() || uqlBusy || !savedQueries.length) return;
                if (!hints.hidden) {
                    hideHints();
                    return;
                }
                suggest(true);
            };
            savedBtn.onkeydown = e => {
                if (e.key === "Escape" && !hints.hidden) {
                    e.preventDefault();
                    e.stopPropagation();
                    hideHints();
                } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    if (hints.hidden) suggest(true);
                    const firstOpt = hints.querySelector('[role="option"]');
                    if (firstOpt) firstOpt.focus({preventScroll: true});
                }
            };
        }
        hints.addEventListener("keydown", e => {
            const opts = [...hints.querySelectorAll('[role="option"]')];
            if (!opts.length) return;
            const cur = opts.indexOf(document.activeElement);
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                hideHints();
                (savedBtn && !savedBtn.hidden ? savedBtn : code).focus({preventScroll: true});
                return;
            }
            if (cur >= 0 && (e.key === "Delete" || e.key === "Backspace")) {
                e.preventDefault();
                const delBtn = opts[cur].parentElement?.querySelector(".vet-hint-del");
                if (delBtn) delBtn.click();
                const remaining = hints.querySelectorAll('[role="option"]');
                if (remaining.length) remaining[Math.min(cur, remaining.length - 1)].focus({preventScroll: true});
                else (savedBtn && !savedBtn.hidden ? savedBtn : code).focus({preventScroll: true});
                return;
            }
            if (e.key === "ArrowDown") {
                e.preventDefault();
                opts[(cur + 1) % opts.length].focus({preventScroll: true});
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                opts[(cur - 1 + opts.length) % opts.length].focus({preventScroll: true});
            } else if (e.key === "Home") {
                e.preventDefault();
                opts[0].focus({preventScroll: true});
            } else if (e.key === "End") {
                e.preventDefault();
                opts[opts.length - 1].focus({preventScroll: true});
            }
        });
        code.onbeforeinput = e => {
            if (!uqlEnabled() || uqlBusy) {
                e.preventDefault();
                if (!uqlEnabled()) code.value = "";
            }
        };
        code.onkeydown = e => {
            if (!uqlEnabled()) {
                e.preventDefault();
                code.value = "";
                hideHints();
                return;
            }
            if (e.isComposing) return;
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                if (uqlBusy) { abortUqlRequest(); render(); return; }
                if (!hints.hidden) { hideHints(); return; }
                code.blur();
                return;
            }
            const choices = hints.querySelectorAll('[role="option"]');
            if (!hints.hidden && active >= 0 && choices[active] && (e.key === "Delete" || e.key === "Backspace")) {
                e.preventDefault();
                const delBtn = choices[active].parentElement?.querySelector(".vet-hint-del");
                if (delBtn) delBtn.click();
                return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (uqlBusy) return;
                if (!hints.hidden && active >= 0 && choices[active]) {
                    choices[active].click();
                    return;
                }
                const raw = code.value.trim();
                if (!raw) { code.blur(); return; }
                const mode = modeName();
                const curAi = aiStates[mode];
                if (curAi && curAi.uql && !curAi.refusal && raw === curAi.prompt) {
                    hideHints();
                    code.blur();
                    return;
                }
                let localOk = false;
                if (uql) {
                    try {
                        uql.compile(raw, get("target") ? get("target").value : "");
                        localOk = true;
                    } catch (err) {
                        localOk = false;
                    }
                }
                if (localOk) {
                    if (curAi) {
                        aiStates[mode] = null;
                        render();
                    }
                    hideHints();
                    code.blur();
                } else {
                    if (uqlCooldownUntil > Date.now()) {
                        const rem = cooldownRemaining();
                        uqlNetStatus = 429;
                        uqlNetError = "Wait " + rem + "s before your next prompt.";
                        renderUqlBar(lastAiCompileErr, lastCompiledLocally, lastLocalUqlText);
                        return;
                    }
                    hideHints();
                    translateUql(raw, "");
                }
                return;
            }
            if (hints.hidden || !choices.length || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
            e.preventDefault();
            if (active >= 0 && choices[active]) choices[active].setAttribute("aria-selected", "false");
            active = (active + (e.key === "ArrowDown" ? 1 : active < 0 ? 0 : -1) + choices.length) % choices.length;
            choices[active].setAttribute("aria-selected", "true");
            code.setAttribute("aria-activedescendant", choices[active].id);
            choices[active].scrollIntoView({block: "nearest"});
        };
        code.oninput = () => {
            if (!uqlEnabled()) {
                code.value = "";
                hideHints();
                hints.replaceChildren();
                return;
            }
            const mode = modeName();
            const curAi = aiStates[mode];
            const typedVal = code.value.trim();
            uqlNetError = "";
            uqlNetStatus = 0;
            queries[mode] = code.value;
            resizePromptBox();
            if (!typedVal) {
                aiStates[mode] = null;
                selected = expanded = comparing = null;
                if (get("list")) get("list").scrollTop = 0;
                if (get("removals")) get("removals").scrollTop = 0;
                render();
                suggest(false);
                return;
            }
            if (curAi && curAi.refusal && typedVal !== curAi.prompt) {
                aiStates[mode] = null;
                render();
                return;
            }
            let localCompiles = false;
            if (uql) {
                try {
                    uql.compile(typedVal, get("target") ? get("target").value : "");
                    localCompiles = true;
                } catch (err) {
                    localCompiles = false;
                }
            }
            if (localCompiles) {
                if (curAi) aiStates[mode] = null;
                selected = expanded = comparing = null;
                if (get("list")) get("list").scrollTop = 0;
                if (get("removals")) get("removals").scrollTop = 0;
                render();
                hideHints();
                return;
            }
            const hadLocalQuery = Boolean(!curAi && query);
            const hadLocalErr = Boolean(get("error") && !get("error").hidden);
            if (curAi && !curAi.refusal) {
                syncEditorControls(true, curAi, typedVal, false);
                renderUqlBar(lastAiCompileErr, false, "");
                return;
            }
            if (looksLikeRawUql(typedVal) || hadLocalQuery || hadLocalErr) {
                selected = expanded = comparing = null;
                if (get("list")) get("list").scrollTop = 0;
                if (get("removals")) get("removals").scrollTop = 0;
                render();
                return;
            }
            syncEditorControls(true, null, typedVal, false);
            renderUqlBar("", false, "");
        };
        const rawEl = get("uql-raw");
        if (rawEl) {
            rawEl.oninput = () => {
                const ai = aiStates[modeName()];
                if (!ai || !uqlEnabled()) return;
                uqlNetError = "";
                uqlNetStatus = 0;
                resizeUqlRaw();
                clearRawDebounce();
                rawDebounceTimer = setTimeout(() => {
                    rawDebounceTimer = null;
                    const cur = aiStates[modeName()];
                    if (!cur || cur !== ai || !uqlEnabled()) return;
                    cur.uql = rawEl.value.trim();
                    cur.cached = Boolean(cur.wasCached && cur.uql === cur.originalUql);
                    selected = expanded = comparing = null;
                    if (get("list")) get("list").scrollTop = 0;
                    if (get("removals")) get("removals").scrollTop = 0;
                    render();
                }, 150);
                if (cleanup) {
                    get("review").disabled = true;
                    get("batch").disabled = true;
                }
            };
            rawEl.onkeydown = e => {
                if (e.isComposing) return;
                if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    clearRawDebounce();
                    const ai = aiStates[modeName()];
                    if (ai) {
                        const edited = rawEl.value.trim();
                        if (!edited && ai.originalUql) {
                            ai.uql = ai.originalUql;
                            rawEl.value = ai.uql;
                        } else if (edited) {
                            ai.uql = edited;
                        }
                        ai.cached = Boolean(ai.wasCached && ai.uql === ai.originalUql);
                        ai.tweakOpen = false;
                        render();
                    }
                    get("uql-tweak-btn")?.focus({preventScroll: true});
                    return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    clearRawDebounce();
                    const ai = aiStates[modeName()];
                    if (ai) {
                        ai.uql = rawEl.value.trim();
                        ai.cached = Boolean(ai.wasCached && ai.uql === ai.originalUql);
                        render();
                    }
                    rawEl.blur();
                }
            };
        }
        if (get("ask")) {
            get("ask").onclick = () => {
                if (!uqlEnabled() || uqlBusy || uqlCooldownUntil > Date.now()) return;
                const raw = code.value.trim();
                if (!raw) return;
                hideHints();
                translateUql(raw, "");
            };
        }
        if (get("stop")) {
            get("stop").onclick = () => {
                abortUqlRequest();
                render();
            };
        }
        function toggleTweakDrawer() {
            const ai = aiStates[modeName()];
            if (!ai || (!ai.uql && !ai.tweakOpen) || uqlBusy) return;
            clearRawDebounce();
            const rawInput = get("uql-raw");
            if (ai.tweakOpen) {
                const edited = rawInput ? rawInput.value.trim() : ai.uql;
                if (edited) ai.uql = edited;
                else if (ai.originalUql) ai.uql = ai.originalUql;
                ai.cached = Boolean(ai.wasCached && ai.uql === ai.originalUql);
                ai.tweakOpen = false;
            } else {
                ai.tweakOpen = true;
                if (rawInput && rawInput.value.trim() !== ai.uql) rawInput.value = ai.uql;
            }
            render();
            if (ai.tweakOpen && rawInput) {
                resizeUqlRaw();
                rawInput.focus();
                rawInput.setSelectionRange(rawInput.value.length, rawInput.value.length);
            }
        }
        if (get("uql-tweak-btn")) {
            get("uql-tweak-btn").onclick = toggleTweakDrawer;
        }
        if (get("uql-preview")) {
            get("uql-preview").onclick = () => {
                const ai = aiStates[modeName()];
                if (ai && !uqlBusy) {
                    if (!ai.tweakOpen) toggleTweakDrawer();
                } else if (lastCompiledLocally && code) {
                    code.focus();
                }
            };
        }
        if (get("uql-revert-btn")) {
            get("uql-revert-btn").onclick = () => {
                const ai = aiStates[modeName()];
                if (!ai || !ai.originalUql || uqlBusy) return;
                clearRawDebounce();
                ai.uql = ai.originalUql;
                ai.cached = Boolean(ai.wasCached);
                const rawInput = get("uql-raw");
                if (rawInput) rawInput.value = ai.uql;
                render();
                if (ai.tweakOpen && rawInput) {
                    resizeUqlRaw();
                    rawInput.focus();
                } else {
                    get("uql-tweak-btn")?.focus({preventScroll: true});
                }
            };
        }
        if (get("uql-copy-btn")) {
            get("uql-copy-btn").onclick = async () => {
                const ai = aiStates[modeName()];
                const rawInput = get("uql-raw");
                const uqlText = ai ? ((ai.tweakOpen && rawInput ? rawInput.value.trim() : ai.uql) || "") : code.value.trim();
                if (!uqlText) return;
                clearCopyUqlTimer();
                const btn = get("uql-copy-btn");
                let copied = false;
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(uqlText);
                        copied = true;
                    }
                } catch (err) {}
                if (!copied) {
                    try {
                        const ta = document.createElement("textarea");
                        ta.value = uqlText;
                        ta.setAttribute("readonly", "");
                        ta.style.position = "fixed";
                        ta.style.opacity = "0";
                        document.body.append(ta);
                        ta.select();
                        copied = document.execCommand("copy");
                        ta.remove();
                    } catch (err) {}
                }
                if (btn) btn.textContent = copied ? "Copied" : "Copy failed";
                copyUqlTimer = setTimeout(() => {
                    copyUqlTimer = null;
                    if (btn) btn.textContent = "Copy";
                }, 1400);
            };
        }
        if (get("uql-pin-btn")) {
            get("uql-pin-btn").onclick = () => {
                clearRawDebounce();
                const ai = aiStates[modeName()];
                const rawInput = get("uql-raw");
                if (ai && ai.tweakOpen && rawInput) {
                    const edited = rawInput.value.trim();
                    if (edited !== ai.uql) {
                        ai.uql = edited;
                        ai.cached = Boolean(ai.wasCached && ai.uql === ai.originalUql);
                        render();
                    }
                }
                toggleSaveCurrent();
            };
        }
    }
    function setSheetOpen(open) {
        $("utilities-book")?.classList.toggle("has-sheet", open);
        $("veterans")?.classList.toggle("has-sheet", open);
        get("list")?.parentElement?.classList.toggle("has-sheet", open);
    }
    function bind() {
        const sheet = get("sheet");
        if (sheet) {
            const layout = new ResizeObserver(([entry]) => {
                const width = entry.contentRect.width;
                if (!width) return;
                sheet.classList.toggle("is-compact", width <= 560);
                sheet.classList.toggle("is-narrow", width <= 420);
                sheet.style.setProperty("--sheet-unit", width / 100 + "px");
            });
            layout.observe(sheet);
        }
        const vetRoot = $("veterans");
        if (vetRoot) {
            for (const el of [vetRoot, ...vetRoot.querySelectorAll("[aria-labelledby]")]) {
                const ref = el.getAttribute("aria-labelledby");
                if (ref && !ref.split(/\s+/).every(id => document.getElementById(id))) {
                    el.removeAttribute("aria-labelledby");
                    if (!el.getAttribute("aria-label")) el.setAttribute("aria-label", "Veterans");
                }
            }
        }
        const statusInit = get("status");
        if (statusInit && !allStatusOptions.length) {
            allStatusOptions = [...statusInit.options].map(o => ({value: o.value, text: o.textContent}));
        }
        const sortInit = get("sort");
        if (sortInit && !allSortOptions.length) {
            allSortOptions = [...sortInit.options].map(o => ({value: o.value, text: o.textContent}));
        }
        compact.addEventListener("change", () => {
            expanded = null;
            mobileSheetTriggerEl = null;
            setSheetOpen(false);
            syncMobileSheetA11y(get("sheet"), false);
            if (!cleanup && roster) render();
            syncScrollbar();
        });
        narrowPhone.addEventListener("change", () => {
            updatePickers();
        });
        stackedPair.addEventListener("change", () => {
            const sheet = get("sheet");
            if (!sheet) return;
            for (const head of sheet.querySelectorAll(".vet-branch-head")) {
                head.hidden = !stackedPair.matches;
            }
        });
        window.addEventListener("resize", () => {
            syncScrollbar();
            resizePromptBox();
            const curAi = aiStates[modeName()];
            if (curAi && curAi.tweakOpen) resizeUqlRaw();
        }, {passive: true});
        document.addEventListener("keydown", event => {
            const section = $("veterans");
            const utilPanel = $("utilities-panel");
            if (!section || section.hidden || (utilPanel && (utilPanel.hidden || utilPanel.inert || utilPanel.style.display === "none"))) return;
            const dailyPicker = $("daily-picker");
            if (dailyPicker && dailyPicker.open) return;
            const keyEditor = $("keybar-editor");
            if (keyEditor && !keyEditor.hidden) return;
            const parentModal = $("parent-turn-modal");
            if (parentModal && !parentModal.hidden) return;
            if (event.key === "Escape") {
                if (!event.defaultPrevented && dismiss()) {
                    event.preventDefault();
                }
                return;
            }
            if (event.key !== "Tab") return;
            if (compact.matches && !cleanup && expanded && section.classList.contains("has-sheet")) {
                const sheet = get("sheet");
                const focusables = getFocusableElements(sheet);
                if (!focusables.length) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (event.shiftKey) {
                    if (document.activeElement === first || !sheet.contains(document.activeElement)) {
                        event.preventDefault();
                        last.focus({preventScroll: true});
                    }
                } else if (document.activeElement === last || !sheet.contains(document.activeElement)) {
                    event.preventDefault();
                    first.focus({preventScroll: true});
                }
                return;
            }
            if (cleanup && reviewing && !sending) {
                const cleanRoot = get("cleanup");
                const focusables = getFocusableElements(cleanRoot);
                if (!focusables.length) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (event.shiftKey) {
                    if (document.activeElement === first || !cleanRoot.contains(document.activeElement)) {
                        event.preventDefault();
                        last.focus({preventScroll: true});
                    }
                } else if (document.activeElement === last || !cleanRoot.contains(document.activeElement)) {
                    event.preventDefault();
                    first.focus({preventScroll: true});
                }
            }
        });
        document.addEventListener("pointerdown", event => {
            const section = $("veterans");
            if (!section || section.hidden) return;
            for (const picker of section.querySelectorAll(".vet-siblings:not([hidden])")) {
                const toggle = picker.parentElement?.querySelector('.vet-alt button[aria-expanded="true"]');
                if (!picker.contains(event.target) && (!toggle || !toggle.contains(event.target))) {
                    picker.hidden = true;
                    if (toggle) toggle.setAttribute("aria-expanded", "false");
                }
            }
            const hints = get("hints");
            const editor = get("editor");
            if (hints && !hints.hidden && editor && !editor.contains(event.target)) {
                hideHints();
            }
        });
        const listEl = get("list");
        if (listEl) {
            listEl.addEventListener("keydown", e => {
                if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
                const currentRow = e.target && e.target.closest ? e.target.closest(".vet-row") : null;
                if (!currentRow || !listEl.contains(currentRow)) return;
                const rows = [...listEl.querySelectorAll(".vet-row")];
                if (!rows.length) return;
                const idx = rows.indexOf(currentRow);
                let nextIdx = idx;
                if (e.key === "ArrowDown") nextIdx = Math.min(rows.length - 1, idx + 1);
                else if (e.key === "ArrowUp") nextIdx = Math.max(0, idx - 1);
                else if (e.key === "Home") nextIdx = 0;
                else if (e.key === "End") nextIdx = rows.length - 1;
                if (nextIdx === idx || !rows[nextIdx]) return;
                e.preventDefault();
                currentRow.tabIndex = -1;
                const targetRow = rows[nextIdx];
                targetRow.tabIndex = 0;
                targetRow.focus({preventScroll: true});
                targetRow.scrollIntoView({block: "nearest"});
                if (!compact.matches) {
                    targetRow.click();
                    targetRow.focus({preventScroll: true});
                }
            });
        }
        if (get("uql-pin-btn")) get("uql-pin-btn").textContent = "Save";
        render();
        if (get("filter")) get("filter").onclick = () => filters(get("filters").hidden);
        if (get("reset")) get("reset").onclick = () => reset(false);
        if (get("roster")) get("roster").onclick = () => view("roster");
        if (get("find")) get("find").onclick = () => view("pairs");
        if (get("clean")) get("clean").onclick = () => view("cleanup");
        if ($("daily-picker")) {
            $("daily-picker").addEventListener("close", () => {
                pendingPairs = false;
                if (get("target")) delete get("target").dataset.pendingPairs;
                if (planRevealedForPairs) {
                    planRevealedForPairs = false;
                    const plan = $("veterans")?.querySelector(".vet-plan");
                    if (cleanup && plan) plan.hidden = true;
                }
            });
        }
        const targetClear = get("target-clear");
        if (targetClear) {
            targetClear.onclick = () => {
                const targetEl = get("target");
                if (!targetEl || !targetEl.value) return;
                targetEl.value = "";
                targetEl.onchange();
                targetEl.nextElementSibling?.focus({preventScroll: true});
            };
        }
        const cleanDirBtn = get("clean-dir");
        if (cleanDirBtn) {
            cleanDirBtn.onclick = () => {
                if (!cleanup || reviewing || !roster) return;
                sortDir = sortDir === "desc" ? "asc" : "desc";
                if (get("removals")) get("removals").scrollTop = 0;
                render();
            };
        }
        const ratingBtn = get("rating");
        if (ratingBtn) {
            ratingBtn.onclick = () => {
                if (ranked || cleanup || !roster || query?.ordered) return;
                const sortEl = get("sort");
                sortByWhitesCount = false;
                if (sortEl.value === "rating") sortDir = sortDir === "desc" ? "asc" : "desc";
                else {
                    sortEl.value = "rating";
                    sortDir = "desc";
                }
                get("list").scrollTop = 0;
                expanded = comparing = null;
                render();
            };
        }
        const metricBtn = get("metric");
        if (metricBtn) {
            metricBtn.onclick = () => {
                if (ranked || cleanup || !roster || query?.ordered) return;
                const sortEl = get("sort");
                if (sortByWhitesCount) {
                    sortDir = sortDir === "desc" ? "asc" : "desc";
                } else if (["stars", "white", "g1", "affinity"].includes(sortEl.value)) {
                    sortDir = sortDir === "desc" ? "asc" : "desc";
                } else if (targetValue()) {
                    syncAffinitySortOption();
                    sortEl.value = "affinity";
                    sortDir = "desc";
                } else {
                    sortByWhitesCount = true;
                    sortDir = "desc";
                }
                get("list").scrollTop = 0;
                expanded = comparing = null;
                render();
            };
        }
        if (get("review")) {
            get("review").onclick = () => {
                undoMark = null;
                cleanNoticeState = null;
                filters(false);
                if (get("notice")) get("notice").textContent = "";
                reviewing = true;
                reviewRows = roster ? roster.filter(v => checked.has(v) && eligibleForTransfer(v)) : [];
                armTransfer();
                clearTransferConfirm();
                if (get("removals")) get("removals").scrollTop = 0;
                window.scrollTo({top: 0, behavior: "instant"});
                render();
                get("back")?.focus({preventScroll: true});
            };
        }
        if (get("back")) {
            get("back").onclick = () => {
                clearTransferArm();
                clearTransferConfirm();
                reviewing = false;
                reviewRows = [];
                render();
                const revBtn = get("review");
                const returnFocus = (revBtn && !revBtn.hidden && !revBtn.disabled ? revBtn : null)
                    || (get("batch") && !get("batch").hidden ? get("batch") : null)
                    || get("clean");
                returnFocus?.focus({preventScroll: true});
            };
        }
        if (get("cancel")) {
            get("cancel").onclick = () => {
                clearTransferArm();
                clearTransferConfirm();
                undoMark = null;
                cleanNoticeState = null;
                if (!reviewing || get("back")) checked.clear();
                reviewing = false;
                reviewRows = [];
                render();
                (get("batch") && !get("batch").hidden ? get("batch") : get("clean"))?.focus({preventScroll: true});
            };
        }
        const transferBtn = get("transfer");
        if (transferBtn) {
            transferBtn.onclick = () => {
                if (!reviewing || !cleanup || !checked.size || sending || loading || transferBtn.disabled || transferArmUntil > Date.now()) return;
                if (analyzeTransferRisk().hasRisk && Date.now() >= transferConfirmUntil) {
                    armTransferConfirm();
                    updateTransferButtons();
                    return;
                }
                clearTransferConfirm();
                transfer();
            };
            transferBtn.onblur = () => {
                if (transferConfirmUntil > 0) {
                    clearTransferConfirm();
                    if (cleanup && reviewing) updateTransferButtons();
                }
            };
        }
        const exportBtn = get("export");
        if (exportBtn) {
            exportBtn.onclick = () => {
                exportUmaDump();
            };
        }
        bindEditor();
        for (const id of ["sort", "scope", "min", "status", "target", "spark"]) {
            const el = get(id);
            if (!el) continue;
            el.onchange = () => {
                undoMark = null;
                if (id === "sort") {
                    sortDir = cleanup && el.value !== "name" ? "asc" : "desc";
                    sortByWhitesCount = false;
                }
                if (id === "min") {
                    if (ranked) pairsMin = Number(el.value) || 1;
                    else rosterMin = Number(el.value) || 1;
                }
                if (id === "target") {
                    allCopies = false;
                    sortDir = "desc";
                    sortByWhitesCount = false;
                    if (!el.value) abortUqlRequest();
                    const wasCleanup = cleanup;
                    const openPairs = ranked || (Boolean(el.value) && pendingPairs);
                    if (openPairs && wasCleanup) {
                        if (uqlEnabled()) {
                            queries.cleanup = get("code").value;
                            get("code").value = queries.pairs;
                        } else {
                            queries.cleanup = queries.pairs = queries.roster = "";
                            get("code").value = "";
                        }
                        cleanup = false;
                        reviewing = false;
                        reviewRows = [];
                        planRevealedForPairs = false;
                        ranked = true;
                        filters(false);
                    } else if (openPairs !== ranked) {
                        if (uqlEnabled()) {
                            queries[modeName()] = get("code").value;
                            get("code").value = openPairs ? queries.pairs : queries.roster;
                        } else {
                            queries.cleanup = queries.pairs = queries.roster = "";
                            get("code").value = "";
                        }
                        ranked = openPairs;
                    }
                    pendingPairs = false;
                    delete el.dataset.pendingPairs;
                    const sortEl = get("sort");
                    const wasAffinity = sortEl.value === "affinity";
                    syncModeSelectOptions();
                    if (el.value && !cleanup) {
                        sortEl.value = "affinity";
                    } else if (wasAffinity && !ranked) {
                        sortEl.value = "rating";
                    }
                    resizePromptBox();
                }
                if (get("list")) get("list").scrollTop = 0;
                if (id !== "sort") selected = null;
                expanded = comparing = null;
                render();
            };
        }
    }
    function clear() {
        clearListMore();
        disconnectCleanupObserver();
        clearCopyUqlTimer();
        clearExportNoticeTimer();
        exportBusy = false;
        clearRawDebounce();
        clearTransferArm();
        clearTransferConfirm();
        clearUqlCooldownTimer();
        uqlCooldownUntil = 0;
        dockSheet();
        expanded = null;
        mobileSheetTriggerEl = null;
        syncMobileSheetA11y(get("sheet"), false);
        undoMark = null;
        cleanNoticeState = null;
        pinClearedNotice = "";
        loadError = "";
        lastAiCompileErr = "";
        lastCompiledLocally = false;
        lastLocalUqlText = "";
        sortDir = "desc";
        sortByWhitesCount = false;
        mathOpen = false;
        savedMobileScrollY = 0;
        activeRowEl = null;
        lastSheetKey = null;
        lastRosterRendered = PAGE_SIZE;
        lastCleanupRendered = PAGE_SIZE;
        lastPairsRendered = PAGE_SIZE;
        lastRosterFilterKey = "";
        lastCleanupFilterKey = "";
        lastPairsFilterKey = "";
        expandedTids.clear();
        reviewRows = [];
        relationPairCache = new Map();
        relationTripleCache = new Map();
        generation++;
        sending = false;
        if (typeof syncUpdateLockState === "function") syncUpdateLockState();
        if ($("veterans")) {
            $("veterans").inert = false;
            setSheetOpen(false);
            $("veterans").classList.remove("is-cleanup", "is-reviewing");
        }
        if (get("removals")) get("removals").replaceChildren();
        rosterSession = null;
        uql = null;
        roster = pinned = selected = null;
        lastSummaryStamp = "";
        visible = cleanupRows = [];
        if (get("capacity")) {
            get("capacity").textContent = "";
            get("capacity").classList.remove("is-at-cap", "is-near-cap");
        }
        if (get("spark")) get("spark").length = 1;
        if (get("space")) {
            get("space").replaceChildren();
            delete get("space").dataset.sig;
        }
        if (get("clean-notice")) {
            get("clean-notice").replaceChildren();
            get("clean-notice").hidden = true;
        }
        loading = false;
        if (get("sheet")) get("sheet").replaceChildren();
        if (get("list")) get("list").replaceChildren();
        syncExportButton();
        reset(true);
    }
    async function load(fresh = false, forceCatalog = false) {
        if (fresh && isRunLocked()) return {ok: false, skipped: "locked"};
        if (sending || loading) return {ok: false, skipped: "busy"};
        const reqCatalogEpoch = catalogEpoch;
        const needCatalog = !db || forceCatalog || loadedCatalogEpoch !== reqCatalogEpoch;
        const stamp = summaryStamp();
        if (roster && !fresh && !needCatalog && lastSummaryStamp === stamp) {
            if (cleanup) updateTransferButtons();
            syncScrollbar();
            return {ok: true};
        }
        const epoch = ++generation;
        loading = true;
        const hadRoster = Boolean(roster);
        if (!hadRoster && get("notice")) get("notice").textContent = "Loading veterans...";
        try {
            const [data, catalog] = await Promise.all([
                api("/api/utilities/veterans" + (fresh ? "?fresh=1" : "")),
                needCatalog ? api("/data/lineage.json") : Promise.resolve(db),
            ]);
            if (epoch !== generation) return {ok: false, skipped: "stale"};
            if (catalogEpoch !== reqCatalogEpoch) {
                if (!sending) {
                    loading = false;
                    return load(false, true);
                }
                return {ok: false, skipped: "stale"};
            }
            if (stamp !== summaryStamp()) {
                loading = false;
                return load(fresh, forceCatalog);
            }
            if (!needCatalog && db && !fresh && roster && data.roster_session === rosterSession && roster.length === data.veterans.length &&
                roster.every((v, i) => JSON.stringify(v.raw) === JSON.stringify(data.veterans[i]))) {
                lastSummaryStamp = summaryStamp();
                if (get("notice") && get("notice").textContent === "Loading veterans...") get("notice").textContent = "";
                return {ok: true};
            }
            if (needCatalog) {
                db = catalog;
                loadedCatalogEpoch = reqCatalogEpoch;
                uql = null;
                buildGroupSets();
                for (const k of Object.keys(aiStates)) {
                    if (aiStates[k]) aiStates[k].lastValidQuery = null;
                }
                const picker = $("daily-picker");
                if (picker && picker.open && state.pickerAnchor && (state.pickerAnchor.id === "vet-target-trigger" || state.pickerAnchor.id === "vet-spark-trigger")) {
                    if (typeof closeUtilitiesPicker === "function") closeUtilitiesPicker();
                }
                const targetSel = get("target");
                const prevTargetVal = targetSel ? targetSel.value : "";
                if (targetSel) targetSel.length = 1;
                for (const [id, name] of Object.entries(db.base).sort((a, b) => a[1].localeCompare(b[1]))) {
                    if (targetSel) targetSel.add(new Option(cleanText(name), id));
                    for (const card of Object.keys(db.aptitudes)) {
                        if (card.length > 4 && charaId(card) === Number(id) && targetSel) targetSel.add(new Option(cleanText(db.names[card]), card));
                    }
                }
                if (targetSel) {
                    const hasPrev = Boolean(prevTargetVal) && Array.from(targetSel.options).some(o => o.value === prevTargetVal);
                    targetSel.value = hasPrev ? prevTargetVal : "";
                }
            }
            acceptRoster(data);
            return {ok: true};
        } catch (e) {
            if (epoch !== generation) return {ok: false, skipped: "stale"};
            if (catalogEpoch !== reqCatalogEpoch && !sending) {
                loading = false;
                return load(false, true);
            }
            const msg = e && e.message ? e.message : "Request failed.";
            loadError = msg;
            if (!roster) {
                renderInitialLoadError();
            } else if (cleanup) {
                cleanNoticeState = {tone: "error", text: "Could not refresh veterans. " + cleanText(msg), allowRefresh: true};
                renderCleanNotice();
            } else if (get("notice")) {
                get("notice").replaceChildren(make("span", "", "Could not load veterans. " + cleanText(msg)), " ", button("Retry", () => { load(true); }));
            }
            return {ok: false, error: msg};
        } finally {
            if (epoch === generation) {
                loading = false;
                if (cleanup) updateTransferButtons();
            }
        }
    }
    function syncRunLock() {
        if (roster && cleanup) updateTransferButtons();
    }
    function isSending() {
        return Boolean(sending);
    }
    function invalidateCatalog() {
        const hadRoster = Boolean(roster);
        catalogEpoch += 1;
        lastSummaryStamp = "";
        if (hadRoster && !sending && !loading) {
            load(false, true);
        }
    }
    return {bind, load, clear, addIcon, dismiss, syncRunLock, isSending, invalidateCatalog};
})();
if (typeof window !== "undefined") window.veteranDesk = veteranDesk;

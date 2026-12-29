const veteranDesk = (() => {
    let db, roster, selected, pinned, generation = 0, loading = false;
    let visible = [], lastSummary, ranked = false, fixed = null, allCopies = false;
    let cleanup = false, reviewing = false, sending = false, pendingPairs = false, rosterSession;
    let uql, query, comparing = null, compareMain = false, manualPin = null, expanded = null;
    let sortDir = "desc", undoKeep = null;
    const UQL_SEALED = false;
    const SAVED_UQL_KEY = "sweepy.uql.saved.v1";
    const uqlEnabled = () => !UQL_SEALED && state.session?.uql_enabled === true && typeof createVeteranUql === "function";
    const compact = matchMedia("(max-width: 800px)");
    const narrowPhone = matchMedia("(max-width: 640px)");
    const queries = {cleanup:"",roster:"",pairs:""};
    const aiStates = {cleanup:null,roster:null,pairs:null};
    let activeUqlController = null;
    let uqlBusy = false;
    let uqlNetError = "";
    let uqlCooldownUntil = 0;
    let uqlCooldownTimer = null;
    let copyUqlTimer = null;
    let savedQueries = loadSavedQueries();
    const isRunLocked = () => Boolean(state.session?.runner?.running || state.dailies?.running || state.session?.dailies?.running);
    const modeName = () => cleanup ? "cleanup" : ranked ? "pairs" : "roster";
    function clearUqlCooldownTimer() {
        if (uqlCooldownTimer !== null) {
            clearInterval(uqlCooldownTimer);
            uqlCooldownTimer = null;
        }
    }
    function startUqlCooldown(secs) {
        clearUqlCooldownTimer();
        const s = Math.max(1, Math.ceil(Number(secs) || 0));
        uqlCooldownUntil = Date.now() + s * 1000;
        uqlNetError = "Wait " + s + "s before your next prompt.";
        uqlCooldownTimer = setInterval(() => {
            const rem = Math.ceil((uqlCooldownUntil - Date.now()) / 1000);
            if (rem <= 0) {
                clearUqlCooldownTimer();
                uqlCooldownUntil = 0;
                if (uqlNetError.startsWith("Wait ")) {
                    uqlNetError = "";
                    renderUqlBar("");
                }
                return;
            }
            if (uqlNetError.startsWith("Wait ")) {
                uqlNetError = "Wait " + rem + "s before your next prompt.";
                const stEl = get("uql-status");
                if (stEl) stEl.textContent = uqlNetError;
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
        if (/^(?:where\s+|not\s*\(|spark_sum\s*\(|optional_(?:any_|main_)?white\b|lineage_white\b|support_card\s*\(|has_support_card\s*\(|overlaps\s*\(|has_all\s*\(|contains\s*\(|has\s+(?:all|any)\s*\(|characters\s+(?:not\s+)?in\b|target\s*==?|owned\s+legacy\s*=|sort\s+by\b|(?:main|gp[12]?|p[12]|left|right)\s+)/i.test(s)) return true;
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
    }
    function activeUqlForSave() {
        const mode = modeName();
        const ai = aiStates[mode];
        const codeEl = get("code");
        const typed = codeEl ? codeEl.value.trim() : "";
        if (ai) {
            const liveUql = String(ai.uql || "").trim();
            if (!liveUql) return null;
            const tweaked = Boolean(ai.originalUql && liveUql !== ai.originalUql);
            return {
                text: tweaked ? liveUql : (ai.prompt || liveUql),
                uql: liveUql,
                mode,
            };
        }
        if (typed) return {text: typed, uql: typed, mode};
        return null;
    }
    function isCurrentSaved() {
        const item = activeUqlForSave();
        if (!item || !item.uql) return false;
        const key = item.uql.toLowerCase();
        return savedQueries.some(s => String(s.uql || s.text || "").toLowerCase() === key);
    }
    function toggleSaveCurrent() {
        const item = activeUqlForSave();
        if (!item || !item.uql) return;
        const key = item.uql.toLowerCase();
        const idx = savedQueries.findIndex(s => String(s.uql || s.text || "").toLowerCase() === key);
        if (idx >= 0) savedQueries.splice(idx, 1);
        else savedQueries.unshift({text: item.text, uql: item.uql, mode: item.mode});
        savedQueries = savedQueries.slice(0, 12);
        persistSavedQueries();
        renderUqlBar("");
    }
    function resizeUqlRaw() {
        const rawEl = get("uql-raw");
        if (rawEl && rawEl.offsetWidth) {
            rawEl.style.height = "auto";
            rawEl.style.height = rawEl.scrollHeight + "px";
        }
    }
    function syncUqlActions(ai, tweakBtn, copyBtn, pinBtn) {
        const hasLiveUql = Boolean(ai && ai.uql);
        if (tweakBtn) {
            tweakBtn.textContent = "Tweak";
            tweakBtn.classList.toggle("is-active", Boolean(ai.tweakOpen));
            tweakBtn.setAttribute("aria-expanded", String(Boolean(ai.tweakOpen)));
            tweakBtn.disabled = false;
        }
        if (copyBtn) {
            copyBtn.disabled = !hasLiveUql;
            if (copyUqlTimer === null) copyBtn.textContent = "Copy";
        }
        if (pinBtn) {
            pinBtn.disabled = !hasLiveUql;
            pinBtn.textContent = hasLiveUql && isCurrentSaved() ? "Saved" : "Save";
        }
    }
    function renderUqlBar(compileErr) {
        const bar = get("uql-bar");
        const statusEl = get("uql-status");
        const actionsEl = get("uql-actions");
        const tweakBtn = get("uql-tweak-btn");
        const pinBtn = get("uql-pin-btn");
        const copyBtn = get("uql-copy-btn");
        const drawerEl = get("uql-drawer");
        const rawEl = get("uql-raw");
        if (!bar || !statusEl || !actionsEl) return;
        const uqlOn = uqlEnabled();
        const ai = aiStates[modeName()];
        const show = uqlOn && !reviewing && (uqlBusy || Boolean(uqlNetError) || Boolean(ai));
        bar.hidden = !show;
        if (!show) {
            if (drawerEl) drawerEl.hidden = true;
            return;
        }
        statusEl.classList.remove("is-error", "is-cached");
        statusEl.textContent = "";
        actionsEl.hidden = true;
        if (drawerEl) drawerEl.hidden = true;
        if (uqlBusy) {
            statusEl.textContent = "Loading...";
            return;
        }
        if (uqlNetError) {
            statusEl.classList.add("is-error");
            statusEl.textContent = uqlNetError;
            if (ai && (ai.uql || ai.tweakOpen)) {
                actionsEl.hidden = false;
                syncUqlActions(ai, tweakBtn, copyBtn, pinBtn);
                if (drawerEl && rawEl) {
                    drawerEl.hidden = !ai.tweakOpen;
                    if (ai.tweakOpen) {
                        if (document.activeElement !== rawEl && rawEl.value !== ai.uql) rawEl.value = ai.uql;
                        resizeUqlRaw();
                    }
                }
            }
            return;
        }
        if (ai && (ai.refusal || (!ai.uql && !ai.tweakOpen))) {
            statusEl.classList.add("is-error");
            let msg = cleanText(ai.answer || "Could not build a parent filter from that prompt.");
            if (ranked && /\b1[0-8]\s*(?:\*|★|stars?)\b/i.test(ai.prompt || "")) {
                msg += " For 10★-18★ pairs, try Speed >= 12.";
            }
            statusEl.textContent = msg;
            return;
        }
        if (ai && (ai.uql || ai.tweakOpen)) {
            const isEdited = Boolean(ai.originalUql && ai.uql && ai.uql !== ai.originalUql);
            if (compileErr) {
                statusEl.classList.add("is-error");
                statusEl.textContent = cleanText(compileErr);
            } else if (isEdited) {
                statusEl.classList.add("is-cached");
                statusEl.textContent = "Edited";
            } else if (ai.cached) {
                statusEl.classList.add("is-cached");
                statusEl.textContent = "Cached";
            }
            actionsEl.hidden = false;
            syncUqlActions(ai, tweakBtn, copyBtn, pinBtn);
            if (drawerEl && rawEl) {
                drawerEl.hidden = !ai.tweakOpen;
                if (ai.tweakOpen) {
                    if (document.activeElement !== rawEl && rawEl.value !== ai.uql) rawEl.value = ai.uql;
                    resizeUqlRaw();
                }
            }
        }
    }
    function applyAiResult(mode, promptText, data) {
        const hasUql = typeof data?.uql === "string" && data.uql.trim().length > 0;
        const cleanUql = hasUql ? data.uql.trim() : "";
        clearUqlCooldownTimer();
        uqlNetError = "";
        const nextAi = {
            prompt: promptText,
            uql: cleanUql,
            originalUql: cleanUql,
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
        if (get("hints")) get("hints").hidden = true;
        render();
        const payload = {prompt: cleanPrompt};
        if (tweakFeedback && prevAi && prevAi.uql) {
            payload.previous_uql = prevAi.uql;
            payload.feedback = String(tweakFeedback).trim();
        }
        async function fallbackJson() {
            const r = await fetch("/api/uql/translate", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify(payload),
                signal: controller.signal,
            });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) {
                const err = new Error(cleanText(d.detail || d.error || "Translation failed (HTTP " + r.status + ")."));
                err.status = r.status;
                err.retryAfter = Number(d.retry_after || r.headers.get("Retry-After") || 0);
                throw err;
            }
            return d;
        }
        try {
            const resp = await fetch("/api/uql/stream", {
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
                const err = new Error(cleanText(errObj.detail || errObj.error || "Translation failed (HTTP " + resp.status + ")."));
                err.status = resp.status;
                err.retryAfter = Number(errObj.retry_after || resp.headers.get("Retry-After") || 0);
                throw err;
            }
            const reader = resp.body.getReader();
            const decoder = new TextDecoder("utf-8");
            let buf = "";
            let finalData = null;
            let streamErr = "";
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
                    streamErr = cleanText(ev.detail || "Translation failed.");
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
                render();
                return;
            }
            if (finalData) {
                applyAiResult(mode, cleanPrompt, finalData);
                return;
            }
            uqlNetError = "Filter request ended unexpectedly. Try again.";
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
            clearUqlCooldownTimer();
            uqlNetError = cleanText((err && err.message) ? err.message : "Could not reach bourbonGPT. Try again.");
            render();
        }
    }
    const cleanPresets = [
        {value:"spares", label:"Weaker copies"},
        {value:"", label:"All eligible"},
        {value:"weak", label:"1★ stat"},
        {value:"copies", label:"Same outfit"},
        {value:"review", label:"Review"},
        {value:"risk", label:"Flagged"},
    ];
    const cleanText = text => String(text || "")
        .replace(/\s*[\u2013\u2014]\s*/g, " - ")
        .replace(/\s{2,}/g, " ")
        .replace(/^\s*-\s+|\s+-\s*$/g, "")
        .trim();
    const formatSkillLabel = label => cleanText(label).replace(/ ([☆○◎♪♡♥★]+)$/, "\u00a0$1");
    function compareUql(a,b) {
        if (query?.ordered) {
            for (let i=0;i<a.priority.length;i++) {
                const diff=b.priority[i]-a.priority[i];
                if (diff) return diff;
            }
        }
        return 0;
    }
    const checked = new Set();
    let cleanupRows = [];
    const charaId = id => Number(id) > 9999 ? Math.floor(Number(id)/100) : Number(id);
    const isWhite = f => f.type >= 4;
    const sparkTier = f => f.type >= 4 ? 4 : f.type;
    const sumStars = sparks => sparks.reduce((s,f) => s+f.stars,0);
    const scenarios = {1: "URA Finale", 2: "Unity Cup", 3: "Grand Live", 4: "Trackblazer", 5: "Grand Masters"};
    const get = key => $("vet-" + key);
    const button = (text, action) => {
        const b = make("button", "text-btn", text);
        b.type = "button";
        b.onclick = action;
        return b;
    };

    const hasSparks = v => [v,...v.parents].every(p => [1,2].every(type =>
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

    function renderNameTags(nameEl, v) {
        for (const old of nameEl.querySelectorAll(".vet-tag-mark, .vet-outfit")) old.remove();
        if (v.mark || v.protected) nameEl.append(make("small", "vet-tag-mark", v.mark || v.protected));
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
        const wins = [...new Set((raw.win_saddle_id_array || []).map(Number))].filter(k => db.g1[k]);
        return {id, name, sparks, wins, position:Number(raw.position_id || 0), card:Number(raw.card_id),
            saddles:(raw.win_saddle_id_array || []).map(Number), complete: !!db.groups[id] && Array.isArray(raw.win_saddle_id_array)};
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
        return [...groups.values()].sort((a,b) => a.type - b.type || b.stars - a.stars || a.label.localeCompare(b.label));
    }

    function readVeteran(raw) {
        const v = branch(raw);
        v.raw = raw;
        const parents = raw.parents || [];
        v.parents = [10,20].map(pos => parents.find(p => Number(p.position_id) === pos)).filter(Boolean).map(branch);
        v.complete = v.complete && v.parents.length === 2 && v.parents.every(p => p.complete);
        v.line = total([v, ...v.parents]);
        v.whites = v.sparks.filter(isWhite);
        v.whiteStars = sumStars(v.whites);
        v.blue = sumStars(v.line.filter(f => f.type === 1));
        v.pink = sumStars(v.line.filter(f => f.type === 2));
        v.raceBonus = v.parents.reduce((sum,p) => sum + 3 * shared(v,p).length,0);
        v.score = Number(raw.rank_score || 0);
        v.tid = Number(raw.trained_chara_id);
        v.card = Number(raw.card_id);
        v.locked = Number(raw.is_locked) === 1;
        v.protected = cleanText(raw.protected || (v.locked ? "Locked" : ""));
        v.created = raw.create_time;
        v.stat = v.sparks.find(f => f.type === 1)?.stars || 0;
        const aptitude = v.sparks.find(f => f.type === 2);
        v.apt = aptitude?.stars || 0;
        v.aptGroup = aptitude?.group;
        v.scenario = scenarios[raw.scenario_id] || "";
        v.outfit = cleanText((db.names[v.card] || "").match(/^\[(.*?)\]/)?.[1] || "");
        v.key = ["sweepy.veteran", v.tid, v.card, v.score, raw.create_time || ""].join(".");
        try { v.mark = localStorage.getItem(v.key) || ""; } catch (err) { v.mark = ""; }
        return v;
    }

    function relations(id, ...others) {
        return (db.groups[id] || []).reduce((sum, k) =>
            sum + (others.every(other => db.groups[other]?.includes(k)) ? db.points[k] : 0), 0);
    }
    function shared(a, b) {
        return a.wins.filter(k => b.wins.includes(k));
    }
    function branchScore(v, target) {
        if (!target || !v.complete || !db.groups[target]) return null;
        const direct = relations(v.id,target);
        const ancestors = v.parents.map(gp => ({
            name: gp.name,
            base: gp.id === target ? 0 : relations(v.id,target,gp.id),
            races: 3 * shared(v,gp).length,
        }));
        return {direct, ancestors, total: direct + ancestors.reduce((sum,g) => sum + g.base + g.races,0)};
    }
    function pairScore(a,b) {
        if (!a.scoreLine || !b.scoreLine || a.id === b.id) return null;
        return a.scoreLine.total + b.scoreLine.total + relations(a.id,b.id) + 3 * shared(a,b).length;
    }
    function scoreView(lead, target) {
        const [a,b] = lead;
        const score = b ? pairScore(a,b) : a.scoreLine?.total;
        if (score == null) return make("p","vet-pair-info","Affinity unavailable");
        const details = make("details","vet-math");
        const top = make("summary");
        top.append(make("span","","Affinity with " + cleanText(db.base[target])),make("strong","",String(score)));
        details.append(top);
        const table = make("table");
        const header = table.createTHead().insertRow();
        for (const name of ["Relationship","Base","G1","Total"]) header.append(make("th","",name));
        const body = table.createTBody();
        const row = (label,base,races,cls="") => {
            const tr = body.insertRow();
            if (cls) tr.className = cls;
            const g1Cell = races === null ? make("td","vet-absent","-") : make("td","",String(races));
            tr.append(make("td","",label),make("td","",String(base)),g1Cell,make("td","",String(base + (races || 0))));
        };
        for (const part of lead) {
            row(part.name,part.scoreLine.direct,null,"vet-direct");
            for (const gp of part.scoreLine.ancestors) row(gp.name,gp.base,gp.races,"vet-gp");
        }
        if (b) row("Between parents",relations(a.id,b.id),3 * shared(a,b).length,"vet-direct");
        details.append(table);
        return details;
    }

    function portrait(v) {
        if (!db.avatars[v.id]) return make("span", "vet-initial", v.name[0]);
        const img = make("img", "vet-icon");
        img.src = "/assets/sweepy_art/" + db.avatars[v.id];
        img.loading = "lazy";
        img.alt = "";
        return img;
    }
    const artwork = v => state.portraitManifest?.[slugifyPortraitName(v.name)];
    function figure(v) {
        const entry = artwork(v);
        if (!entry) return portrait(v);
        const art = make("img","vet-figure");
        art.alt = "";
        art.src = entry.file;
        art.decoding = "async";
        art.onerror = () => art.replaceWith(portrait(v));
        return art;
    }
    function bust(v) {
        const wrap = make("span","vet-bust");
        const art = db?.avatars?.[v.id] ? portrait(v) : figure(v);
        art.loading = "lazy";
        wrap.append(art);
        return wrap;
    }
    function illustration(v,solo) {
        const group = make("div","vet-illustration");
        group.setAttribute("aria-hidden","true");
        const familyMembers = [v,...v.parents];
        if (solo && familyMembers.every(artwork) && new Set(familyMembers.map(p => p.id)).size === 3) {
            for (const p of v.parents) {
                const gp = figure(p);
                gp.classList.add("vet-echo");
                group.append(gp);
            }
        }
        group.append(figure(v));
        return group;
    }
    function addIcon(row, id) {
        id = charaId(id);
        if (!db?.avatars[id]) return;
        const img = portrait({id});
        img.className = "legend-icon";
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
            const displayText = isTarget && !select.value && narrowPhone.matches ? "Trainee: Any" : rawValue;
            const hasAvatar = isTarget && select.value && db && db.avatars && db.avatars[charaId(select.value)] ? "1" : "0";
            const stamp = select.value + "|" + displayText + "|" + hasAvatar;
            trigger.setAttribute("aria-label", label + ", " + rawValue);
            if (trigger.dataset.value !== stamp) {
                trigger.dataset.value = stamp;
                trigger.textContent = displayText;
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
    function sparkNode(f) {
        const el = make("span", "spark spark-" + f.type, formatSkillLabel(f.label));
        el.append(make("b", "", f.stars + "★"));
        return el;
    }
    function renderUndoNotice() {
        const notice = get("notice");
        if (!notice || !undoKeep) return;
        const {v, prevMark, wasChecked} = undoKeep;
        notice.replaceChildren(make("span", "", "Marked " + v.name + " as Keep"), " ");
        const undoBtn = button("Undo", () => {
            v.mark = prevMark;
            if (wasChecked) checked.add(v);
            try {
                if (v.mark) localStorage.setItem(v.key, v.mark);
                else localStorage.removeItem(v.key);
            } catch (err) {
                undoKeep = null;
                render();
                if (get("notice")) get("notice").textContent = "Storage unavailable. Marks last until reload.";
                return;
            }
            undoKeep = null;
            if (get("notice")) get("notice").textContent = "";
            render();
            const restored = $("veterans")?.querySelector('[data-focus-key="keep-' + v.tid + '"]');
            if (restored) restored.focus({preventScroll:true});
        });
        undoBtn.className = "text-btn vet-undo-btn";
        notice.append(undoBtn);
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
            if (cleanup && key === "keep" && v.mark === "keep") {
                undoKeep = {v, prevMark, wasChecked};
            } else {
                undoKeep = null;
            }
            render();
            if (storageFailed && get("notice")) {
                undoKeep = null;
                get("notice").textContent = "Storage unavailable. Marks last until reload.";
            }
            if (wasSiblingsOpen && section) {
                const toggle = section.querySelector('.vet-alt button[aria-expanded="false"]');
                if (toggle) toggle.click();
            }
            const nextFocus = section
                ? (section.querySelector('[data-focus-key="' + focusKey + '"]') || (undoKeep ? section.querySelector(".vet-undo-btn") : null))
                : null;
            if (nextFocus) nextFocus.focus({preventScroll:true});
        });
        b.dataset.focusKey = key + "-" + v.tid;
        b.setAttribute("aria-pressed", String(v.mark === key));
        b.title = "Saved locally";
        return b;
    }
    function dockSheet() {
        const sheet = get("sheet");
        if (sheet && sheet.parentElement === get("list")) {
            const desk = sheet.closest(".vet-desk");
            if (desk) desk.append(sheet);
        }
    }
    function choose(v, first) {
        comparing = null;
        if (ranked) pinned = first;
        selected = v;
        const key = ranked ? pinned.tid + "-" + v.tid : String(v.tid);
        expanded = compact.matches && expanded !== key ? key : null;
        renderSheet();
        const sheet = get("sheet");
        if (expanded && sheet) {
            sheet.scrollIntoView({block:"start"});
            sheet.querySelector(".vet-sheet-exit-btn")?.focus({preventScroll:true});
        } else if (compact.matches) get("list")?.querySelector('[data-id="'+key+'"]')?.scrollIntoView({block:"nearest"});
        else if (sheet && sheet.getBoundingClientRect().top < 52) {
            sheet.scrollIntoView({block:"start"});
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
        if (compact.matches) {
            const anchor = section ? (section.querySelector(".vet-columns") || get("count")) : null;
            if (anchor) anchor.scrollIntoView({block:"start"});
            const targetFocus = unpinning
                ? get("list")?.querySelector('[data-id="' + part.tid + '"]')
                : get("context")?.querySelector(".vet-unpin");
            if (targetFocus) targetFocus.focus({preventScroll:true});
        } else if (section) {
            const targetFocus = section.querySelector('[data-focus-key="pin-' + part.tid + '"]');
            if (targetFocus) targetFocus.focus({preventScroll:true});
        }
    }
    function startingGains(lead) {
        const members = lead.flatMap(v => [v, ...v.parents]);
        const stats = new Map();
        const grades = db.aptitudes[targetValue()];
        const box = make("div","vet-gains");
        const gains = make("div","vet-sparks");
        const pink = make("div","vet-sparks");
        for (const member of members) {
            for (const f of member.sparks) {
                if (f.type === 1 && f.stars >= 1 && f.stars <= 3) {
                    stats.set(f.label,(stats.get(f.label) || 0) + [0,5,12,21][f.stars]);
                }
            }
        }
        for (const [label,points] of stats) gains.append(make("span","spark-1 vet-gain-item",cleanText(label) + " +" + points));
        const combined = total(members);
        for (const f of combined.filter(f => f.type === 2)) {
            const node = sparkNode(f);
            node.classList.add("vet-gain-item");
            if (grades?.[f.group]) {
                const base = grades[f.group];
                const start = Math.min(7,base + Math.min(4,Math.ceil(f.stars/3)));
                if (start > base) node.append(make("strong","",APT_GRADES[base] + " → " + APT_GRADES[start]));
            }
            pink.append(node);
        }
        if (gains.childNodes.length || pink.childNodes.length) {
            box.append(make("span","field-lbl","Starting bonuses"),gains,pink);
        }
        return box;
    }
    function mainSparks(part) {
        const group = make("span","vet-sparks");
        for (const f of part.sparks) if (f.type === 1 || f.type === 2) group.append(sparkNode(f));
        return group;
    }
    function family(v) {
        const group = make("span","vet-family");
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
    function changesFor(a,b,own = false) {
        const changes = new Map();
        for (const [part,key] of [[a,"left"],[b,"right"]]) {
            for (const member of own ? [part] : [part,...part.parents]) {
                for (const f of member.sparks) {
                    if (!changes.has(f.group)) changes.set(f.group,{label:f.label,type:f.type,left:0,right:0,leftCount:0,rightCount:0});
                    const entry = changes.get(f.group);
                    entry[key] += f.stars;
                    entry[key+"Count"]++;
                }
            }
        }
        return [...changes.values()].filter(f => f.left !== f.right || f.leftCount !== f.rightCount)
            .sort((x,y) => x.type-y.type || Math.abs(y.left-y.right)-Math.abs(x.left-x.right) || x.label.localeCompare(y.label));
    }
    function delta(value,unit = "") {
        return make("span",value > 0 ? "vet-plus" : "vet-minus",(value > 0 ? "+" : "−") + Math.abs(value) + unit);
    }
    function compareRuns(v,other,choices = []) {
        const wrap = make("div","vet-comparison");
        const heads = make("div","vet-heads");
        const title = make("div","vet-versus");
        let mainOnly = !cleanup && compareMain;
        title.append(make("span","","This run"));
        const alternate = make("div","vet-alt");
        let index = choices.indexOf(other);
        const picker = make("div","vet-siblings");
        picker.hidden = true;
        const closePicker = focusOpen => {
            picker.hidden = true;
            open.setAttribute("aria-expanded","false");
            if (focusOpen) open.focus({preventScroll:true});
        };
        const open = button("",() => {
            picker.hidden = !picker.hidden;
            open.setAttribute("aria-expanded",String(!picker.hidden));
            if (picker.hidden) return;
            picker.replaceChildren();
            for (const [i,x] of choices.entries()) {
                const row = button("",() => {
                    swap(i-index);
                    open.focus({preventScroll:true});
                });
                row.append(make("span","",runLabel(x)),mainSparks(x),family(x),make("span","",x.whites.length + " white"));
                row.setAttribute("aria-pressed",String(x === other));
                picker.append(row);
            }
        });
        open.setAttribute("aria-label","Choose copy");
        open.setAttribute("aria-expanded","false");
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
            }
        };
        const swap = step => {
            closePicker(false);
            index = (index+step+choices.length) % choices.length;
            comparing = other = choices[index];
            renderComparison();
        };
        if (choices.length > 1) {
            const prev = button("‹",() => swap(-1));
            const next = button("›",() => swap(1));
            prev.setAttribute("aria-label","Previous copy");
            next.setAttribute("aria-label","Next copy");
            alternate.append(prev,open,next);
        } else alternate.append(make("span","","Other copy"));
        title.append(alternate);
        const controls = make("div","vet-compare-scope");
        const seg = make("div","vet-seg");
        seg.setAttribute("role","group");
        seg.setAttribute("aria-label","Comparison scope");
        const line = button("Whole line",() => showChanges(false));
        const own = button("Main only",() => showChanges(true));
        seg.append(line,own);
        controls.append(seg);
        const table = make("table","vet-changes");
        const races = make("div","vet-race-changes");
        wrap.append(title,picker,heads,controls,table,races);
        function showChanges(main) {
            mainOnly = main;
            if (!cleanup) compareMain = main;
            line.setAttribute("aria-pressed",String(!main));
            own.setAttribute("aria-pressed",String(main));
            const changes = changesFor(v,other,main);
            table.replaceChildren();
            if (!changes.length) {
                const row = table.insertRow();
                const cell = row.insertCell();
                cell.colSpan = 4;
                cell.textContent = "Same spark totals";
                return;
            }
            const heading = table.createTHead().insertRow();
            for (const label of ["Spark",runLabel(v),runLabel(other),"Diff"]) heading.append(make("th","",label));
            const body = table.createTBody();
            let prevTier = null;
            for (const f of changes) {
                const tr = body.insertRow();
                const tier = sparkTier(f);
                if (prevTier !== null && tier !== prevTier) tr.classList.add("is-tier-start");
                prevTier = tier;
                tr.append(make("td","spark-"+f.type,formatSkillLabel(f.label)));
                const split = f.leftCount !== f.rightCount && f.left && f.right;
                for (const [value,n] of [[f.left,f.leftCount],[f.right,f.rightCount]]) {
                    const td = tr.insertCell();
                    if (value) {
                        td.textContent = value+"★";
                        if (split) td.append(make("small","",n+"×"));
                    } else {
                        td.className = "vet-absent";
                        td.textContent = "-";
                    }
                }
                const diff = tr.insertCell();
                if (f.left !== f.right) diff.append(delta(f.left-f.right,"★"));
                if (split) diff.append(delta(f.leftCount-f.rightCount,"×"));
            }
        }
        function renderComparison() {
            if (choices.length > 1) open.textContent = "Copy " + (index+1) + " / " + choices.length;
            heads.replaceChildren();
            for (const x of [v,other]) {
                const col = make("div","vet-side");
                const tags = make("div","vet-tags");
                const facts = [x.scenario,x.whites.length+" white",x.wins.length+" G1"].filter(Boolean);
                if (x.protected) facts.push(x.protected);
                const affinity = !cleanup && branchScore(x,charaId(targetValue()));
                if (affinity) facts.push(affinity.total+" affinity");
                col.append(make("strong","",runLabel(x)),mainSparks(x),make("span","vet-facts",facts.join(" · ")));
                const branchEl = make("div","vet-branch");
                for (const [i,p] of x.parents.entries()) {
                    branchEl.append(ancestor(p,"GP" + (p.position ? p.position / 10 : i + 1)));
                }
                col.append(branchEl);
                if (!cleanup) {
                    tags.append(mark(x,"Keep"),mark(x,"Review"));
                    col.append(tags);
                }
                heads.append(col);
            }
            showChanges(mainOnly);
            races.replaceChildren();
            const sortWins = ids => {
                const seen = new Map();
                for (const k of ids) {
                    const rawName = db.g1[k];
                    if (!rawName) continue;
                    const label = cleanText(rawName);
                    if (!seen.has(label)) {
                        const turns = db.dates[rawName] || db.dates[label];
                        seen.set(label, turns && turns.length ? turns[0] : 999);
                    }
                }
                return [...seen.entries()].sort((a,b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(e => e[0]);
            };
            const extra = sortWins(v.wins.filter(k => !other.wins.includes(k)));
            const missing = sortWins(other.wins.filter(k => !v.wins.includes(k)));
            if (extra.length || missing.length) {
                races.append(make("h4","","G1 wins"));
                if (extra.length) {
                    const group = make("div","vet-race-group");
                    group.append(make("span","vet-race-label","Only in " + runLabel(v)));
                    for (const name of extra) group.append(make("span","vet-plus","+ " + name));
                    races.append(group);
                }
                if (missing.length) {
                    const group = make("div","vet-race-group");
                    group.append(make("span","vet-race-label","Only in " + runLabel(other)));
                    for (const name of missing) group.append(make("span","vet-minus","− " + name));
                    races.append(group);
                }
            }
        }
        renderComparison();
        return wrap;
    }
    function ancestor(p, tag = "") {
        const row = make("div","vet-ancestor");
        const copy = make("div");
        const heading = make("span","vet-ancestor-name");
        if (tag) heading.append(make("span","vet-gp-tag",tag)," ");
        heading.append(p.name);
        copy.append(heading,mainSparks(p));
        row.append(portrait(p),copy);
        return row;
    }
    function renderSheet() {
        dockSheet();
        const host = get("sheet");
        if (!host) return;
        host.replaceChildren();
        const v = selected;
        const key = !v ? null : ranked ? pinned.tid + "-" + v.tid : String(v.tid);
        const inline = compact.matches;
        let active;
        const listEl = get("list");
        if (listEl) {
            for (const row of listEl.querySelectorAll(".vet-row")) {
                const chosen = row.dataset.id === key && (!inline || expanded === key);
                if (chosen) active = row;
                row.querySelector(".vet-return")?.remove();
                row.setAttribute(inline ? "aria-expanded" : "aria-pressed", String(chosen));
            }
        }
        if (inline) {
            const context = get("context");
            if (context) {
                context.querySelector(".vet-unpin")?.remove();
                if (fixed && !query?.legacy) {
                    const unpin = button("Unpin", () => fix(fixed));
                    unpin.className = "text-btn vet-unpin";
                    unpin.dataset.focusKey = "pin-" + fixed.tid;
                    unpin.setAttribute("aria-label","Unpin " + fixed.name);
                    context.append(unpin);
                }
            }
            if (!active) {
                expanded = null;
                return;
            }
            active.after(host);
        }
        if (!v && !pinned) return;
        const target = charaId(targetValue());
        const pair = pinned && v && pinned !== v;
        const lead = pair ? [pinned,v] : [v || pinned];
        if (inline) {
            const exitBar = make("div","vet-sheet-exit");
            const exitTarget = ranked ? "pairs" : "roster";
            const subject = pair ? pinned.name + " and " + v.name : lead[0].name;
            const exitBtn = button(ranked ? "‹ Pairs" : "‹ Roster",() => {
                expanded = comparing = null;
                renderSheet();
                if (active) {
                    active.focus({preventScroll:true});
                    active.scrollIntoView({block:"nearest"});
                }
            });
            exitBtn.className = "text-btn vet-sheet-exit-btn";
            exitBtn.setAttribute("aria-label","Back to " + exitTarget + " from " + subject);
            const caption = pair ? shared(pinned,v).length + " shared G1" : lead[0].whites.length + " white · " + lead[0].wins.length + " G1";
            exitBar.append(exitBtn,make("span","vet-sheet-exit-meta",caption));
            host.append(exitBar);
        }
        const names = make("div","vet-names");
        const single = !pair && !fixed && !ranked;
        const copies = single ? v.outfitRuns.filter(x => x !== v) : [];
        if (!copies.includes(comparing)) comparing = null;
        for (const part of lead) {
            const col = make("div","vet-identity");
            const person = make("div","vet-person");
            const title = make("div",/\S{13}/.test(part.name) ? "vet-long-name" : "");
            const unique = part.sparks.find(f => f.type === 3);
            if (comparing) {
                if (part.outfit) title.append(make("div","vet-edition",part.outfit));
                title.append(make("h3","",part.name));
                if (unique && !pair) title.append(make("div","vet-unique",formatSkillLabel(unique.label)));
            } else {
                const meta = [part.outfit,!inline || !pair ? part.scenario : "",part.protected].filter(Boolean);
                const edition = make("div","vet-edition",meta.join(" · "));
                edition.prepend(make("span","vet-rating",runLabel(part)));
                title.append(edition,make("h3","",part.name));
                if (unique && !pair) {
                    const skill = make("div","vet-unique",formatSkillLabel(unique.label));
                    skill.append(make("span","vet-unique-stars",unique.stars+"★"));
                    title.append(skill);
                }
                title.append(mainSparks(part));
            }
            person.append(title,illustration(part,!pair && !comparing));
            col.append(person);
            if (!comparing) {
                const tags = make("div","vet-tags");
                tags.append(mark(part,"Keep"),mark(part,"Review"));
                if (!fixed) {
                    const pin = button(pair ? "Pin" : "Pin as parent",() => fix(part));
                    pin.dataset.focusKey = "pin-" + part.tid;
                    pin.setAttribute("aria-label","Pin " + part.name + " as parent");
                    tags.append(pin);
                } else if (part === fixed) {
                    if (query?.legacy) tags.append(make("span","","Legacy"));
                    else {
                        const unpin = button("Unpin",() => fix(part));
                        unpin.dataset.focusKey = "pin-" + part.tid;
                        tags.append(unpin);
                    }
                }
                col.append(tags);
            }
            if (copies.length) {
                const toggle = button(comparing ? "Back to lineage" : "Compare copies",() => {
                    compareMain = false;
                    comparing = comparing ? null : v.better || copies[0];
                    renderSheet();
                    if (!inline) get("sheet")?.querySelector(".vet-switch")?.focus({preventScroll:true});
                });
                toggle.classList.add("vet-switch");
                if (comparing) {
                    const tags = make("div","vet-tags vet-compare-tags");
                    tags.append(toggle);
                    col.append(tags);
                } else {
                    col.querySelector(".vet-tags").append(toggle);
                }
            }
            names.append(col);
        }
        const pedigree = make("div","vet-pedigree");
        if (comparing) pedigree.classList.add("vet-comparing");
        pedigree.append(names);
        host.append(pedigree);
        if (comparing) {
            host.append(compareRuns(v,comparing,copies));
            return;
        }
        if (lead.some(x => x.parents.length)) {
            const branches = make("div","vet-branches");
            for (const part of lead) {
                const line = make("div","vet-branch");
                for (const [i,p] of part.parents.entries()) {
                    line.append(ancestor(p,"GP" + (p.position ? p.position / 10 : i + 1)));
                }
                branches.append(line);
            }
            pedigree.append(branches);
        }
        const outcome = make("div","vet-outcome");
        if (target) outcome.append(scoreView(lead,target));
        if (lead.every(part => part.complete && hasSparks(part))) outcome.append(startingGains(lead));
        if (outcome.childElementCount) host.append(outcome);
        const parts = pair ? lead : [lead[0],...lead[0].parents];
        const sources = parts.map(p => new Map((pair ? p.line : p.sparks).map(f => [f.group,f.stars])));
        const groups = pair ? total(lead.map(x => ({sparks:x.line}))) : lead[0].line;
        const factors = make("div","vet-breakdown");
        const table = make("table");
        const heading = table.createTHead().insertRow();
        heading.append(make("th","",pair ? "Combined sparks" : "Lineage sparks"));
        for (const [i,p] of parts.entries()) {
            const th = make("th");
            th.title = p.name;
            th.textContent = pair ? p.name : p === lead[0] ? "Main" : "GP" + (p.position ? p.position / 10 : i);
            if (pair) th.classList.add("vet-pair-col");
            th.setAttribute("aria-label",p.name);
            heading.append(th);
        }
        heading.append(make("th","","Total"));
        const sparkVal = get("spark") ? Number(get("spark").value) : 0;
        const focus = f => query?.groups.has(f.group) || f.group === sparkVal;
        const ordered = [...groups].sort((a,b) => Number(focus(b))-Number(focus(a)));
        const extra = [];
        const body = table.createTBody();
        let whites = 0;
        let prevTier = null;
        for (const f of ordered) {
            const tr = body.insertRow();
            const tier = sparkTier(f);
            if (prevTier !== null && tier !== prevTier) tr.classList.add("is-tier-start");
            prevTier = tier;
            tr.append(make("td","spark-"+f.type,formatSkillLabel(f.label)));
            for (const column of sources) {
                const n = column.get(f.group);
                tr.append(make("td",n ? "" : "vet-absent",n ? n+"★" : "-"));
            }
            tr.append(make("td","",f.stars+"★"));
            if (isWhite(f) && !focus(f) && ++whites > 4) {
                tr.hidden = true;
                extra.push(tr);
            }
        }
        if (groups.length) factors.append(table);
        else factors.textContent = "No sparks recorded";
        if (extra.length) {
            const label = "Show " + extra.length + " more sparks";
            const toggle = button(label,() => {
                const expand = extra[0].hidden;
                for (const tr of extra) tr.hidden = !expand;
                toggle.textContent = expand ? "Show fewer sparks" : label;
                toggle.setAttribute("aria-expanded",String(expand));
            });
            toggle.setAttribute("aria-expanded","false");
            factors.append(toggle);
        }
        host.append(factors);
        const races = pair ? shared(pinned,v) : lead[0].wins;
        const dates = make("dl","vet-races");
        const seenRaces = new Map();
        for (const k of races) {
            const rawName = db.g1[k];
            if (!rawName) continue;
            const label = cleanText(rawName);
            if (!seenRaces.has(label)) seenRaces.set(label, db.dates[rawName] || db.dates[label] || []);
        }
        const titles = [...seenRaces.entries()]
            .sort((a,b) => ((a[1][0] || 999) - (b[1][0] || 999)) || a[0].localeCompare(b[0]));
        for (const [name, turns] of titles) {
            dates.append(make("dt","",name),make("dd","",turns.map(parentFullTurnLabel).join(" · ")));
        }
        const wins = pair ? "Shared G1 wins" : "G1 wins";
        if (titles.length) {
            const details = make("details","vet-win-list");
            details.append(make("summary","field-lbl",wins + " (" + titles.length + ")"),dates);
            host.append(details);
        } else host.append(make("h4","field-lbl",wins + " (0)"));
    }
    function renderPairs(list, spark, min) {
        const candidates = get("error").hidden ? visible.filter(v => v.complete) : [];
        const pairs = [];
        const best = new Map();
        for (let i=0; i<candidates.length; i++) {
            const a = fixed || candidates[i];
            for (let j=fixed ? 0 : i+1; j<candidates.length; j++) {
                const b = candidates[j];
                if (a.id === b.id) continue;
                if (spark && a.sparkStars + b.sparkStars < min) continue;
                const score = pairScore(a,b);
                if (score == null) continue;
                const priority=query?.match(a,b,score);
                let candidate=priority===null ? null : {a,b,score,priority};
                if (query?.directional && !fixed) {
                    const reversed=query.match(b,a,score);
                    const other=reversed===null ? null : {a:b,b:a,score,priority:reversed};
                    if (other && (!candidate || comparePairs(other,candidate)<0)) candidate=other;
                }
                if (!candidate) continue;
                if (allCopies) {
                    pairs.push(candidate);
                } else {
                    const key = Math.min(a.id,b.id) * 10000 + Math.max(a.id,b.id);
                    const other = best.get(key);
                    if (!other || comparePairs(candidate,other)<0) {
                        best.set(key,candidate);
                    }
                }
            }
            if (fixed) break;
        }
        if (!allCopies) pairs.push(...best.values());
        function comparePairs(x,y) {
            return compareUql(x,y) || y.score-x.score || y.a.score+y.b.score-x.a.score-x.b.score;
        }
        pairs.sort(comparePairs);
        const current = pairs.find(p => p.a === pinned && p.b === selected) || pairs[0];
        pinned = current?.a || fixed;
        selected = current?.b;
        get("count").textContent = fmtNum(pairs.length) + (pairs.length === 1 ? " pair" : " pairs");
        const seg = make("div","vet-seg");
        seg.setAttribute("role","group");
        seg.setAttribute("aria-label","Pair copies");
        const bestBtn = button("Best only",() => {
            if (!allCopies) return;
            expanded = null;
            allCopies = false;
            get("list").scrollTop = 0;
            render();
        });
        bestBtn.setAttribute("aria-pressed",String(!allCopies));
        bestBtn.title = "Best copy per character pair";
        const allBtn = button("All copies",() => {
            if (allCopies) return;
            expanded = null;
            allCopies = true;
            get("list").scrollTop = 0;
            render();
        });
        allBtn.setAttribute("aria-pressed",String(allCopies));
        seg.append(bestBtn,allBtn);
        get("context").replaceChildren(seg);
        if (fixed) get("context").prepend(make("span","vet-fixed",fixed.name + " · " + runLabel(fixed)));
        const missing = visible.filter(v => !v.complete).length;
        if (missing) get("notice").textContent = missing + (missing === 1 ? " incomplete record" : " incomplete records") + " excluded. Refresh to sync.";
        if (!pairs.length) {
            if (!get("error").hidden) return;
            list.append(make("p","vet-empty",fixed ? "No matching partner. Unpin or clear filters." : "No valid pairs. Try fewer filters."));
            return;
        }
        let shown = 0;
        const initial = current && (expanded || !compact.matches) ? pairs.indexOf(current)+1 : 0;
        function more() {
            const until = Math.min(pairs.length,Math.max(shown+40,initial));
            for (; shown<until; shown++) {
                const p = pairs[shown];
                const row = button("",() => choose(p.b,p.a));
                row.className = "vet-row vet-duo";
                row.dataset.id = p.a.tid + "-" + p.b.tid;
                row.setAttribute(compact.matches ? "aria-expanded" : "aria-pressed","false");
                for (const parent of [p.a,p.b]) {
                    const runner = make("span","vet-runner");
                    const copy = make("span","vet-copy");
                    copy.append(makeNameNode(parent),mainSparks(parent));
                    runner.append(portrait(parent),copy);
                    row.append(runner,make("span","vet-score",runLabel(parent)));
                }
                row.append(make("span","vet-value",String(p.score)));
                const matches = make("span","vet-match vet-sparks");
                const keys = spark ? [spark] : [...(query?.groups || [])];
                for (const group of keys) {
                    const stars = spark ? p.a.sparkStars + p.b.sparkStars :
                        [p.a,p.b].reduce((n,x) => n+(x.line.find(f => f.group === group)?.stars || 0),0);
                    if (stars && db.factors[group]) matches.append(sparkNode({label:db.factors[group][0],type:db.factors[group][1],stars}));
                }
                if (matches.childElementCount) row.append(matches);
                list.append(row);
            }
            if (until < pairs.length) {
                const next = button("More pairs",() => { next.remove(); more(); });
                list.append(next);
            }
            syncScrollbar();
        }
        more();
    }
    function acceptRoster(data) {
        checked.clear();
        reviewing = false;
        undoKeep = null;
        rosterSession = data.roster_session;
        roster = data.veterans.map(readVeteran);
        uql = uqlEnabled() ? createVeteranUql(db,roster) : null;
        const outfits = new Map();
        const owners = new Map();
        for (const v of roster) {
            if (!outfits.has(v.card)) outfits.set(v.card,[]);
            outfits.get(v.card).push(v);
            for (const f of v.line) {
                if (!owners.has(f.group)) owners.set(f.group,[]);
                owners.get(f.group).push(v);
            }
        }
        for (const runs of outfits.values()) runs.sort((a,b) => b.score-a.score || b.tid-a.tid);
        comparing = null;
        for (const v of roster) {
            const copies = outfits.get(v.card);
            v.outfitRuns = copies;
            v.sameRating = copies.some(x => x !== v && x.score === v.score);
            v.copies = copies.length;
            v.top = copies[0];
            v.rare = v.line.filter(f => owners.get(f.group).length === 1);
            v.cautions = [];
            if (!v.complete || !hasSparks(v) || v.line.some(f => !f.type)) v.cautions.push("Incomplete data");
            if (v.copies === 1) v.cautions.push("Only copy");
            else if (v.score === v.top.score) v.cautions.push("Best rating");
            if (v.stat === 3 || v.apt === 3) v.cautions.push("3★ " + [v.stat === 3 && "stat",v.apt === 3 && "aptitude"].filter(Boolean).join(" & "));
            if (v.blue >= 8 || v.pink >= 8) v.cautions.push(Math.max(v.blue,v.pink) + "★ " + (v.blue >= v.pink ? "blue" : "pink") + " line");
            if (v.rare.length) v.cautions.push("Only source of " + v.rare[0].label + (v.rare.length > 1 ? " +" + (v.rare.length-1) : ""));
            if (v.whiteStars && copies.every(x => x === v || x.whiteStars < v.whiteStars)) v.cautions.push("Best white stars");
            v.better = copies.filter(x => x.score > v.score && x.stat >= v.stat && x.aptGroup === v.aptGroup && x.apt >= v.apt &&
                x.whiteStars >= v.whiteStars && x.whites.length >= v.whites.length && x.blue >= v.blue && x.pink >= v.pink &&
                x.raceBonus >= v.raceBonus && x.wins.length >= v.wins.length && x.complete && hasSparks(x) &&
                v.sparks.every(f => f.type !== 3 || x.sparks.some(g => g.group === f.group && g.stars >= f.stars)))
                .sort((a,b) => b.score-a.score)[0];
        }
        const available = get("spark");
        if (available) {
            const oldSpark = available.value;
            available.length = 1;
            for (const [id,[name]] of Object.entries(db.factors).filter(([key]) => owners.has(Number(key)))
                .sort((a,b) => a[1][1]-b[1][1] || a[1][0].localeCompare(b[1][0]))) {
                available.add(new Option(cleanText(name),id));
            }
            if (owners.has(Number(oldSpark))) available.value = oldSpark;
        }
        const counts = state.session?.account_summary?.counts;
        if (counts) counts.veterans = roster.length;
        lastSummary = state.session?.account_summary;
        selected = roster.find(v => v.key === selected?.key);
        pinned = roster.find(v => v.key === pinned?.key);
        manualPin = roster.find(v => v.key === manualPin?.key);
        if (get("notice")) get("notice").textContent = "";
        render();
    }
    function eligibleForTransfer(v) {
        return !v.protected && v.mark !== "keep" && v !== manualPin && v !== fixed;
    }
    function matchesCleanPreset(v, group) {
        if (group === "spares") return Boolean(v.better && v.better.mark !== "review" && !v.cautions.length);
        if (group === "risk") return v.cautions.length > 0;
        if (group === "weak") return v.stat === 1;
        if (group === "copies") return v.copies >= 2;
        if (group === "review") return v.mark === "review";
        return true;
    }
    function transferWarnings() {
        const remaining = roster.filter(v => !checked.has(v));
        const cards = new Set(remaining.map(v => v.card));
        const sources = new Set(remaining.flatMap(v => v.line.map(f => f.group)));
        const lost = new Set();
        const last = new Set();
        for (const v of checked) {
            if (!cards.has(v.card)) last.add(v.name);
            for (const f of v.line) {
                if (!sources.has(f.group)) lost.add(f.label);
            }
        }
        const describe = items => [...items].slice(0,3).join(", ") + (items.size > 3 ? " +" + (items.size-3) : "");
        const warnings = [];
        if (last.size) warnings.push({tone:"danger", text:"Last outfit copy · " + describe(last)});
        if (lost.size) warnings.push({tone:"danger", text:"Last spark source · " + describe(lost)});
        return warnings;
    }
    function shortlist() {
        const group = get("clean-filter") ? get("clean-filter").value : "";
        if (reviewing || !["spares","weak","review"].includes(group)) return [];
        const kept = new Set([...checked].map(v => v.better).filter(Boolean));
        const sources = new Map();
        const cards = new Map();
        for (const v of roster) {
            if (checked.has(v)) continue;
            cards.set(v.card,(cards.get(v.card) || 0) + 1);
            for (const f of v.line) sources.set(f.group,(sources.get(f.group) || 0) + 1);
        }
        const next = [];
        for (const v of cleanupRows) {
            if (checked.has(v) || kept.has(v)) continue;
            if ((cards.get(v.card) || 0) < 2) continue;
            if (group === "spares") {
                if (!v.better || checked.has(v.better) || next.includes(v.better)) continue;
            } else if (group === "weak") {
                if (!v.complete || v.apt >= 3 || v.blue >= 8 || v.pink >= 8) continue;
                if (v.better && (checked.has(v.better) || next.includes(v.better))) continue;
            } else if (group === "review") {
                if (v.better && (checked.has(v.better) || next.includes(v.better))) continue;
            }
            if (v.line.some(f => (sources.get(f.group) || 0) < 2)) continue;
            next.push(v);
            cards.set(v.card,cards.get(v.card) - 1);
            for (const f of v.line) sources.set(f.group,sources.get(f.group) - 1);
            if (v.better) kept.add(v.better);
            if (next.length === 5) break;
        }
        return next;
    }
    function capacity() {
        const max = Number(state.session?.account_summary?.counts?.veterans_max);
        return roster && max >= roster.length ? max : 0;
    }
    function renderCleanPresets(eligible) {
        const host = get("clean-presets");
        if (!host) return;
        host.hidden = reviewing;
        if (reviewing) return;
        const activeGroup = get("clean-filter") ? get("clean-filter").value : "";
        const focusedPreset = document.activeElement && host.contains(document.activeElement)
            ? document.activeElement.dataset.preset : null;
        const queryEligible = query
            ? eligible.filter(v => {
                const affinity = fixed ? pairScore(fixed,v) : v.scoreLine?.total;
                return Boolean(query.match(v,null,affinity));
            })
            : eligible;
        host.replaceChildren();
        for (const preset of cleanPresets) {
            const count = queryEligible.filter(v => matchesCleanPreset(v,preset.value)).length;
            const active = preset.value === activeGroup;
            const tab = make("button","vet-clean-tab" + (active ? " is-active" : ""));
            tab.type = "button";
            tab.dataset.preset = preset.value;
            tab.setAttribute("role","tab");
            tab.setAttribute("aria-selected",String(active));
            tab.tabIndex = active ? 0 : -1;
            tab.append(make("span","",preset.label),make("span","vet-preset-count",String(count)));
            tab.onclick = () => {
                undoKeep = null;
                if (get("notice")) get("notice").textContent = "";
                get("clean-filter").value = preset.value;
                get("removals").scrollTop = 0;
                render();
                const updated = host.querySelector('[data-preset="' + preset.value + '"]');
                if (updated) updated.focus({preventScroll:true});
            };
            host.append(tab);
        }
        if (focusedPreset !== null) {
            const restored = host.querySelector('[data-preset="' + focusedPreset + '"]');
            if (restored) restored.focus({preventScroll:true});
        }
    }
    function updateTransferButtons() {
        const count = checked.size;
        showCheckedCount();
        const busy = Boolean(state.session?.runner?.running || state.dailies?.running || state.session?.dailies?.running);
        const ids = new Set([...checked].map(x => String(x.tid)));
        const removals = get("removals");
        if (removals) {
            for (const alt of removals.querySelectorAll(".vet-alternative")) {
                const both = ids.has(alt.dataset.copy);
                alt.classList.toggle("both-selected",both);
                const cue = alt.querySelector(".vet-both-selected");
                if (cue) cue.hidden = !both;
            }
        }
        const group = get("clean-filter") ? get("clean-filter").value : "";
        const next = shortlist();
        const batch = get("batch");
        if (batch) {
            batch.hidden = reviewing || !["spares","weak","review"].includes(group) || !next.length;
            batch.textContent = count ? "Add " + next.length : "Select " + next.length;
            batch.onclick = () => {
                undoKeep = null;
                for (const v of next) checked.add(v);
                render();
            };
        }
        const maximum = capacity();
        const free = maximum - roster.length;
        const alerts = count ? transferWarnings() : [];
        if (reviewing && count) {
            const cautioned = [...checked].filter(v => v.cautions.length);
            if (cautioned.length) {
                const detail = cautioned.slice(0,2).map(v => v.name + " (" + v.cautions[0] + ")").join(", ")
                    + (cautioned.length > 2 ? " +" + (cautioned.length - 2) : "");
                alerts.push({tone:"warn", text:"Flagged in selection · " + detail});
            }
        }
        const space = get("space");
        if (space) {
            space.replaceChildren();
            if (count && alerts.length) {
                for (const alert of alerts) {
                    const box = make("div","vet-blast-alert is-" + alert.tone);
                    box.append(make("strong","",alert.text));
                    space.append(box);
                }
            }
        }
        const confirmEl = get("confirm");
        const warningEl = get("warning");
        if (confirmEl) confirmEl.hidden = !reviewing;
        if (warningEl) {
            warningEl.textContent = reviewing
                ? "Permanent transfer · Cannot be undone · " + count + (count === 1 ? " veteran" : " veterans")
                : "";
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
        if (backBtn) backBtn.hidden = !reviewing;
        if (reviewBtn) {
            reviewBtn.hidden = reviewing || !count;
            reviewBtn.disabled = !count || busy || !rosterSession || loading;
            reviewBtn.title = busy ? "Paused while a career is running" : "";
            reviewBtn.textContent = "Review transfer (" + count + ")";
        }
        if (transferBtn) {
            transferBtn.hidden = !reviewing;
            transferBtn.disabled = !count || busy || loading || sending || !rosterSession;
            transferBtn.title = busy ? "Paused while a career is running" : "";
            transferBtn.textContent = sending ? "Transferring…" : "Transfer " + count;
        }
        if (finalBar) {
            finalBar.hidden = unifiedFinal ? (!count && !reviewing) : !reviewing;
            const summaryHost = get("final-summary");
            if (summaryHost) {
                summaryHost.replaceChildren();
                if (count) {
                    const deltaText = maximum > 0
                        ? free + " → " + (free + count) + " free slots"
                        : roster.length + " → " + (roster.length - count) + " veterans";
                    const mainSummary = reviewing ? deltaText : count + " selected · " + deltaText;
                    summaryHost.append(make("span","vet-final-delta",mainSummary));
                    if (!reviewing && alerts.length) {
                        summaryHost.append(make("span","vet-final-warn",alerts.length + (alerts.length === 1 ? " warning" : " warnings")));
                    }
                    const reason = busy ? "Paused during run"
                        : !rosterSession ? "Refresh before transferring"
                        : loading ? "Syncing roster…" : "";
                    if (reason) summaryHost.append(make("span","vet-final-reason",reason));
                }
            }
        }
    }
    function renderCleanup() {
        const section = get("cleanup");
        if (section) section.classList.toggle("is-reviewing",reviewing);
        const list = get("removals");
        const scroll = list.scrollTop;
        const group = get("clean-filter").value;
        const eligible = roster.filter(eligibleForTransfer);
        const protectedCount = roster.length - eligible.length;
        renderCleanPresets(eligible);
        const rows = eligible.filter(v => {
            if (reviewing) return checked.has(v);
            if (!matchesCleanPreset(v,group)) return false;
            if (query) {
                const affinity = fixed ? pairScore(fixed,v) : v.scoreLine?.total;
                v.priority = query.match(v,null,affinity);
                if (!v.priority) return false;
            }
            return true;
        });
        rows.sort((a,b) => (!reviewing && compareUql(a,b)) || (group === "copies" ? a.card-b.card : 0) ||
            a.cautions.length-b.cautions.length || (a.stat||4)-(b.stat||4) || a.apt-b.apt ||
            a.whiteStars-b.whiteStars || a.raceBonus-b.raceBonus || a.score-b.score);
        cleanupRows = rows;
        const eligibleEl = get("eligible");
        if (eligibleEl) {
            if (reviewing) {
                eligibleEl.textContent = rows.length + " selected";
            } else if (!group) {
                const parts = [rows.length + " eligible"];
                if (protectedCount) parts.push(protectedCount + " protected");
                eligibleEl.textContent = parts.join(" · ");
            } else {
                const preset = cleanPresets.find(p => p.value === group);
                const noun = group === "spares"
                    ? (rows.length === 1 ? "weaker copy" : "weaker copies")
                    : (preset ? preset.label.toLowerCase() : "matches");
                const parts = [rows.length + " " + noun, eligible.length + " eligible"];
                if (protectedCount) parts.push(protectedCount + " protected");
                eligibleEl.textContent = parts.join(" · ");
            }
        }
        if (undoKeep) renderUndoNotice();
        else if (!rosterSession && get("notice")) get("notice").textContent = "Refresh before transferring again.";
        list.replaceChildren();
        if (!rows.length && get("error").hidden) {
            list.append(make("p","vet-empty",!eligible.length ? "No eligible veterans." :
                group === "spares" ? "No weaker copies match." : "No matches."));
            if (eligible.length && !query && group) list.append(button("Show all eligible",() => {
                undoKeep = null;
                get("clean-filter").value = "";
                render();
            }));
        }
        for (const v of rows) {
            const row = make("div","vet-clean-row");
            const label = make("label","vet-check");
            const input = make("input");
            input.type = "checkbox";
            input.checked = checked.has(v);
            input.setAttribute("aria-label","Select " + v.name + " " + v.score);
            input.onchange = () => {
                if (input.checked) checked.add(v);
                else checked.delete(v);
                if (reviewing) {
                    if (!checked.size) reviewing = false;
                    render();
                } else updateTransferButtons();
            };
            const identity = make("div","vet-copy");
            const nameEl = make("span","vet-name",v.name);
            if (reviewing) nameEl.append(make("small","vet-transfer-tag","Transfer"));
            identity.append(nameEl,make("small","",runLabel(v) + " · " + v.wins.length + " G1"));
            if (v.outfit) identity.append(make("small","vet-outfit",v.outfit));
            label.append(input,bust(v),identity);
            const data = make("details","vet-clean-info");
            const primary = mainSparks(v);
            primary.append(make("span","vet-white",v.whites.length + " white"));
            const summary = make("summary");
            summary.append(primary);
            const other = v.better || v.outfitRuns.find(x => x !== v);
            if (other) {
                const changes = changesFor(v,other);
                const more = changes.find(f => f.left > f.right) || changes.find(f => f.left === f.right && f.leftCount > f.rightCount);
                const less = changes.find(f => f.left < f.right) || changes.find(f => f.left === f.right && f.leftCount < f.rightCount);
                const brief = make("span","vet-sparks vet-brief");
                for (const f of [more,less].filter(Boolean)) {
                    const item = f.left === f.right ? delta(f.leftCount-f.rightCount,"×") : delta(f.left-f.right,"★");
                    item.prepend(formatSkillLabel(f.label) + " ");
                    brief.append(item);
                }
                if (!changes.length) brief.append(make("span","","Same spark totals"));
                else if (changes.length > brief.childElementCount) brief.append(make("small","", (changes.length-brief.childElementCount) + " more"));
                const alt = make("span","vet-alternative");
                alt.dataset.copy = String(other.tid);
                alt.append(make("span","vet-vs-label","vs " + runLabel(other)));
                const bothTag = make("span","vet-both-selected","also selected");
                bothTag.hidden = !checked.has(other);
                alt.append(bothTag);
                brief.append(alt);
                summary.append(brief);
            }
            if (v.cautions.length) summary.append(make("span","vet-caution",v.cautions.join(" · ")));
            data.append(summary);
            data.ontoggle = () => {
                if (!data.open || data.childElementCount > 1) return;
                if (other) data.append(compareRuns(v,other));
                const line = make("div","vet-sparks");
                for (const f of v.line) line.append(sparkNode(f));
                data.append(make("small","",[v.scenario,v.created,reviewing ? "" : "#" + v.tid].filter(Boolean).join(" · ")),
                    make("span","field-lbl","Lineage"),line);
            };
            row.append(label,data);
            if (!reviewing) row.append(mark(v,"Keep"));
            else if (!v.sameRating) identity.append(make("small","","#" + v.tid));
            list.append(row);
        }
        list.scrollTop = scroll;
        updateTransferButtons();
    }
    async function transfer() {
        if (!reviewing || !cleanup || !checked.size || sending || loading || get("transfer").disabled) return;
        undoKeep = null;
        for (const v of checked) {
            try {
                if (localStorage.getItem(v.key) === "keep") v.mark = "keep";
            } catch (err) {}
            if (!eligibleForTransfer(v)) {
                checked.delete(v);
                reviewing = false;
                render();
                get("notice").textContent = "Selection changed. Review it again.";
                return;
            }
        }
        const veterans = Array.from(checked,v => ({
            trained_chara_id:v.tid, card_id:v.card, rank_score:v.score, create_time:v.created
        }));
        const epoch = generation;
        sending = true;
        $("veterans").inert = true;
        get("notice").textContent = "Transferring and checking roster…";
        get("transfer").disabled = true;
        get("transfer").textContent = "Transferring…";
        try {
            const data = await api("/api/utilities/veterans/transfer","POST",{
                roster_session:rosterSession, confirmed:true, veterans
            },90000);
            if (epoch !== generation) return;
            acceptRoster(data);
            const n = data.transferred.length;
            get("notice").textContent = n === veterans.length ? "Transferred " + n + "." :
                "Transferred " + n + " of " + veterans.length + ". Remaining veterans kept.";
        } catch (error) {
            if (epoch !== generation) return;
            checked.clear();
            reviewing = false;
            rosterSession = null;
            render();
            get("notice").textContent = error.message + " Refresh before retrying.";
        } finally {
            if (epoch === generation) {
                sending = false;
                $("veterans").inert = false;
                if (!$("veterans").hidden) get("notice").scrollIntoView({block:"center"});
            }
        }
    }

    function sparksForRow(v,spark,scope) {
        const pool = scope === "own" ? v.sparks : v.line;
        if (spark) return pool.find(f => f.group === spark && (scope !== "own" || f.type > 2));
        return pool.find(f => f.type > 2 && query?.groups.has(f.group));
    }
    function showCheckedCount() {
        const cleanBtn = get("clean");
        if (cleanBtn) cleanBtn.textContent = checked.size ? "Cleanup (" + checked.size + ")" : "Cleanup";
    }
    function syncSortHeaders(activeCol) {
        const ratingBtn = get("rating");
        const metricBtn = get("metric");
        if (ratingBtn) {
            if ("disabled" in ratingBtn) ratingBtn.disabled = ranked;
            const isRating = !ranked && activeCol === "rating";
            ratingBtn.classList.toggle("is-sorted-desc",isRating && sortDir === "desc");
            ratingBtn.classList.toggle("is-sorted-asc",isRating && sortDir === "asc");
            if (isRating) ratingBtn.setAttribute("aria-sort",sortDir === "asc" ? "ascending" : "descending");
            else ratingBtn.removeAttribute("aria-sort");
        }
        if (metricBtn) {
            if ("disabled" in metricBtn) metricBtn.disabled = ranked;
            const isMetric = !ranked && activeCol === "metric";
            metricBtn.classList.toggle("is-sorted-desc",isMetric && sortDir === "desc");
            metricBtn.classList.toggle("is-sorted-asc",isMetric && sortDir === "asc");
            if (isMetric) metricBtn.setAttribute("aria-sort",sortDir === "asc" ? "ascending" : "descending");
            else metricBtn.removeAttribute("aria-sort");
        }
    }
    function render() {
        dockSheet();
        showCheckedCount();
        const section = $("veterans");
        if (!section) return;
        for (const [key,active] of [["roster",!cleanup && !ranked],["find",ranked],["clean",cleanup]]) {
            const btn = get(key);
            if (btn) {
                btn.classList.toggle("is-active",active);
                btn.setAttribute("aria-pressed",String(active));
            }
        }
        const uqlOn = uqlEnabled();
        const editor = get("editor");
        const code = get("code");
        const sealedTag = get("sealed-tag");
        if (editor && code) {
            editor.hidden = reviewing;
            editor.classList.toggle("is-sealed", !uqlOn);
            editor.setAttribute("aria-disabled", String(!uqlOn));
            code.disabled = !uqlOn;
            code.readOnly = !uqlOn;
            code.tabIndex = uqlOn ? 0 : -1;
            code.setAttribute("aria-disabled", String(!uqlOn));
            if (sealedTag) sealedTag.hidden = uqlOn;
            if (!uqlOn) {
                abortUqlRequest();
                code.value = "";
                code.style.height = "";
                queries.cleanup = queries.pairs = queries.roster = "";
                aiStates.cleanup = aiStates.pairs = aiStates.roster = null;
                uqlNetError = "";
                if (get("hints")) {
                    get("hints").hidden = true;
                    get("hints").replaceChildren();
                }
            }
            code.placeholder = "Prompt bourbonGPT";
        }
        const plan = section.querySelector(".vet-plan");
        const desk = section.querySelector(".vet-desk");
        const tools = section.querySelector(".vet-tools");
        if (plan) plan.hidden = cleanup;
        if (desk) desk.hidden = cleanup;
        if (tools) tools.hidden = cleanup && reviewing;
        if (get("cleanup")) get("cleanup").hidden = !cleanup;
        const cleanFilterTrigger = get("clean-filter")?.nextElementSibling;
        if (cleanFilterTrigger) cleanFilterTrigger.hidden = !cleanup;
        if (get("filter")) get("filter").hidden = cleanup;
        const sortLabel = section.querySelector('.vet-sort-lbl, label[for="vet-sort"], label[for="vet-sort-trigger"]');
        const sortTrigger = get("sort")?.nextElementSibling;
        if (sortTrigger) sortTrigger.hidden = cleanup || ranked;
        if (sortLabel) sortLabel.hidden = cleanup || ranked;
        const maximum = capacity();
        if (get("capacity")) get("capacity").textContent = maximum ? fmtNum(roster.length) + " / " + fmtNum(maximum) : "";
        const maxStars = (get("scope").value === "line" ? 9 : 3) * (ranked && get("spark").value ? 2 : 1);
        const minimum = get("min");
        if (Number(minimum.value) > maxStars) minimum.value = String(maxStars);
        if (minimum.length > maxStars) minimum.length = maxStars;
        for (let n=minimum.length+1; n<=maxStars; n++) minimum.add(new Option(n + "★+",n));
        updatePickers();
        syncFilterButton();
        if (!roster) {
            syncSortHeaders("");
            return;
        }
        const error=get("error");
        query=null;
        error.hidden=true;
        error.textContent="";
        code.removeAttribute("aria-invalid");
        const targetInput=get("target");
        const targetButton=targetInput.nextElementSibling;
        if (targetButton) targetButton.disabled=false;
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
                } catch (e) {
                    aiCompileErr = e.message;
                    if (rawEl && activeAi.tweakOpen) rawEl.setAttribute("aria-invalid", "true");
                    query = {match:()=>null, groups:new Set()};
                }
            } else if (typedVal && !activeAi) {
                try {
                    query = uql.compile(typedVal, targetInput.value);
                    compiledLocally = true;
                } catch (e) {
                    if (looksLikeRawUql(typedVal)) {
                        error.textContent = e.message;
                        error.hidden = false;
                        code.setAttribute("aria-invalid", "true");
                        query = {match:()=>null, groups:new Set()};
                    }
                }
            }
        }
        const promptUnchanged = Boolean(activeAi && typedVal === activeAi.prompt && !activeAi.refusal);
        if (get("stop")) {
            get("stop").hidden = !uqlOn || !uqlBusy;
            get("stop").disabled = !uqlOn;
        }
        if (get("ask")) {
            get("ask").hidden = !uqlOn || uqlBusy || !typedVal || compiledLocally || promptUnchanged;
            get("ask").disabled = !uqlOn || uqlBusy;
        }
        if (get("erase")) {
            get("erase").hidden = !uqlOn || uqlBusy || (!typedVal && !(activeAi && (activeAi.uql || activeAi.tweakOpen)));
            get("erase").disabled = !uqlOn;
        }
        renderUqlBar(aiCompileErr);
        if (query?.target && query.target!==targetInput.value && targetButton) {
            targetButton.dataset.value = "uql:" + query.target;
            targetButton.textContent=cleanText(db.base[query.target] || db.names[query.target]);
            addIcon(targetButton,query.target);
            targetButton.disabled=true;
        }
        const sortHidden = cleanup || ranked || query?.ordered===true;
        if (sortTrigger) sortTrigger.hidden = sortHidden;
        if (sortLabel) sortLabel.hidden = sortHidden;
        if (uqlOn && code.offsetWidth) {
            code.style.height = "auto";
            code.style.height = code.scrollHeight + "px";
        }
        fixed=query?.legacy || manualPin;
        if (!cleanup && fixed && fixed.id===charaId(targetValue())) fixed=null;
        if (fixed) checked.delete(fixed);
        if (cleanup && query) for (const v of roster) v.scoreLine=branchScore(v,charaId(targetValue()));
        if (cleanup) {
            if (!checked.size) reviewing = false;
            if (get("reset")) get("reset").hidden = true;
            renderCleanup();
            return;
        }
        const min = Number(get("min").value);
        const scope = get("scope").value;
        const status = get("status").value;
        const target = charaId(targetValue());
        const sort = get("sort").value;
        const list = get("list");
        const metric = ranked ? "affinity" : ["stars","white","g1"].includes(sort) ? sort : target ? "affinity" : "whites";
        if (get("metric")) get("metric").textContent = {affinity:"Affinity",stars:"Stars",white:"White ★",g1:"G1 wins",whites:"Whites"}[metric];
        const activeSortCol = query?.ordered ? "" : ranked ? "" : metric === sort ? "metric" : sort === "rating" ? "rating" : "";
        list.parentElement.dataset.sort = query?.ordered ? "" : ranked || metric === sort ? "metric" : sort;
        list.parentElement.classList.toggle("vet-ranking",ranked);
        syncSortHeaders(activeSortCol);
        const oldTop = list.scrollTop;
        list.replaceChildren();
        if (manualPin?.id === target && !query?.target) manualPin = null;
        const spark = Number(get("spark").value);
        if (!ranked) pinned = fixed;
        visible = [];
        for (const v of roster) {
            if ((target && v.id === target) || (v !== fixed && v.id === fixed?.id)) continue;
            if (v !== fixed) {
                if (status === "locked" && !v.locked || status === "copies" && v.copies < 2) continue;
                if (["keep","review"].includes(status) && v.mark !== status) continue;
            }
            const sparks = scope === "own" ? v.sparks : v.line;
            const eligible = ranked && spark ? sparks : sparks.filter(f => f.stars >= min);
            v.sparkStars = sparks.find(f => f.group === spark)?.stars || 0;
            v.scoreLine = branchScore(v,target);
            if (v === fixed) continue;
            if ((!ranked || !spark) && min > 1 && !eligible.length) continue;
            if (!ranked && spark && v.sparkStars < min) continue;
            v.stars = sparks.reduce((s,f) => s+f.stars,0);
            visible.push(v);
        }
        if (get("notice")) get("notice").textContent = "";
        const activeFilters = countActiveFilters();
        syncFilterButton();
        if (get("reset")) {
            get("reset").hidden = ranked
                ? (!activeFilters && !fixed && !allCopies)
                : (!activeFilters && !target && !fixed && sort === "rating" && sortDir === "desc");
        }
        if (get("minimum-label")) get("minimum-label").textContent = ranked && spark ? "Pair minimum" : "Minimum";
        if (ranked && !target) {
            get("count").textContent="Choose trainee";
            get("sheet").replaceChildren();
            get("context").replaceChildren();
            syncScrollbar();
            return;
        }
        if (ranked) {
            renderPairs(list,spark,min);
            list.scrollTop = oldTop;
            renderSheet();
            syncScrollbar();
            return;
        }
        get("context").replaceChildren();
        if (fixed) get("context").append(make("span","vet-fixed",fixed.name + " · " + runLabel(fixed)));
        for (const v of visible) v.affinity = fixed ? pairScore(fixed,v) : v.scoreLine?.total;
        if (query) visible=visible.filter(v=>{
            v.priority=query.match(v,null,v.affinity);
            return v.priority!==null;
        });
        const dir = sortDir === "asc" ? -1 : 1;
        visible.sort((a,b) => {
            const priority=compareUql(a,b);
            if (priority) return priority;
            const aAff = a.affinity != null ? a.affinity : -1;
            const bAff = b.affinity != null ? b.affinity : -1;
            if (query?.ordered && a.affinity!==b.affinity) return bAff - aAff;
            if (sort === "name") return a.name.localeCompare(b.name);
            if (sort === "new") return b.tid - a.tid;
            if (sort === "white") return dir * (b.whiteStars - a.whiteStars || b.whites.length - a.whites.length) || b.score - a.score;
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
        get("count").textContent = visible.length === roster.length ? roster.length + " veterans" : visible.length + " of " + roster.length;
        if (!visible.length && get("error").hidden) {
            const emptyMsg = !roster.length
                ? "No veterans. Refresh to sync."
                : (activeAi && activeAi.uql)
                ? "No matching veterans. Tweak to relax or Copy for uma.moe."
                : "No matches. Try fewer filters.";
            list.append(make("p","vet-empty",emptyMsg));
        }
        for (const v of visible) {
            const row = button("",() => choose(v));
            row.className = "vet-row";
            row.dataset.id = String(v.tid);
            const copy = make("div","vet-copy");
            const name = makeNameNode(v);
            const line = make("div","vet-sparks");
            const match = sparksForRow(v,spark,scope);
            for (const f of v.sparks.filter(f => (f.type === 1 || f.type === 2) && f.group !== match?.group)) line.append(sparkNode(f));
            if (match) line.append(sparkNode(match));
            if (compact.matches && metric === "affinity" && !match) line.append(make("span","vet-white",v.whites.length + " white"));
            if (!line.children.length) line.textContent = v.scenario || "No sparks";
            copy.append(name,line);
            const runner = make("div","vet-runner");
            runner.append(bust(v),copy);
            const value = {stars:v.stars,white:v.whiteStars,g1:v.wins.length,affinity:v.affinity,whites:v.whites.length}[metric];
            const stat = make("span","vet-value",value == null ? "N/A" : fmtNum(value));
            if (value == null) stat.title = "Incomplete lineage";
            row.append(runner,family(v),make("span","vet-score",runLabel(v)),stat);
            list.append(row);
        }
        list.scrollTop = oldTop;
        renderSheet();
        syncScrollbar();
    }
    function view(mode) {
        if (sending) return;
        expanded = comparing = null;
        undoKeep = null;
        if (mode === "pairs" && !get("target").value && !(query?.target && !cleanup) && !(uqlEnabled() && /\btarget\s*=/i.test(queries.pairs))) {
            view("roster");
            pendingPairs = true;
            get("target").nextElementSibling?.click();
            return;
        }
        if (cleanup !== (mode === "cleanup")) {
            get("clean-filter").selectedIndex = 0;
            if (mode === "cleanup" && !roster?.some(v => eligibleForTransfer(v) && v.better && v.better.mark !== "review" && !v.cautions.length)) {
                get("clean-filter").value = "";
            }
            if (mode === "cleanup" && roster?.some(v => v.mark === "review" && eligibleForTransfer(v))) {
                get("clean-filter").value = "review";
            }
            filters(false);
        }
        if (uqlEnabled()) {
            abortUqlRequest();
            uqlNetError = "";
            queries[modeName()]=get("code").value;
            if (mode==="pairs" && !get("target").value && query?.target && !queries.pairs) {
                queries.pairs=get("code").value;
                if (aiStates[modeName()]) aiStates.pairs = {...aiStates[modeName()]};
            }
            get("code").value=queries[mode];
        } else {
            queries.cleanup = queries.pairs = queries.roster = "";
            aiStates.cleanup = aiStates.pairs = aiStates.roster = null;
            get("code").value = "";
        }
        cleanup = mode === "cleanup";
        ranked = mode === "pairs";
        reviewing = false;
        selected = null;
        if (get("notice")) get("notice").textContent = "";
        if (get("list")) get("list").scrollTop = 0;
        render();
    }
    function filters(open) {
        const panel = get("filters");
        const btn = get("filter");
        if (panel) panel.hidden = !open;
        if (btn) btn.setAttribute("aria-expanded",String(open));
        syncFilterButton();
    }
    function reset(full = false) {
        expanded = comparing = null;
        undoKeep = null;
        sortDir = "desc";
        if (!full && ranked) {
            allCopies = false;
            pinned = fixed = manualPin = null;
            selected = null;
            query = null;
            abortUqlRequest();
            uqlNetError = "";
            aiStates.pairs = null;
            if (get("code")) get("code").value = queries.pairs = "";
            if (get("uql-raw")) get("uql-raw").value = "";
            if (get("hints")) get("hints").hidden = true;
            for (const id of ["status","scope","min","spark"]) {
                if (get(id)) get(id).selectedIndex = 0;
            }
            if (get("notice")) get("notice").textContent = "";
            if (get("list")) get("list").scrollTop = 0;
            filters(false);
            render();
            return;
        }
        ranked = allCopies = cleanup = reviewing = pendingPairs = false;
        if (!roster) checked.clear();
        selected = pinned = fixed = manualPin = null;
        query=null;
        abortUqlRequest();
        uqlNetError = "";
        aiStates.cleanup = aiStates.pairs = aiStates.roster = null;
        if (get("code")) get("code").value=queries.cleanup=queries.pairs=queries.roster="";
        if (get("uql-raw")) get("uql-raw").value = "";
        if (get("hints")) get("hints").hidden=true;
        for (const id of ["status","target","scope","min","sort","spark"]) {
            if (get(id)) get(id).selectedIndex = 0;
        }
        get("sort")?.querySelector('[value="affinity"]')?.remove();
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
                toggle.setAttribute("aria-expanded","false");
                toggle.focus({preventScroll:true});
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
            const rawEl = get("uql-raw");
            if (rawEl && !rawEl.value.trim() && curAi.originalUql) {
                curAi.uql = curAi.originalUql;
                rawEl.value = curAi.uql;
            }
            curAi.tweakOpen = false;
            render();
            get("uql-tweak-btn")?.focus({preventScroll:true});
            return true;
        }
        const hints = get("hints");
        if (hints && !hints.hidden) {
            hints.hidden = true;
            return true;
        }
        const filterPanel = get("filters");
        if (filterPanel && !filterPanel.hidden) {
            filters(false);
            get("filter")?.focus({preventScroll:true});
            return true;
        }
        if (cleanup && reviewing && !sending) {
            reviewing = false;
            render();
            get("review")?.focus({preventScroll:true});
            return true;
        }
        if (compact.matches && !cleanup && expanded) {
            const prevKey = expanded;
            expanded = comparing = null;
            renderSheet();
            const row = get("list")?.querySelector('[data-id="' + prevKey + '"]');
            if (row) {
                row.focus({preventScroll:true});
                row.scrollIntoView({block:"nearest"});
            }
            return true;
        }
        return false;
    }
    function bindEditor() {
        const code=get("code"), hints=get("hints");
        if (!code || !hints) return;
        let active=-1;
        function suggest() {
            active=-1;
            hints.replaceChildren();
            hints.hidden=true;
            code.removeAttribute("aria-activedescendant");
            if (!uqlEnabled() || !uql || uqlBusy || document.activeElement!==code) return;
            const end=code.selectionStart;
            if (!code.value.trim()) {
                hints.classList.remove("vet-completing");
                function addGroup(title) {
                    hints.append(make("div", "vet-hint-group", title));
                }
                function addChoice(label, onPick, onRemove) {
                    const option = button(label, onPick);
                    option.tabIndex = -1;
                    option.setAttribute("role", "option");
                    option.id = "vet-option-" + hints.querySelectorAll('[role="option"]').length;
                    option.onmousedown = e => e.preventDefault();
                    if (onRemove) {
                        const row = make("div", "vet-hint-row");
                        const del = button("×", e => {
                            e.stopPropagation();
                            onRemove();
                        });
                        del.className = "text-btn vet-hint-del";
                        del.setAttribute("aria-label", "Remove saved query " + label);
                        del.tabIndex = -1;
                        del.onmousedown = e => e.preventDefault();
                        row.append(option, del);
                        hints.append(row);
                    } else {
                        hints.append(option);
                    }
                }
                if (savedQueries.length) {
                    addGroup("Saved");
                    for (const item of savedQueries) {
                        addChoice(item.text, () => {
                            const mode = modeName();
                            uqlNetError = "";
                            if (item.uql && item.uql !== item.text) {
                                aiStates[mode] = {
                                    prompt: item.text,
                                    uql: item.uql,
                                    originalUql: item.uql,
                                    refusal: false,
                                    answer: "",
                                    cached: true,
                                    wasCached: true,
                                    tweakOpen: false,
                                };
                                code.value = item.text;
                                queries[mode] = item.text;
                                const rawEl = get("uql-raw");
                                if (rawEl) rawEl.value = item.uql;
                                hints.hidden = true;
                                render();
                            } else {
                                aiStates[mode] = null;
                                code.value = item.uql || item.text;
                                code.oninput();
                                hints.hidden = true;
                            }
                        }, () => {
                            const key = String(item.uql || item.text || "").toLowerCase();
                            savedQueries = savedQueries.filter(s => String(s.uql || s.text || "").toLowerCase() !== key);
                            persistSavedQueries();
                            suggest();
                        });
                    }
                }
                hints.hidden = !hints.childElementCount;
                return;
            }
        }
        code.onfocus=code.onclick=()=>{
            if (!uqlEnabled()) {
                code.blur();
                hints.hidden=true;
                return;
            }
            suggest();
        };
        code.onkeyup=e=>{ if (uqlEnabled() && ["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) suggest(); };
        code.onblur=()=>{ hints.hidden=true; };
        code.onbeforeinput=e=>{
            if (!uqlEnabled()) {
                e.preventDefault();
                code.value="";
            }
        };
        code.onkeydown=e=>{
            if (!uqlEnabled()) {
                e.preventDefault();
                code.value="";
                hints.hidden=true;
                return;
            }
            if (e.isComposing) return;
            if (e.key==="Escape") {
                if (uqlBusy) { abortUqlRequest(); render(); return; }
                hints.hidden=true;
                return;
            }
            const choices=hints.querySelectorAll('[role="option"]');
            if (e.key==="Enter" && !e.shiftKey) {
                e.preventDefault();
                if (!hints.hidden && active>=0 && choices[active]) {
                    choices[active].click();
                    return;
                }
                const raw=code.value.trim();
                if (!raw) { code.blur(); return; }
                const curAi = aiStates[modeName()];
                if (curAi && curAi.uql && !curAi.refusal && raw === curAi.prompt) {
                    hints.hidden=true;
                    code.blur();
                    return;
                }
                let localOk = false;
                if (!curAi) {
                    try {
                        uql.compile(raw, get("target") ? get("target").value : "");
                        localOk = true;
                    } catch (err) {
                        localOk = false;
                    }
                }
                if (localOk) {
                    hints.hidden=true;
                    code.blur();
                } else {
                    hints.hidden=true;
                    translateUql(raw, "");
                }
                return;
            }
            if (hints.hidden || !choices.length || !["ArrowUp","ArrowDown"].includes(e.key)) return;
            e.preventDefault();
            if (active>=0 && choices[active]) choices[active].setAttribute("aria-selected","false");
            active=(active+(e.key==="ArrowDown" ? 1 : active<0 ? 0 : -1)+choices.length)%choices.length;
            choices[active].setAttribute("aria-selected","true");
            code.setAttribute("aria-activedescendant",choices[active].id);
            choices[active].scrollIntoView({block:"nearest"});
        };
        code.oninput=()=>{
            if (!uqlEnabled()) {
                code.value="";
                hints.hidden=true;
                hints.replaceChildren();
                return;
            }
            const mode = modeName();
            const curAi = aiStates[mode];
            uqlNetError = "";
            if (curAi && !code.value.trim()) {
                aiStates[mode] = null;
            } else if (curAi && curAi.refusal && code.value.trim() !== curAi.prompt) {
                aiStates[mode] = null;
            }
            queries[mode] = code.value;
            selected=expanded=comparing=null;
            get("list").scrollTop=get("removals").scrollTop=0;
            render();
            suggest();
        };
        const rawEl = get("uql-raw");
        if (rawEl) {
            rawEl.oninput=()=>{
                const ai = aiStates[modeName()];
                if (!ai || !uqlEnabled()) return;
                uqlNetError = "";
                ai.uql = rawEl.value.trim();
                ai.cached = Boolean(ai.wasCached && ai.uql === ai.originalUql);
                selected=expanded=comparing=null;
                get("list").scrollTop=get("removals").scrollTop=0;
                resizeUqlRaw();
                render();
            };
            rawEl.onkeydown=e=>{
                if (e.isComposing) return;
                if (e.key === "Escape") {
                    e.preventDefault();
                    const ai = aiStates[modeName()];
                    if (ai) {
                        if (!rawEl.value.trim() && ai.originalUql) {
                            ai.uql = ai.originalUql;
                            rawEl.value = ai.uql;
                        }
                        ai.tweakOpen = false;
                        render();
                    }
                    get("uql-tweak-btn")?.focus({preventScroll:true});
                    return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    rawEl.blur();
                }
            };
        }
        if (get("ask")) {
            get("ask").onclick=()=>{
                if (!uqlEnabled() || uqlBusy) return;
                const raw = code.value.trim();
                if (!raw) return;
                hints.hidden = true;
                translateUql(raw, "");
            };
        }
        if (get("stop")) {
            get("stop").onclick=()=>{
                abortUqlRequest();
                render();
            };
        }
        if (get("erase")) {
            get("erase").onclick=()=>{
                abortUqlRequest();
                uqlNetError = "";
                aiStates[modeName()] = null;
                if (!uqlEnabled()) {
                    code.value="";
                    hints.hidden=true;
                    return;
                }
                code.value="";
                code.oninput();
                code.focus();
                hints.hidden=true;
            };
        }
        if (get("uql-tweak-btn")) {
            get("uql-tweak-btn").onclick=()=>{
                const ai = aiStates[modeName()];
                if (!ai || (!ai.uql && !ai.tweakOpen) || uqlBusy) return;
                const rawInput = get("uql-raw");
                if (ai.tweakOpen) {
                    const edited = rawInput ? rawInput.value.trim() : ai.uql;
                    if (edited) ai.uql = edited;
                    else if (ai.originalUql) ai.uql = ai.originalUql;
                    ai.cached = Boolean(ai.wasCached && ai.uql === ai.originalUql);
                    ai.tweakOpen = false;
                } else {
                    ai.tweakOpen = true;
                    if (rawInput) rawInput.value = ai.uql;
                }
                render();
                if (ai.tweakOpen && rawInput) {
                    resizeUqlRaw();
                    rawInput.focus();
                    rawInput.setSelectionRange(rawInput.value.length, rawInput.value.length);
                }
            };
        }
        if (get("uql-copy-btn")) {
            get("uql-copy-btn").onclick=async ()=>{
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
            get("uql-pin-btn").onclick=()=>{
                toggleSaveCurrent();
            };
        }
    }
    function bind() {
        compact.addEventListener("change", () => {
            expanded = null;
            if (!cleanup && roster) render();
            syncScrollbar();
        });
        narrowPhone.addEventListener("change", () => {
            updatePickers();
        });
        window.addEventListener("resize", syncScrollbar);
        document.addEventListener("pointerdown", event => {
            const section = $("veterans");
            if (!section || section.hidden) return;
            for (const picker of section.querySelectorAll(".vet-siblings:not([hidden])")) {
                const toggle = picker.parentElement?.querySelector('.vet-alt button[aria-expanded="true"]');
                if (!picker.contains(event.target) && (!toggle || !toggle.contains(event.target))) {
                    picker.hidden = true;
                    if (toggle) toggle.setAttribute("aria-expanded","false");
                }
            }
        });
        render();
        if (get("filter")) get("filter").onclick = () => filters(get("filters").hidden);
        if (get("reset")) get("reset").onclick = () => reset(false);
        if (get("roster")) get("roster").onclick = () => view("roster");
        if (get("find")) get("find").onclick = () => view("pairs");
        if (get("clean")) get("clean").onclick = () => view("cleanup");
        if ($("daily-picker")) $("daily-picker").addEventListener("close", () => { pendingPairs = false; });
        if (get("clean-filter")) {
            get("clean-filter").onchange = () => {
                undoKeep = null;
                if (get("notice")) get("notice").textContent = "";
                get("removals").scrollTop = 0;
                render();
            };
        }
        const presetsHost = get("clean-presets");
        if (presetsHost) {
            presetsHost.onkeydown = event => {
                const tabs = [...presetsHost.querySelectorAll('[role="tab"]')];
                const idx = tabs.indexOf(document.activeElement);
                if (idx < 0 || !tabs.length) return;
                let nextIdx = -1;
                if (event.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
                else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
                else if (event.key === "Home") nextIdx = 0;
                else if (event.key === "End") nextIdx = tabs.length - 1;
                if (nextIdx >= 0) {
                    event.preventDefault();
                    tabs[nextIdx].click();
                }
            };
        }
        const ratingBtn = get("rating");
        if (ratingBtn) {
            ratingBtn.onclick = () => {
                if (ranked || cleanup || !roster) return;
                const sortEl = get("sort");
                if (sortEl.value === "rating") sortDir = sortDir === "desc" ? "asc" : "desc";
                else {
                    sortEl.value = "rating";
                    sortDir = "desc";
                }
                get("list").scrollTop = 0;
                selected = expanded = comparing = null;
                render();
            };
        }
        const metricBtn = get("metric");
        if (metricBtn) {
            metricBtn.onclick = () => {
                if (ranked || cleanup || !roster) return;
                const sortEl = get("sort");
                if (["stars","white","g1","affinity"].includes(sortEl.value)) {
                    sortDir = sortDir === "desc" ? "asc" : "desc";
                } else {
                    sortEl.value = targetValue() && sortEl.querySelector('[value="affinity"]') ? "affinity" : "white";
                    sortDir = "desc";
                }
                get("list").scrollTop = 0;
                selected = expanded = comparing = null;
                render();
            };
        }
        if (get("review")) {
            get("review").onclick = () => {
                undoKeep = null;
                if (get("notice")) get("notice").textContent = "";
                reviewing = true;
                get("removals").scrollTop = 0;
                render();
                get("cleanup").scrollIntoView({block:"start"});
            };
        }
        if (get("back")) {
            get("back").onclick = () => {
                reviewing = false;
                render();
            };
        }
        if (get("cancel")) {
            get("cancel").onclick = () => {
                undoKeep = null;
                if (!reviewing || get("back")) checked.clear();
                reviewing = false;
                render();
            };
        }
        if (get("transfer")) get("transfer").onclick = transfer;
        bindEditor();
        for (const id of ["sort","scope","min","status","target","spark"]) {
            const el = get(id);
            if (!el) continue;
            el.onchange = () => {
                if (id === "sort") sortDir = "desc";
                if (id === "target") {
                    allCopies = false;
                    sortDir = "desc";
                    const openPairs = !!el.value && (ranked || pendingPairs);
                    if (openPairs !== ranked) {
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
                    const sort = get("sort");
                    sort.querySelector('[value="affinity"]')?.remove();
                    if (el.value) {
                        sort.add(new Option("Affinity","affinity"));
                        sort.value = "affinity";
                    }
                }
                get("list").scrollTop = 0;
                selected = expanded = comparing = null;
                render();
            };
        }
    }
    function clear() {
        dockSheet();
        expanded = null;
        undoKeep = null;
        sortDir = "desc";
        generation++;
        sending = false;
        if ($("veterans")) $("veterans").inert = false;
        if (get("removals")) get("removals").replaceChildren();
        rosterSession = null;
        uql = null;
        roster = pinned = selected = lastSummary = null;
        visible = cleanupRows = [];
        if (get("capacity")) get("capacity").textContent = "";
        if (get("spark")) get("spark").length = 1;
        if (get("space")) get("space").replaceChildren();
        loading = false;
        if (get("sheet")) get("sheet").replaceChildren();
        if (get("list")) get("list").replaceChildren();
        reset(true);
    }
    async function load(fresh = false) {
        if (fresh && isRunLocked()) return;
        const summary = state.session?.account_summary;
        if (sending || loading) return;
        if (roster && !fresh && lastSummary === summary) {
            if (cleanup) updateTransferButtons();
            return;
        }
        const epoch = ++generation;
        loading = true;
        if (get("notice")) get("notice").textContent = "Loading veterans…";
        try {
            const [data, catalog] = await Promise.all([api("/api/utilities/veterans" + (fresh ? "?fresh=1" : "")), db || api("/data/lineage.json")]);
            if (epoch !== generation) return;
            if (summary !== state.session?.account_summary) {
                loading = false;
                return load();
            }
            if (!fresh && roster && data.roster_session === rosterSession && roster.length === data.veterans.length &&
                roster.every((v,i) => JSON.stringify(v.raw) === JSON.stringify(data.veterans[i]))) {
                lastSummary = summary;
                if (get("notice")) get("notice").textContent = "";
                return;
            }
            if (!db) {
                db = catalog;
                for (const [id,name] of Object.entries(db.base).sort((a,b) => a[1].localeCompare(b[1]))) {
                    get("target").add(new Option(cleanText(name),id));
                    for (const card of Object.keys(db.aptitudes)) {
                        if (card.length > 4 && charaId(card) === Number(id)) get("target").add(new Option(cleanText(db.names[card]),card));
                    }
                }
            }
            acceptRoster(data);
        } catch (e) {
            if (epoch === generation && get("notice")) get("notice").textContent = "Couldn’t load veterans. " + e.message;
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
    return {bind,load,clear,addIcon,dismiss,syncRunLock};
})();

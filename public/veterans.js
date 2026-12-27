const veteranDesk = (() => {
    let db, roster, selected, pinned, generation = 0, loading = false;
    let visible = [], lastSummary, ranked = false, fixed = null, allCopies = false;
    let cleanup = false, reviewing = false, sending = false, pendingPairs = false, rosterSession;
    let uql, query, useUql = false, manualPin = null;
    const queries = {cleanup:"",roster:"",pairs:""};
    const modeName = () => cleanup ? "cleanup" : ranked ? "pairs" : "roster";
    const targetValue = () => query?.target || get("target").value;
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
    const sumStars = sparks => sparks.reduce((s,f) => s+f.stars,0);
    const scenarios = {1: "URA Finale", 2: "Unity Cup", 3: "Grand Live", 4: "Trackblazer", 5: "Grand Masters"};
    const get = key => $("vet-" + key);
    const button = (text, action) => {
        const b = make("button", "text-btn", text);
        b.type = "button";
        b.onclick = action;
        return b;
    };

    const searchTerms = () => useUql ? [] : get("query").value.toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
    const hasSparks = v => [v,...v.parents].every(p => [1,2].every(type =>
        p.sparks.some(f => f.type === type && f.stars >= 1 && f.stars <= 3)));

    function branch(raw) {
        const id = Math.floor(raw.card_id / 100);
        const name = db.base[id] || db.names[raw.card_id] || "Unknown Uma";
        const ids = raw.factor_id_array?.length ? raw.factor_id_array : (raw.factor_info_array || []).map(f => f.factor_id);
        const sparks = ids.map(Number).filter(Boolean).map(code => {
            const group = Math.floor(code / 100);
            const [label, type] = db.factors[group] || ["Spark " + group, 0];
            return {group, label, type, stars: code % 100};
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
        v.protected = raw.protected || (v.locked ? "Locked" : "");
        v.created = raw.create_time;
        v.stat = v.sparks.find(f => f.type === 1)?.stars || 0;
        const aptitude = v.sparks.find(f => f.type === 2);
        v.apt = aptitude?.stars || 0;
        v.aptGroup = aptitude?.group;
        v.scenario = scenarios[raw.scenario_id] || "";
        v.outfit = (db.names[v.card] || "").match(/^\[(.*?)\]/)?.[1] || "";
        v.key = ["sweepy.veteran", v.tid, v.card, v.score, raw.create_time || ""].join(".");
        try { v.mark = localStorage.getItem(v.key) || ""; } catch { v.mark = ""; }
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
        const caption = make("div");
        caption.append(make("span","field-lbl",b ? "Affinity" : "Parent affinity"),make("strong","",String(score)));
        const label = make("div","vet-equation");
        label.append(make("span","",db.base[target]));
        top.append(caption,label);
        details.append(top);
        const table = make("table");
        const row = (label,base,races,cls="") => {
            const tr = make("tr",cls);
            tr.append(make("td","",label),make("td","",String(base)),make("td","",String(races)),make("td","",String(base+races)));
            table.append(tr);
        };
        const header = make("tr");
        for (const name of ["Relationship","Base","G1","Total"]) header.append(make("th","",name));
        table.append(header);
        for (const part of lead) {
            row(part.name,part.scoreLine.direct,0,"vet-direct");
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
            const label = select.getAttribute("aria-label") || select.parentElement.firstChild.textContent;
            const value = select.selectedOptions[0].textContent;
            trigger.setAttribute("aria-label", label + ", " + value);
            trigger.textContent = value;
            if (select.id === "vet-target" && select.value) addIcon(trigger, select.value);
        }
    }
    function sparkNode(f) {
        const el = make("span", "spark spark-" + f.type, f.label);
        el.append(make("b", "", f.stars + "★"));
        return el;
    }
    function mark(v, label) {
        const key = label.toLowerCase();
        const b = button(label, () => {
            v.mark = v.mark === key ? "" : key;
            if (v.mark === "keep") checked.delete(v);
            try {
                if (v.mark) localStorage.setItem(v.key, v.mark);
                else localStorage.removeItem(v.key);
            } catch {
                render();
                get("notice").textContent = "Storage unavailable. Marks last until reload.";
                return;
            }
            render();
        });
        b.setAttribute("aria-pressed", String(v.mark === key));
        b.title = "Mark on this device only";
        return b;
    }
    function showSelection() {
        const sheet = get("sheet");
        if (matchMedia("(max-width: 800px)").matches || sheet.getBoundingClientRect().top < 52) {
            sheet.scrollIntoView({block:"start"});
        }
    }
    function choose(v, first) {
        if (ranked) pinned = first;
        selected = v;
        const key = ranked ? pinned.tid + "-" + v.tid : String(v.tid);
        for (const row of get("list").children) row.setAttribute("aria-pressed", String(row.dataset.id === key));
        renderSheet();
        showSelection();
    }
    function fix(part) {
        manualPin = fixed = pinned = fixed === part ? null : part;
        if (fixed) checked.delete(fixed);
        selected = null;
        get("list").scrollTop = 0;
        render();
        if (matchMedia("(max-width: 800px)").matches) get(useUql ? "code" : "query").scrollIntoView({block:"center"});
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
        for (const [label,points] of stats) gains.append(make("span","spark-1",label + " +" + points));
        const combined = total(members);
        for (const f of combined.filter(f => f.type === 2)) {
            const node = sparkNode(f);
            if (grades?.[f.group]) {
                const base = grades[f.group];
                const start = Math.min(7,base + Math.min(4,Math.ceil(f.stars/3)));
                if (start > base) node.append(make("strong","",APT_GRADES[base] + " → " + APT_GRADES[start]));
            }
            pink.append(node);
        }
        if (gains.childNodes.length || pink.childNodes.length) {
            box.append(make("span","field-lbl",lead.length === 2 ? "Career start" : "From this lineage"),gains,pink);
        }
        return box;
    }
    function renderSheet() {
        const host = get("sheet");
        host.replaceChildren();
        const v = selected;
        if (!v && !pinned) return;
        const target = charaId(targetValue());
        const pair = pinned && v && pinned !== v;
        const lead = pair ? [pinned, v] : [v || pinned];
        const head = make("div", "vet-actions");
        const back = button(ranked ? "↑ Pairs" : "↑ Roster", () => get(useUql ? "code" : "query").scrollIntoView({block:"center"}));
        back.classList.add("vet-back");
        head.append(back, make("span", "field-lbl", pair ? "Comparison" : fixed ? "Pick another" : "Lineage"));
        if (query?.legacy) head.append(make("span","sec-meta","Legacy · " + fixed.name));
        else if (fixed) head.append(button("Unpin " + fixed.name, () => fix(fixed)));
        else if (!pair) head.append(button("Pin to compare", () => fix(v)));
        host.append(head);
        if (target) host.append(scoreView(lead,target));
        const names = make("div", "vet-names");
        for (const part of lead) {
            const col = make("div", "vet-identity");
            const identity = make("h3", "", part.name);
            const tags = make("div", "vet-tags");
            tags.append(make("span", "", fmtNum(part.score)), mark(part, "Keep"), mark(part, "Review"));
            if (pair && !fixed) {
                const pin = button("Pin", () => fix(part));
                pin.setAttribute("aria-label","Pin " + part.name);
                tags.append(pin);
            }
            col.append(identity, make("span", "vet-edition", [part.outfit,part.scenario,part.locked ? "Locked" : ""].filter(Boolean).join(" · ")), tags);
            names.append(col);
        }
        host.append(names);
        if (lead.every(part => part.complete && hasSparks(part)) && (!pair || pinned.id !== v.id)) host.append(startingGains(lead));
        if (pair && !target) {
            host.append(make("p","vet-pair-info", pinned.id === v.id ? "Same character. Choose a different Uma for a parent pair." :
                shared(pinned,v).length + " shared G1 wins"));
        }
        const branches = make("div","vet-branches");
        for (const x of lead) {
            const line = make("div","vet-line");
            for (const member of [x,...x.parents]) {
                const row = make("div","vet-ancestor");
                const copy = make("div");
                copy.append(make("span","",member.name));
                const sparks = make("div","vet-sparks");
                for (const f of member.sparks.filter(f => f.type <= 2)) sparks.append(sparkNode(f));
                if (!sparks.children.length) sparks.textContent = "No stat or aptitude sparks";
                copy.append(sparks);
                row.append(portrait(member),copy);
                line.append(row);
            }
            branches.append(line);
        }
        host.append(branches);
        const factors = make("div","vet-sparks vet-all");
        const terms = searchTerms();
        const extra = [];
        function foldSpark(f, row) {
            if (isWhite(f) && !query?.groups.has(f.group) && f.group !== Number(get("spark").value) && !terms.some(t => f.label.toLowerCase().includes(t))) {
                extra.push(row);
            }
        }
        if (pair) {
            const groups = total(lead.map(x => ({sparks: x.line})));
            if (groups.length) {
                factors.className = "vet-breakdown";
                const heading = make("tr");
                for (const label of ["Spark", pinned.name, v.name, "Total"]) heading.append(make("th","",label));
                const table = make("table");
                table.append(heading);
                for (const f of groups) {
                    const row = make("tr");
                    row.append(make("td","spark-" + f.type,f.label));
                    for (const part of lead) {
                        const spark = part.line.find(x => x.group === f.group);
                        row.append(make("td","",spark ? spark.stars + "★" : "–"));
                    }
                    row.append(make("td","",f.stars + "★"));
                    foldSpark(f,row);
                    table.append(row);
                }
                factors.append(table);
            }
        } else {
            for (const f of lead[0].line) {
                const node = sparkNode(f);
                foldSpark(f,node);
                factors.append(node);
            }
        }
        if (extra.length > 5) {
            const label = "Show " + extra.length + " more sparks";
            const toggle = button(label, () => {
                const expand = extra[0].hidden;
                for (const row of extra) row.hidden = !expand;
                toggle.textContent = expand ? "Show fewer sparks" : label;
                toggle.setAttribute("aria-expanded",String(expand));
            });
            for (const row of extra) row.hidden = true;
            toggle.setAttribute("aria-expanded","false");
            factors.append(toggle);
        }
        const races = pair ? shared(pinned,v) : lead[0].wins;
        const dates = make("dl","vet-races");
        const titles = [...new Set(races.map(k => db.g1[k]))];
        titles.sort((a,b) => db.dates[a][0] - db.dates[b][0]);
        for (const name of titles) {
            dates.append(make("dt","",name),make("dd","",db.dates[name].map(parentFullTurnLabel).join(" · ")));
        }
        host.append(make("h4","field-lbl",pair ? "Combined sparks" : "Lineage sparks"), factors);
        const wins = pair ? "Shared G1 wins" : "G1 wins";
        if (titles.length) {
            const details = make("details","vet-win-list");
            details.append(make("summary","field-lbl",wins + " (" + titles.length + ")"),dates);
            details.open = titles.some(name => terms.some(t => name.toLowerCase().includes(t)));
            host.append(details);
        } else host.append(make("h4","field-lbl",wins + " (0)"));
        if (!factors.children.length) factors.textContent = "No sparks recorded";
    }
    function renderPairs(list, terms, spark, min) {
        const candidates = get("error").hidden ? visible.filter(v => v.complete) : [];
        const pairs = [];
        const best = new Map();
        for (let i=0; i<candidates.length; i++) {
            const a = fixed || candidates[i];
            for (let j=fixed ? 0 : i+1; j<candidates.length; j++) {
                const b = candidates[j];
                if (a.id === b.id) continue;
                if (!terms.every(term => a.search.includes(term) || b.search.includes(term))) continue;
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
        const toggle = button(allCopies ? "Best per duo" : "All copies", () => {
            allCopies = !allCopies;
            get("list").scrollTop = 0;
            render();
        });
        get("context").replaceChildren(toggle);
        const missing = visible.filter(v => !v.complete).length;
        if (missing) get("notice").textContent = missing + (missing === 1 ? " incomplete record" : " incomplete records") + " excluded. Refresh to sync.";
        if (!pairs.length) {
            if (!get("error").hidden) return;
            list.append(make("p","vet-empty",fixed ? "No matching partner. Unpin or clear filters." : "Choose two different Umas. Try fewer filters."));
            return;
        }
        let shown = 0;
        function more() {
            const until = Math.min(pairs.length,shown+40);
            for (; shown<until; shown++) {
                const p = pairs[shown];
                const row = button("",() => choose(p.b,p.a));
                row.className = "vet-row vet-duo";
                row.dataset.id = p.a.tid + "-" + p.b.tid;
                row.setAttribute("aria-pressed",String(p === current));
                const faces = make("div","vet-faces");
                faces.append(portrait(p.a),portrait(p.b));
                const copy = make("div","vet-copy");
                for (const parent of [p.a,p.b]) {
                    const name = make("span","vet-name",parent.name);
                    name.append(make("small","",fmtNum(parent.score)));
                    copy.append(name);
                }
                const score = make("strong","vet-duo-score",String(p.score));
                if (spark) score.append(make("small","spark-" + db.factors[spark][1],db.factors[spark][0] + " " + (p.a.sparkStars+p.b.sparkStars) + "★"));
                row.append(faces,copy,score);
                list.append(row);
            }
            if (until < pairs.length) {
                const next = button("More pairs",() => { next.remove(); more(); });
                list.append(next);
            }
        }
        more();
    }
    function acceptRoster(data) {
        checked.clear();
        reviewing = false;
        rosterSession = data.roster_session;
        roster = data.veterans.map(readVeteran);
        uql = createVeteranUql(db,roster);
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
        for (const v of roster) {
            const copies = outfits.get(v.card);
            v.copies = copies.length;
            v.top = copies.reduce((best,x) => x.score > best.score ? x : best);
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
        const oldSpark = available.value;
        available.length = 1;
        for (const [id,[name]] of Object.entries(db.factors).filter(([key]) => owners.has(Number(key)))
            .sort((a,b) => a[1][1]-b[1][1] || a[1][0].localeCompare(b[1][0]))) {
            available.add(new Option(name,id));
        }
        if (owners.has(Number(oldSpark))) available.value = oldSpark;
        const counts = state.session?.account_summary?.counts;
        if (counts) counts.veterans = roster.length;
        lastSummary = state.session?.account_summary;
        selected = roster.find(v => v.key === selected?.key);
        pinned = roster.find(v => v.key === pinned?.key);
        manualPin = roster.find(v => v.key === manualPin?.key);
        get("notice").textContent = "";
        render();
    }
    function eligibleForTransfer(v) {
        return !v.protected && v.mark !== "keep" && v !== manualPin && v !== fixed;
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
        if (last.size) warnings.push("Last outfit copy · " + describe(last));
        if (lost.size) warnings.push("Last spark source · " + describe(lost));
        return warnings;
    }
    function shortlist() {
        if (reviewing || get("clean-filter").value !== "spares") return [];
        const kept = new Set([...checked].map(v => v.better));
        const sources = new Map();
        for (const v of roster) {
            if (!checked.has(v)) for (const f of v.line) sources.set(f.group,(sources.get(f.group) || 0)+1);
        }
        const next = [];
        for (const v of cleanupRows) {
            if (checked.has(v) || !v.better || checked.has(v.better) || kept.has(v) || next.includes(v.better)) continue;
            if (v.line.some(f => sources.get(f.group) < 2)) continue;
            next.push(v);
            for (const f of v.line) sources.set(f.group,sources.get(f.group)-1);
            kept.add(v.better);
            if (next.length === 5) break;
        }
        return next;
    }
    function capacity() {
        const max = Number(state.session?.account_summary?.counts?.veterans_max);
        return roster && max >= roster.length ? max : 0;
    }
    function updateTransferButtons() {
        const count = checked.size;
        showCheckedCount();
        const busy = state.session?.runner?.running || state.dailies?.running || state.session?.dailies?.running;
        const next = shortlist();
        const batch = get("batch");
        batch.hidden = reviewing || get("clean-filter").value !== "spares" || !next.length;
        batch.textContent = count ? "Add " + next.length : "Select " + next.length;
        batch.onclick = () => {
            for (const v of next) checked.add(v);
            render();
        };
        const maximum = capacity();
        const space = get("space");
        const free = maximum - roster.length;
        space.replaceChildren();
        if (maximum > 0) space.append(make("span","",count ? free + " → " + (free+count) + " free slots" : free + " free slots"));
        else if (count) space.append(make("span","",roster.length + " → " + (roster.length-count) + " veterans"));
        if (!reviewing) space.append(make("span","", (roster.length - roster.filter(eligibleForTransfer).length) + " protected"));
        if (count) {
            for (const message of transferWarnings()) space.append(make("strong","",message));
        }
        get("cancel").textContent = reviewing ? "Back" : "Clear";
        get("cancel").hidden = !reviewing && !count;
        get("review").hidden = reviewing;
        get("review").disabled = !count || !rosterSession || loading;
        get("review").textContent = "Review (" + count + ")";
        get("confirm").hidden = !reviewing || !busy;
        get("final").hidden = !reviewing;
        get("warning").textContent = "Run in progress";
        get("transfer").disabled = !count || busy || loading || sending || !rosterSession;
        get("transfer").textContent = "Transfer " + count;
    }
    function renderCleanup(terms) {
        const list = get("removals");
        const scroll = list.scrollTop;
        const group = get("clean-filter").value;
        const eligible = roster.filter(eligibleForTransfer);
        const rows = eligible.filter(v => {
            if (reviewing) return checked.has(v);
            if (group === "spares" && (!v.better || v.better.mark === "review" || v.cautions.length)) return false;
            if (group === "risk" && !v.cautions.length) return false;
            if (group === "weak" && v.stat !== 1 || group === "copies" && v.copies < 2 || group === "review" && v.mark !== "review") return false;
            if (query) {
                const affinity = fixed ? pairScore(fixed,v) : v.scoreLine?.total;
                v.priority = query.match(v,null,affinity);
                if (!v.priority) return false;
            }
            const pool = [v.name,v.outfit,v.score,fmtNum(v.score),...v.wins.map(k => db.g1[k]),...v.line.map(f => f.label)].join(" ").toLowerCase();
            return terms.every(t => pool.includes(t));
        });
        rows.sort((a,b) => (!reviewing && compareUql(a,b)) || (group === "copies" ? a.card-b.card : 0) ||
            a.cautions.length-b.cautions.length || (a.stat||4)-(b.stat||4) || a.apt-b.apt ||
            a.whiteStars-b.whiteStars || a.raceBonus-b.raceBonus || a.score-b.score);
        cleanupRows = rows;
        get("eligible").textContent = rows.length + (reviewing ? " selected" : " eligible");
        get("eligible").title = (roster.length - eligible.length) + " protected";
        if (!rosterSession) get("notice").textContent = "Refresh your roster before another transfer.";
        list.replaceChildren();
        if (!rows.length && get("error").hidden) {
            list.append(make("p","vet-empty",!eligible.length ? "No eligible veterans." :
                group === "spares" ? "No weaker copies match." : "No matches."));
            if (eligible.length && !query) list.append(button("Show all eligible",() => {
                get("query").value = "";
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
            identity.append(make("span","vet-name",v.name),make("small","",fmtNum(v.score) + " · " + v.wins.length + " G1"));
            if (v.outfit) identity.append(make("small","vet-outfit",v.outfit));
            label.append(input,portrait(v),identity);
            const data = make("details","vet-clean-info");
            const primary = make("span","vet-sparks");
            for (const spark of v.sparks.filter(f => f.type === 1 || f.type === 2)) primary.append(sparkNode(spark));
            if (!primary.children.length) primary.textContent = "No stat sparks";
            primary.append(make("span","vet-white",v.whites.length + " white"));
            const summary = make("summary");
            summary.append(primary);
            if (v.cautions.length) summary.append(make("span","vet-caution",v.cautions.join(" · ")));
            else if (v.better) summary.append(make("span",checked.has(v.better) ? "vet-caution" : "vet-alternative",
                "Same outfit · " + fmtNum(v.better.score) + (checked.has(v.better) ? " also selected" : "")));
            data.append(summary);
            const other = v.better || (v.top !== v && v.top);
            if (other) {
                const compare = make("div","vet-sparks vet-compare");
                compare.append(make("small","",fmtNum(other.score)));
                for (const f of other.sparks.filter(f => f.type === 1 || f.type === 2)) compare.append(sparkNode(f));
                compare.append(make("span","vet-white",other.whites.length + " white · " + other.wins.length + " G1"));
                data.append(compare);
                const diff = new Map(v.line.map(f => [f.group,{...f}]));
                for (const f of other.line) {
                    const current = diff.get(f.group);
                    if (current) current.stars -= f.stars;
                    else diff.set(f.group,{...f,stars:-f.stars});
                }
                const changes = [...diff.values()].filter(f => f.stars).sort((a,b) => b.stars-a.stars);
                if (changes.length) {
                    const deltas = make("div","vet-sparks vet-diff");
                    deltas.setAttribute("aria-label","Lineage compared with " + fmtNum(other.score));
                    for (const f of changes) {
                        const node = make("span",f.stars > 0 ? "vet-plus" : "vet-minus",f.label);
                        node.append(make("b","",(f.stars > 0 ? "+" : "−") + Math.abs(f.stars) + "★"));
                        deltas.append(node);
                    }
                    data.append(deltas);
                    if (reviewing) {
                        const brief = make("span","vet-sparks vet-diff vet-brief");
                        const plus = deltas.querySelector(".vet-plus"), minus = deltas.querySelector(".vet-minus:last-child");
                        if (plus) brief.append(plus.cloneNode(true));
                        if (minus) brief.append(minus.cloneNode(true));
                        if (changes.length > brief.children.length) brief.append(make("small","", "+" + (changes.length-brief.children.length)));
                        summary.append(brief);
                    }
                }
            }
            const line = make("div","vet-sparks");
            for (const f of v.line) line.append(sparkNode(f));
            data.append(make("small","",[v.scenario,v.created,"#" + v.tid].filter(Boolean).join(" · ")),
                make("span","field-lbl","Lineage"),line);
            row.append(label,data);
            if (reviewing) identity.append(make("small","","#" + v.tid));
            else row.append(mark(v,"Keep"));
            list.append(row);
        }
        list.scrollTop = scroll;
        updateTransferButtons();
    }
    async function transfer() {
        if (!reviewing || !cleanup || !checked.size || sending || loading || get("transfer").disabled) return;
        for (const v of checked) {
            try {
                if (localStorage.getItem(v.key) === "keep") v.mark = "keep";
            } catch {}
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
                "Transferred " + n + " of " + veterans.length + ". The rest are still on your roster.";
        } catch (error) {
            if (epoch !== generation) return;
            checked.clear();
            reviewing = false;
            rosterSession = null;
            render();
            get("notice").textContent = error.message + " Use Refresh before retrying.";
        } finally {
            if (epoch === generation) {
                sending = false;
                $("veterans").inert = false;
                if (!$("veterans").hidden) get("notice").scrollIntoView({block:"center"});
            }
        }
    }

    function sparksForRow(v,terms,spark,scope) {
        const pool = scope === "own" ? v.sparks : v.line;
        if (spark) return pool.find(f => f.group === spark && (scope !== "own" || f.type > 2));
        return pool.find(f => f.type > 2 && (query?.groups.has(f.group) || terms.some(t => f.label.toLowerCase().includes(t))));
    }
    function showCheckedCount() {
        get("clean").textContent = checked.size ? "Cleanup (" + checked.size + ")" : "Cleanup";
    }
    function render() {
        showCheckedCount();
        const section = $("veterans");
        for (const [key,active] of [["roster",!cleanup && !ranked],["find",ranked],["clean",cleanup]]) {
            get(key).classList.toggle("is-active",active);
            get(key).setAttribute("aria-pressed",String(active));
        }
        get("editor").hidden = !useUql || reviewing;
        if (!get("editor").hidden) {
            const code=get("code");
            code.style.height="auto";
            code.style.height=code.scrollHeight+"px";
        }
        get("query").hidden = useUql;
        get("uql").setAttribute("aria-pressed",String(useUql));
        get("erase").hidden = !get("code").value;
        get("code").placeholder = cleanup ? "Main white count < 4" : ranked ? "Mile >= 4 and Affinity >= 300" : "Main Speed = 3 and Mile >= 4";
        section.querySelector(".vet-plan").hidden = cleanup;
        section.querySelector(".vet-desk").hidden = cleanup;
        section.querySelector(".vet-tools").hidden = cleanup && reviewing;
        get("cleanup").hidden = !cleanup;
        get("clean-filter").nextElementSibling.hidden = !cleanup;
        get("filter").hidden = cleanup;
        get("sort").nextElementSibling.hidden = cleanup || ranked;
        const maximum = capacity();
        get("capacity").textContent = roster ? fmtNum(roster.length) + (maximum ? " / " + fmtNum(maximum) : " veterans") : "";
        get("query").placeholder = cleanup ? "Name, rating or spark" : ranked ? "Search both parents, sparks or wins" : "Name, spark or G1 win";
        const maxStars = (get("scope").value === "line" ? 9 : 3) * (ranked && get("spark").value ? 2 : 1);
        const minimum = get("min");
        if (Number(minimum.value) > maxStars) minimum.value = String(maxStars);
        if (minimum.length > maxStars) minimum.length = maxStars;
        for (let n=minimum.length+1; n<=maxStars; n++) minimum.add(new Option(n + "★ or more",n));
        updatePickers();
        if (!roster) return;
        const error=get("error");
        query=null;
        error.hidden=true;
        error.textContent="";
        const targetInput=get("target");
        const targetButton=targetInput.nextElementSibling;
        targetButton.disabled=false;
        if (useUql && get("code").value.trim() && !reviewing) {
            try {
                query=uql.compile(get("code").value,targetInput.value);
            } catch (e) {
                error.textContent=e.message;
                error.hidden=false;
                query={match:()=>null,groups:new Set()};
            }
        }
        if (query?.target && query.target!==targetInput.value) {
            targetButton.textContent=db.base[query.target] || db.names[query.target];
            addIcon(targetButton,query.target);
            targetButton.disabled=true;
        }
        get("sort").nextElementSibling.hidden = cleanup || ranked || query?.ordered===true;
        fixed=query?.legacy || manualPin;
        if (!cleanup && fixed && fixed.id===charaId(targetValue())) fixed=null;
        if (fixed) checked.delete(fixed);
        if (cleanup && query) for (const v of roster) v.scoreLine=branchScore(v,charaId(targetValue()));
        const terms = searchTerms();
        if (cleanup) {
            if (!checked.size) reviewing = false;
            get("reset").hidden = true;
            renderCleanup(terms);
            return;
        }
        const min = Number(get("min").value);
        const scope = get("scope").value;
        const status = get("status").value;
        const target = charaId(targetValue());
        const sort = get("sort").value;
        const list = get("list");
        const oldTop = list.scrollTop;
        list.replaceChildren();
        if (manualPin?.id === target && !query?.target) manualPin = null;
        const spark = Number(get("spark").value);
        if (!ranked) pinned = fixed;
        visible = [];
        for (const v of roster) {
            if (target && (v.id === target || (v !== fixed && v.id === fixed?.id))) continue;
            if (v !== fixed) {
                if (status === "locked" && !v.locked || status === "copies" && v.copies < 2) continue;
                if (["keep","review"].includes(status) && v.mark !== status) continue;
            }
            const sparks = scope === "own" ? v.sparks : v.line;
            const eligible = ranked && spark ? sparks : sparks.filter(f => f.stars >= min);
            v.sparkStars = sparks.find(f => f.group === spark)?.stars || 0;
            v.search = [v.name,v.outfit,v.scenario,v.score,...v.wins.map(k => db.g1[k]),
                ...eligible.map(f => f.label),...(scope === "line" ? v.parents.map(x => x.name) : [])].join(" ").toLowerCase();
            v.scoreLine = branchScore(v,target);
            if (v === fixed) continue;
            if ((!ranked || !spark) && min > 1 && !eligible.length) continue;
            if (!ranked && spark && v.sparkStars < min) continue;
            if (!ranked && !terms.every(term => v.search.includes(term))) continue;
            v.stars = sparks.reduce((s,f) => s+f.stars,0);
            visible.push(v);
        }
        get("notice").textContent = "";
        const filtered = status || scope === "own" || min>1 || spark;
        get("filter").textContent = filtered ? "Filtered" : "Filters";
        get("reset").hidden = !query && !filtered && !target && !terms.length && !fixed && sort === "rating";
        get("minimum-label").textContent = ranked && spark ? "Pair minimum" : "Minimum";
        if (ranked && !target) {
            get("count").textContent="Choose trainee";
            get("sheet").replaceChildren();
            get("context").replaceChildren();
            return;
        }
        if (ranked) {
            renderPairs(list,terms,spark,min);
            list.scrollTop = oldTop;
            renderSheet();
            return;
        }
        get("context").textContent = fixed ? "Partner" : "";
        for (const v of visible) v.affinity = fixed ? pairScore(fixed,v) : v.scoreLine?.total;
        if (query) visible=visible.filter(v=>{
            v.priority=query.match(v,null,v.affinity);
            return v.priority!==null;
        });
        visible.sort((a,b) => {
            const priority=compareUql(a,b);
            if (priority) return priority;
            if (query?.ordered && a.affinity!==b.affinity) return (b.affinity ?? -1)-(a.affinity ?? -1);
            if (sort === "name") return a.name.localeCompare(b.name);
            if (sort === "new") return b.tid - a.tid;
            if (sort === "white") return b.whiteStars - a.whiteStars || b.whites.length-a.whites.length || b.score-a.score;
            if (sort === "stars") return b.stars - a.stars || b.score - a.score;
            if (sort === "g1") return b.wins.length - a.wins.length || b.score - a.score;
            if (sort === "affinity") return (b.affinity ?? -1) - (a.affinity ?? -1) || b.score - a.score;
            return b.score - a.score;
        });
        if (!visible.includes(selected)) selected = visible[0];
        get("count").textContent = visible.length === roster.length ? roster.length + " veterans" : visible.length + " of " + roster.length;
        if (!visible.length && get("error").hidden) list.append(make("p","vet-empty",roster.length ? "No matches. Try fewer filters." : "No veterans found. Refresh to sync your roster."));
        for (const v of visible) {
            const row = button("",() => choose(v));
            row.className = "vet-row";
            row.dataset.id = v.tid;
            row.setAttribute("aria-pressed", String(v === selected));
            const copy = make("div","vet-copy");
            const name = make("span","vet-name",v.name);
            if (v.mark || v.protected) name.append(make("small","",v.mark || v.protected));
            const line = make("div","vet-sparks");
            const match = sparksForRow(v,terms,spark,scope);
            for (const f of v.sparks.filter(f => (f.type === 1 || f.type === 2) && f.group !== match?.group)) line.append(sparkNode(f));
            if (match) line.append(sparkNode(match));
            if (!line.children.length) line.textContent = v.scenario || "No sparks";
            copy.append(name,line);
            const value = make("div","vet-score",fmtNum(v.score));
            let detail = sort === "stars" ? v.stars + "★" : v.whites.length + " white";
            if (sort === "white") detail = v.whiteStars + "★ white";
            if (sort === "g1") detail = v.wins.length + " G1";
            if (sort === "affinity") {
                detail = v.affinity == null ? "Incomplete" : v.affinity + (fixed ? " pair" : " affinity");
            }
            value.append(make("small","",detail));
            row.append(portrait(v),copy,value);
            list.append(row);
        }
        list.scrollTop = oldTop;
        renderSheet();
    }
    function view(mode) {
        if (sending) return;
        if (mode === "pairs" && !get("target").value && !(query?.target && !cleanup) && !(useUql && /\btarget\s*=/i.test(queries.pairs))) {
            view("roster");
            pendingPairs = true;
            get("target").nextElementSibling.click();
            return;
        }
        if (cleanup !== (mode === "cleanup")) {
            get("query").value = "";
            get("clean-filter").selectedIndex = 0;
            if (mode === "cleanup" && !roster?.some(v => eligibleForTransfer(v) && v.better && v.better.mark !== "review" && !v.cautions.length)) {
                get("clean-filter").value = "";
            }
            if (mode === "cleanup" && roster?.some(v => v.mark === "review" && eligibleForTransfer(v))) {
                get("clean-filter").value = "review";
            }
            filters(false);
        }
        queries[modeName()]=get("code").value;
        if (mode==="pairs" && !get("target").value && query?.target && !queries.pairs) queries.pairs=get("code").value;
        get("code").value=queries[mode];
        cleanup = mode === "cleanup";
        ranked = mode === "pairs";
        reviewing = false;
        selected = null;
        get("notice").textContent = "";
        get("list").scrollTop = 0;
        render();
    }
    function filters(open) {
        get("filters").hidden = !open;
        get("filter").setAttribute("aria-expanded",String(open));
    }
    function reset() {
        ranked = allCopies = cleanup = reviewing = pendingPairs = false;
        if (!roster) checked.clear();
        selected = pinned = fixed = manualPin = null;
        query=null;
        useUql=false;
        get("code").value=queries.cleanup=queries.pairs=queries.roster="";
        get("hints").hidden=true;
        for (const id of ["status","target","scope","min","sort","spark"]) get(id).selectedIndex = 0;
        get("sort").querySelector('[value="affinity"]')?.remove();
        get("query").value = "";
        get("notice").textContent = "";
        get("list").scrollTop = 0;
        filters(false);
        render();
    }
    function bindEditor() {
        const code=get("code"), hints=get("hints");
        let active=-1;
        function suggest() {
            active=-1;
            hints.replaceChildren();
            hints.hidden=true;
            code.removeAttribute("aria-activedescendant");
            if (!uql || !useUql || document.activeElement!==code) return;
            const end=code.selectionStart;
            const menu=uql.suggest(code.value.slice(0,end),cleanup,ranked);
            if (!menu?.values.length) return;
            for (const value of menu.values) {
                const option=button(value,()=>{
                    const close=code.value.indexOf("]",menu.from);
                    const to=value.startsWith("[") && close>=end ? close+1 : Math.max(end,code.selectionEnd);
                    code.setRangeText(value,menu.from,to,"end");
                    code.focus();
                    code.oninput();
                    hints.hidden=true;
                });
                option.tabIndex=-1;
                option.setAttribute("role","option");
                option.id="vet-option-"+hints.children.length;
                option.onmousedown=e=>e.preventDefault();
                hints.append(option);
            }
            hints.hidden=false;
        }
        code.onfocus=code.onclick=suggest;
        code.onkeyup=e=>{ if (["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) suggest(); };
        code.onblur=()=>{ hints.hidden=true; };
        code.onkeydown=e=>{
            if (e.key==="Escape") { hints.hidden=true; return; }
            if (e.key==="Enter" && !e.shiftKey) {
                e.preventDefault();
                if (!hints.hidden && active>=0) hints.children[active].click();
                else code.blur();
                return;
            }
            if (hints.hidden || !["ArrowUp","ArrowDown"].includes(e.key)) return;
            e.preventDefault();
            const choices=hints.children;
            if (active>=0) choices[active].setAttribute("aria-selected","false");
            active=(active+(e.key==="ArrowDown" ? 1 : active<0 ? 0 : -1)+choices.length)%choices.length;
            choices[active].setAttribute("aria-selected","true");
            code.setAttribute("aria-activedescendant",choices[active].id);
            choices[active].scrollIntoView({block:"nearest"});
        };
        code.oninput=()=>{
            selected=null;
            get("list").scrollTop=get("removals").scrollTop=0;
            render();
            suggest();
        };
        get("erase").onclick=()=>{
            code.value="";
            code.oninput();
            code.focus();
        };
        get("uql").onclick=()=>{
            useUql=!useUql;
            selected=null;
            render();
            get(useUql ? "code" : "query").focus();
        };
    }
    function bind() {
        render();
        get("filter").onclick = () => filters(get("filters").hidden);
        get("reset").onclick = reset;
        get("roster").onclick = () => view("roster");
        get("find").onclick = () => view("pairs");
        get("clean").onclick = () => view("cleanup");
        $("daily-picker").addEventListener("close", () => { pendingPairs = false; });
        get("clean-filter").onchange = () => { get("removals").scrollTop = 0; render(); };
        get("review").onclick = () => {
            get("notice").textContent = "";
            reviewing = true;
            get("removals").scrollTop = 0;
            render();
            get("cleanup").scrollIntoView({block:"start"});
        };
        get("cancel").onclick = () => {
            if (!reviewing) checked.clear();
            reviewing = false;
            render();
        };
        get("transfer").onclick = transfer;
        bindEditor();
        get("query").oninput = () => {
            get("list").scrollTop = get("removals").scrollTop = 0;
            selected = null;
            render();
        };
        for (const id of ["sort","scope","min","status","target","spark"]) get(id).onchange = () => {
            if (id === "target") {
                allCopies = false;
                const openPairs = !!get(id).value && (ranked || pendingPairs);
                if (openPairs !== ranked) {
                    queries[modeName()] = get("code").value;
                    get("code").value = openPairs ? queries.pairs : queries.roster;
                    ranked = openPairs;
                }
                pendingPairs = false;
                const sort = get("sort");
                sort.querySelector('[value="affinity"]')?.remove();
                if (get(id).value) {
                    sort.add(new Option("Affinity","affinity"));
                    sort.value = "affinity";
                }
            }
            get("list").scrollTop = 0;
            selected = null;
            render();
            if (id === "target" && ranked && selected) showSelection();
        };
    }
    function clear() {
        generation++;
        sending = false;
        $("veterans").inert = false;
        get("removals").replaceChildren();
        rosterSession = null;
        uql = null;
        roster = pinned = selected = lastSummary = null;
        visible = cleanupRows = [];
        get("capacity").textContent = "";
        get("spark").length = 1;
        get("space").replaceChildren();
        loading = false;
        get("sheet").replaceChildren();
        get("list").replaceChildren();
        reset();
    }
    async function load(fresh = false) {
        const summary = state.session?.account_summary;
        if (sending || loading) return;
        if (roster && !fresh && lastSummary === summary) {
            if (cleanup) updateTransferButtons();
            return;
        }
        const epoch = ++generation;
        loading = true;
        get("notice").textContent = "Loading veterans…";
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
                get("notice").textContent = "";
                return;
            }
            if (!db) {
                db = catalog;
                for (const [id,name] of Object.entries(db.base).sort((a,b) => a[1].localeCompare(b[1]))) {
                    get("target").add(new Option(name,id));
                    for (const card of Object.keys(db.aptitudes)) {
                        if (card.length > 4 && charaId(card) === Number(id)) get("target").add(new Option(db.names[card],card));
                    }
                }
            }
            acceptRoster(data);
        } catch (e) {
            if (epoch === generation) get("notice").textContent = "Couldn’t load veterans. " + e.message;
        } finally {
            if (epoch === generation) {
                loading = false;
                if (cleanup) updateTransferButtons();
            }
        }
    }
    return {bind,load,clear,addIcon};
})();

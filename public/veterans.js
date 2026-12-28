const veteranDesk = (() => {
    let db, roster, selected, pinned, generation = 0, loading = false;
    let visible = [], lastSummary, ranked = false, fixed = null, allCopies = false;
    let cleanup = false, reviewing = false, sending = false, pendingPairs = false, rosterSession;
    let uql, query, comparing = null, compareMain = false, manualPin = null, expanded = null;
    const UQL_SEALED = true;
    const uqlEnabled = () => !UQL_SEALED && state.session?.uql_enabled === true && typeof createVeteranUql === "function";
    const compact = matchMedia("(max-width: 800px)");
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
        top.append(make("span","","Affinity with " + db.base[target]),make("strong","",String(score)));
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
        const family = [v,...v.parents];
        if (solo && family.every(artwork) && new Set(family.map(p => p.id)).size === 3) {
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
        b.title = "Saved locally";
        return b;
    }
    function dockSheet() {
        const sheet = get("sheet");
        if (sheet.parentElement === get("list")) sheet.closest(".vet-desk").append(sheet);
    }
    function choose(v, first) {
        comparing = null;
        if (ranked) pinned = first;
        selected = v;
        const key = ranked ? pinned.tid + "-" + v.tid : String(v.tid);
        expanded = compact.matches && expanded !== key ? key : null;
        renderSheet();
        if (expanded) get("sheet").previousElementSibling.scrollIntoView({block:"start"});
        else if (compact.matches) get("list").querySelector('[data-id="'+key+'"]')?.scrollIntoView({block:"nearest"});
        else if (get("sheet").getBoundingClientRect().top < 52) {
            get("sheet").scrollIntoView({block:"start"});
        }
    }
    function fix(part) {
        expanded = comparing = null;
        manualPin = fixed = pinned = fixed === part ? null : part;
        if (fixed) checked.delete(fixed);
        selected = null;
        get("list").scrollTop = 0;
        render();
        if (compact.matches) get("code").scrollIntoView({block:"center"});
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
        const swap = step => {
            picker.hidden = true;
            open.setAttribute("aria-expanded","false");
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
        const line = button("Whole line",() => showChanges(false));
        const own = button("Main only",() => showChanges(true));
        controls.append(line,own);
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
            for (const label of ["Spark","This run","Other","Diff"]) heading.append(make("th","",label));
            const body = table.createTBody();
            for (const f of changes) {
                const tr = body.insertRow();
                tr.append(make("td","spark-"+f.type,f.label));
                const split = f.leftCount !== f.rightCount && f.left && f.right;
                for (const [value,n] of [[f.left,f.leftCount],[f.right,f.rightCount]]) {
                    const td = tr.insertCell();
                    td.textContent = value ? value+"★" : "-";
                    if (split) td.append(make("small","",n+"×"));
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
                const facts = [x.whites.length+" white",x.wins.length+" G1"];
                if (x.protected) facts.push(x.protected);
                const affinity = !cleanup && branchScore(x,charaId(targetValue()));
                if (affinity) facts.push(affinity.total+" affinity");
                col.append(make("strong","",runLabel(x)),mainSparks(x),make("span","vet-facts",facts.join(" · ")));
                const branch = make("div","vet-branch");
                for (const p of x.parents) branch.append(ancestor(p));
                col.append(branch);
                if (!cleanup) {
                    tags.append(mark(x,"Keep"),mark(x,"Review"));
                    col.append(tags);
                }
                heads.append(col);
            }
            showChanges(mainOnly);
            races.replaceChildren();
            const extra = v.wins.filter(k => !other.wins.includes(k));
            const missing = other.wins.filter(k => !v.wins.includes(k));
            if (extra.length || missing.length) {
                races.append(make("h4","","G1 wins"));
                for (const k of extra) races.append(make("span","vet-plus","+ " + db.g1[k]));
                for (const k of missing) races.append(make("span","vet-minus","− " + db.g1[k]));
            }
        }
        renderComparison();
        return wrap;
    }
    function ancestor(p) {
        const row = make("div","vet-ancestor");
        const copy = make("div");
        copy.append(make("span","",p.name),mainSparks(p));
        row.append(portrait(p),copy);
        return row;
    }
    function renderSheet() {
        dockSheet();
        const host = get("sheet");
        host.replaceChildren();
        const v = selected;
        const key = !v ? null : ranked ? pinned.tid + "-" + v.tid : String(v.tid);
        const inline = compact.matches;
        let active;
        for (const row of get("list").querySelectorAll(".vet-row")) {
            const chosen = row.dataset.id === key && (!inline || expanded === key);
            if (chosen) active = row;
            if (inline && (chosen || row.getAttribute("aria-expanded") === "true")) {
                row.querySelector(".vet-return")?.remove();
                if (chosen) {
                    const label = make("span","vet-return",ranked ? "‹  Pairs" : "‹  Roster");
                    const caption = pinned && v !== pinned ? shared(pinned,v).length+" shared G1" : v.whites.length+" white · "+v.wins.length+" G1";
                    label.append(make("span","",caption));
                    row.prepend(label);
                }
            }
            row.setAttribute(inline ? "aria-expanded" : "aria-pressed", String(chosen));
        }
        if (inline) {
            const context = get("context");
            context.querySelector(".vet-unpin")?.remove();
            if (fixed && !query?.legacy) {
                const unpin = button("Unpin", () => fix(fixed));
                unpin.className = "text-btn vet-unpin";
                unpin.setAttribute("aria-label","Unpin " + fixed.name);
                context.append(unpin);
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
        const names = make("div","vet-names");
        const single = !pair && !fixed && !ranked;
        const copies = single ? v.outfitRuns.filter(x => x !== v) : [];
        if (!copies.includes(comparing)) comparing = null;
        for (const part of lead) {
            const col = make("div","vet-identity");
            const person = make("div","vet-person");
            const title = make("div",/\S{13}/.test(part.name) ? "vet-long-name" : "");
            const meta = [part.outfit,!inline || !pair ? part.scenario : "",part.protected].filter(Boolean);
            const unique = part.sparks.find(f => f.type === 3);
            const edition = make("div","vet-edition",meta.join(" · "));
            edition.prepend(make("span","vet-rating",runLabel(part)));
            title.append(edition,make("h3","",part.name));
            if (unique && !pair) {
                const skill = make("div","vet-unique",unique.label);
                skill.append(make("span","",unique.stars+"★"));
                title.append(skill);
            }
            if (!comparing) title.append(mainSparks(part));
            person.append(title,illustration(part,!pair && !comparing));
            col.append(person);
            if (!comparing) {
                const tags = make("div","vet-tags");
                tags.append(mark(part,"Keep"),mark(part,"Review"));
                if (!fixed) {
                    const pin = button(pair ? "Pin" : "Pin as parent",() => fix(part));
                    pin.setAttribute("aria-label","Pin " + part.name + " as parent");
                    tags.append(pin);
                } else if (part === fixed) {
                    if (query?.legacy) tags.append(make("span","","Legacy"));
                    else tags.append(button("Unpin",() => fix(part)));
                }
                col.append(tags);
            }
            if (copies.length) {
                const toggle = button(comparing ? "Back to lineage" : "Compare copies",() => {
                    compareMain = false;
                    comparing = comparing ? null : v.better || copies[0];
                    renderSheet();
                    if (!inline) get("sheet").querySelector(".vet-switch").focus({preventScroll:true});
                });
                toggle.classList.add("vet-switch");
                if (comparing) col.append(toggle);
                else col.querySelector(".vet-tags").append(toggle);
            }
            names.append(col);
        }
        const pedigree = make("div","vet-pedigree");
        if (comparing) pedigree.classList.add("vet-comparing");
        pedigree.append(names);
        host.append(pedigree);
        if (inline) {
            const back = button(ranked ? "Back to pairs" : "Back to roster",() => {
                expanded = comparing = null;
                renderSheet();
                active.focus({preventScroll:true});
                active.scrollIntoView({block:"start"});
            });
            back.classList.add("vet-back");
            host.append(back);
        }
        if (comparing) {
            host.append(compareRuns(v,comparing,copies));
            return;
        }
        if (lead.some(x => x.parents.length)) {
            const branches = make("div","vet-branches");
            for (const part of lead) {
                const line = make("div","vet-branch");
                for (const p of part.parents) line.append(ancestor(p));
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
            th.textContent = pair ? "P"+(i+1) : p === lead[0] ? "Main" : "GP" + p.position/10;
            th.setAttribute("aria-label",p.name);
            heading.append(th);
        }
        heading.append(make("th","","Total"));
        const focus = f => query?.groups.has(f.group) || f.group === Number(get("spark").value);
        const ordered = [...groups].sort((a,b) => Number(focus(b))-Number(focus(a)));
        const extra = [];
        const body = table.createTBody();
        let whites = 0;
        for (const f of ordered) {
            const tr = body.insertRow();
            tr.append(make("td","spark-"+f.type,f.label.replace(/ ([☆○◎])$/, "\u00a0$1")));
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
        const titles = [...new Set(races.map(k => db.g1[k]))];
        titles.sort((a,b) => db.dates[a][0] - db.dates[b][0]);
        for (const name of titles) {
            dates.append(make("dt","",name),make("dd","",db.dates[name].map(parentFullTurnLabel).join(" · ")));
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
        const toggle = button(allCopies ? "Best only" : "All copies", () => {
            expanded = null;
            allCopies = !allCopies;
            get("list").scrollTop = 0;
            render();
        });
        get("context").replaceChildren(toggle);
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
                    copy.append(make("span","vet-name",parent.name),mainSparks(parent));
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
        }
        more();
    }
    function acceptRoster(data) {
        checked.clear();
        reviewing = false;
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
        const ids = new Set([...checked].map(x => String(x.tid)));
        for (const alt of get("removals").querySelectorAll(".vet-alternative")) {
            alt.classList.toggle("both-selected",ids.has(alt.dataset.copy));
        }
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
        if (maximum > 0 && count) space.append(make("span","",free + " → " + (free+count) + " free slots"));
        else if (count) space.append(make("span","",roster.length + " → " + (roster.length-count) + " veterans"));
        const protectedCount = roster.length - roster.filter(eligibleForTransfer).length;
        if (!reviewing && protectedCount) space.append(make("span","", protectedCount + " protected"));
        if (count) {
            for (const message of transferWarnings()) space.append(make("strong","",message));
        }
        get("cancel").textContent = reviewing ? "Back" : "Clear";
        get("cancel").hidden = !reviewing && !count;
        get("review").hidden = reviewing || !count;
        get("review").disabled = !count || !rosterSession || loading;
        get("review").textContent = "Review (" + count + ")";
        get("confirm").hidden = !reviewing || !busy;
        get("final").hidden = !reviewing;
        get("warning").textContent = "Run in progress";
        get("transfer").disabled = !count || busy || loading || sending || !rosterSession;
        get("transfer").textContent = "Transfer " + count;
    }
    function renderCleanup() {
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
            return true;
        });
        rows.sort((a,b) => (!reviewing && compareUql(a,b)) || (group === "copies" ? a.card-b.card : 0) ||
            a.cautions.length-b.cautions.length || (a.stat||4)-(b.stat||4) || a.apt-b.apt ||
            a.whiteStars-b.whiteStars || a.raceBonus-b.raceBonus || a.score-b.score);
        cleanupRows = rows;
        get("eligible").textContent = rows.length + (reviewing ? " selected" : " eligible");
        if (!rosterSession) get("notice").textContent = "Refresh before transferring again.";
        list.replaceChildren();
        if (!rows.length && get("error").hidden) {
            list.append(make("p","vet-empty",!eligible.length ? "No eligible veterans." :
                group === "spares" ? "No weaker copies match." : "No matches."));
            if (eligible.length && !query) list.append(button("Show all eligible",() => {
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
            identity.append(make("span","vet-name",v.name),make("small","",runLabel(v) + " · " + v.wins.length + " G1"));
            if (v.outfit) identity.append(make("small","vet-outfit",v.outfit));
            label.append(input,bust(v),identity);
            const data = make("details","vet-clean-info");
            const primary = mainSparks(v);
            primary.append(make("span","vet-white",v.whites.length + " white"));
            const summary = make("summary");
            summary.append(primary);
            const other = v.better || v.outfitRuns.find(x => x !== v);
            if (other) {
                const alt = make("span","vet-alternative","vs " + runLabel(other));
                alt.dataset.copy = other.tid;
                summary.append(alt);
                const changes = changesFor(v,other);
                const more = changes.find(f => f.left > f.right) || changes.find(f => f.left === f.right && f.leftCount > f.rightCount);
                const less = changes.find(f => f.left < f.right) || changes.find(f => f.left === f.right && f.leftCount < f.rightCount);
                const brief = make("span","vet-sparks vet-brief");
                for (const f of [more,less].filter(Boolean)) {
                    const item = f.left === f.right ? delta(f.leftCount-f.rightCount,"×") : delta(f.left-f.right,"★");
                    item.prepend(f.label + " ");
                    brief.append(item);
                }
                if (!changes.length) brief.append(make("span","","Same spark totals"));
                else if (changes.length > brief.childElementCount) brief.append(make("small","", (changes.length-brief.childElementCount) + " more"));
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
        get("clean").textContent = checked.size ? "Cleanup (" + checked.size + ")" : "Cleanup";
    }
    function render() {
        dockSheet();
        showCheckedCount();
        const section = $("veterans");
        for (const [key,active] of [["roster",!cleanup && !ranked],["find",ranked],["clean",cleanup]]) {
            get(key).classList.toggle("is-active",active);
            get(key).setAttribute("aria-pressed",String(active));
        }
        const uqlOn = uqlEnabled();
        const editor = get("editor");
        const code = get("code");
        const sealedTag = get("sealed-tag");
        editor.hidden = reviewing;
        editor.classList.toggle("is-sealed", !uqlOn);
        editor.setAttribute("aria-disabled", String(!uqlOn));
        code.disabled = !uqlOn;
        code.readOnly = !uqlOn;
        code.tabIndex = uqlOn ? 0 : -1;
        code.setAttribute("aria-disabled", String(!uqlOn));
        if (sealedTag) sealedTag.hidden = uqlOn;
        if (!uqlOn) {
            code.value = "";
            code.style.height = "";
            queries.cleanup = queries.pairs = queries.roster = "";
            get("hints").hidden = true;
            get("hints").replaceChildren();
        }
        get("erase").hidden = !uqlOn || !code.value;
        get("erase").disabled = !uqlOn;
        code.placeholder = cleanup ? "Main white count < 4" : ranked ? "Mile >= 4 and Affinity >= 300" : "Main Speed = 3 and Mile >= 4";
        section.querySelector(".vet-plan").hidden = cleanup;
        section.querySelector(".vet-desk").hidden = cleanup;
        section.querySelector(".vet-tools").hidden = cleanup && reviewing;
        get("cleanup").hidden = !cleanup;
        get("clean-filter").nextElementSibling.hidden = !cleanup;
        get("filter").hidden = cleanup;
        get("sort").nextElementSibling.hidden = cleanup || ranked;
        const maximum = capacity();
        get("capacity").textContent = maximum ? fmtNum(roster.length) + " / " + fmtNum(maximum) : "";
        const maxStars = (get("scope").value === "line" ? 9 : 3) * (ranked && get("spark").value ? 2 : 1);
        const minimum = get("min");
        if (Number(minimum.value) > maxStars) minimum.value = String(maxStars);
        if (minimum.length > maxStars) minimum.length = maxStars;
        for (let n=minimum.length+1; n<=maxStars; n++) minimum.add(new Option(n + "★+",n));
        updatePickers();
        if (!roster) return;
        const error=get("error");
        query=null;
        error.hidden=true;
        error.textContent="";
        get("code").removeAttribute("aria-invalid");
        const targetInput=get("target");
        const targetButton=targetInput.nextElementSibling;
        targetButton.disabled=false;
        if (uqlOn && uql && code.value.trim() && !reviewing) {
            try {
                query=uql.compile(code.value,targetInput.value);
            } catch (e) {
                error.textContent=e.message;
                error.hidden=false;
                code.setAttribute("aria-invalid","true");
                query={match:()=>null,groups:new Set()};
            }
        }
        if (query?.target && query.target!==targetInput.value) {
            targetButton.textContent=db.base[query.target] || db.names[query.target];
            addIcon(targetButton,query.target);
            targetButton.disabled=true;
        }
        get("sort").nextElementSibling.hidden = cleanup || ranked || query?.ordered===true;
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
            get("reset").hidden = true;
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
        get("metric").textContent = {affinity:"Affinity",stars:"Stars",white:"White ★",g1:"G1 wins",whites:"Whites"}[metric];
        list.parentElement.dataset.sort = query?.ordered ? "" : ranked || metric === sort ? "metric" : sort;
        list.parentElement.classList.toggle("vet-ranking",ranked);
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
        get("notice").textContent = "";
        const filtered = status || scope === "own" || min>1 || spark;
        get("filter").textContent = filtered ? "Filtered" : "Filters";
        get("reset").hidden = !query && !filtered && !target && !fixed && sort === "rating";
        get("minimum-label").textContent = ranked && spark ? "Pair minimum" : "Minimum";
        if (ranked && !target) {
            get("count").textContent="Choose trainee";
            get("sheet").replaceChildren();
            get("context").replaceChildren();
            return;
        }
        if (ranked) {
            renderPairs(list,spark,min);
            list.scrollTop = oldTop;
            renderSheet();
            return;
        }
        get("context").replaceChildren();
        if (fixed) get("context").append(make("span","vet-fixed",fixed.name + " · " + runLabel(fixed)));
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
        if (!visible.includes(selected)) { selected = visible[0]; comparing = null; }
        get("count").textContent = visible.length === roster.length ? roster.length + " veterans" : visible.length + " of " + roster.length;
        if (!visible.length && get("error").hidden) list.append(make("p","vet-empty",roster.length ? "No matches. Try fewer filters." : "No veterans. Refresh to sync."));
        for (const v of visible) {
            const row = button("",() => choose(v));
            row.className = "vet-row";
            row.dataset.id = v.tid;
            const copy = make("div","vet-copy");
            const name = make("span","vet-name",v.name);
            if (v.mark || v.protected) name.append(make("small","",v.mark || v.protected));
            const line = make("div","vet-sparks");
            const match = sparksForRow(v,spark,scope);
            for (const f of v.sparks.filter(f => (f.type === 1 || f.type === 2) && f.group !== match?.group)) line.append(sparkNode(f));
            if (match) line.append(sparkNode(match));
            if (v.outfit) name.append(make("small","vet-outfit",v.outfit));
            if (!line.children.length) line.textContent = v.scenario || "No sparks";
            copy.append(name,line);
            const runner = make("div","vet-runner");
            runner.append(bust(v),copy);
            const value = {stars:v.stars,white:v.whiteStars,g1:v.wins.length,affinity:v.affinity,whites:v.whites.length}[metric];
            const stat = make("span","vet-value",value == null ? "N/A" : fmtNum(value));
            if (value == null) stat.title = "Incomplete lineage";
            row.append(runner);
            if (!compact.matches) row.append(family(v));
            else if (metric === "affinity" && !match) line.append(make("span","vet-white",v.whites.length + " white"));
            row.append(make("span","vet-score",runLabel(v)),stat);
            list.append(row);
        }
        list.scrollTop = oldTop;
        renderSheet();
    }
    function view(mode) {
        if (sending) return;
        expanded = comparing = null;
        if (mode === "pairs" && !get("target").value && !(query?.target && !cleanup) && !(uqlEnabled() && /\btarget\s*=/i.test(queries.pairs))) {
            view("roster");
            pendingPairs = true;
            get("target").nextElementSibling.click();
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
            queries[modeName()]=get("code").value;
            if (mode==="pairs" && !get("target").value && query?.target && !queries.pairs) queries.pairs=get("code").value;
            get("code").value=queries[mode];
        } else {
            queries.cleanup = queries.pairs = queries.roster = "";
            get("code").value = "";
        }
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
        expanded = comparing = null;
        ranked = allCopies = cleanup = reviewing = pendingPairs = false;
        if (!roster) checked.clear();
        selected = pinned = fixed = manualPin = null;
        query=null;
        get("code").value=queries.cleanup=queries.pairs=queries.roster="";
        get("hints").hidden=true;
        for (const id of ["status","target","scope","min","sort","spark"]) get(id).selectedIndex = 0;
        get("sort").querySelector('[value="affinity"]')?.remove();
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
            if (!uqlEnabled() || !uql || document.activeElement!==code) return;
            const end=code.selectionStart;
            const menu=uql.suggest(code.value.slice(0,end),cleanup,ranked);
            if (!menu?.values.length) return;
            const fragment=code.value.slice(menu.from,end).trim().toLowerCase();
            hints.classList.toggle("vet-completing",end===code.value.length && !!fragment &&
                menu.values.some(value=>value.toLowerCase().startsWith(fragment)) &&
                !menu.values.some(value=>value.toLowerCase()===fragment));
            for (const value of menu.values) {
                const option=button(value,()=>{
                    if (!uqlEnabled()) return;
                    const bracket=code.value.slice(menu.from).match(/^\[(?:[^\[\]]|\[[^\]]*\])*\]/);
                    const to=Math.max(code.selectionEnd,bracket ? menu.from+bracket[0].length : end);
                    const space=/^(?:Main|GP[12]?|P[12]?|does not have|.+ (?:=|has))$/i.test(value) && !/\s/.test(code.value[to] || "");
                    code.setRangeText(value+(space ? " " : ""),menu.from,to,"end");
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
            if (!uqlEnabled()) {
                code.value="";
                hints.hidden=true;
                hints.replaceChildren();
                return;
            }
            selected=expanded=comparing=null;
            get("list").scrollTop=get("removals").scrollTop=0;
            render();
            suggest();
        };
        get("erase").onclick=()=>{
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
    function bind() {
        compact.addEventListener("change", () => {
            expanded = null;
            if (!cleanup && roster) render();
        });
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
        for (const id of ["sort","scope","min","status","target","spark"]) get(id).onchange = () => {
            if (id === "target") {
                allCopies = false;
                const openPairs = !!get(id).value && (ranked || pendingPairs);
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
                if (get(id).value) {
                    sort.add(new Option("Affinity","affinity"));
                    sort.value = "affinity";
                }
            }
            get("list").scrollTop = 0;
            selected = expanded = comparing = null;
            render();
        };
    }
    function clear() {
        dockSheet();
        expanded = null;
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

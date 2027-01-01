function createVeteranUql(db, roster) {
    const norm = s => String(s).toLowerCase().replaceAll("_"," ").replace(/\s+/g," ").trim();
    const fail = message => { throw new Error(message); };
    const ranks = "G G+ F F+ E E+ D D+ C C+ B B+ A A+ S S+ SS SS+".split(" ");
    for (const grade of ["UG","UF","UE","UD","UC","UB","UA","US"]) {
        for (let i=0;i<10;i++) ranks.push(grade+(i || ""));
    }
    const scenarios = ["URA Finale","Unity Cup","Grand Live","Trackblazer","Grand Masters"];
    const factors = new Map();
    const characters = new Map();
    const races = new Map();
    const supports = new Map();
    const legacyNames = roster.map(v => v.name + " #" + v.tid);
    const complex = new Set();
    function index(map,label,id) {
        if (!label) return;
        const key = norm(label);
        if (!map.has(key)) map.set(key,[]);
        if (!map.get(key).includes(id)) map.get(key).push(id);
        if (/[(),+*/;='<>-]|\b(and|or|not|in|like|has|mod|between)\b/i.test(key)) complex.add(key);
    }
    for (const [key,[name]] of Object.entries(db.factors)) {
        index(factors,name,+key);
        index(factors,name.replace(/\s*[○◎]$/,""),+key);
        index(factors,name.replace(/[\s!☆♪♡♥]+$/g,""),+key);
    }
    for (const [alias,id] of Object.entries({wisdom:5,intelligence:5,middle:33,short:31,front:21,pace:22,late:23,end:24,nige:21,senko:22,sashi:23,oikomi:24,"grand masters":30005,gm:30005,ura:30001,"grand live":30004,trackblazer:30003,mant:30003,"red shift":100401})) index(factors,alias,id);
    for (const [id,name] of Object.entries(db.base)) index(characters,name,+id);
    for (const [id,name] of Object.entries(db.names)) {
        const outfit = name.match(/^\[(.+?)\] (.*)/);
        if (!outfit) continue;
        index(characters,name,+id);
        index(characters,outfit[2]+" ["+outfit[1]+"]",+id);
    }
    const skins=Object.entries(db.skins || {}).map(([id,skin])=>{
        const label=db.base[Math.floor(id/100)]+" ["+skin+"]";
        index(characters,label,+id);
        return label;
    });
    for (const [id,name] of Object.entries(db.g1)) {
        index(races,name,+id);
        index(races,name.split(" (")[0],+id);
        if (name.includes("Japanese Derby")) index(races,"Japanese Derby",+id);
    }
    for (const [id,name] of Object.entries(db.supports)) {
        index(supports,name,+id);
        if (name.endsWith("(Wit)")) index(supports,name.slice(0,-5)+"(Wisdom)",+id);
        index(supports,name.split(" (")[0],+id);
        index(supports,name.split(" [")[0],+id);
    }
    const escape = s => s.replace(/[.*+?^$()|[\]\\]/g,"\\$&");
    const special = new RegExp("(?<![a-z0-9])(?:"+[...complex,...ranks.filter(x=>x.endsWith("+"))]
        .sort((a,b)=>b.length-a.length).map(s=>escape(s).replaceAll(" ","\\s+")).join("|")+")(?![a-z0-9])","gi");
    const colors = {blue:[1],pink:[2],red:[2],green:[3],white:[4,5,6,7],common:[4],race:[5],scenario:[6]};
    const unavailable = Symbol("missing field");
    const ops = {
        "=":(a,b)=>a===b,"==":(a,b)=>a===b,"!=":(a,b)=>a!==b,"<>":(a,b)=>a!==b,
        ">":(a,b)=>a>b,"<":(a,b)=>a<b,">=":(a,b)=>a>=b,"<=":(a,b)=>a<=b,
        "+":(a,b)=>a+b,"-":(a,b)=>a-b,"*":(a,b)=>a*b,
        "/":(a,b)=>{ if (!b) throw unavailable; return Math.trunc(a/b); },
        "%":(a,b)=>{ if (!b) throw unavailable; return a%b; },
        mod:(a,b)=>{ if (!b) throw unavailable; return a%b; }
    };
    const sum = (xs,fn) => xs.reduce((s,x)=>s+fn(x),0);
    const scoped = name => norm(name)
        .replace(/^(?:grand ?parent|great parent) ([12])\b/,"gp$1")
        .replace(/^(?:any )?(?:grand parent|grandparent|great parent)s?\b/,"gp")
        .replace(/^(left|right) parent\b/,"$1")
        .replace(/^parent (left|right) id$/,"$1 character")
        .replace(/^(left|right) parent id$/,"$1 character")
        .replace(/^main parent id$/,"main character")
        .replace(/^(main|left|right) chara id$/,"$1 character")
        .replace(/^runners?$/,"main character")
        .replace(/^training scenario$/,"scenario")
        .replace(/^parent (rank|rarity)$/,"$1")
        .replace(/^(?:legacy affinity|affinity score)$/,"affinity")
        .replace(/^computed race affinity$/,"race affinity")
        .replace(/\bunique skills?$/,"green sparks")
        .replace(/\bskill white\b/,"common white")
        .replace(/\b(common|scenario|race) (?:whites|spark|factor) (count|stars)$/,"$1 white $2")
        .replace(/^(?:total|lineage) (blue|pink|red|green|white) (?:stars|sparks)$/,"$1 stars")
        .replace(/\b(blue|pink|red|green|white) (?:stars? sum|sparks total|stars total|total)$/,"$1 stars");
    const scopePattern = /^(main parent|main|parent|gp1|gp2|left|right|any gp|gp|grandparents?|great parents?|p1 main|p2 main|p1|p2)(?: |$)/;
    const slots = (r,scope) => {
        if (!scope) return r.members;
        if (scope === "main" || scope === "main parent" || scope === "parent") return r.heads;
        const pos = ["gp1","left"].includes(scope) ? 10 : ["gp2","right"].includes(scope) ? 20 : 0;
        const members = (scope === "p1" || scope === "p1 main") ? r.heads.slice(0,1) : (scope === "p2" || scope === "p2 main") ? r.heads.slice(1,2) :
            r.members.filter(m=>m.position && (!pos || m.position===pos));
        if (!members.length) throw unavailable;
        return members;
    };
    const branchSlots = (r,scope) => {
        if (scope === "p1" || scope === "p2") {
            const head = r.heads[scope === "p1" ? 0 : 1];
            if (!head) throw unavailable;
            return [head, ...(head.parents || [])];
        }
        return slots(r, scope);
    };
    function compile(text, target) {
        const literals = [];
        const hide = (_,v) => "§"+(literals.push(v)-1)+"§";
        if (text.includes("§")) fail("Unexpected character");
        let input = text.trim().replace(/^where\s+/i,"")
            .replace(/(?<![\p{L}\d])'((?:[^']|'')*)'|"([^"]*)"/gu,(_,a,b)=>hide(_,a != null ? a.replaceAll("''","'") : b))
            .replace(/([=,(]\s*)\[((?:[^\[\]]|\[[^\]]*\])*)\]/g,(_,sep,v)=>sep+hide(_,v));
        if (!input || /^where$/i.test(input)) fail("Expected a condition");
        if (input.includes('"') || /(^|\s)'/.test(input)) fail("Unclosed quote");
        input = input.replace(special,s=>hide(s,s)).replace(/;$/,"").trim();
        if (!input) fail("Expected a condition");
        const parts = input.split(/(>=|<=|<>|==|!=|[=<>(),+*/%]|(?<![a-z])-|-(?![a-z])|\bsort\s+by\b|\b(?:and|or|not|between|has|contains|in|does|have|like|ilike|mod)\b)/i)
            .map(x=>x.trim()).filter(Boolean).map(x=>x.replace(/§(\d+)§/g,(_,idx)=>literals[idx] != null ? literals[idx] : ""));
        let legacy, order, requiresTarget=false, explicitTarget=false;
        const groups = new Set(), scores=[], tokens=[];
        let depth=0;
        for (let k=0;k<parts.length;) {
            const key = norm(parts[k]);
            if (!depth && key==="sort by") {
                if (order) fail("Use one sort field");
                if (tokens.length && norm(tokens[tokens.length-1])==="and") tokens.pop();
                k++;
                if (k<parts.length && ["=","=="].includes(parts[k])) k++;
                if (!parts[k]) fail("Expected value after sort by");
                const value=parts[k++], label=norm(value);
                order=scoped(label).replace(/^total /,"").replace("white skills amount","white count");
                if (k<parts.length) {
                    if (norm(parts[k])!=="and") fail("Use AND after sort by");
                    if (!parts[k+1]) fail("Expected another condition");
                    k++;
                }
                continue;
            }
            if (!depth && (!k || norm(parts[k-1])==="and") && /^(target|(?:(?:my|your|owned) )?legacy)$/.test(key)) {
                if (!["=","=="].includes(parts[k+1]) || !parts[k+2]) fail("Expected value after "+key);
                const value=parts[k+2], label=norm(value);
                if (key==="target") {
                    if (explicitTarget) fail("Only one target allowed");
                    explicitTarget=true;
                    target=characters.get(label)?.[0] || Number(label);
                    if (!db.base[target] && !db.names[target]) fail("Unknown trainee · "+value);
                    if (target>9999 && !db.aptitudes[target]) target=Math.floor(target/100);
                } else {
                    if (legacy) fail("Only one legacy allowed");
                    const matches=roster.filter(v=>[String(v.tid),"#"+v.tid,norm(v.name),norm(v.name+" #"+v.tid)].includes(label));
                    if (matches.length!==1) fail("Choose a veteran by name and #ID");
                    legacy=matches[0];
                }
                k+=3;
                if (k<parts.length && norm(parts[k])!=="and" && norm(parts[k])!=="sort by") fail("Use AND after "+key);
                if (k<parts.length && norm(parts[k])==="and") {
                    if (!parts[k+1]) fail("Expected another condition");
                    k++;
                } else if (k>=parts.length && tokens.length && norm(tokens[tokens.length-1])==="and") tokens.pop();
                continue;
            }
            if (key==="(") depth++;
            if (key===")") depth--;
            tokens.push(parts[k++]);
        }
        if (depth) fail(depth>0 ? "Missing )" : "Unexpected )");
        let i=0;
        const peek=()=>norm(tokens[i] != null ? tokens[i] : "");
        const take=key=>peek()===key && (++i>0);
        const need=key=>take(key) || fail("Expected "+key);
        const read=()=>tokens[i++] || fail("Expected a value");
        const comparison=()=>/^(?:[<>]=?|==?|!=|<>)$/.test(peek());
        function factorInfo(name, allowFutureNumeric) {
            const byName=factors.get(norm(name));
            if (byName) {
                for (const id of byName) groups.add(id);
                return {ids:byName, star:null, known:true};
            }
            if (/^\d+$/.test(name)) {
                const n=+name;
                if (db.factors[n]) {
                    groups.add(n);
                    return {ids:[n], star:null, known:true};
                }
                if (n%10===0 && db.factors[n/10]) {
                    const g=n/10;
                    groups.add(g);
                    return {ids:[g], star:null, known:true};
                }
                const gRaw=Math.floor(n/100);
                const sRaw=n%100;
                if (n>=100 && sRaw>=1 && sRaw<=9 && db.factors[gRaw]) {
                    groups.add(gRaw);
                    return {ids:[gRaw], star:sRaw, known:true};
                }
                if (allowFutureNumeric && n>=10000) {
                    const gFuture=n%10===0 ? n/10 : Math.floor(n/100);
                    return {ids:[gFuture], star:null, known:false};
                }
            }
            fail("Unknown spark · "+name);
        }
        const factorIds=(name, allowFutureNumeric)=>factorInfo(name, allowFutureNumeric).ids;
        function sparkValue(scope,ids) {
            const isBranch = scope === "p1" || scope === "p2";
            const levels=row=>(isBranch ? branchSlots(row,scope) : slots(row,scope)).map(m=>sum(m.sparks,f=>ids.includes(f.group) ? f.stars : 0));
            const fn=row=>(scope && !isBranch) ? Math.max(0,...levels(row)) : sum(levels(row),x=>x);
            fn.levels=(scope && !isBranch) ? levels : row=>[fn(row)];
            fn.count=row=>levels(row).filter(Boolean).length;
            return fn;
        }
        function numeric(field) {
            const raw=scoped(field).replace(/ stars sum$/," stars").replace(/^total /,"");
            const scope=raw.match(scopePattern)?.[1];
            const name=raw.replace(scopePattern,"").replace(/^(blue|red|green|pink|white) (?:spark|factor) (count|stars)$/,"$1 $2");
            if (/^(follower num|followers|trainer name|account id|trainer id|inheritance id)$/.test(raw)) {
                fail("Borrow-only field (uma.moe only) · "+field);
            }
            if (factors.has(name)) {
                const ids=factorIds(name,false);
                return sparkValue(scope,ids);
            }
            const color=name.match(/^(blue|pink|red|green|white|common|scenario|race)(?: white)? (count|stars|skills amount|sparks?|factors?)$/);
            if (color) {
                const matches=row=>(scope ? branchSlots(row,scope).flatMap(x=>x.sparks) : row.line)
                    .filter(f=>colors[color[1]].includes(f.type));
                if (color[2]==="stars") return row=>sum(matches(row),f=>f.stars);
                if (/count|amount/.test(color[2])) return row=>matches(row).length;
                const fn=row=>Math.max(0,...fn.levels(row));
                fn.levels=row=>matches(row).map(f=>f.stars);
                return fn;
            }
            if (scope && !["main","main parent","parent"].includes(scope) && !["g1","g1 wins"].includes(name)) {
                fail("Unavailable for this slot · "+field);
            }
            switch(name) {
                case "rating": case "score": case "rank score": return r=>sum(r.heads,v=>v.score);
                case "rank": return r=>Math.max(...r.heads.map(v=>v.raw.rank != null ? v.raw.rank : NaN));
                case "rarity": return r=>Math.max(...r.heads.map(v=>v.raw.rarity != null ? v.raw.rarity : NaN));
                case "fans": return r=>sum(r.heads,v=>v.raw.fans != null ? v.raw.fans : NaN);
                case "wins": case "win count": return r=>sum(r.heads,v=>v.raw.wins != null ? v.raw.wins : NaN);
                case "g1": case "g1 wins": return r=>sum(slots(r,scope || "main"),m=>m.wins.length);
                case "affinity": requiresTarget=true; return r=>r.affinity != null ? r.affinity : NaN;
                case "race affinity": return r=>r.raceBonus;
                case "copies": return r=>Math.max(...r.heads.map(v=>v.copies));
                case "locked": case "protected": return r=>Number(r.heads.some(v=>v[name]));
                case "lb": case "limit break": case "limitbreak": case "limit break count": case "limitbreak count": case "min lb": case "minimum lb":
                    return r=>Math.max(...r.heads.flatMap(v=>(v.raw.support_card_list || []).map(c=>c.limit_break_count)));
                case "support card count": case "support cards count":
                    return r=>sum(r.heads,v=>v.raw.support_card_list ? v.raw.support_card_list.length : NaN);
                case "id": case "trained chara id": return r=>r.heads[0].tid;
                default: fail("Unknown field · "+field);
            }
        }
        function testValue(fn) {
            if (take("between")) {
                const lo=arithmetic(); need("and"); const hi=arithmetic();
                if (fn.predicate || lo.predicate || hi.predicate) fail("Expected a number");
                return r=>{
                    const low=lo(r), high=hi(r);
                    const values=fn.levels ? fn.levels(r) : [fn(r)];
                    if (!values.length || ![low,high,...values].every(Number.isFinite)) throw unavailable;
                    return values.some(x=>x>=low && x<=high);
                };
            }
            if (!comparison()) return fn;
            if (fn.predicate) fail("Unexpected comparison");
            const operator=read(), op=ops[operator];
            if (/^\d+x$/i.test(peek())) {
                if (!fn.count) fail("Use x with a named spark");
                const n=parseInt(read(),10);
                return r=>op(fn.count(r),n);
            }
            const rhs=arithmetic();
            if (rhs.predicate) fail("Expected a number");
            return r=>{
                const right=rhs(r);
                if (!Number.isFinite(right)) throw unavailable;
                if (fn.levels) {
                    const levels=fn.levels(r);
                    if (!levels.length) throw unavailable;
                    if (operator==="!=" || operator==="<>") return levels.every(x=>x!==right);
                    return levels.some(x=>(x>0 || right===0) && op(x,right));
                }
                const left=fn(r);
                if (!Number.isFinite(left)) throw unavailable;
                return op(left,right);
            };
        }
        function parseSparkSum() {
            const rawField=scoped(read());
            const scope=rawField.match(scopePattern)?.[1];
            const rest=rawField.replace(scopePattern,"");
            const colorMatch=rest.match(/^(blue|pink|red|green|white)\s+(?:sparks?|factors?)$/);
            if (!colorMatch) fail("Expected spark field in spark_sum · "+rawField);
            need(",");
            const targetVal=read();
            need(")");
            const info=factorInfo(targetVal,true);
            const allowed=colors[colorMatch[1]];
            if (info.known && allowed && !info.ids.some(id=>db.factors[id] && allowed.includes(db.factors[id][1]))) {
                fail("Wrong spark color · "+targetVal);
            }
            const ids=info.ids;
            return row=>sum(branchSlots(row,scope),m=>sum(m.sparks,f=>ids.includes(f.group) ? f.stars : 0));
        }
        function atom() {
            if (take("(")) { const fn=expression(); need(")"); return fn; }
            if (take("-")) { const value=atom(); return r=>-value(r); }
            const field=read();
            if (norm(field)==="spark sum" && take("(")) return parseSparkSum();
            if (/^\d+(\.\d+)?$/.test(field)) return ()=>Number(field);
            if (/^(true|false)$/i.test(field)) return ()=>Number(norm(field)==="true");
            return numeric(field);
        }
        function arithmetic(min=1) {
            let fn=atom();
            while (true) {
                const level=["*","/","%","mod"].includes(peek()) ? 2 : ["+","-"].includes(peek()) ? 1 : 0;
                if (level<min) return fn;
                const left=fn, op=ops[norm(read())], right=arithmetic(level+1);
                if (left.predicate || right.predicate) fail("Expected a number");
                fn=r=>op(left(r),right(r));
            }
        }
        function list(item) {
            if (!take("(")) return [item()];
            const result=[];
            do { result.push(item()); } while (take(","));
            need(")");
            return result;
        }
        function preference(key) {
            const lineage=key.startsWith("lineage");
            const weights={priority:0,weight:1,...(lineage ? {stack_weight:1000,base:110,decay:50,occurrence_weight:0} :
                {type_weight:100,level_weight:1,match_weight:0,proc_weight:0,proc_kind:3,affinity:0})};
            const skills=[];
            take("in") || take("=");
            list(()=>{
                if (peek()==="(") {
                    list(()=>skills.push(factorIds(read(),true)));
                    return;
                }
                const skill=read();
                if (peek()==="=") {
                    i++;
                    const param=norm(skill).replaceAll(" ","_").replace(/^(group|priority_group|prio_group)$/,"priority");
                    if (!Object.prototype.hasOwnProperty.call(weights,param)) fail("Unsupported weight · "+skill);
                    const sign=take("-") ? -1 : 1;
                    const n=Number(read())*sign;
                    if (!Number.isFinite(n)) fail("Expected a number");
                    weights[param]=param==="priority" ? Math.max(0,n) : n;
                } else skills.push(factorIds(skill,true));
            });
            if (!skills.length) fail("Expected at least one skill");
            const score=r=>{
                if (lineage) {
                    const copies=skills.map(ids=>r.members.filter(m=>m.sparks.some(f=>ids.includes(f.group))).length)
                        .filter(Boolean).sort((a,b)=>b-a);
                    return sum(copies,n=>n*weights.occurrence_weight)+copies.reduce((s,n,j)=>
                        s+weights.stack_weight*(weights.base/100)**n*(weights.decay/100)**j,0);
                }
                const main=r.heads.flatMap(m=>m.sparks);
                const pool=key.includes("main") ? main : key.includes("any") ? [...r.line,...main] : r.line;
                return sum(skills,ids=>{
                    const hits=pool.filter(f=>ids.includes(f.group));
                    if (!hits.length) return 0;
                    const copies=key.includes("main") ? hits.length : sum(r.members,m=>m.sparks.filter(f=>ids.includes(f.group)).length);
                    let pts = weights.type_weight+copies*weights.match_weight+sum(hits,f=>f.stars)*weights.level_weight;
                    if (weights.proc_weight !== 0) {
                        const activeSlots = key.includes("main") ? r.heads : r.members;
                        let missProd = 1;
                        const aff = Number.isFinite(r.affinity) ? r.affinity : weights.affinity;
                        const affScale = 1 + Math.max(0, aff) / 100;
                        for (const m of activeSlots) {
                            const slotMult = m.position ? 0.5 : 1;
                            for (const f of m.sparks) {
                                if (!ids.includes(f.group)) continue;
                                const baseRate = (f.type === 5 ? [0, 0.01, 0.02, 0.03] : [0, 0.03, 0.06, 0.09])[f.stars] || 0;
                                const p = Math.min(1, baseRate * slotMult * affScale);
                                missProd *= (1 - p);
                            }
                        }
                        const prob = 1 - Math.pow(missProd, 2);
                        pts += weights.proc_weight * prob;
                    }
                    return pts;
                });
            };
            scores.push({priority:weights.priority,fn:r=>score(r)*weights.weight});
            return () => true;
        }
        function parsePrefixSetOp(fnKey) {
            i++;
            need("(");
            const rawField=scoped(read());
            need(",");
            const scope=rawField.match(scopePattern)?.[1];
            const fieldName=rawField.replace(scopePattern,"");
            const isRace=/^(race wins|win saddles|race results)$/.test(fieldName);
            const colorMatch=fieldName.match(/^(blue|pink|red|green|white)\s+(?:sparks?|factors?)$/);
            if (!isRace && !colorMatch) fail("Unsupported field in "+fnKey+" · "+rawField);
            const all=fnKey==="has all" || fnKey==="contains all" || fnKey==="all";
            const tests=list(()=>{
                const value=read(), v=norm(value);
                if (isRace) {
                    const ids=races.get(v) || (/^\d+$/.test(v) ? [+v] : null);
                    if (!ids) fail("Unknown race · "+value);
                    return r=>slots(r,scope || "main").some(m=>m.saddles.some(id=>ids.includes(id)));
                }
                const info=factorInfo(value,true);
                const allowed=colors[colorMatch[1]];
                if (info.known && allowed && !info.ids.some(id=>db.factors[id] && allowed.includes(db.factors[id][1]))) {
                    fail("Wrong spark color · "+value);
                }
                const isBranch = scope === "p1" || scope === "p2";
                const totalFn=row=>sum(branchSlots(row,scope),m=>sum(m.sparks,f=>info.ids.includes(f.group) ? f.stars : 0));
                if (info.star!=null) {
                    return (scope && !isBranch) ? row=>slots(row,scope).some(m=>sum(m.sparks,f=>info.ids.includes(f.group) ? f.stars : 0)===info.star)
                        : row=>totalFn(row)===info.star;
                }
                return row=>totalFn(row)>0;
            });
            need(")");
            return r=>all ? tests.every(t=>t(r)) : tests.some(t=>t(r));
        }
        function parseSupportCall() {
            const conds=[];
            do {
                const raw=read(), key=norm(raw);
                if (/^(id|support card id|card id)$/.test(key) && comparison()) {
                    const op=ops[read()], val=read(), v=norm(val);
                    const ids=supports.get(v) || (/^\d+$/.test(v) ? [+v] : null);
                    if (!ids) fail("Unknown support · "+val);
                    conds.push(card=>ids.some(id=>op(card.support_card_id,id)));
                } else if (/^(lb|limitbreak|limit break|limit ?break count|min lb|minimum lb)$/.test(key) && comparison()) {
                    const op=ops[read()], n=Number(read());
                    if (!Number.isFinite(n)) fail("Expected a limit break number");
                    conds.push(card=>op(card.limit_break_count,n));
                } else if (/^(exp|experience)$/.test(key) && comparison()) {
                    read();
                    const n=Number(read());
                    if (!Number.isFinite(n)) fail("Expected a number");
                } else {
                    const ids=supports.get(key) || (/^\d+$/.test(key) ? [+key] : null);
                    if (!ids) fail("Unknown support · "+raw);
                    conds.push(card=>ids.includes(card.support_card_id));
                }
            } while (take(","));
            need(")");
            return r=>{
                if (r.heads.some(m=>!Array.isArray(m.raw.support_card_list))) throw unavailable;
                const cards=r.heads.flatMap(m=>m.raw.support_card_list);
                return cards.some(card=>conds.every(fn=>fn(card)));
            };
        }
        function clause() {
            if (take("not")) { const fn=condition(clause()); return r=>!fn(r); }
            const key=scoped(peek());
            if (/^(optional( main| any)?|lineage) white$/.test(key)) { i++; return preference(key); }
            if (/^(has|contains|overlaps|has all|contains all|any|all)$/.test(key) && tokens[i+1]==="(") {
                return parsePrefixSetOp(key);
            }
            if (/^(follower num|followers|trainer name|account id|trainer id|inheritance id)$/.test(key)) {
                fail("Borrow-only field (uma.moe only) · "+tokens[i]);
            }
            const scope=key.match(scopePattern)?.[1];
            const name=key.replace(scopePattern,"");
            const slotCharacter=scope && !name && /^(=|==|!=|<>|in|not)$/i.test(tokens[i+1]);
            const kind=slotCharacter || /^(characters?|umas?|charas?|chara id)$/.test(name) ? "character" :
                /^(race wins|win saddles|race results)$/.test(name) ? "race" :
                /^(scenario|scenario id)$/.test(name) ? "scenario" :
                /^(support card|support card id|has support card|support|card)$/.test(name) ? "support" :
                /^(name|outfit|mark)$/.test(name) ? "text" : "";
            if (scope && !["main","main parent","parent"].includes(scope) && (["scenario","support","text"].includes(kind) || name==="rank")) {
                fail("Unavailable for this slot · "+key);
            }
            if (name==="rank" && tokens[i+1] && ranks.includes(tokens[i+2]?.toUpperCase()) && /^(?:[<>]=?|==?|!=|<>)$/.test(tokens[i+1])) {
                const op=ops[tokens[i+1]], n=ranks.indexOf(tokens[i+2].toUpperCase())+1;
                i+=3;
                return r=>{
                    if (r.heads.some(v=>v.raw.rank!=null && op(v.raw.rank,n))) return true;
                    if (r.heads.some(v=>v.raw.rank==null)) throw unavailable;
                    return false;
                };
            }
            const implied=["has","contains","does"].includes(key);
            const collection=implied || scope && !name || /^(?:(blue|pink|red|green|white) )?(sparks?|skills?|factors?)$/.test(name) &&
                /^(has|does|contains|in|not)$/i.test(tokens[i+1]);
            if (!kind && !collection) {
                const value=arithmetic();
                const fn=testValue(value);
                if (fn===value && !value.predicate) fn.numeric=true;
                return fn;
            }
            if (!implied) i++;
            const supportCall=kind==="support" && take("(");
            if (supportCall) return parseSupportCall();
            const neg=take("not") || take("!=") || take("<>") || (take("does") && need("not") && need("have"));
            const like=take("ilike") ? "i" : take("like") ? "s" : "";
            if (!like && !take("has") && !take("contains") && !take("in") && !take("=") && !take("==") && !neg) fail("Expected a comparison");
            const all=take("all");
            if (!all) take("any");
            const tests=list(()=>{
                const value=read(), v=norm(value);
                if (kind==="text") {
                    if (like && (value.length>180 || (value.match(/%/g)||[]).length>6)) fail("Pattern too long");
                    const pattern=like && new RegExp("^"+escape(value).replaceAll("%",".*").replaceAll("_",".")+"$",like);
                    return r=>r.heads.some(m=>pattern ? pattern.test(m[name]) : norm(m[name])===v);
                }
                if (like) fail("Use LIKE with name, outfit or mark");
                if (kind==="scenario") {
                    const id=Number(v) || ({aoharu:2,mant:4,ura:1,gm:5,gl:3})[v] || scenarios.map(norm).indexOf(v)+1;
                    if (!scenarios[id-1]) fail("Unknown scenario · "+value);
                    return r=>{
                        if (r.heads.some(m=>Number(m.raw.scenario_id)===id)) return true;
                        if (r.heads.some(m=>!Number(m.raw.scenario_id))) throw unavailable;
                        return false;
                    };
                }
                if (kind) {
                    const dict={character:characters,race:races,support:supports}[kind];
                    const ids=dict.get(v) || (/^\d+$/.test(v) ? [+v] : null);
                    if (!ids) fail("Unknown "+kind+" · "+value);
                    if (kind==="race") return r=>slots(r,scope || "main").some(m=>m.saddles.some(id=>ids.includes(id)));
                    if (kind==="character") return r=>slots(r,scope).some(m=>ids.includes(m.id) || ids.includes(m.card));
                    return card=>ids.includes(card.support_card_id);
                }
                const ids=factorIds(value,true);
                const types=colors[name.split(" ")[0]];
                if (types && !ids.some(id=>!db.factors[id] || types.includes(db.factors[id][1]))) fail("Wrong spark color · "+value);
                const fn=sparkValue(scope,ids);
                return comparison() ? testValue(fn) : r=>fn(r)>0;
            });
            const matches=x=>all ? tests.every(t=>t(x)) : tests.some(t=>t(x));
            if (kind==="support") {
                let lb=()=>true;
                if (peek()==="and" && /^(lb|limitbreak|limit break|limit ?break count|min lb|minimum lb)$/.test(norm(tokens[i+1]))) {
                    i+=2;
                    if (!comparison()) fail("Expected a limit break comparison");
                    const op=ops[read()], n=Number(read());
                    if (!Number.isFinite(n)) fail("Expected a limit break number");
                    lb=card=>op(card.limit_break_count,n);
                }
                return r=>{
                    if (r.heads.some(m=>!Array.isArray(m.raw.support_card_list))) throw unavailable;
                    const cards=r.heads.flatMap(m=>m.raw.support_card_list).filter(lb);
                    return neg!==(all ? tests.every(t=>cards.some(t)) : cards.some(matches));
                };
            }
            if (all && scope && !kind && scope!=="p1" && scope!=="p2") {
                return r=>{
                    const members=slots(r,scope);
                    if (!members.length) throw unavailable;
                    const single=m=>matches({members:[m],heads:[m]});
                    return neg!==(scope==="gp" ? members.every(single) : members.some(single));
                };
            }
            return r=>neg!==matches(r);
        }
        function condition(fn) {
            if (fn.numeric) fail("Expected a comparison");
            return fn;
        }
        function combine(left,right,decisive) {
            return r=>{
                let value;
                try { value=left(r); }
                catch (error) {
                    if (error===unavailable && right(r)===decisive) return decisive;
                    throw error;
                }
                return value===decisive ? decisive : right(r);
            };
        }
        function conjunction() {
            let fn=clause();
            while (take("and")) {
                const left=condition(fn), right=condition(clause());
                fn=combine(left,right,false);
            }
            return fn;
        }
        function expression() {
            let fn=conjunction();
            while (take("or")) {
                const left=condition(fn), right=condition(conjunction());
                fn=combine(left,right,true);
            }
            if (!fn.numeric) fn.predicate=true;
            return fn;
        }
        const test=tokens.length ? condition(expression()) : ()=>true;
        if (i<tokens.length) fail("Unexpected · "+tokens[i]);
        if (order) scores.push({priority:-1,fn:numeric(order)});
        if (requiresTarget && !target) fail("Choose a trainee for affinity");
        if (legacy && legacy.id===(target>9999 ? Math.floor(target/100) : +target)) fail("Legacy and trainee must differ");
        const priorities=[...new Set(scores.map(s=>s.priority))].sort((a,b)=>a-b);
        function match(a,b,affinity) {
            const heads=b ? [a,b] : [a];
            let combined;
            const row={heads,affinity,members:heads.flatMap(v=>[v,...v.parents]),
                get raceBonus() { return sum(heads,v=>v.raceBonus)+(b ? 3*a.wins.filter(k=>b.wins.includes(k)).length : 0); },
                get line() {
                    if (!b) return a.line;
                    if (combined) return combined;
                    const byId=new Map(a.line.map(f=>[f.group,f]));
                    for (const f of b.line) {
                        const prior=byId.get(f.group);
                        byId.set(f.group,prior ? {...f,stars:f.stars+prior.stars} : f);
                    }
                    return combined=[...byId.values()];
                }};
            try {
                if (test(row)!==true) return null;
                return priorities.map(p=>sum(scores,s=>s.priority===p ? s.fn(row) : 0));
            } catch (error) {
                if (error===unavailable) return null;
                throw error;
            }
        }
        const directional=tokens.some(token=>/^p[12](?: |$)/.test(norm(token)));
        return {match,legacy,target,groups,directional,ordered:!!scores.length};
    }
    function suggest(input,cleanup,paired) {
        const examples=cleanup ? ["Main blue sparks <= 2 and Copies > 1","Main white count < 4","Wins < 10 and Main pink sparks = 1"] :
            paired ? ["Affinity >= 300 and Mile >= 4","Speed + Power >= 12","has all (Groundwork, Mile)"] :
            ["Main Speed = 3","Groundwork >= 2 and Mile >= 4","White count >= 12","target = Special Week and Affinity >= 100"];
        if (!input.trim()) return {from:0,values:examples};
        if (/(?:\b\d+x?|\))\s+$/i.test(input)) return {from:input.length,values:["and ","or "]};
        const fields=["Main","GP1","GP2","GP","has all (","has any (","does not have","Rating","Rank","Copies","Wins","White count","Blue stars","Pink stars","Green stars","White stars","Common white count","Race white count","Scenario white count","Affinity","Race affinity","Race wins has","Characters in (","Main character =","Scenario =","Support card =","Target =","Owned legacy =","Sort by =","optional white in (","lineage white in ("];
        const context=input.split(/\b(?:and|or)\s+/i).pop().trimStart();
        const value=context.match(/^(.*?)(?:[=<>!]+|\b(?:has|contains|have|in)\b)\s*(?:(?:all|any)\s*)?\(?([^,]*,)*\s*(.*)$/i);
        let choices, typed;
        if (value) {
            const field=scoped(value[1]);
            typed=value[3];
            if (field.includes("legacy")) choices=legacyNames.map(x=>"["+x+"]");
            else if (/target|chara|uma/.test(field) || (scopePattern.test(field) && !field.replace(scopePattern,"") && !/\b(?:has|contains|have)\b/i.test(context))) choices=[...Object.values(db.base),...skins,...Object.values(db.names).filter(x=>x.startsWith("[")).map(x=>x.replace(/^\[(.*?)\] (.+)$/,"$2 [$1]"))];
            else if (/race wins|saddles/.test(field)) choices=Object.values(db.g1);
            else if (field==="scenario") choices=scenarios;
            else if (field==="rank") choices=ranks;
            else if (field==="sort by") choices=["Total Blue stars","Total Pink stars","Total Green stars","Total White stars","White skills amount","Rating","Affinity"];
            else if (/^(support card|support|card)$/.test(field)) choices=Object.values(db.supports);
            else if (/\b(?:has|contains|have|in)\b/i.test(context)) choices=Object.values(db.factors).map(f=>f[0]);
            else return null;
        } else {
            const rest=context.replace(/^not\s+/i,"");
            typed=rest.replace(/^(?:Main Parent|Main|Parent|GP[12]?|Left|Right|P[12])\s+/i,"");
            const slot=typed!==rest;
            if (/\s$/.test(input) && (factors.has(norm(typed)) || /^(?:rating|rank|copies|wins|(?:race )?affinity|(?:.* )?(?:count|stars|sparks))$/i.test(typed.trim()))) {
                return {from:input.length,values:[">= ","= ","<= ","!= ","between "]};
            }
            const scopedFields=["Speed","Stamina","Power","Guts","Wit","character =","has all (","has any (","does not have","White count","Blue stars","Pink stars","Green stars","White stars","Race wins has"];
            choices=[...(slot ? scopedFields : fields),...Object.values(db.factors).map(f=>f[0])];
        }
        const bracket=typed.startsWith("[");
        const prefix=norm(bracket ? typed.slice(1).replace(/\]$/,"") : typed);
        const values=[...new Set(choices)].filter(x=>norm(x).includes(prefix) && norm(x)!==prefix)
            .sort((a,b)=>Number(norm(b).startsWith(prefix))-Number(norm(a).startsWith(prefix))).slice(0,9);
        return {from:input.length-typed.length,values:bracket ? values.map(x=>x.startsWith("[") ? x : "["+x+"]") : values};
    }
    return {compile,suggest};
}
if (typeof module!=="undefined") module.exports=createVeteranUql;

"use strict";

(function () {
    const PARTICLE_COUNT = 30;
    const IDLE_EMBER_COUNT = 7;
    const FLOATS_PER_VERT = 8;
    const VERTS_PER_QUAD = 6;
    const IGNITION_DURATION_SEC = 0.65;

    const BG_VS_SRC = `
precision highp float;
attribute vec2 aPos;
varying vec2 vUv;
void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

    const BG_FS_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;
uniform float uAspect;
uniform float uBreath;
uniform float uTime;
uniform vec2 uGrainOffset;
uniform vec3 uAccent;
uniform vec2 uAnchor;
uniform float uForgeGain;
uniform float uGoddessMix;
uniform float uGrainGain;
uniform float uGrainAttenMode;
uniform float uIgnitionEnv;
uniform float uIgnitionEase;
uniform vec2 uParallax;
uniform vec4 uFaceShield;
uniform vec4 uHudShield;

float filmHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float smoothWave(float x) {
    float tri = 1.0 - abs(fract(x) * 2.0 - 1.0);
    return tri * tri * (3.0 - 2.0 * tri);
}

float faceShieldMask(vec2 uv, vec4 sh) {
    vec2 d = (uv - sh.xy) / max(sh.zw, vec2(0.04));
    return smoothstep(0.56, 1.12, length(d));
}

float hudBoxMask(vec2 uv, vec4 box) {
    if (box.z <= box.x || box.w <= box.y) return 1.0;
    vec2 c = (box.xy + box.zw) * 0.5;
    vec2 he = (box.zw - box.xy) * 0.5;
    vec2 q = abs(uv - c) - he;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    return smoothstep(0.0, 0.055, d);
}

vec3 evalBookHeightAndGrad(vec2 uv, float aspect) {
    vec2 focus = uAnchor + vec2(uParallax.x * 0.032, uParallax.y * 0.016);
    vec2 d = (uv - focus) * vec2(max(aspect * 0.62, 0.45), 1.0);
    float r2 = dot(d, d);
    float h = exp(-r2 * 4.4);
    return vec3(h, -8.8 * d.x * h, -8.8 * d.y * h);
}

void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);

    float hudClear = hudBoxMask(uv, uHudShield);

    float hemiAtten = 0.50;
    if (uGrainAttenMode > 1.5) {
        hemiAtten = 1.0 - smoothstep(0.32, 0.42, uv.y);
    } else if (uGrainAttenMode > 0.5) {
        hemiAtten = smoothstep(0.48, 0.58, uv.x);
    } else if (uGrainAttenMode < -0.5) {
        hemiAtten = smoothstep(0.52, 0.42, uv.x);
    }

    float gGain = uGrainGain * hemiAtten * hudClear;
    float silver = filmHash(mod(gl_FragCoord.xy + uGrainOffset, 1024.0)) - 0.5;
    float gPos = max(silver, 0.0) * (gGain * 2.0);
    float gNeg = max(-silver, 0.0) * (gGain * 2.2);
    vec4 grainSample = silver >= 0.0
        ? vec4(vec3(0.95, 0.90, 0.86) * gPos, gPos)
        : vec4(0.0, 0.0, 0.0, gNeg * 0.88);
    vec3 outRgb = grainSample.rgb;
    float outAlpha = grainSample.a;

    float activeForge = uForgeGain + uIgnitionEnv;
    float forgeHemi = uGrainAttenMode > 1.5
        ? (1.0 - smoothstep(0.30, 0.42, uv.y))
        : smoothstep(0.48, 0.60, uv.x);
    if (activeForge > 0.002 && forgeHemi > 0.001) {
        vec3 field = evalBookHeightAndGrad(uv, uAspect);
        float faceProt = mix(0.04, 1.0, faceShieldMask(uv, uFaceShield));
        float guard = forgeHemi * faceProt * hudClear;

        float slopeBias = 0.90 + 0.10 * clamp(field.y - field.z * 0.5, -1.0, 1.0);
        float convect = 0.84 + 0.16 * smoothWave(uv.y * 2.2 + uTime * 0.34 + field.x * 0.45);
        float aura = field.x * slopeBias * convect;
        float hearth = field.x * field.x;

        float lowerBellows = 0.0;
        if (uGrainAttenMode < 1.5) {
            vec2 ld = (uv - vec2(0.75, 0.78)) * vec2(max(uAspect * 0.58, 0.45), 1.15);
            lowerBellows = exp(-dot(ld, ld) * 4.6) * convect;
        }

        vec3 forgeAmber = vec3(0.98, 0.48, 0.16);
        vec3 oikomiGold = vec3(1.00, 0.80, 0.38);
        vec3 outerTint = mix(forgeAmber, uAccent, clamp(0.32 + uGoddessMix * 0.50, 0.0, 0.82));
        vec3 coreTint = mix(oikomiGold, uAccent, clamp(uGoddessMix * 0.38, 0.0, 0.38));

        float steadyScale = uForgeGain * uBreath * guard;
        float auraEnergy = (aura * 0.19 + lowerBellows * 0.09) * steadyScale;
        float hearthEnergy = hearth * 0.14 * steadyScale;

        float expandField = pow(max(field.x, 0.0001), mix(1.6, 0.65, uIgnitionEase));
        float ignitionEnergy = expandField * 0.22 * uIgnitionEnv * guard;

        vec3 forgeRgb = outerTint * auraEnergy + coreTint * (hearthEnergy + ignitionEnergy);
        float forgeTotal = auraEnergy + hearthEnergy + ignitionEnergy;

        outRgb += forgeRgb;
        outAlpha += forgeTotal;
    }

    float a = clamp(outAlpha, 0.0, 0.56);
    outRgb = min(clamp(outRgb, 0.0, 1.0), vec3(a));
    gl_FragColor = vec4(outRgb, a);
}
`;

    const PT_VS_SRC = `
precision highp float;
attribute vec2 aCorner;
attribute vec4 aSeed;
attribute vec2 aTier;

uniform vec2 uCssSize;
uniform float uSimTime;
uniform float uRunning;
uniform float uEmberGain;
uniform vec2 uParallax;
uniform float uStacked;

varying vec2 vLocal;
varying vec2 vScreenUv;
varying float vTemp;
varying float vAlpha;

void main() {
    float tier = aTier.x;
    float aIdx = aTier.y;
    float surgeGate = aIdx < 6.5 ? 1.0 : smoothstep(0.05, 0.68, uRunning);
    if (surgeGate < 0.004 || uEmberGain < 0.004) {
        vLocal = aCorner;
        vScreenUv = vec2(2.0);
        vTemp = 0.0;
        vAlpha = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    float idxNorm = aIdx * 0.0333333333;
    float speedMul = tier < 0.5 ? mix(0.024, 0.056, uRunning) : 0.094;
    float baseSpeed = speedMul * (0.74 + 0.52 * aSeed.z);
    float life = fract(aSeed.y + uSimTime * baseSpeed);

    float yStart = uStacked > 0.5
        ? (0.36 + 0.06 * aSeed.z)
        : mix(0.78 + 0.18 * aSeed.z, 0.86 + 0.18 * aSeed.z, uRunning);
    float yEnd = uStacked > 0.5
        ? mix(0.05 + 0.04 * aSeed.w, -0.04, uRunning)
        : mix(0.14 + 0.08 * aSeed.w, -0.06, uRunning);
    float yPos = mix(yStart, yEnd, life);

    float freqA = 0.68 + aSeed.z * 1.05;
    float ampA = tier < 0.5
        ? mix(0.009, 0.016, uRunning)
        : (0.015 + 0.011 * aSeed.z);
    float phaseA = uSimTime * freqA + idxNorm * 21.7;
    float swayA = sin(phaseA) * ampA;

    float freqB = 1.65 + aSeed.w * 1.45;
    float ampB = tier < 0.5
        ? mix(0.003, 0.006, uRunning)
        : (0.005 + 0.005 * aSeed.w);
    float phaseB = uSimTime * freqB + idxNorm * 43.1;
    float swayB = sin(phaseB) * ampB;

    float windSlope = (0.032 - 0.062 * aSeed.w) * (tier < 0.5 ? mix(0.45, 0.90, uRunning) : 1.05);
    float windDrift = life * windSlope;

    float pxScale = tier < 0.5 ? 0.010 : 0.020;
    float pyScale = tier < 0.5 ? 0.005 : 0.010;
    float baseX = uStacked > 0.5
        ? (0.08 + clamp((aSeed.x - 0.50) * 2.1739, 0.0, 1.0) * 0.86)
        : aSeed.x;
    float xPos = baseX + swayA + swayB + windDrift + uParallax.x * pxScale;
    yPos += uParallax.y * pyScale;

    vec2 centerUv = vec2(xPos, yPos);

    float fadeIn = smoothstep(0.0, 0.15, life);
    float fadeOut = 1.0 - smoothstep(0.68, 1.0, life);
    float tierAlpha = tier < 0.5 ? mix(0.54, 0.92, uRunning) : 1.0;
    float alpha = fadeIn * fadeOut * tierAlpha * uEmberGain * surgeGate;

    if (alpha < 0.004) {
        vLocal = aCorner;
        vScreenUv = centerUv;
        vTemp = 0.0;
        vAlpha = 0.0;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    float pxSize = tier < 0.5
        ? mix(1.8, 2.7, aSeed.z) * mix(1.0, 1.25, uRunning)
        : mix(3.0, 5.2, aSeed.z);

    vec2 safeCss = max(uCssSize, vec2(2.0));
    float vx = cos(phaseA) * ampA * freqA + cos(phaseB) * ampB * freqB + windSlope * baseSpeed;
    float vy = (yEnd - yStart) * baseSpeed;
    vec2 velPx = vec2(vx, vy) * safeCss;
    float velAng = atan(min(velPx.y, -0.001), velPx.x);

    float spinSign = aSeed.w > 0.5 ? 1.0 : -1.0;
    float ang = velAng;
    vec2 shapeScale = vec2(1.0, 1.0);

    if (tier < 0.5) {
        float tumbleDelta = sin(uSimTime * (0.7 + aSeed.w * 1.1) * spinSign + idxNorm * 14.3) * 0.65 * (1.0 - uRunning);
        ang = velAng + tumbleDelta;
        shapeScale = vec2(mix(1.06, 2.25, uRunning), mix(0.94, 0.52, uRunning));
    } else {
        float streakLen = mix(2.2, 3.3, aSeed.w);
        float streakWid = mix(0.56, 0.44, aSeed.z);
        shapeScale = vec2(mix(1.4, streakLen, uRunning), mix(0.72, streakWid, uRunning));
    }

    float ca = cos(ang);
    float sa = sin(ang);
    vec2 localPx = aCorner * shapeScale * pxSize;
    vec2 rotPx = vec2(
        localPx.x * ca - localPx.y * sa,
        localPx.x * sa + localPx.y * ca
    );

    vec2 vertUv = centerUv + rotPx / safeCss;

    float flicker = 0.78 + 0.22 * sin(uSimTime * (3.8 + aSeed.z * 2.6) + idxNorm * 31.7);
    float heatShift = mix(-0.22, 0.30, uRunning);
    vTemp = clamp((1.0 - life * 0.64) * flicker + heatShift, 0.0, 1.0);
    vLocal = aCorner;
    vScreenUv = vertUv;
    vAlpha = alpha;

    vec2 ndc = vec2(vertUv.x * 2.0 - 1.0, 1.0 - vertUv.y * 2.0);
    gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

    const PT_FS_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec3 uAccent;
uniform vec4 uFaceShield;
uniform vec4 uHudShield;
uniform vec2 uHemiClip;

varying vec2 vLocal;
varying vec2 vScreenUv;
varying float vTemp;
varying float vAlpha;

vec3 blackbodyEmber(float temp) {
    vec3 ash = vec3(0.659, 0.106, 0.220);
    vec3 molten = vec3(0.957, 0.565, 0.188);
    vec3 spark = vec3(1.000, 0.949, 0.792);
    vec3 low = mix(ash, molten, smoothstep(0.0, 0.56, temp));
    return mix(low, spark, smoothstep(0.52, 1.0, temp));
}

float faceShieldMask(vec2 uv, vec4 sh) {
    vec2 d = (uv - sh.xy) / max(sh.zw, vec2(0.04));
    return smoothstep(0.68, 1.22, length(d));
}

float hudBoxMask(vec2 uv, vec4 box) {
    if (box.z <= box.x || box.w <= box.y) return 1.0;
    vec2 c = (box.xy + box.zw) * 0.5;
    vec2 he = (box.zw - box.xy) * 0.5;
    vec2 q = abs(uv - c) - he;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    return smoothstep(0.0, 0.045, d);
}

void main() {
    float r2 = dot(vLocal, vLocal);
    if (r2 >= 1.0) {
        discard;
    }

    float hemiMask = 1.0;
    if (uHemiClip.x > 0.001) {
        hemiMask *= smoothstep(uHemiClip.x, uHemiClip.x + 0.045, vScreenUv.x);
    }
    if (uHemiClip.y > 0.001) {
        hemiMask *= 1.0 - smoothstep(uHemiClip.y - 0.06, uHemiClip.y, vScreenUv.y);
    }
    float shield = faceShieldMask(vScreenUv, uFaceShield)
        * hudBoxMask(vScreenUv, uHudShield)
        * hemiMask;
    if (shield <= 0.001) {
        discard;
    }

    float core = exp(-r2 * 7.2);
    float halo = exp(-r2 * 2.4) * 0.34;
    float edge = 1.0 - r2;
    float shape = (core + halo) * (edge * edge);
    float coreBoost = core * 0.40;

    float alpha = clamp(shape * vAlpha * shield, 0.0, 0.96);
    if (alpha <= 0.001) {
        discard;
    }

    vec3 col = blackbodyEmber(clamp(vTemp + coreBoost, 0.0, 1.0));
    col = clamp(mix(col, uAccent, 0.14), 0.0, 1.0);
    gl_FragColor = vec4(col * alpha, alpha);
}
`;

    function nowMs() {
        return window.performance && typeof window.performance.now === "function"
            ? window.performance.now()
            : Date.now();
    }

    function clamp(val, lo, hi) {
        return val < lo ? lo : (val > hi ? hi : val);
    }

    function frac(x) {
        return x - Math.floor(x);
    }

    function isLandscapePhoneViewport(w, h) {
        return h <= 460 && w >= 600;
    }

    function isStackedViewport(w, h) {
        return w < 960 && !isLandscapePhoneViewport(w, h);
    }

    function isTextInputFocused() {
        const el = document.activeElement;
        if (!el) return false;
        const tag = el.tagName;
        return tag === "INPUT" || tag === "TEXTAREA" || Boolean(el.isContentEditable);
    }

    function bindMediaQueryChange(mql, handler) {
        if (!mql) return;
        if (typeof mql.addEventListener === "function") {
            mql.addEventListener("change", handler);
        } else if (typeof mql.addListener === "function") {
            mql.addListener(handler);
        }
    }

    function unbindMediaQueryChange(mql, handler) {
        if (!mql) return;
        if (typeof mql.removeEventListener === "function") {
            mql.removeEventListener("change", handler);
        } else if (typeof mql.removeListener === "function") {
            mql.removeListener(handler);
        }
    }

    function replaceCanvasFor2D(canvas) {
        if (!canvas || !canvas.parentNode) {
            return canvas;
        }
        const clone = document.createElement("canvas");
        if (canvas.id) {
            clone.id = canvas.id;
        }
        if (canvas.className) {
            clone.className = canvas.className;
        }
        clone.setAttribute("aria-hidden", "true");
        canvas.parentNode.replaceChild(clone, canvas);
        return clone;
    }

    function getWebGLContext(canvas) {
        const opts = {
            alpha: true,
            premultipliedAlpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            powerPreference: "low-power",
        };
        const names = ["webgl2", "webgl", "experimental-webgl"];
        for (let i = 0; i < names.length; i += 1) {
            try {
                const gl = canvas.getContext(names[i], opts) || canvas.getContext(names[i]);
                if (gl) {
                    return gl;
                }
            } catch (_e) {
            }
        }
        return null;
    }

    function compileShader(gl, type, src) {
        const sh = gl.createShader(type);
        if (!sh) return null;
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            gl.deleteShader(sh);
            return null;
        }
        return sh;
    }

    function createProgram(gl, vsSrc, fsSrc, attribBindings) {
        const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
        if (!vs || !fs) {
            if (vs) gl.deleteShader(vs);
            if (fs) gl.deleteShader(fs);
            return null;
        }
        const prog = gl.createProgram();
        if (!prog) {
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            return null;
        }
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        if (attribBindings) {
            for (let i = 0; i < attribBindings.length; i += 1) {
                gl.bindAttribLocation(prog, attribBindings[i][0], attribBindings[i][1]);
            }
        }
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl.deleteProgram(prog);
            return null;
        }
        return prog;
    }

    function buildParticleGeometry() {
        const data = new Float32Array(PARTICLE_COUNT * VERTS_PER_QUAD * FLOATS_PER_VERT);
        const corners = [
            [-1, -1], [1, -1], [1, 1],
            [-1, -1], [1, 1], [-1, 1],
        ];
        const surgeCount = PARTICLE_COUNT - IDLE_EMBER_COUNT;
        let ptr = 0;
        for (let i = 0; i < PARTICLE_COUNT; i += 1) {
            const isSurge = i >= IDLE_EMBER_COUNT;
            const tier = isSurge ? 1 : 0;
            let xBase;
            if (!isSurge) {
                const u = frac((i + 0.5) / IDLE_EMBER_COUNT + frac(i * 0.6180339887) * 0.08);
                xBase = 0.56 + u * 0.38;
            } else {
                const slot = i - IDLE_EMBER_COUNT;
                const u = frac((slot + 0.35) / surgeCount + frac(i * 0.6180339887) * 0.07);
                xBase = 0.50 + u * 0.46;
            }
            const phase = frac(i * 0.3819660113 + tier * 0.193);
            const randA = frac(Math.sin(i * 12.9898 + 78.233) * 43758.5453);
            const randB = frac(Math.sin(i * 93.9898 + 17.131) * 24634.6345);

            for (let c = 0; c < VERTS_PER_QUAD; c += 1) {
                data[ptr++] = corners[c][0];
                data[ptr++] = corners[c][1];
                data[ptr++] = xBase;
                data[ptr++] = phase;
                data[ptr++] = randA;
                data[ptr++] = randB;
                data[ptr++] = tier;
                data[ptr++] = i;
            }
        }
        return data;
    }

    const PARTICLE_VERT_DATA = buildParticleGeometry();

    const GODDESS_COLORS = {
        darley: [0.90, 0.28, 0.32],
        godolphin: [0.34, 0.64, 0.92],
        byerley: [0.94, 0.74, 0.35],
    };

    let wisdomBadgeEl = null;
    let utilDailiesEl = null;
    let utilVeteransEl = null;

    function getWisdomBadge() {
        if (!wisdomBadgeEl || !wisdomBadgeEl.isConnected) {
            wisdomBadgeEl = document.getElementById("gm-wisdom-badge");
        }
        return wisdomBadgeEl;
    }

    function getUtilDailiesEl() {
        if (!utilDailiesEl || !utilDailiesEl.isConnected) {
            utilDailiesEl = document.getElementById("utilities-left-dailies");
        }
        return utilDailiesEl;
    }

    function getUtilVeteransEl() {
        if (!utilVeteransEl || !utilVeteransEl.isConnected) {
            utilVeteransEl = document.getElementById("veterans");
        }
        return utilVeteransEl;
    }

    function readLiveProfile(stageKind, host) {
        const body = document.body;
        const ds = body ? body.dataset : null;
        const running = Boolean(ds && ds.running === "1");

        if (stageKind === "login") {
            return {
                accent: [0.85, 0.26, 0.36],
                forgeGain: 0.0,
                emberGain: 0.0,
                activeCount: 0,
                grainGain: 0.006,
                grainAttenMode: -1.0,
                forgeCenter: [0.26, 0.52],
                faceShield: [0.25, 0.44, 0.15, 0.22],
                running: false,
                goddessMix: 0.0,
                allowFlare: false,
            };
        }

        if (stageKind === "utilities") {
            const veteransPane = getUtilVeteransEl();
            const isVeterans = Boolean(
                (host && host.dataset && host.dataset.utilFolio === "veterans")
                || (veteransPane && !veteransPane.hidden)
            );
            const dailiesPane = getUtilDailiesEl();
            const isDailies = Boolean(
                (host && host.dataset && host.dataset.utilFolio === "dailies")
                || (dailiesPane && !dailiesPane.hidden)
            );
            if (isVeterans || isDailies) {
                return {
                    accent: [0.88, 0.31, 0.44],
                    forgeGain: 0.0,
                    emberGain: 0.0,
                    activeCount: 0,
                    grainGain: 0.006,
                    grainAttenMode: 0.0,
                    forgeCenter: [0.72, 0.56],
                    faceShield: [0.66, 0.42, 0.14, 0.18],
                    running: false,
                    goddessMix: 0.0,
                    allowFlare: false,
                };
            }
            return {
                accent: [0.88, 0.31, 0.44],
                forgeGain: 0.0,
                emberGain: 0.26,
                activeCount: 6,
                grainGain: 0.006,
                grainAttenMode: 1.0,
                forgeCenter: [0.72, 0.56],
                faceShield: [0.60, 0.45, 0.16, 0.18],
                running: false,
                goddessMix: 0.0,
                allowFlare: false,
            };
        }

        let accent = running ? [0.98, 0.72, 0.32] : [0.88, 0.35, 0.31];
        let goddessActive = 0.0;
        const hoverGoddess = ds && ds.goddessHover ? ds.goddessHover : "";
        if (hoverGoddess && GODDESS_COLORS[hoverGoddess]) {
            accent = GODDESS_COLORS[hoverGoddess];
            goddessActive = 0.85;
        } else {
            const badge = getWisdomBadge();
            if (badge && badge.classList) {
                if (badge.classList.contains("is-darley")) {
                    accent = GODDESS_COLORS.darley;
                    goddessActive = 0.75;
                } else if (badge.classList.contains("is-godolphin")) {
                    accent = GODDESS_COLORS.godolphin;
                    goddessActive = 0.75;
                } else if (badge.classList.contains("is-byerley")) {
                    accent = GODDESS_COLORS.byerley;
                    goddessActive = 0.75;
                }
            }
        }

        const isTraineeArt = Boolean(host && host.dataset && host.dataset.artMode === "trainee");
        return {
            accent: accent,
            forgeGain: running ? 1.0 : 0.0,
            emberGain: running ? 1.18 : 0.30,
            activeCount: running ? PARTICLE_COUNT : IDLE_EMBER_COUNT,
            grainGain: running ? 0.014 : 0.006,
            grainAttenMode: 1.0,
            forgeCenter: [0.72, 0.56],
            faceShield: isTraineeArt ? [0.64, 0.40, 0.15, 0.18] : [0.75, 0.40, 0.13, 0.16],
            running: running,
            goddessMix: goddessActive,
            allowFlare: running,
        };
    }

    const stages = [];
    const parallax = {
        x: 0,
        y: 0,
        targetX: 0,
        targetY: 0,
        winW: window.innerWidth || 1440,
        winH: window.innerHeight || 900,
    };
    let reducedMotion = false;
    let rafActive = false;
    let rafId = 0;
    let rafIsTimeout = false;
    let masterLastTick = 0;
    let pointerListenersBound = false;
    let dprMql = null;
    let dprHandler = null;
    let lastWinW = window.innerWidth || 1440;
    let lastWinH = window.innerHeight || 900;

    function scheduleFrame(cb) {
        const raf = window.requestAnimationFrame
            || window.webkitRequestAnimationFrame
            || window.mozRequestAnimationFrame;
        if (raf) {
            rafIsTimeout = false;
            rafId = raf(function (ts) {
                rafId = 0;
                cb(typeof ts === "number" ? ts : nowMs());
            });
            return;
        }
        rafIsTimeout = true;
        rafId = setTimeout(function () {
            rafId = 0;
            cb(nowMs());
        }, 33);
    }

    function stopLoop() {
        rafActive = false;
        if (rafId) {
            if (rafIsTimeout) {
                clearTimeout(rafId);
            } else {
                const caf = window.cancelAnimationFrame
                    || window.webkitCancelAnimationFrame
                    || window.mozCancelAnimationFrame;
                if (caf) {
                    caf(rafId);
                }
            }
            rafId = 0;
            rafIsTimeout = false;
        }
        masterLastTick = 0;
    }

    function computeBackingSize(cssW, cssH) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        let w = Math.round(cssW * dpr);
        let h = Math.round(cssH * dpr);
        if (w > 1600) {
            const s = 1600 / w;
            w = 1600;
            h = Math.round(h * s);
        }
        if (h > 1200) {
            const s = 1200 / h;
            h = 1200;
            w = Math.round(w * s);
        }
        return {
            w: Math.max(1, w),
            h: Math.max(1, h),
        };
    }

    function isStageDomVisible(stage) {
        if (stage.disposed || stage.failed) return false;
        const host = stage.host;
        if (!host || host.hidden || host.style.display === "none") return false;
        const viewEl = stage.viewEl;
        if (viewEl && (viewEl.hidden || viewEl.style.display === "none")) return false;
        const parentViewEl = stage.parentViewEl;
        if (parentViewEl) {
            if (parentViewEl.hidden || parentViewEl.style.display === "none") return false;
            if (!parentViewEl.classList.contains("active")) return false;
        }
        return stage.inViewport && stage.cssW >= 2 && stage.cssH >= 2;
    }

    function isStageProfileActive(stage, prof) {
        if (!prof) return false;
        if (prof.activeCount > 0 || prof.forgeGain > 0.002 || prof.emberGain > 0.004) {
            return true;
        }
        return Boolean(stage.ignitionActive);
    }

    function stageNeedsLoop(stage) {
        if (reducedMotion || document.hidden) return false;
        if (stage.contextLost || !isStageDomVisible(stage)) return false;
        const prof = readLiveProfile(stage.opts.kind, stage.host);
        return isStageProfileActive(stage, prof);
    }

    function clearStageGL(stage) {
        if (!stage.gl || stage.contextLost) {
            stage.hasContent = false;
            return;
        }
        try {
            stage.gl.clearColor(0.0, 0.0, 0.0, 0.0);
            stage.gl.clear(stage.gl.COLOR_BUFFER_BIT);
        } catch (_e) {
        }
        stage.hasContent = false;
    }

    function releaseStageGLResources(stage) {
        const gl = stage.gl;
        if (!gl) return;
        try {
            if (typeof gl.isContextLost !== "function" || !gl.isContextLost()) {
                gl.clearColor(0.0, 0.0, 0.0, 0.0);
                gl.clear(gl.COLOR_BUFFER_BIT);
                if (stage.progBg) gl.deleteProgram(stage.progBg);
                if (stage.progPt) gl.deleteProgram(stage.progPt);
                if (stage.bgBuf) gl.deleteBuffer(stage.bgBuf);
                if (stage.ptBuf) gl.deleteBuffer(stage.ptBuf);
            }
        } catch (_e) {
        }
        stage.progBg = null;
        stage.progPt = null;
        stage.bgBuf = null;
        stage.ptBuf = null;
        stage.bgLocs = null;
        stage.ptLocs = null;
        stage.bufW = 0;
        stage.bufH = 0;
        stage.lastBufCssW = 0;
        stage.lastBufCssH = 0;
        stage.hasDrawn = false;
        stage.hasContent = false;
    }

    function suspendStageGL(stage) {
        if (stage.disposed || stage.failed) return;
        if (stage.bgCanvas) {
            stage.bgCanvas.style.display = "none";
        }
        stage.pendingRestore = false;
        const gl = stage.gl;
        if (gl) {
            releaseStageGLResources(stage);
            if (typeof gl.getExtension === "function") {
                try {
                    const ext = gl.getExtension("WEBGL_lose_context");
                    if (ext && typeof ext.loseContext === "function") {
                        stage.loseExt = ext;
                        stage.contextLost = true;
                        ext.loseContext();
                    }
                } catch (_e) {
                }
            }
            stage.gl = null;
        }
    }

    function resumeStageFromReduced(stage) {
        if (stage.disposed || stage.failed) return;
        if (stage.bgCanvas) {
            stage.bgCanvas.style.display = "";
        }
        if (stage.loseExt && typeof stage.loseExt.restoreContext === "function") {
            const ext = stage.loseExt;
            try {
                ext.restoreContext();
                stage.loseExt = null;
                stage.pendingRestore = false;
            } catch (_e) {
                stage.pendingRestore = true;
            }
        } else {
            stage.contextLost = false;
        }
    }

    function failStage(stage, gl) {
        if (gl && typeof gl.getExtension === "function") {
            try {
                const ext = gl.getExtension("WEBGL_lose_context");
                if (ext && typeof ext.loseContext === "function") {
                    ext.loseContext();
                }
            } catch (_e) {
            }
        }
        if (stage.bgCanvas) {
            if (stage.onContextLost) {
                stage.bgCanvas.removeEventListener("webglcontextlost", stage.onContextLost, false);
            }
            if (stage.onContextRestored) {
                stage.bgCanvas.removeEventListener("webglcontextrestored", stage.onContextRestored, false);
            }
        }
        stage.gl = null;
        stage.loseExt = null;
        stage.failed = true;
        const c2 = replaceCanvasFor2D(stage.bgCanvas);
        if (c2) {
            stage.bgCanvas = c2;
            c2.style.display = "none";
        }
        syncLoopState();
    }

    function disposeStage(stage) {
        if (stage.disposed) return;
        stage.disposed = true;
        if (stage.bgCanvas) {
            if (stage.onContextLost) {
                stage.bgCanvas.removeEventListener("webglcontextlost", stage.onContextLost, false);
            }
            if (stage.onContextRestored) {
                stage.bgCanvas.removeEventListener("webglcontextrestored", stage.onContextRestored, false);
            }
            stage.bgCanvas.style.display = "none";
        }
        const gl = stage.gl;
        if (gl) {
            releaseStageGLResources(stage);
            if (typeof gl.getExtension === "function") {
                try {
                    const ext = gl.getExtension("WEBGL_lose_context");
                    if (ext && typeof ext.loseContext === "function") {
                        ext.loseContext();
                    }
                } catch (_e) {
                }
            }
        }
        stage.gl = null;
        stage.loseExt = null;
        if (stage.ro) {
            try {
                stage.ro.disconnect();
            } catch (_e) {
            }
            stage.ro = null;
        }
        if (stage.io) {
            try {
                stage.io.disconnect();
            } catch (_e) {
            }
            stage.io = null;
        }
        syncLoopState();
    }

    function initStageGL(stage) {
        if (stage.gl || stage.failed || stage.disposed || stage.contextLost || reducedMotion) {
            return Boolean(stage.gl);
        }
        const gl = getWebGLContext(stage.bgCanvas);
        if (!gl) {
            failStage(stage, null);
            return false;
        }

        const progBg = createProgram(gl, BG_VS_SRC, BG_FS_SRC, [
            [0, "aPos"],
        ]);
        const progPt = createProgram(gl, PT_VS_SRC, PT_FS_SRC, [
            [0, "aCorner"],
            [1, "aSeed"],
            [2, "aTier"],
        ]);
        if (!progBg || !progPt) {
            if (progBg) gl.deleteProgram(progBg);
            if (progPt) gl.deleteProgram(progPt);
            failStage(stage, gl);
            return false;
        }

        const bgBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, bgBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

        const ptBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, ptBuf);
        gl.bufferData(gl.ARRAY_BUFFER, PARTICLE_VERT_DATA, gl.STATIC_DRAW);

        gl.clearColor(0.0, 0.0, 0.0, 0.0);

        stage.gl = gl;
        stage.progBg = progBg;
        stage.progPt = progPt;
        stage.bgBuf = bgBuf;
        stage.ptBuf = ptBuf;
        stage.bgLocs = {
            uAspect: gl.getUniformLocation(progBg, "uAspect"),
            uBreath: gl.getUniformLocation(progBg, "uBreath"),
            uTime: gl.getUniformLocation(progBg, "uTime"),
            uGrainOffset: gl.getUniformLocation(progBg, "uGrainOffset"),
            uAccent: gl.getUniformLocation(progBg, "uAccent"),
            uAnchor: gl.getUniformLocation(progBg, "uAnchor"),
            uForgeGain: gl.getUniformLocation(progBg, "uForgeGain"),
            uGoddessMix: gl.getUniformLocation(progBg, "uGoddessMix"),
            uGrainGain: gl.getUniformLocation(progBg, "uGrainGain"),
            uGrainAttenMode: gl.getUniformLocation(progBg, "uGrainAttenMode"),
            uIgnitionEnv: gl.getUniformLocation(progBg, "uIgnitionEnv"),
            uIgnitionEase: gl.getUniformLocation(progBg, "uIgnitionEase"),
            uParallax: gl.getUniformLocation(progBg, "uParallax"),
            uFaceShield: gl.getUniformLocation(progBg, "uFaceShield"),
            uHudShield: gl.getUniformLocation(progBg, "uHudShield"),
        };
        stage.ptLocs = {
            uCssSize: gl.getUniformLocation(progPt, "uCssSize"),
            uSimTime: gl.getUniformLocation(progPt, "uSimTime"),
            uRunning: gl.getUniformLocation(progPt, "uRunning"),
            uEmberGain: gl.getUniformLocation(progPt, "uEmberGain"),
            uFaceShield: gl.getUniformLocation(progPt, "uFaceShield"),
            uHudShield: gl.getUniformLocation(progPt, "uHudShield"),
            uHemiClip: gl.getUniformLocation(progPt, "uHemiClip"),
            uParallax: gl.getUniformLocation(progPt, "uParallax"),
            uStacked: gl.getUniformLocation(progPt, "uStacked"),
            uAccent: gl.getUniformLocation(progPt, "uAccent"),
        };

        stage.bufW = 0;
        stage.bufH = 0;
        stage.lastBufCssW = 0;
        stage.lastBufCssH = 0;
        syncCanvasBackingStore(stage, true);
        return true;
    }

    function syncCanvasBackingStore(stage, forceSync) {
        if (!stage.gl || stage.contextLost || stage.cssW < 2 || stage.cssH < 2) return;
        const size = computeBackingSize(stage.cssW, stage.cssH);
        if (stage.bufW === size.w && stage.bufH === size.h) {
            return;
        }
        if (!forceSync && stage.bufW > 0 && stage.bufH > 0) {
            const dw = Math.abs(stage.cssW - stage.lastBufCssW);
            const dh = Math.abs(stage.cssH - stage.lastBufCssH);
            if (dw < 2 && dh > 120 && (stage.cssW <= 960 || isTextInputFocused())) {
                return;
            }
        }
        stage.bgCanvas.width = size.w;
        stage.bgCanvas.height = size.h;
        stage.bufW = size.w;
        stage.bufH = size.h;
        stage.lastBufCssW = stage.cssW;
        stage.lastBufCssH = stage.cssH;
        stage.gl.viewport(0, 0, size.w, size.h);
    }

    function rectToUvBox(elRect, stageRect, padPxX, padPxY) {
        const padX = padPxX / stageRect.width;
        const padY = padPxY / stageRect.height;
        return [
            clamp((elRect.left - stageRect.left) / stageRect.width - padX, 0.0, 1.0),
            clamp((elRect.top - stageRect.top) / stageRect.height - padY, 0.0, 1.0),
            clamp((elRect.right - stageRect.left) / stageRect.width + padX, 0.0, 1.0),
            clamp((elRect.bottom - stageRect.top) / stageRect.height + padY, 0.0, 1.0),
        ];
    }

    function measureStageLayout(stage, forceSync) {
        if (stage.disposed || stage.failed || !stage.bgCanvas) return false;
        const prevW = stage.cssW;
        const prevH = stage.cssH;
        const rect = stage.bgCanvas.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) {
            stage.cssW = 0;
            stage.cssH = 0;
            return false;
        }
        stage.cssW = rect.width;
        stage.cssH = rect.height;

        let hudShield = [0, 0, 0, 0];
        const hudEl = stage.hudShieldEl;
        if (hudEl) {
            const hudRect = hudEl.getBoundingClientRect();
            if (hudRect.width >= 2 && hudRect.height >= 2) {
                hudShield = rectToUvBox(hudRect, rect, 24, 20);
            }
        }
        stage.hudShield = hudShield;

        if (stage.gl) {
            syncCanvasBackingStore(stage, Boolean(forceSync));
        }
        return Math.abs(stage.cssW - prevW) > 0.5 || Math.abs(stage.cssH - prevH) > 0.5;
    }

    function drawStage(stage, now, dt) {
        if (reducedMotion || stage.disposed || stage.failed || stage.contextLost) return;
        if (!isStageDomVisible(stage)) return;

        const prof = readLiveProfile(stage.opts.kind, stage.host);
        if (!isStageProfileActive(stage, prof)) {
            stage.curRunning = 0.0;
            stage.curForgeGain = 0.0;
            stage.curEmberGain = 0.0;
            stage.prevRunning = 0.0;
            stage.hasDrawn = false;
            if (stage.gl && stage.hasContent) {
                clearStageGL(stage);
            }
            return;
        }

        if (!stage.gl && !initStageGL(stage)) return;
        if (stage.bufW < 1 || stage.bufH < 1) {
            syncCanvasBackingStore(stage, true);
            if (stage.bufW < 1 || stage.bufH < 1) return;
        }

        const targetRun = prof.running ? 1.0 : 0.0;
        const targetForge = prof.forgeGain || 0.0;
        const targetGoddess = prof.goddessMix || 0.0;

        if (stage.hasDrawn && prof.allowFlare && stage.prevRunning < 0.5 && targetRun >= 0.5) {
            stage.ignitionStart = now;
            stage.ignitionActive = true;
        }
        stage.prevRunning = targetRun;

        if (!stage.hasDrawn) {
            stage.curRunning = targetRun;
            stage.curForgeGain = targetForge;
            stage.curGoddessMix = targetGoddess;
            stage.curAccent[0] = prof.accent[0];
            stage.curAccent[1] = prof.accent[1];
            stage.curAccent[2] = prof.accent[2];
            stage.curEmberGain = prof.emberGain;
            stage.curGrainGain = prof.grainGain;
        } else {
            const runBlend = clamp(dt * 3.6, 0.0, 1.0);
            const colBlend = clamp(dt * 5.8, 0.0, 1.0);
            stage.curRunning += (targetRun - stage.curRunning) * runBlend;
            stage.curForgeGain += (targetForge - stage.curForgeGain) * runBlend;
            stage.curGoddessMix += (targetGoddess - stage.curGoddessMix) * colBlend;
            stage.curAccent[0] += (prof.accent[0] - stage.curAccent[0]) * colBlend;
            stage.curAccent[1] += (prof.accent[1] - stage.curAccent[1]) * colBlend;
            stage.curAccent[2] += (prof.accent[2] - stage.curAccent[2]) * colBlend;
            stage.curEmberGain += (prof.emberGain - stage.curEmberGain) * runBlend;
            stage.curGrainGain += (prof.grainGain - stage.curGrainGain) * runBlend;
            if (!prof.running && stage.curRunning < 0.002) {
                stage.curRunning = 0.0;
            }
            if (!prof.running && stage.curForgeGain < 0.002) {
                stage.curForgeGain = 0.0;
            }
        }

        const paceMs = (prof.running || stage.curRunning > 0.05 || stage.ignitionActive) ? 14 : 40;
        if (stage.hasDrawn && (now - stage.lastDraw) < paceMs) {
            return;
        }

        const drawDt = stage.hasDrawn ? clamp((now - stage.lastDraw) * 0.001, 0.0, 0.1) : 0.0;
        stage.lastDraw = now;
        stage.hasDrawn = true;

        stage.simTime += drawDt * (0.38 + 1.18 * stage.curRunning);

        let ignitionEase = 0.0;
        let ignitionEnv = 0.0;
        if (stage.ignitionActive) {
            const el = (now - stage.ignitionStart) * 0.001;
            if (el >= IGNITION_DURATION_SEC || !prof.allowFlare) {
                stage.ignitionActive = false;
            } else if (el >= 0) {
                const p = el / IGNITION_DURATION_SEC;
                const inv = 1.0 - p;
                ignitionEase = 1.0 - inv * inv * inv;
                const ramp = clamp(p / 0.14, 0.0, 1.0);
                const smoothRamp = ramp * ramp * (3.0 - 2.0 * ramp);
                ignitionEnv = smoothRamp * Math.pow(inv, 1.7);
            }
        }

        const elapsedSec = (now - stage.startMs) * 0.001;
        const breathRate = 1.45;
        const breathAmp = 0.12;
        const breathVal = (1.0 - breathAmp * 0.5) + breathAmp * Math.sin((elapsedSec % 628.3185) * breathRate);
        const isIdle = !prof.running && stage.curRunning < 0.04;
        if (isIdle) {
            stage.curGrainGain = prof.grainGain;
        }
        const grainStep = isIdle
            ? 1.0
            : (Math.floor(elapsedSec * 14.0) % 192);
        const grainGain = stage.curGrainGain;

        const winW = parallax.winW || stage.cssW;
        const winH = parallax.winH || stage.cssH;
        const stacked = isStackedViewport(winW, winH);
        const artBandClipped = stacked && stage.cssH > 0 && winH > 0 && stage.cssH < winH * 0.65;
        let grainAttenMode = prof.grainAttenMode;
        if (stacked && !artBandClipped && grainAttenMode > 0.5) {
            grainAttenMode = 2.0;
        }

        const aspect = Math.max(stage.cssW, 2.0) / Math.max(stage.cssH, 2.0);
        const isArtStacked = stacked && stage.opts.kind === "utilities";
        const fs = isArtStacked
            ? (artBandClipped ? [0.54, 0.50, 0.16, 0.34] : [0.54, 0.21, 0.16, 0.14])
            : prof.faceShield;
        const hs = stage.hudShield;
        const fc = isArtStacked ? [0.64, 0.28] : prof.forgeCenter;

        const gl = stage.gl;

        gl.disable(gl.BLEND);
        gl.useProgram(stage.progBg);
        gl.bindBuffer(gl.ARRAY_BUFFER, stage.bgBuf);
        gl.disableVertexAttribArray(1);
        gl.disableVertexAttribArray(2);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        const bLoc = stage.bgLocs;
        gl.uniform1f(bLoc.uAspect, aspect);
        gl.uniform1f(bLoc.uBreath, breathVal);
        gl.uniform1f(bLoc.uTime, elapsedSec % 628.3185);
        gl.uniform2f(bLoc.uGrainOffset, grainStep * 17.31, grainStep * 43.19);
        gl.uniform3f(bLoc.uAccent, stage.curAccent[0], stage.curAccent[1], stage.curAccent[2]);
        gl.uniform2f(bLoc.uAnchor, fc[0], fc[1]);
        gl.uniform1f(bLoc.uForgeGain, stage.curForgeGain);
        gl.uniform1f(bLoc.uGoddessMix, stage.curGoddessMix);
        gl.uniform1f(bLoc.uGrainGain, grainGain);
        gl.uniform1f(bLoc.uGrainAttenMode, grainAttenMode);
        gl.uniform1f(bLoc.uIgnitionEnv, ignitionEnv);
        gl.uniform1f(bLoc.uIgnitionEase, ignitionEase);
        gl.uniform2f(bLoc.uParallax, parallax.x, parallax.y);
        gl.uniform4f(bLoc.uFaceShield, fs[0], fs[1], fs[2], fs[3]);
        gl.uniform4f(bLoc.uHudShield, hs[0], hs[1], hs[2], hs[3]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        const drawCount = (!prof.running && stage.curRunning > 0.03 && prof.activeCount > 0)
            ? PARTICLE_COUNT
            : prof.activeCount;
        const count = clamp(drawCount, 0, PARTICLE_COUNT);
        if (count > 0 && stage.curEmberGain > 0.008) {
            const hemiClipX = stacked ? 0.0 : (0.50 - 0.02 * stage.curRunning);
            const hemiClipY = (stacked && !artBandClipped) ? 0.42 : 0.0;

            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.useProgram(stage.progPt);
            gl.bindBuffer(gl.ARRAY_BUFFER, stage.ptBuf);
            const stride = FLOATS_PER_VERT * 4;
            gl.enableVertexAttribArray(0);
            gl.enableVertexAttribArray(1);
            gl.enableVertexAttribArray(2);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
            gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 8);
            gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);

            const pLoc = stage.ptLocs;
            gl.uniform2f(pLoc.uCssSize, stage.cssW, stage.cssH);
            gl.uniform1f(pLoc.uSimTime, stage.simTime);
            gl.uniform1f(pLoc.uRunning, stage.curRunning);
            gl.uniform1f(pLoc.uEmberGain, stage.curEmberGain);
            gl.uniform4f(pLoc.uFaceShield, fs[0], fs[1], fs[2], fs[3]);
            gl.uniform4f(pLoc.uHudShield, hs[0], hs[1], hs[2], hs[3]);
            gl.uniform2f(pLoc.uHemiClip, hemiClipX, hemiClipY);
            gl.uniform2f(pLoc.uParallax, parallax.x, parallax.y);
            gl.uniform1f(pLoc.uStacked, stacked ? 1.0 : 0.0);
            gl.uniform3f(pLoc.uAccent, stage.curAccent[0], stage.curAccent[1], stage.curAccent[2]);

            gl.drawArrays(gl.TRIANGLES, 0, count * VERTS_PER_QUAD);
        }

        stage.hasContent = true;
    }

    function updateParallax(dt) {
        if (reducedMotion) return;
        const blend = 1.0 - Math.exp(-dt * 5.2);
        parallax.x += (parallax.targetX - parallax.x) * blend;
        parallax.y += (parallax.targetY - parallax.y) * blend;
    }

    function anyStageNeedsLoop() {
        if (reducedMotion || document.hidden) return false;
        for (let i = 0; i < stages.length; i += 1) {
            if (stageNeedsLoop(stages[i])) {
                return true;
            }
        }
        return false;
    }

    function syncLoopState() {
        let anyActive = false;
        for (let i = 0; i < stages.length; i += 1) {
            const st = stages[i];
            if (st.disposed || st.failed) continue;
            const prof = readLiveProfile(st.opts.kind, st.host);
            if (!isStageProfileActive(st, prof)) {
                st.curRunning = 0.0;
                st.curForgeGain = 0.0;
                st.curEmberGain = 0.0;
                st.prevRunning = 0.0;
                st.hasDrawn = false;
                if (st.gl && st.hasContent) {
                    clearStageGL(st);
                }
            } else if (!reducedMotion && !document.hidden && !st.contextLost && isStageDomVisible(st)) {
                anyActive = true;
            }
        }
        if (anyActive) {
            if (!rafActive) {
                rafActive = true;
                masterLastTick = 0;
                scheduleFrame(masterTick);
            }
        } else {
            stopLoop();
        }
    }

    function masterTick(now) {
        rafActive = false;
        if (reducedMotion || document.hidden) {
            masterLastTick = 0;
            return;
        }

        const dt = masterLastTick > 0 ? clamp((now - masterLastTick) * 0.001, 0.0, 0.1) : 0.016;
        masterLastTick = now;

        updateParallax(dt);
        for (let i = 0; i < stages.length; i += 1) {
            drawStage(stages[i], now, dt);
        }

        if (anyStageNeedsLoop()) {
            rafActive = true;
            scheduleFrame(masterTick);
        } else {
            masterLastTick = 0;
        }
    }

    let pendingMeasureTimer = 0;
    let pendingForceSync = false;

    function scheduleMeasureAll(delayMs, forceSync) {
        if (forceSync) {
            pendingForceSync = true;
        }
        if (pendingMeasureTimer) {
            clearTimeout(pendingMeasureTimer);
            pendingMeasureTimer = 0;
        }
        pendingMeasureTimer = setTimeout(function () {
            pendingMeasureTimer = 0;
            const force = pendingForceSync;
            pendingForceSync = false;
            parallax.winW = window.innerWidth || 1440;
            parallax.winH = window.innerHeight || 900;
            lastWinW = parallax.winW;
            lastWinH = parallax.winH;
            for (let i = 0; i < stages.length; i += 1) {
                measureStageLayout(stages[i], force);
            }
            syncLoopState();
        }, delayMs || 0);
    }

    function onPointerMove(e) {
        if (reducedMotion || !rafActive) return;
        if (parallax.winW > 1 && parallax.winH > 1) {
            parallax.targetX = clamp((e.clientX / parallax.winW) * 2.0 - 1.0, -1.0, 1.0);
            parallax.targetY = clamp((e.clientY / parallax.winH) * 2.0 - 1.0, -1.0, 1.0);
        }
    }

    function resetParallaxTarget() {
        parallax.targetX = 0;
        parallax.targetY = 0;
    }

    function syncPointerListeners() {
        if (!reducedMotion && !pointerListenersBound) {
            window.addEventListener("pointermove", onPointerMove, { passive: true });
            window.addEventListener("blur", resetParallaxTarget, { passive: true });
            document.addEventListener("mouseleave", resetParallaxTarget, { passive: true });
            pointerListenersBound = true;
        } else if (reducedMotion && pointerListenersBound) {
            window.removeEventListener("pointermove", onPointerMove);
            window.removeEventListener("blur", resetParallaxTarget);
            document.removeEventListener("mouseleave", resetParallaxTarget);
            pointerListenersBound = false;
        }
    }

    function watchDprChanges() {
        if (!window.matchMedia) return;
        if (dprMql && dprHandler) {
            unbindMediaQueryChange(dprMql, dprHandler);
            dprMql = null;
            dprHandler = null;
        }
        const currentDpr = window.devicePixelRatio || 1;
        const mq = window.matchMedia("(resolution: " + currentDpr + "dppx)");
        dprMql = mq;
        dprHandler = function () {
            const nextDpr = window.devicePixelRatio || 1;
            watchDprChanges();
            if (nextDpr !== currentDpr) {
                scheduleMeasureAll(40, true);
            }
        };
        bindMediaQueryChange(mq, dprHandler);
    }

    function attachStage(host, bgCanvas, opts) {
        if (!host || !bgCanvas) return;

        const viewEl = opts.viewSelector ? document.querySelector(opts.viewSelector) : null;
        const parentViewEl = opts.parentViewSelector ? document.querySelector(opts.parentViewSelector) : null;
        const hudShieldEl = opts.hudShieldSelector ? host.querySelector(opts.hudShieldSelector) : null;
        const initProf = readLiveProfile(opts.kind, host);

        const stage = {
            host: host,
            bgCanvas: bgCanvas,
            opts: opts,
            viewEl: viewEl,
            parentViewEl: parentViewEl,
            hudShieldEl: hudShieldEl,
            gl: null,
            loseExt: null,
            pendingRestore: false,
            progBg: null,
            progPt: null,
            bgBuf: null,
            ptBuf: null,
            bgLocs: null,
            ptLocs: null,
            ro: null,
            io: null,
            onContextLost: null,
            onContextRestored: null,
            cssW: 0,
            cssH: 0,
            bufW: 0,
            bufH: 0,
            lastBufCssW: 0,
            lastBufCssH: 0,
            hudShield: [0, 0, 0, 0],
            inViewport: true,
            disposed: false,
            failed: false,
            contextLost: false,
            hasDrawn: false,
            hasContent: false,
            startMs: nowMs(),
            lastDraw: 0,
            simTime: 0,
            prevRunning: initProf.running ? 1.0 : 0.0,
            curRunning: initProf.running ? 1.0 : 0.0,
            curForgeGain: initProf.forgeGain || 0.0,
            curGoddessMix: initProf.goddessMix || 0.0,
            curAccent: [initProf.accent[0], initProf.accent[1], initProf.accent[2]],
            curEmberGain: initProf.emberGain,
            curGrainGain: initProf.grainGain,
            ignitionActive: false,
            ignitionStart: 0,
        };

        if (reducedMotion) {
            bgCanvas.style.display = "none";
        }

        stage.onContextLost = function (ev) {
            if (ev && typeof ev.preventDefault === "function") {
                ev.preventDefault();
            }
            stage.contextLost = true;
            stage.gl = null;
            stage.progBg = null;
            stage.progPt = null;
            stage.bgBuf = null;
            stage.ptBuf = null;
            stage.bgLocs = null;
            stage.ptLocs = null;
            stage.bufW = 0;
            stage.bufH = 0;
            stage.lastBufCssW = 0;
            stage.lastBufCssH = 0;
            stage.hasDrawn = false;
            stage.hasContent = false;
            if (!reducedMotion && stage.pendingRestore && stage.loseExt && typeof stage.loseExt.restoreContext === "function") {
                const ext = stage.loseExt;
                stage.loseExt = null;
                stage.pendingRestore = false;
                try {
                    ext.restoreContext();
                } catch (_e) {
                }
                return;
            }
            syncLoopState();
        };

        stage.onContextRestored = function () {
            if (stage.disposed || stage.failed) return;
            stage.contextLost = false;
            stage.gl = null;
            stage.loseExt = null;
            stage.pendingRestore = false;
            stage.progBg = null;
            stage.progPt = null;
            stage.bgBuf = null;
            stage.ptBuf = null;
            stage.bgLocs = null;
            stage.ptLocs = null;
            stage.bufW = 0;
            stage.bufH = 0;
            stage.lastBufCssW = 0;
            stage.lastBufCssH = 0;
            stage.hasDrawn = false;
            stage.hasContent = false;
            if (reducedMotion) return;
            measureStageLayout(stage, true);
            syncLoopState();
        };

        bgCanvas.addEventListener("webglcontextlost", stage.onContextLost, false);
        bgCanvas.addEventListener("webglcontextrestored", stage.onContextRestored, false);

        if (typeof ResizeObserver === "function") {
            const ro = new ResizeObserver(function () {
                measureStageLayout(stage, false);
                syncLoopState();
            });
            ro.observe(bgCanvas);
            if (hudShieldEl) {
                ro.observe(hudShieldEl);
            }
            stage.ro = ro;
        }

        if (typeof IntersectionObserver === "function") {
            const io = new IntersectionObserver(function (entries) {
                if (!entries || !entries.length) return;
                const ent = entries[entries.length - 1];
                stage.inViewport = Boolean(ent.isIntersecting);
                if (stage.inViewport) {
                    measureStageLayout(stage, false);
                }
                syncLoopState();
            }, { threshold: 0 });
            io.observe(bgCanvas);
            stage.io = io;
        }

        measureStageLayout(stage, true);
        stages.push(stage);
    }

    window.SweepyArt = {
        triggerFlare: function () {
            const now = nowMs();
            for (let i = 0; i < stages.length; i += 1) {
                const st = stages[i];
                if (st.disposed || st.failed) continue;
                const prof = readLiveProfile(st.opts.kind, st.host);
                if (prof.allowFlare && !reducedMotion) {
                    st.ignitionStart = now;
                    st.ignitionActive = true;
                }
            }
            scheduleMeasureAll(16, false);
            syncLoopState();
        },
    };

    function boot() {
        const reducedMotionMql = window.matchMedia
            ? window.matchMedia("(prefers-reduced-motion: reduce)")
            : null;
        const mobileLiteMql = window.matchMedia
            ? window.matchMedia("(max-width: 800px), (pointer: coarse)")
            : null;
        reducedMotion = Boolean(
            (reducedMotionMql && reducedMotionMql.matches)
            || (mobileLiteMql && mobileLiteMql.matches)
        );
        if (mobileLiteMql && mobileLiteMql.matches) {
            for (const cid of ["loading-shader-canvas", "login-shader-canvas", "utilities-shader-canvas"]) {
                const el = document.getElementById(cid);
                if (el) {
                    el.hidden = true;
                    el.style.display = "none";
                }
            }
            window.SweepyArt = { triggerFlare: function () {} };
            return;
        }
        parallax.winW = window.innerWidth || 1440;
        parallax.winH = window.innerHeight || 900;
        lastWinW = parallax.winW;
        lastWinH = parallax.winH;

        const loadingCanvas = document.getElementById("loading-shader-canvas");
        if (loadingCanvas) {
            loadingCanvas.hidden = true;
            loadingCanvas.style.display = "none";
        }

        attachStage(
            document.getElementById("login-book"),
            document.getElementById("login-shader-canvas"),
            {
                kind: "login",
                viewSelector: "#login-view",
                hudShieldSelector: ".login-sheet",
            }
        );
        attachStage(
            document.getElementById("utilities-book"),
            document.getElementById("utilities-shader-canvas"),
            {
                kind: "utilities",
                viewSelector: "#utilities-panel",
                parentViewSelector: "#dashboard-view",
                hudShieldSelector: ".util-stage-hud",
            }
        );

        bindMediaQueryChange(reducedMotionMql, function (ev) {
            const nextReduced = Boolean(ev ? ev.matches : (reducedMotionMql && reducedMotionMql.matches));
            if (nextReduced === reducedMotion) return;
            reducedMotion = nextReduced;
            syncPointerListeners();
            if (reducedMotion) {
                parallax.x = 0;
                parallax.y = 0;
                parallax.targetX = 0;
                parallax.targetY = 0;
                stopLoop();
                for (let i = 0; i < stages.length; i += 1) {
                    suspendStageGL(stages[i]);
                }
            } else {
                for (let i = 0; i < stages.length; i += 1) {
                    resumeStageFromReduced(stages[i]);
                }
                scheduleMeasureAll(16, true);
            }
        });

        document.addEventListener("visibilitychange", function () {
            if (document.hidden) {
                stopLoop();
            } else {
                masterLastTick = 0;
                scheduleMeasureAll(16, false);
                syncLoopState();
            }
        }, false);

        window.addEventListener("resize", function () {
            const curW = window.innerWidth || 1440;
            const curH = window.innerHeight || 900;
            const dw = Math.abs(curW - lastWinW);
            const dh = Math.abs(curH - lastWinH);
            const likelySoftKeyboard = dw < 2 && dh > 120 && (curW <= 960 || isTextInputFocused());
            lastWinW = curW;
            lastWinH = curH;
            if (likelySoftKeyboard) {
                return;
            }
            scheduleMeasureAll(40, false);
        }, { passive: true });

        watchDprChanges();

        if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
            document.fonts.ready.then(function () {
                scheduleMeasureAll(16, false);
            });
        }

        syncPointerListeners();

        if (typeof MutationObserver === "function") {
            const layoutMo = new MutationObserver(function () {
                syncLoopState();
                scheduleMeasureAll(32, false);
            });
            if (document.body) {
                layoutMo.observe(document.body, {
                    attributes: true,
                    attributeFilter: ["data-view", "data-mode", "data-running", "class"],
                });
            }
            const watchNodes = [
                document.getElementById("login-view"),
                document.getElementById("dashboard-view"),
                document.getElementById("dashboard-book"),
                document.getElementById("utilities-panel"),
                document.getElementById("utilities-book"),
                document.getElementById("utilities-left-dailies"),
                document.getElementById("veterans"),
            ];
            for (let i = 0; i < watchNodes.length; i += 1) {
                if (watchNodes[i]) {
                    layoutMo.observe(watchNodes[i], {
                        attributes: true,
                        attributeFilter: ["class", "style", "hidden", "data-art-mode", "data-util-folio", "data-standby"],
                    });
                }
            }
        }

        window.addEventListener("pagehide", function (ev) {
            stopLoop();
            if (!ev || !ev.persisted) {
                for (let i = 0; i < stages.length; i += 1) {
                    disposeStage(stages[i]);
                }
            }
        }, { passive: true });

        window.addEventListener("pageshow", function (ev) {
            if (ev && ev.persisted) {
                masterLastTick = 0;
                scheduleMeasureAll(16, true);
                syncLoopState();
            }
        }, { passive: true });

        syncLoopState();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();

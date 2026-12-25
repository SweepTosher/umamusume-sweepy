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
uniform vec4 uHudShieldRight;
uniform vec4 uLogShield;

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

    float hudMaskL = hudBoxMask(uv, uHudShield);
    float hudMaskR = hudBoxMask(uv, uHudShieldRight);
    float hudMaskLog = hudBoxMask(uv, uLogShield);
    float hudClear = hudMaskL * hudMaskR * hudMaskLog;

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
    vec3 outRgb = vec3(0.95, 0.90, 0.86) * gPos;
    float lightAlpha = gPos * 0.48;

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
        lightAlpha += forgeTotal * 0.10;
    }

    gl_FragColor = vec4(clamp(outRgb, 0.0, 1.0), clamp(lightAlpha + gNeg * 0.88, 0.0, 0.56));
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
uniform vec4 uHudShieldRight;
uniform vec4 uLogShield;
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
        * hudBoxMask(vScreenUv, uHudShieldRight)
        * hudBoxMask(vScreenUv, uLogShield)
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
    col = mix(col, uAccent, 0.14);
    gl_FragColor = vec4(col, alpha);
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

    function isDesktopSplitViewport(w, h) {
        return w >= 960 || isLandscapePhoneViewport(w, h);
    }

    function nextFrame(cb) {
        const raf = window.requestAnimationFrame
            || window.webkitRequestAnimationFrame
            || window.mozRequestAnimationFrame;
        if (raf) {
            return raf(function (ts) {
                cb(typeof ts === "number" ? ts : nowMs());
            });
        }
        return setTimeout(function () {
            cb(nowMs());
        }, 33);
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

    function readLiveProfile(stageKind, host) {
        const body = document.body;
        const ds = body ? body.dataset : null;
        const view = ds && ds.view ? ds.view : "gm";
        const mode = ds && ds.mode ? ds.mode : "";
        const running = Boolean(ds && ds.running === "1");

        if (stageKind === "loading") {
            return {
                accent: [0.95, 0.64, 0.30],
                forgeGain: 0.0,
                emberGain: 0.0,
                activeCount: 0,
                grainGain: 0.006,
                grainAttenMode: 0.0,
                forgeCenter: [0.50, 0.56],
                faceShield: [0.50, 0.56, 0.22, 0.22],
                running: false,
                goddessMix: 0.0,
                allowFlare: false,
            };
        }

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
            const dailiesPane = getUtilDailiesEl();
            const isDailies = Boolean(
                (host && host.dataset && host.dataset.utilFolio === "dailies")
                || (dailiesPane && !dailiesPane.hidden)
            );
            if (isDailies) {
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
                faceShield: [0.68, 0.38, 0.14, 0.18],
                running: false,
                goddessMix: 0.0,
                allowFlare: false,
            };
        }

        if (mode === "parent_farmer") {
            return {
                accent: [0.92, 0.66, 0.32],
                forgeGain: 0.0,
                emberGain: 0.0,
                activeCount: 0,
                grainGain: 0.006,
                grainAttenMode: 1.0,
                forgeCenter: [0.72, 0.56],
                faceShield: [0.66, 0.42, 0.14, 0.18],
                running: false,
                goddessMix: 0.0,
                allowFlare: false,
            };
        }

        if (view === "gl") {
            return {
                accent: running ? [0.98, 0.72, 0.34] : [0.92, 0.58, 0.30],
                forgeGain: running ? 1.0 : 0.0,
                emberGain: running ? 1.18 : 0.28,
                activeCount: running ? PARTICLE_COUNT : IDLE_EMBER_COUNT,
                grainGain: running ? 0.014 : 0.006,
                grainAttenMode: 1.0,
                forgeCenter: [0.72, 0.56],
                faceShield: [0.66, 0.40, 0.13, 0.16],
                running: running,
                goddessMix: 0.0,
                allowFlare: running,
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
            faceShield: isTraineeArt ? [0.64, 0.40, 0.15, 0.18] : [0.66, 0.42, 0.125, 0.155],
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
        lastCssX: 0,
        lastCssY: 0,
        winW: window.innerWidth || 1440,
        winH: window.innerHeight || 900,
    };
    let reducedMotion = false;
    let rafActive = false;
    let masterLastTick = 0;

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
        if (stage.opts.hideWhenDone && host.classList.contains("hidden")) return false;
        const viewEl = stage.viewEl;
        if (viewEl) {
            if (viewEl.hidden || viewEl.style.display === "none") return false;
            if (stage.opts.requireActiveClass && !viewEl.classList.contains("active")) return false;
        }
        const coverEl = stage.coverEl;
        if (coverEl && (coverEl.hidden || coverEl.style.display === "none")) return false;
        return stage.inViewport && stage.cssW >= 2 && stage.cssH >= 2;
    }

    function disposeStage(stage) {
        if (stage.disposed) return;
        stage.disposed = true;
        if (stage.bgCanvas) {
            stage.bgCanvas.style.display = "none";
        }
        if (stage.gl && typeof stage.gl.getExtension === "function") {
            try {
                const ext = stage.gl.getExtension("WEBGL_lose_context");
                if (ext && typeof ext.loseContext === "function") {
                    ext.loseContext();
                }
            } catch (_e) {
            }
        }
        stage.gl = null;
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
        if (stage.mo) {
            try {
                stage.mo.disconnect();
            } catch (_e) {
            }
            stage.mo = null;
        }
    }

    function initStageGL(stage) {
        if (stage.gl || stage.failed || stage.disposed) return Boolean(stage.gl);
        const gl = getWebGLContext(stage.bgCanvas);
        if (!gl) {
            stage.failed = true;
            const c2 = replaceCanvasFor2D(stage.bgCanvas);
            if (c2) {
                stage.bgCanvas = c2;
                c2.style.display = "none";
            }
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
            if (typeof gl.getExtension === "function") {
                try {
                    const ext = gl.getExtension("WEBGL_lose_context");
                    if (ext && typeof ext.loseContext === "function") {
                        ext.loseContext();
                    }
                } catch (_e) {
                }
            }
            stage.failed = true;
            const c2 = replaceCanvasFor2D(stage.bgCanvas);
            if (c2) {
                stage.bgCanvas = c2;
                c2.style.display = "none";
            }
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
            uHudShieldRight: gl.getUniformLocation(progBg, "uHudShieldRight"),
            uLogShield: gl.getUniformLocation(progBg, "uLogShield"),
        };
        stage.ptLocs = {
            uCssSize: gl.getUniformLocation(progPt, "uCssSize"),
            uSimTime: gl.getUniformLocation(progPt, "uSimTime"),
            uRunning: gl.getUniformLocation(progPt, "uRunning"),
            uEmberGain: gl.getUniformLocation(progPt, "uEmberGain"),
            uFaceShield: gl.getUniformLocation(progPt, "uFaceShield"),
            uHudShield: gl.getUniformLocation(progPt, "uHudShield"),
            uHudShieldRight: gl.getUniformLocation(progPt, "uHudShieldRight"),
            uLogShield: gl.getUniformLocation(progPt, "uLogShield"),
            uHemiClip: gl.getUniformLocation(progPt, "uHemiClip"),
            uParallax: gl.getUniformLocation(progPt, "uParallax"),
            uStacked: gl.getUniformLocation(progPt, "uStacked"),
            uAccent: gl.getUniformLocation(progPt, "uAccent"),
        };

        stage.bgCanvas.addEventListener("webglcontextlost", function (ev) {
            if (ev && typeof ev.preventDefault === "function") {
                ev.preventDefault();
            }
            stage.contextLost = true;
        }, false);

        stage.bufW = 0;
        stage.bufH = 0;
        syncCanvasBackingStore(stage);
        return true;
    }

    function syncCanvasBackingStore(stage) {
        if (!stage.gl || stage.contextLost || stage.cssW < 2 || stage.cssH < 2) return;
        const size = computeBackingSize(stage.cssW, stage.cssH);
        if (stage.bufW !== size.w || stage.bufH !== size.h) {
            stage.bgCanvas.width = size.w;
            stage.bgCanvas.height = size.h;
            stage.bufW = size.w;
            stage.bufH = size.h;
            stage.gl.viewport(0, 0, size.w, size.h);
        }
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

    function measureStageLayout(stage) {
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
        const desktopSplit = isDesktopSplitViewport(rect.width, rect.height);
        const stacked = isStackedViewport(rect.width, rect.height);

        let hudShield = [0, 0, 0, 0];
        const hudEl = stage.hudShieldEl;
        if (hudEl) {
            const hudRect = hudEl.getBoundingClientRect();
            if (hudRect.width >= 2 && hudRect.height >= 2) {
                let left = hudRect.left;
                let top = hudRect.top;
                let right = hudRect.right;
                let bottom = hudRect.bottom;
                const extraEl = stage.extraShieldEl;
                if (extraEl) {
                    const exRect = extraEl.getBoundingClientRect();
                    if (exRect.width >= 2 && exRect.height >= 2) {
                        if (exRect.left < left) left = exRect.left;
                        if (exRect.top < top) top = exRect.top;
                        if (exRect.right > right) right = exRect.right;
                        if (exRect.bottom > bottom) bottom = exRect.bottom;
                    }
                }
                hudShield = rectToUvBox(
                    { left: left, top: top, right: right, bottom: bottom },
                    rect,
                    24,
                    20
                );
            }
        } else if (stage.opts.kind === "career" && desktopSplit) {
            hudShield = [0.0, 0.0, 0.48, 1.0];
        } else if (stage.opts.kind === "career" && stacked) {
            hudShield = [0.0, 0.42, 1.0, 1.0];
        }
        stage.hudShield = hudShield;

        let hudShieldRight = [0, 0, 0, 0];
        const hudRightEl = stage.hudShieldRightEl;
        if (hudRightEl) {
            const rightRect = hudRightEl.getBoundingClientRect();
            if (rightRect.width >= 2 && rightRect.height >= 2 && rightRect.height < rect.height * 0.45) {
                hudShieldRight = rectToUvBox(rightRect, rect, 20, 18);
            } else if (stage.hudTurnFallbackEl) {
                const turnRect = stage.hudTurnFallbackEl.getBoundingClientRect();
                if (turnRect.width >= 2 && turnRect.height >= 2) {
                    let left = turnRect.left;
                    let top = turnRect.top;
                    let right = turnRect.right;
                    let bottom = turnRect.bottom;
                    const metaEl = stage.hudMetaFallbackEl;
                    if (metaEl) {
                        const metaRect = metaEl.getBoundingClientRect();
                        if (
                            metaRect.width >= 2
                            && metaRect.height >= 2
                            && (metaRect.bottom - rect.top) < rect.height * 0.45
                        ) {
                            if (metaRect.left < left) left = metaRect.left;
                            if (metaRect.top < top) top = metaRect.top;
                            if (metaRect.right > right) right = metaRect.right;
                            if (metaRect.bottom > bottom) bottom = metaRect.bottom;
                        }
                    }
                    hudShieldRight = rectToUvBox(
                        { left: left, top: top, right: right, bottom: bottom },
                        rect,
                        20,
                        18
                    );
                }
            }
        }
        if (hudShieldRight[2] <= hudShieldRight[0] && stage.opts.kind === "career" && desktopSplit) {
            hudShieldRight = [0.76, 0.0, 1.0, 0.22];
        }
        stage.hudShieldRight = hudShieldRight;

        let logShield = [0, 0, 0, 0];
        const logEl = stage.logShieldEl || stage.logFallbackEl;
        if (logEl) {
            const logRect = logEl.getBoundingClientRect();
            if (logRect.width >= 2 && logRect.height >= 2) {
                logShield = rectToUvBox(logRect, rect, 18, 16);
            }
        }
        stage.logShield = logShield;

        if (stage.gl) {
            syncCanvasBackingStore(stage);
        }
        return Math.abs(stage.cssW - prevW) > 0.5 || Math.abs(stage.cssH - prevH) > 0.5;
    }

    function drawStage(stage, now, dt) {
        if (stage.disposed || stage.failed || stage.contextLost) return;
        if (stage.opts.hideWhenDone && (stage.host.classList.contains("hidden") || stage.host.style.display === "none")) {
            disposeStage(stage);
            return;
        }
        if (!isStageDomVisible(stage)) return;
        if (!stage.gl && !initStageGL(stage)) return;
        if (stage.bufW < 1 || stage.bufH < 1) {
            syncCanvasBackingStore(stage);
            if (stage.bufW < 1 || stage.bufH < 1) return;
        }

        const prof = readLiveProfile(stage.opts.kind, stage.host);
        const targetRun = prof.running ? 1.0 : 0.0;
        const targetForge = prof.forgeGain || 0.0;
        const targetGoddess = prof.goddessMix || 0.0;

        if (stage.hasDrawn && !reducedMotion && prof.allowFlare && stage.prevRunning < 0.5 && targetRun >= 0.5) {
            stage.ignitionStart = now;
            stage.ignitionActive = true;
        }
        stage.prevRunning = targetRun;

        if (reducedMotion || !stage.hasDrawn) {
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
        if (!reducedMotion && stage.hasDrawn && (now - stage.lastDraw) < paceMs) {
            return;
        }

        const drawDt = stage.hasDrawn ? clamp((now - stage.lastDraw) * 0.001, 0.0, 0.1) : 0.0;
        stage.lastDraw = now;
        stage.hasDrawn = true;

        if (!reducedMotion) {
            stage.simTime += drawDt * (0.38 + 1.18 * stage.curRunning);
        }

        let ignitionEase = 0.0;
        let ignitionEnv = 0.0;
        if (!reducedMotion && stage.ignitionActive) {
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

        const elapsedSec = reducedMotion ? 1.5 : ((now - stage.startMs) * 0.001);
        const breathRate = 1.45;
        const breathAmp = 0.12;
        const breathVal = (1.0 - breathAmp * 0.5) + breathAmp * Math.sin((elapsedSec % 628.3185) * breathRate);
        const isIdle = !prof.running && stage.curRunning < 0.04;
        if (isIdle) {
            stage.curGrainGain = prof.grainGain;
        }
        const grainStep = (reducedMotion || isIdle)
            ? 1.0
            : (Math.floor(elapsedSec * 14.0) % 192);
        const grainGain = reducedMotion ? Math.min(stage.curGrainGain, 0.006) : stage.curGrainGain;

        const stacked = isStackedViewport(stage.cssW, stage.cssH);
        const loginStacked = stage.opts.kind === "login"
            && stage.cssW <= 820
            && !isLandscapePhoneViewport(stage.cssW, stage.cssH);
        let grainAttenMode = prof.grainAttenMode;
        if (stacked && grainAttenMode > 0.5) {
            grainAttenMode = 2.0;
        } else if (loginStacked) {
            grainAttenMode = 2.0;
        }

        const aspect = Math.max(stage.cssW, 2.0) / Math.max(stage.cssH, 2.0);
        const isArtStacked = stacked && (stage.opts.kind === "career" || stage.opts.kind === "utilities");
        const fs = isArtStacked ? [0.54, 0.21, 0.16, 0.14] : prof.faceShield;
        const hs = stage.hudShield;
        const hsr = stage.hudShieldRight;
        const ls = stage.logShield;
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
        gl.uniform2f(bLoc.uParallax, reducedMotion ? 0.0 : parallax.x, reducedMotion ? 0.0 : parallax.y);
        gl.uniform4f(bLoc.uFaceShield, fs[0], fs[1], fs[2], fs[3]);
        gl.uniform4f(bLoc.uHudShield, hs[0], hs[1], hs[2], hs[3]);
        gl.uniform4f(bLoc.uHudShieldRight, hsr[0], hsr[1], hsr[2], hsr[3]);
        gl.uniform4f(bLoc.uLogShield, ls[0], ls[1], ls[2], ls[3]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);

        const drawCount = (!prof.running && stage.curRunning > 0.03 && prof.activeCount > 0)
            ? PARTICLE_COUNT
            : prof.activeCount;
        const count = clamp(drawCount, 0, PARTICLE_COUNT);
        if (!reducedMotion && count > 0 && stage.curEmberGain > 0.008) {
            const hemiClipX = stacked ? 0.0 : (0.50 - 0.02 * stage.curRunning);
            const hemiClipY = stacked ? 0.42 : 0.0;

            gl.enable(gl.BLEND);
            gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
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
            gl.uniform4f(pLoc.uHudShieldRight, hsr[0], hsr[1], hsr[2], hsr[3]);
            gl.uniform4f(pLoc.uLogShield, ls[0], ls[1], ls[2], ls[3]);
            gl.uniform2f(pLoc.uHemiClip, hemiClipX, hemiClipY);
            gl.uniform2f(pLoc.uParallax, parallax.x, parallax.y);
            gl.uniform1f(pLoc.uStacked, stacked ? 1.0 : 0.0);
            gl.uniform3f(pLoc.uAccent, stage.curAccent[0], stage.curAccent[1], stage.curAccent[2]);

            gl.drawArrays(gl.TRIANGLES, 0, count * VERTS_PER_QUAD);
        }
    }

    function updateParallax(dt) {
        if (reducedMotion) return;
        const blend = 1.0 - Math.exp(-dt * 5.2);
        parallax.x += (parallax.targetX - parallax.x) * blend;
        parallax.y += (parallax.targetY - parallax.y) * blend;
        if (Math.abs(parallax.x - parallax.lastCssX) > 0.002 || Math.abs(parallax.y - parallax.lastCssY) > 0.002) {
            parallax.lastCssX = parallax.x;
            parallax.lastCssY = parallax.y;
            const rootStyle = document.documentElement && document.documentElement.style;
            if (rootStyle) {
                rootStyle.setProperty("--px", parallax.x.toFixed(4));
                rootStyle.setProperty("--py", parallax.y.toFixed(4));
            }
        }
    }

    function renderStaticReducedFrame() {
        const now = nowMs();
        for (let i = 0; i < stages.length; i += 1) {
            drawStage(stages[i], now, 0);
        }
    }

    function masterTick(now) {
        rafActive = false;
        if (reducedMotion) return;

        const dt = masterLastTick > 0 ? clamp((now - masterLastTick) * 0.001, 0.0, 0.1) : 0.016;
        masterLastTick = now;

        if (!document.hidden) {
            updateParallax(dt);
            for (let i = 0; i < stages.length; i += 1) {
                drawStage(stages[i], now, dt);
            }
        }

        let anyLive = false;
        for (let i = 0; i < stages.length; i += 1) {
            if (!stages[i].disposed && !stages[i].failed) {
                anyLive = true;
                break;
            }
        }
        if (anyLive) {
            rafActive = true;
            nextFrame(masterTick);
        }
    }

    function ensureLoop() {
        if (reducedMotion) {
            renderStaticReducedFrame();
            return;
        }
        if (!rafActive) {
            rafActive = true;
            nextFrame(masterTick);
        }
    }

    let pendingMeasureTimer = 0;

    function scheduleMeasureAll(delayMs) {
        if (pendingMeasureTimer) {
            clearTimeout(pendingMeasureTimer);
            pendingMeasureTimer = 0;
        }
        pendingMeasureTimer = setTimeout(function () {
            pendingMeasureTimer = 0;
            parallax.winW = window.innerWidth || 1440;
            parallax.winH = window.innerHeight || 900;
            for (let i = 0; i < stages.length; i += 1) {
                measureStageLayout(stages[i]);
            }
            if (reducedMotion) {
                renderStaticReducedFrame();
            }
        }, delayMs || 0);
    }

    function attachStage(host, bgCanvas, fxCanvas, opts) {
        if (!host || !bgCanvas) return;
        if (fxCanvas) {
            fxCanvas.style.display = "none";
        }

        const viewEl = opts.viewSelector ? document.querySelector(opts.viewSelector) : null;
        const coverEl = opts.coverSelector ? document.querySelector(opts.coverSelector) : null;
        const hudShieldEl = opts.hudShieldSelector ? host.querySelector(opts.hudShieldSelector) : null;
        const extraShieldEl = opts.extraShieldSelector ? host.querySelector(opts.extraShieldSelector) : null;
        const hudShieldRightEl = opts.hudShieldRightSelector ? host.querySelector(opts.hudShieldRightSelector) : null;
        const hudTurnFallbackEl = opts.hudTurnFallbackSelector ? host.querySelector(opts.hudTurnFallbackSelector) : null;
        const hudMetaFallbackEl = opts.hudMetaFallbackSelector ? host.querySelector(opts.hudMetaFallbackSelector) : null;
        const logShieldEl = opts.logShieldSelector ? host.querySelector(opts.logShieldSelector) : null;
        const logFallbackEl = opts.logFallbackSelector ? host.querySelector(opts.logFallbackSelector) : null;
        const initProf = readLiveProfile(opts.kind, host);

        const stage = {
            host: host,
            bgCanvas: bgCanvas,
            opts: opts,
            viewEl: viewEl,
            coverEl: coverEl,
            hudShieldEl: hudShieldEl,
            extraShieldEl: extraShieldEl,
            hudShieldRightEl: hudShieldRightEl,
            hudTurnFallbackEl: hudTurnFallbackEl,
            hudMetaFallbackEl: hudMetaFallbackEl,
            logShieldEl: logShieldEl,
            logFallbackEl: logFallbackEl,
            gl: null,
            progBg: null,
            progPt: null,
            bgBuf: null,
            ptBuf: null,
            bgLocs: null,
            ptLocs: null,
            ro: null,
            io: null,
            mo: null,
            cssW: 0,
            cssH: 0,
            bufW: 0,
            bufH: 0,
            hudShield: [0, 0, 0, 0],
            hudShieldRight: [0, 0, 0, 0],
            logShield: [0, 0, 0, 0],
            inViewport: true,
            disposed: false,
            failed: false,
            contextLost: false,
            hasDrawn: false,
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

        if (opts.hideWhenDone && typeof MutationObserver === "function") {
            const mo = new MutationObserver(function () {
                if (host.classList.contains("hidden") || host.style.display === "none") {
                    disposeStage(stage);
                }
            });
            mo.observe(host, { attributes: true, attributeFilter: ["class", "style"] });
            stage.mo = mo;
        }

        if (typeof ResizeObserver === "function") {
            const ro = new ResizeObserver(function () {
                const changed = measureStageLayout(stage);
                if (reducedMotion && (changed || !stage.hasDrawn)) {
                    drawStage(stage, nowMs(), 0);
                }
            });
            ro.observe(bgCanvas);
            if (hudShieldEl) {
                ro.observe(hudShieldEl);
            }
            if (hudShieldRightEl) {
                ro.observe(hudShieldRightEl);
            }
            if (hudTurnFallbackEl) {
                ro.observe(hudTurnFallbackEl);
            }
            if (hudMetaFallbackEl) {
                ro.observe(hudMetaFallbackEl);
            }
            if (logShieldEl) {
                ro.observe(logShieldEl);
            }
            stage.ro = ro;
        }

        if (typeof IntersectionObserver === "function") {
            const io = new IntersectionObserver(function (entries) {
                if (!entries || !entries.length) return;
                const ent = entries[entries.length - 1];
                stage.inViewport = Boolean(ent.isIntersecting);
                if (stage.inViewport) {
                    const changed = measureStageLayout(stage);
                    if (reducedMotion && (changed || !stage.hasDrawn)) {
                        drawStage(stage, nowMs(), 0);
                    }
                }
            }, { threshold: 0 });
            io.observe(bgCanvas);
            stage.io = io;
        }

        measureStageLayout(stage);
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
            scheduleMeasureAll(16);
            if (reducedMotion) {
                renderStaticReducedFrame();
            } else {
                ensureLoop();
            }
        },
    };

    function boot() {
        reducedMotion = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        parallax.winW = window.innerWidth || 1440;
        parallax.winH = window.innerHeight || 900;

        attachStage(
            document.getElementById("loading-screen"),
            document.getElementById("loading-shader-canvas"),
            null,
            {
                kind: "loading",
                hideWhenDone: true,
                hudShieldSelector: ".loading-lockup",
            }
        );
        attachStage(
            document.getElementById("login-book"),
            document.getElementById("login-shader-canvas"),
            document.getElementById("login-fx-canvas"),
            {
                kind: "login",
                hideWhenDone: false,
                viewSelector: "#login-view",
                requireActiveClass: true,
                hudShieldSelector: ".login-sheet",
            }
        );
        attachStage(
            document.getElementById("utilities-book"),
            document.getElementById("utilities-shader-canvas"),
            document.getElementById("utilities-fx-canvas"),
            {
                kind: "utilities",
                hideWhenDone: false,
                viewSelector: "#utilities-panel",
                requireActiveClass: false,
                hudShieldSelector: ".util-stage-hud",
                logShieldSelector: ".util-pane-exports",
            }
        );

        window.addEventListener("resize", function () {
            scheduleMeasureAll(40);
        }, { passive: true });

        if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
            document.fonts.ready.then(function () {
                scheduleMeasureAll(16);
            });
        }

        if (!reducedMotion) {
            window.addEventListener("pointermove", function (e) {
                if (parallax.winW > 1 && parallax.winH > 1) {
                    parallax.targetX = clamp((e.clientX / parallax.winW) * 2.0 - 1.0, -1.0, 1.0);
                    parallax.targetY = clamp((e.clientY / parallax.winH) * 2.0 - 1.0, -1.0, 1.0);
                }
            }, { passive: true });

            window.addEventListener("blur", function () {
                parallax.targetX = 0;
                parallax.targetY = 0;
            }, { passive: true });

            document.addEventListener("mouseleave", function () {
                parallax.targetX = 0;
                parallax.targetY = 0;
            }, { passive: true });
        }

        if (typeof MutationObserver === "function") {
            const layoutMo = new MutationObserver(function () {
                scheduleMeasureAll(32);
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
                document.querySelector("#dashboard-view > .book-cover"),
                document.getElementById("dashboard-book"),
                document.getElementById("utilities-panel"),
                document.getElementById("utilities-book"),
                document.getElementById("utilities-left-dailies"),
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

        const bootNow = nowMs();
        for (let i = 0; i < stages.length; i += 1) {
            drawStage(stages[i], bootNow, 0);
        }
        if (!reducedMotion) {
            ensureLoop();
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();

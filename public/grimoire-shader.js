"use strict";

(function () {
    const VS_SRC = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

    const BOOK_FS_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;
uniform sampler2D uBookTex;
uniform vec2 uCssSize;
uniform float uTime;
uniform vec2 uMouse;
uniform float uMouseActive;
uniform float uSinglePage;
uniform vec3 uAccent;
uniform vec2 uFlarePos;
uniform float uFlare;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.43);
    return fract(p.x * p.y);
}

vec3 evalBookHeightAndGrad(vec2 uv, float aspect) {
    float yv = (uv.y - 0.5) * 2.0;
    float absY = abs(yv);
    float bowV = 1.0 - 0.065 * pow(max(absY, 0.0001), 2.4);
    float dBowDy = -0.156 * ((yv >= 0.0) ? 1.0 : -1.0) * pow(max(absY, 0.0001), 1.4);

    if (uSinglePage > 0.5) {
        float x1 = (uv.x - 0.5) * 2.0;
        float absX1 = abs(x1);
        float arch1 = 0.070 - 0.030 * pow(max(absX1, 0.0001), 2.2);
        float dhdx1 = (-0.066 * ((x1 >= 0.0) ? 1.0 : -1.0) * pow(max(absX1, 0.0001), 1.2)) * bowV * (2.0 / max(aspect, 0.01));
        return vec3(arch1 * bowV, dhdx1, arch1 * dBowDy);
    }

    float uHalf = (uv.x - 0.5) * 2.0;
    float k = 0.020;
    float r = sqrt(uHalf * uHalf + k * k);
    float s = clamp((r - k) / (1.0 - k), 0.0, 1.0);
    float sSafe = max(s, 0.0001);

    float eTerm = exp(-s * 8.2);
    float pTerm = pow(sSafe, 2.1);
    float arch = (1.0 - eTerm) * (1.0 - 0.22 * pTerm);
    float dArchDs = 8.2 * eTerm * (1.0 - 0.22 * pTerm) + (1.0 - eTerm) * (-0.462 * pow(sSafe, 1.1));
    float dsDxHalf = (uHalf / r) / (1.0 - k);

    float hScale = 0.095;
    float h = arch * bowV * hScale;
    float dhdx = dArchDs * dsDxHalf * (2.0 / max(aspect, 0.01)) * bowV * hScale;
    float dhdy = arch * dBowDy * hScale;
    return vec3(h, dhdx, dhdy);
}

void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
    float W = max(uCssSize.x, 2.0);
    float H = max(uCssSize.y, 2.0);
    float aspect = W / H;

    vec4 texSample = texture2D(uBookTex, uv);
    vec3 baseCol = texSample.rgb;
    float bookAlpha = texSample.a;
    vec3 hg = evalBookHeightAndGrad(uv, aspect);
    vec3 N = normalize(vec3(-hg.y * 1.25, -hg.z * 0.95, 1.0));

    float breathe = 0.95 + 0.05 * sin(uTime * 0.90);
    vec3 candleDir = normalize(vec3(-0.34, -0.44, 0.84));
    float keyDiff = max(dot(N, candleDir), 0.0);
    vec3 halfVec = normalize(candleDir + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(N, halfVec), 0.0), 20.0) * 0.032 * breathe;

    vec2 keyAnchor = uSinglePage > 0.5 ? vec2(0.24, 0.16) : vec2(0.18, 0.18);
    vec2 dKey = (uv - keyAnchor) * vec2(aspect * 0.62, 1.0);
    float candlePool = exp(-dot(dKey, dKey) * 1.35) * breathe;

    vec2 dMouse = (uv - uMouse) * vec2(aspect * 0.72, 1.0);
    float lampGlow = exp(-dot(dMouse, dMouse) * 4.4) * uMouseActive;

    float flareRing = 0.0;
    if (uFlare > 0.002) {
        vec2 dF = (uv - uFlarePos) * vec2(aspect * 0.62, 1.0);
        float dist = length(dF);
        float radius = (1.0 - uFlare) * 1.15;
        flareRing = exp(-pow((dist - radius) * 7.5, 2.0)) * uFlare * 0.09;
    }

    float spineAO = uSinglePage > 0.5 ? 1.0 : (0.90 + 0.10 * smoothstep(0.0, 0.14, abs(uv.x - 0.5)));
    vec3 warmCandle = vec3(0.92, 0.74, 0.44);

    vec3 col = baseCol * (0.92 + 0.11 * keyDiff) * spineAO;
    col += warmCandle * (candlePool * 0.038 + spec + lampGlow * 0.032 + flareRing);

    col += (hash21(gl_FragCoord.xy + fract(uTime * 11.3)) - 0.5) / 255.0;
    vec3 outCol = clamp(col, 0.0, 1.0) * bookAlpha;
    gl_FragColor = vec4(outCol, bookAlpha);
}
`;

    const LOADING_FS_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;
uniform vec2 uCenter;
uniform float uRadius;

float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.43);
    return fract(p.x * p.y);
}

float starDust(vec2 relUv, float scale, float speed, float t) {
    vec2 p = relUv * scale + vec2(t * speed * 0.35, t * speed);
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float rnd = hash21(cell);
    if (rnd < 0.90) {
        return 0.0;
    }
    vec2 jitter = vec2(hash21(cell + 7.3), hash21(cell + 19.1)) * 0.58 + 0.21;
    float d = length(f - jitter);
    float size = mix(0.055, 0.105, hash21(cell + 31.7));
    float core = smoothstep(size, 0.0, d);
    float twinkle = 0.35 + 0.65 * sin(t * (1.8 + rnd * 3.1) + rnd * 42.0);
    return core * core * twinkle;
}

void main() {
    vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
    float radius = max(uRadius, 12.0);
    vec2 fragPos = uv * uRes;
    vec2 centerPos = uCenter * uRes;
    vec2 rel = (fragPos - centerPos) / radius;
    float r = length(rel);

    float breath = 0.88 + 0.12 * sin(uTime * 1.45);
    float plumAura = exp(-r * r * 0.72);
    float goldHalo = exp(-r * r * 2.1) * breath;
    float innerCore = exp(-r * r * 6.4) * (0.9 + 0.1 * sin(uTime * 2.8));

    float vignette = smoothstep(3.2, 0.5, r);
    float dustA = starDust(rel, 3.0, 0.025, uTime);
    float dustB = starDust(rel, 5.2, 0.044, uTime + 11.4);
    float dust = (dustA * 0.65 + dustB * 0.45) * smoothstep(2.4, 0.18, r);

    vec3 bg = vec3(0.067, 0.047, 0.059);
    vec3 manaAura = vec3(0.169, 0.122, 0.153);
    vec3 warmGold = vec3(0.831, 0.682, 0.416);

    vec3 col = bg * (0.86 + 0.14 * vignette);
    col += manaAura * plumAura * 0.42;
    col += warmGold * (goldHalo * 0.14 + innerCore * 0.10 + dust * 0.42);

    col += (hash21(gl_FragCoord.xy + fract(uTime * 7.1)) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

    function traceSpreadPath(ctx, leftX, rightX, topBase, botBase, dipTop, dipBot, midX, archDip, sideInward, u) {
        const sc = u || 1.0;
        const lTop = topBase + archDip + 2.2 * sc;
        const rTop = topBase + archDip + 2.2 * sc;
        const lBot = botBase - 2.0 * sc;
        const rBot = botBase - 2.0 * sc;
        const crestTop = topBase - 5.2 * sc;
        const crestBot = botBase + 4.4 * sc;
        const wSpan = rightX - leftX;
        const hSpan = lBot - lTop;
        const q1 = leftX + wSpan * 0.24;
        const q3 = leftX + wSpan * 0.76;
        const s68 = 68 * sc;
        const s26 = 26 * sc;
        const s11 = 11 * sc;
        const shoulderTopY = topBase + (dipTop - topBase) * 0.36;
        const shoulderBotY = botBase + (dipBot - botBase) * 0.36;
        const sideBow = (sideInward || 0) + 4.6 * sc;

        ctx.beginPath();
        ctx.moveTo(leftX, lTop);
        ctx.bezierCurveTo(q1, crestTop, midX - s68, topBase + 1.4 * sc, midX - s26, shoulderTopY);
        ctx.quadraticCurveTo(midX - s11, dipTop, midX, dipTop);
        ctx.quadraticCurveTo(midX + s11, dipTop, midX + s26, shoulderTopY);
        ctx.bezierCurveTo(midX + s68, topBase + 1.4 * sc, q3, crestTop, rightX, rTop);
        ctx.bezierCurveTo(
            rightX + sideBow,
            lTop + hSpan * 0.30,
            rightX - sideBow * 0.45,
            lTop + hSpan * 0.72,
            rightX,
            rBot
        );
        ctx.bezierCurveTo(q3, crestBot, midX + s68, botBase - 1.2 * sc, midX + s26, shoulderBotY);
        ctx.quadraticCurveTo(midX + s11, dipBot, midX, dipBot);
        ctx.quadraticCurveTo(midX - s11, dipBot, midX - s26, shoulderBotY);
        ctx.bezierCurveTo(midX - s68, botBase - 1.2 * sc, q1, crestBot, leftX, lBot);
        ctx.bezierCurveTo(
            leftX - sideBow * 0.45,
            lTop + hSpan * 0.72,
            leftX + sideBow,
            lTop + hSpan * 0.30,
            leftX,
            lTop
        );
        ctx.closePath();
    }

    function createCottonGrainPattern(ctx) {
        const size = 96;
        const tile = document.createElement("canvas");
        tile.width = size;
        tile.height = size;
        const tctx = tile.getContext("2d");
        if (!tctx) {
            return null;
        }
        const img = tctx.createImageData(size, size);
        const d = img.data;
        let seed = 1337;
        for (let i = 0; i < d.length; i += 4) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            const n = ((seed >>> 24) & 255) - 128;
            const py = (i >> 2) / size | 0;
            const laidLine = (py % 12 === 0) ? 5 : 0;
            if (n > 0) {
                d[i] = 244;
                d[i + 1] = 236;
                d[i + 2] = 232;
                d[i + 3] = Math.min(16, Math.abs(n >> 3) + laidLine);
            } else {
                d[i] = 15;
                d[i + 1] = 10;
                d[i + 2] = 13;
                d[i + 3] = Math.min(15, Math.abs(n >> 3));
            }
        }
        tctx.putImageData(img, 0, 0);
        return ctx.createPattern(tile, "repeat");
    }

    function drawPressedWitchSprig(ctx, x, y, sc, flipX, angle) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle || 0);
        ctx.scale((flipX ? -1 : 1) * sc, sc);

        ctx.strokeStyle = "rgba(66, 48, 60, 0.55)";
        ctx.lineWidth = 1.35;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(0, 48);
        ctx.bezierCurveTo(6, 26, -4, 4, 10, -28);
        ctx.moveTo(2, 24);
        ctx.quadraticCurveTo(18, 16, 28, 2);
        ctx.moveTo(1, 10);
        ctx.quadraticCurveTo(-15, 2, -22, -12);
        ctx.stroke();

        ctx.fillStyle = "rgba(66, 48, 60, 0.36)";
        ctx.beginPath();
        ctx.moveTo(4, 28);
        ctx.bezierCurveTo(14, 24, 20, 29, 24, 34);
        ctx.bezierCurveTo(16, 35, 9, 32, 4, 28);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(0, 14);
        ctx.bezierCurveTo(-11, 10, -17, 15, -21, 20);
        ctx.bezierCurveTo(-13, 21, -6, 18, 0, 14);
        ctx.closePath();
        ctx.fill();

        const drawBlossom = (bx, by, r) => {
            ctx.save();
            ctx.translate(bx, by);
            for (let p = 0; p < 5; p += 1) {
                ctx.save();
                ctx.rotate((Math.PI * 2 * p) / 5);
                ctx.fillStyle = p % 2 === 0 ? "rgba(168, 153, 162, 0.18)" : "rgba(66, 48, 60, 0.44)";
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.bezierCurveTo(-r * 0.45, -r * 0.35, -r * 0.42, -r * 1.15, 0, -r * 1.25);
                ctx.bezierCurveTo(r * 0.42, -r * 1.15, r * 0.45, -r * 0.35, 0, 0);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
            }
            ctx.fillStyle = "rgba(212, 174, 106, 0.30)";
            ctx.beginPath();
            ctx.moveTo(0, -r * 0.26);
            ctx.bezierCurveTo(r * 0.26, -r * 0.26, r * 0.26, r * 0.26, 0, r * 0.26);
            ctx.bezierCurveTo(-r * 0.26, r * 0.26, -r * 0.26, -r * 0.26, 0, -r * 0.26);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        };

        drawBlossom(10, -28, 9.5);
        drawBlossom(28, 2, 7.6);
        drawBlossom(-22, -12, 6.8);
        ctx.restore();
    }

    const rebakeCallbacks = [];
    const flareTargets = [];

    function paintSculptedGrimoireBase(canvas, cssW, cssH, dpr, single) {
        const w = Math.max(1, Math.round(cssW * dpr));
        const h = Math.max(1, Math.round(cssH * dpr));
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            return;
        }
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const midX = cssW * 0.5;
        const u = Math.max(0.55, Math.min(1.65, Math.min(cssW, cssH) / 760));
        ctx.clearRect(0, 0, cssW, cssH);

        const grainPat = createCottonGrainPattern(ctx);

        if (single) {
            const mx = Math.max(6, 9 * u);
            const my = Math.max(8, 12 * u);
            const archY = Math.max(14, 20 * u);
            const sideBow = Math.max(4, 5.5 * u);
            const traceMobilePage = (insX, insY) => {
                const lx = mx + insX;
                const rx = cssW - mx - insX;
                const ty = my + insY;
                const by = cssH - my - insY;
                const sh = archY * 1.15;
                ctx.beginPath();
                ctx.moveTo(cssW * 0.5, ty);
                ctx.bezierCurveTo(cssW * 0.78, ty, rx, ty + archY * 0.32, rx, ty + sh);
                ctx.bezierCurveTo(rx + sideBow, cssH * 0.32, rx - sideBow * 0.35, cssH * 0.68, rx, by - sh);
                ctx.bezierCurveTo(rx, by - archY * 0.32, cssW * 0.78, by, cssW * 0.5, by);
                ctx.bezierCurveTo(cssW * 0.22, by, lx, by - archY * 0.32, lx, by - sh);
                ctx.bezierCurveTo(lx - sideBow * 0.35, cssH * 0.68, lx + sideBow, cssH * 0.32, lx, ty + sh);
                ctx.bezierCurveTo(lx, ty + archY * 0.32, cssW * 0.22, ty, cssW * 0.5, ty);
                ctx.closePath();
            };

            const fanSheets = [
                { dx: -3.0 * u, dy: -3.0 * u, fill: "#22191F", stroke: "rgba(212, 174, 106, 0.42)" },
                { dx: -1.5 * u, dy: -1.5 * u, fill: "#2B1F27", stroke: "rgba(212, 174, 106, 0.52)" },
            ];
            for (let i = 0; i < fanSheets.length; i += 1) {
                const f = fanSheets[i];
                traceMobilePage(f.dx, f.dy);
                ctx.fillStyle = f.fill;
                ctx.fill();
                ctx.strokeStyle = f.stroke;
                ctx.lineWidth = Math.max(0.7, 0.85 * u);
                ctx.stroke();
            }

            ctx.save();
            traceMobilePage(0, 0);
            ctx.clip();

            const g1 = ctx.createLinearGradient(0, 0, cssW, 0);
            g1.addColorStop(0, "#181216");
            g1.addColorStop(0.5, "#1E161B");
            g1.addColorStop(1, "#181216");
            ctx.fillStyle = g1;
            ctx.fillRect(0, 0, cssW, cssH);

            const mWash = ctx.createRadialGradient(cssW * 0.82, cssH * 0.14, 10, cssW * 0.82, cssH * 0.14, cssW * 0.65);
            mWash.addColorStop(0, "rgba(212, 174, 106, 0.04)");
            mWash.addColorStop(1, "rgba(212, 174, 106, 0)");
            ctx.fillStyle = mWash;
            ctx.fillRect(0, 0, cssW, cssH);

            if (grainPat) {
                ctx.fillStyle = grainPat;
                ctx.fillRect(0, 0, cssW, cssH);
            }

            drawPressedWitchSprig(ctx, cssW - 44 * u, cssH - 64 * u, 0.9 * u, true, -0.22);

            traceMobilePage(0, 0);
            ctx.strokeStyle = "rgba(212, 174, 106, 0.32)";
            ctx.lineWidth = Math.max(0.9, 1.15 * u);
            ctx.stroke();

            traceMobilePage(6 * u, 6 * u);
            ctx.strokeStyle = "rgba(212, 174, 106, 0.13)";
            ctx.lineWidth = Math.max(0.7, 0.85 * u);
            ctx.stroke();
            ctx.restore();
            return;
        }

        traceSpreadPath(ctx, 3 * u, cssW - 3 * u, 4.5 * u, cssH - 4 * u, 17 * u, cssH - 18 * u, midX, 2.2 * u, 1.5 * u, u);
        ctx.fillStyle = "rgba(17, 12, 15, 0.85)";
        ctx.fill();

        const drawSpineCradle = (yCenter) => {
            ctx.save();
            traceSpreadPath(ctx, 3 * u, cssW - 3 * u, 4.5 * u, cssH - 4 * u, 17 * u, cssH - 18 * u, midX, 2.2 * u, 1.5 * u, u);
            ctx.clip();
            const gWell = ctx.createRadialGradient(midX, yCenter, 2 * u, midX, yCenter, 38 * u);
            gWell.addColorStop(0, "#110C0F");
            gWell.addColorStop(0.65, "#181216");
            gWell.addColorStop(1, "rgba(24, 18, 22, 0)");
            ctx.fillStyle = gWell;
            ctx.fillRect(midX - 42 * u, yCenter - 16 * u, 84 * u, 32 * u);
            ctx.restore();
        };
        drawSpineCradle(11.5 * u);
        drawSpineCradle(cssH - 16.5 * u);

        const layers = [
            { dx: 1.8, dyTop: 2.2, dyBot: 1.8, dipTop: 16.2, dipBot: 21.5, fill: "#181216", stroke: "rgba(212, 174, 106, 0.34)" },
            { dx: 4.2, dyTop: 3.0, dyBot: 4.0, dipTop: 17.0, dipBot: 22.3, fill: "#22191F", stroke: "rgba(212, 174, 106, 0.42)" },
            { dx: 6.8, dyTop: 3.9, dyBot: 6.4, dipTop: 17.8, dipBot: 23.1, fill: "#2B1F27", stroke: "rgba(212, 174, 106, 0.48)" },
            { dx: 9.4, dyTop: 4.8, dyBot: 9.0, dipTop: 18.6, dipBot: 24.0, fill: "#42303C", stroke: "rgba(212, 174, 106, 0.56)" },
        ];
        for (let i = 0; i < layers.length; i += 1) {
            const L = layers[i];
            traceSpreadPath(
                ctx,
                L.dx * u,
                cssW - L.dx * u,
                L.dyTop * u,
                cssH - L.dyBot * u,
                L.dipTop * u,
                cssH - L.dipBot * u,
                midX,
                2.0 * u,
                -1.2 * u,
                u
            );
            ctx.fillStyle = L.fill;
            ctx.fill();
            ctx.strokeStyle = L.stroke;
            ctx.lineWidth = Math.max(0.65, 0.8 * u);
            ctx.stroke();
        }

        ctx.save();
        traceSpreadPath(ctx, 11.5 * u, cssW - 11.5 * u, 5.5 * u, cssH - 11.5 * u, 19.5 * u, cssH - 25.0 * u, midX, 1.8 * u, -1.3 * u, u);
        ctx.clip();

        const vellumGrad = ctx.createLinearGradient(0, 0, cssW, 0);
        vellumGrad.addColorStop(0.0, "#140E12");
        vellumGrad.addColorStop(0.06, "#181216");
        vellumGrad.addColorStop(0.28, "#1E161B");
        vellumGrad.addColorStop(0.45, "#181216");
        vellumGrad.addColorStop(0.486, "#130D11");
        vellumGrad.addColorStop(0.5, "#110C0F");
        vellumGrad.addColorStop(0.514, "#130D11");
        vellumGrad.addColorStop(0.55, "#181216");
        vellumGrad.addColorStop(0.72, "#1E161B");
        vellumGrad.addColorStop(0.94, "#181216");
        vellumGrad.addColorStop(1.0, "#140E12");
        ctx.fillStyle = vellumGrad;
        ctx.fillRect(0, 0, cssW, cssH);

        const washA = ctx.createRadialGradient(cssW * 0.18, cssH * 0.24, 12, cssW * 0.18, cssH * 0.24, cssW * 0.36);
        washA.addColorStop(0, "rgba(212, 174, 106, 0.048)");
        washA.addColorStop(1, "rgba(212, 174, 106, 0)");
        ctx.fillStyle = washA;
        ctx.fillRect(0, 0, cssW, cssH);

        const washB = ctx.createRadialGradient(cssW * 0.86, cssH * 0.16, 12, cssW * 0.86, cssH * 0.16, cssW * 0.28);
        washB.addColorStop(0, "rgba(66, 48, 60, 0.08)");
        washB.addColorStop(1, "rgba(66, 48, 60, 0)");
        ctx.fillStyle = washB;
        ctx.fillRect(0, 0, cssW, cssH);

        const vVig = ctx.createLinearGradient(0, 0, 0, cssH);
        vVig.addColorStop(0, "rgba(17, 12, 15, 0.36)");
        vVig.addColorStop(0.035, "rgba(17, 12, 15, 0)");
        vVig.addColorStop(0.96, "rgba(17, 12, 15, 0)");
        vVig.addColorStop(1, "rgba(17, 12, 15, 0.44)");
        ctx.fillStyle = vVig;
        ctx.fillRect(0, 0, cssW, cssH);

        if (grainPat) {
            ctx.fillStyle = grainPat;
            ctx.fillRect(0, 0, cssW, cssH);
        }

        const curlLeft = ctx.createLinearGradient(midX - 110 * u, 0, midX - 20 * u, 0);
        curlLeft.addColorStop(0, "rgba(244, 236, 232, 0)");
        curlLeft.addColorStop(0.55, "rgba(244, 236, 232, 0.028)");
        curlLeft.addColorStop(1, "rgba(244, 236, 232, 0)");
        ctx.fillStyle = curlLeft;
        ctx.fillRect(midX - 110 * u, 0, 90 * u, cssH);

        const curlRight = ctx.createLinearGradient(midX + 20 * u, 0, midX + 110 * u, 0);
        curlRight.addColorStop(0, "rgba(244, 236, 232, 0)");
        curlRight.addColorStop(0.45, "rgba(212, 174, 106, 0.022)");
        curlRight.addColorStop(1, "rgba(244, 236, 232, 0)");
        ctx.fillStyle = curlRight;
        ctx.fillRect(midX + 20 * u, 0, 90 * u, cssH);

        drawPressedWitchSprig(ctx, 48 * u, cssH - 72 * u, 0.95 * u, false, 0.18);
        drawPressedWitchSprig(ctx, cssW - 48 * u, 82 * u, 0.9 * u, true, 2.86);

        const drawManuscriptHalf = (isRight) => {
            const sign = isRight ? 1 : -1;
            const outerX = isRight ? cssW - 26 * u : 26 * u;
            const gutterStopX = midX + sign * 36 * u;
            const fadeStartX = midX + sign * 116 * u;

            const ruleGrad = ctx.createLinearGradient(gutterStopX, 0, fadeStartX, 0);
            ruleGrad.addColorStop(0, "rgba(212, 174, 106, 0)");
            ruleGrad.addColorStop(1, "rgba(212, 174, 106, 0.24)");

            const innerRuleGrad = ctx.createLinearGradient(gutterStopX, 0, fadeStartX, 0);
            innerRuleGrad.addColorStop(0, "rgba(212, 174, 106, 0)");
            innerRuleGrad.addColorStop(1, "rgba(212, 174, 106, 0.10)");

            const drawRuleSet = (inset, stroke, withFlourishes) => {
                const scIn = inset * u;
                const xO = outerX - sign * scIn;
                const yTopO = 20.5 * u + scIn;
                const yBotO = cssH - 26.5 * u - scIn;
                const qX = isRight ? cssW * 0.76 : cssW * 0.24;
                const hSpan = yBotO - yTopO;

                ctx.strokeStyle = stroke;
                ctx.lineWidth = Math.max(0.8, 1.0 * u);
                ctx.beginPath();
                ctx.moveTo(gutterStopX, yTopO + 7.5 * u);
                ctx.bezierCurveTo(midX + sign * 68 * u, yTopO + 1.5 * u, qX, yTopO - 4.8 * u, xO, yTopO);
                ctx.bezierCurveTo(
                    xO + sign * 4.2 * u,
                    yTopO + hSpan * 0.30,
                    xO - sign * 2.2 * u,
                    yTopO + hSpan * 0.72,
                    xO,
                    yBotO
                );
                ctx.bezierCurveTo(qX, yBotO + 4.4 * u, midX + sign * 68 * u, yBotO - 1.5 * u, gutterStopX, yBotO - 7.5 * u);
                ctx.stroke();

                if (withFlourishes) {
                    const fx = xO - sign * 10 * u;
                    ctx.beginPath();
                    ctx.moveTo(xO - sign * 22 * u, yTopO + 0.5 * u);
                    ctx.quadraticCurveTo(fx, yTopO + 2 * u, xO - sign * 2 * u, yTopO + 17 * u);
                    ctx.moveTo(xO - sign * 22 * u, yBotO - 0.5 * u);
                    ctx.quadraticCurveTo(fx, yBotO - 2 * u, xO - sign * 2 * u, yBotO - 17 * u);
                    ctx.stroke();
                }
            };

            drawRuleSet(0, ruleGrad, true);
            drawRuleSet(4.5, innerRuleGrad, false);
        };
        drawManuscriptHalf(false);
        drawManuscriptHalf(true);

        const spineW = 24 * u;
        const spineFold = ctx.createLinearGradient(midX - spineW, 0, midX + spineW, 0);
        spineFold.addColorStop(0, "rgba(17, 12, 15, 0)");
        spineFold.addColorStop(0.38, "rgba(17, 12, 15, 0.44)");
        spineFold.addColorStop(0.48, "rgba(17, 12, 15, 0.78)");
        spineFold.addColorStop(0.5, "rgba(17, 12, 15, 0.92)");
        spineFold.addColorStop(0.52, "rgba(17, 12, 15, 0.78)");
        spineFold.addColorStop(0.62, "rgba(17, 12, 15, 0.44)");
        spineFold.addColorStop(1, "rgba(17, 12, 15, 0)");
        ctx.fillStyle = spineFold;
        ctx.fillRect(midX - spineW, 0, spineW * 2, cssH);

        for (let i = 0; i < 5; i += 1) {
            const sy = (0.16 + 0.17 * i) * cssH;
            ctx.beginPath();
            ctx.moveTo(midX - 6 * u, sy);
            ctx.quadraticCurveTo(midX, sy - 2.2 * u, midX + 6 * u, sy);
            ctx.quadraticCurveTo(midX, sy + 2.2 * u, midX - 6 * u, sy);
            ctx.fillStyle = "rgba(17, 12, 15, 0.88)";
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(midX - 4 * u, sy);
            ctx.quadraticCurveTo(midX, sy - 0.8 * u, midX + 4 * u, sy + 0.1 * u);
            ctx.strokeStyle = "rgba(212, 174, 106, 0.38)";
            ctx.lineWidth = Math.max(0.7, 0.85 * u);
            ctx.lineCap = "round";
            ctx.stroke();
        }

        ctx.restore();

        traceSpreadPath(ctx, 11.5 * u, cssW - 11.5 * u, 5.5 * u, cssH - 11.5 * u, 19.5 * u, cssH - 25.0 * u, midX, 1.8 * u, -1.3 * u, u);
        ctx.strokeStyle = "rgba(212, 174, 106, 0.28)";
        ctx.lineWidth = Math.max(0.7, 0.9 * u);
        ctx.stroke();

        ctx.restore();
    }

    let sharedGrainTile = null;
    function getCompanionGrainPattern(ctx) {
        if (!sharedGrainTile) {
            const size = 96;
            const tile = document.createElement("canvas");
            tile.width = size;
            tile.height = size;
            const tctx = tile.getContext("2d");
            if (!tctx) {
                return null;
            }
            const img = tctx.createImageData(size, size);
            const d = img.data;
            let seed = 1337;
            for (let i = 0; i < d.length; i += 4) {
                seed = (seed * 1664525 + 1013904223) >>> 0;
                const n = ((seed >>> 24) & 255) - 128;
                const py = (i >> 2) / size | 0;
                const laidLine = (py % 12 === 0) ? 5 : 0;
                if (n > 0) {
                    d[i] = 244;
                    d[i + 1] = 236;
                    d[i + 2] = 232;
                    d[i + 3] = Math.min(16, Math.abs(n >> 3) + laidLine);
                } else {
                    d[i] = 15;
                    d[i + 1] = 10;
                    d[i + 2] = 13;
                    d[i + 3] = Math.min(15, Math.abs(n >> 3));
                }
            }
            tctx.putImageData(img, 0, 0);
            sharedGrainTile = tile;
        }
        return ctx.createPattern(sharedGrainTile, "repeat");
    }

    function paintCompanionLeaf(canvas, cssW, cssH, dpr) {
        const maxSide = Math.max(cssW, cssH, 1);
        const effDpr = Math.min(dpr, 1.5, 4096 / maxSide);
        const w = Math.max(1, Math.round(cssW * effDpr));
        const h = Math.max(1, Math.round(cssH * effDpr));
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            return;
        }
        ctx.save();
        ctx.setTransform(w / cssW, 0, 0, h / cssH, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const compact = cssW < 560;
        const padX = compact ? 5.5 : 8.5;
        const padY = compact ? 5.5 : 8.0;
        const r = Math.min(compact ? 14 : 20, cssW * 0.08, cssH * 0.08);
        const bowH = compact ? 2.2 : 3.6;
        const bowV = compact ? 1.8 : 2.8;

        const traceLeaf = (ins) => {
            const lx = padX + ins;
            const rx = cssW - padX - ins;
            const ty = padY + ins;
            const by = cssH - padY - ins;
            const mx = cssW * 0.5;
            const my = cssH * 0.5;
            const cr = Math.max(4, r - ins * 0.4);
            ctx.beginPath();
            ctx.moveTo(lx + cr, ty);
            ctx.quadraticCurveTo(mx, ty - bowH, rx - cr, ty);
            ctx.quadraticCurveTo(rx, ty, rx, ty + cr);
            ctx.quadraticCurveTo(rx + bowV, my, rx, by - cr);
            ctx.quadraticCurveTo(rx, by, rx - cr, by);
            ctx.quadraticCurveTo(mx, by + bowH, lx + cr, by);
            ctx.quadraticCurveTo(lx, by, lx, by - cr);
            ctx.quadraticCurveTo(lx - bowV, my, lx, ty + cr);
            ctx.quadraticCurveTo(lx, ty, lx + cr, ty);
            ctx.closePath();
        };

        const fan = [
            { ins: -3.2, fill: "#140E12", stroke: "rgba(212, 174, 106, 0.30)" },
            { ins: -1.6, fill: "#20171D", stroke: "rgba(212, 174, 106, 0.42)" },
        ];
        for (let i = 0; i < fan.length; i += 1) {
            const f = fan[i];
            traceLeaf(f.ins);
            ctx.fillStyle = f.fill;
            ctx.fill();
            ctx.strokeStyle = f.stroke;
            ctx.lineWidth = 0.85;
            ctx.stroke();
        }

        ctx.save();
        traceLeaf(0);
        ctx.clip();

        const baseGrad = ctx.createLinearGradient(0, 0, cssW, 0);
        baseGrad.addColorStop(0.0, "#150F13");
        baseGrad.addColorStop(0.14, "#191317");
        baseGrad.addColorStop(0.50, "#1F171C");
        baseGrad.addColorStop(0.86, "#191317");
        baseGrad.addColorStop(1.0, "#150F13");
        ctx.fillStyle = baseGrad;
        ctx.fillRect(0, 0, cssW, cssH);

        const topGlow = ctx.createRadialGradient(cssW * 0.5, 0, 12, cssW * 0.5, 0, Math.min(cssW * 0.72, 540));
        topGlow.addColorStop(0, "rgba(212, 174, 106, 0.048)");
        topGlow.addColorStop(1, "rgba(212, 174, 106, 0)");
        ctx.fillStyle = topGlow;
        ctx.fillRect(0, 0, cssW, Math.min(cssH, 420));

        const cornerGlow = ctx.createRadialGradient(cssW * 0.9, cssH * 0.92, 10, cssW * 0.9, cssH * 0.92, Math.min(cssW * 0.5, 360));
        cornerGlow.addColorStop(0, "rgba(212, 174, 106, 0.028)");
        cornerGlow.addColorStop(1, "rgba(212, 174, 106, 0)");
        ctx.fillStyle = cornerGlow;
        ctx.fillRect(0, 0, cssW, cssH);

        const vVig = ctx.createLinearGradient(0, 0, 0, cssH);
        vVig.addColorStop(0, "rgba(17, 12, 15, 0.24)");
        vVig.addColorStop(0.04, "rgba(17, 12, 15, 0)");
        vVig.addColorStop(0.96, "rgba(17, 12, 15, 0)");
        vVig.addColorStop(1, "rgba(17, 12, 15, 0.36)");
        ctx.fillStyle = vVig;
        ctx.fillRect(0, 0, cssW, cssH);

        const grain = getCompanionGrainPattern(ctx);
        if (grain) {
            ctx.fillStyle = grain;
            ctx.fillRect(0, 0, cssW, cssH);
        }

        const sprigSc = compact ? 0.62 : 0.86;
        if (cssH > 220) {
            drawPressedWitchSprig(ctx, cssW - (compact ? 28 : 42), compact ? 54 : 68, sprigSc, true, 2.86);
            drawPressedWitchSprig(ctx, compact ? 28 : 42, cssH - (compact ? 44 : 58), sprigSc, false, 0.18);
        }

        traceLeaf(compact ? 5.5 : 7.5);
        ctx.strokeStyle = "rgba(212, 174, 106, 0.15)";
        ctx.lineWidth = 0.85;
        ctx.stroke();

        const fl = compact ? 18 : 26;
        const fi = compact ? 9.5 : 13.5;
        ctx.strokeStyle = "rgba(212, 174, 106, 0.50)";
        ctx.lineWidth = 1.05;
        ctx.lineCap = "round";
        const drawCorner = (cx, cy, sx, sy) => {
            ctx.beginPath();
            ctx.moveTo(cx + sx * fl, cy);
            ctx.quadraticCurveTo(cx + sx * 3.5, cy + sy * 2.0, cx, cy + sy * fl);
            ctx.moveTo(cx + sx * (fl * 0.54), cy + sy * 1.6);
            ctx.quadraticCurveTo(cx + sx * (fl * 0.22), cy + sy * (fl * 0.28), cx + sx * 1.4, cy + sy * (fl * 0.56));
            ctx.stroke();
        };
        drawCorner(fi, fi, 1, 1);
        drawCorner(cssW - fi, fi, -1, 1);
        drawCorner(fi, cssH - fi, 1, -1);
        drawCorner(cssW - fi, cssH - fi, -1, -1);
        ctx.restore();

        traceLeaf(0);
        ctx.strokeStyle = "rgba(212, 174, 106, 0.34)";
        ctx.lineWidth = 1.0;
        ctx.stroke();

        ctx.restore();
    }

    function initCompanionLeaves() {
        const panels = document.querySelectorAll("#parent-panel, #cm-panel");
        for (let i = 0; i < panels.length; i += 1) {
            const panel = panels[i];
            const canvas = panel.querySelector(".folio-leaf-canvas");
            if (!canvas) {
                continue;
            }
            let lastW = 0;
            let lastH = 0;
            let pending = false;
            const repaint = () => {
                pending = false;
                const rect = panel.getBoundingClientRect();
                const cssW = Math.round(rect.width);
                const cssH = Math.round(rect.height);
                if (cssW < 8 || cssH < 8) {
                    return;
                }
                if (cssW === lastW && cssH === lastH) {
                    return;
                }
                lastW = cssW;
                lastH = cssH;
                const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
                paintCompanionLeaf(canvas, cssW, cssH, dpr);
            };
            const schedule = () => {
                if (pending) return;
                pending = true;
                nextFrame(repaint);
            };
            if (typeof ResizeObserver === "function") {
                const ro = new ResizeObserver(schedule);
                ro.observe(panel);
            } else {
                window.addEventListener("resize", schedule, { passive: true });
            }
            if (typeof MutationObserver === "function") {
                const mo = new MutationObserver(schedule);
                mo.observe(panel, { attributes: true, attributeFilter: ["style", "class"] });
            }
            const forceRepaint = () => {
                lastW = 0;
                lastH = 0;
                schedule();
            };
            rebakeCallbacks.push(forceRepaint);
            if (document.fonts && document.fonts.ready) {
                document.fonts.ready.then(forceRepaint);
            }
            schedule();
        }
    }

    function nowMs() {
        return window.performance && typeof window.performance.now === "function"
            ? window.performance.now()
            : Date.now();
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
        }, 16);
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

    function getWebGLContext(canvas, useAlpha) {
        const opts = {
            alpha: Boolean(useAlpha),
            premultipliedAlpha: Boolean(useAlpha),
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
        if (!sh) {
            return null;
        }
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
            gl.deleteShader(sh);
            return null;
        }
        return sh;
    }

    function createProgram(gl, vsSrc, fsSrc) {
        const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
        if (!vs || !fs) {
            return null;
        }
        const prog = gl.createProgram();
        if (!prog) {
            return null;
        }
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl.deleteProgram(prog);
            return null;
        }
        return prog;
    }

    function setupQuad(gl, prog) {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, "aPos");
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    }

    function resizeCanvas(canvas, gl, maxDpr) {
        const rect = canvas.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) {
            return null;
        }
        const dpr = Math.min(window.devicePixelRatio || 1, maxDpr || 1.25);
        const w = Math.max(1, Math.round(rect.width * dpr));
        const h = Math.max(1, Math.round(rect.height * dpr));
        const changed = canvas.width !== w || canvas.height !== h;
        if (changed) {
            canvas.width = w;
            canvas.height = h;
        }
        if (gl) {
            gl.viewport(0, 0, w, h);
        }
        return { cssW: rect.width, cssH: rect.height, dpr, changed };
    }

    function readLiveAccent() {
        const badge = document.getElementById("gm-wisdom-badge");
        const glBody = document.getElementById("gl-overview-body");
        if (glBody && !glBody.hidden) {
            return [0.831, 0.682, 0.416];
        }
        if (badge) {
            if (badge.classList.contains("is-darley")) {
                return [0.769, 0.212, 0.227];
            }
            if (badge.classList.contains("is-godolphin")) {
                return [0.306, 0.557, 0.769];
            }
        }
        return [0.831, 0.682, 0.416];
    }

    function createMotes(count) {
        const motes = [];
        for (let i = 0; i < count; i += 1) {
            const z = 0.25 + ((i * 73) % 100) / 100 * 0.75;
            motes.push({
                x: 0.04 + ((i * 0.6180339887) % 1) * 0.92,
                y: 0.05 + ((i * 0.3819660113 + 0.17) % 1) * 0.90,
                vx: 0,
                vy: -(0.007 + z * 0.011),
                z,
                size: 0.7 + z * 1.0,
                phase: i * 1.37,
                swayAmp: 0.0032 + (i % 5) * 0.0011,
                swayFreq: 0.45 + (i % 7) * 0.11,
            });
        }
        return motes;
    }

    function initBookCanvas2DFallback(book, canvas, staticCanvas, state, reducedMotion) {
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            canvas.style.display = "none";
            return;
        }
        const isLoginBook = Boolean(book && book.id === "login-book");
        let lastDraw = 0;
        let lastSingle = null;
        let forceRebake2d = false;

        function draw(now) {
            const dims = !document.hidden ? resizeCanvas(canvas, null, 1.25) : null;
            if (dims) {
                const isActive = state.flareActive || (now - state.lastMoveAt) < 900;
                if (forceRebake2d || reducedMotion || isActive || (now - lastDraw) >= 42) {
                    lastDraw = now;
                    const single = window.innerWidth <= 960;
                    if (forceRebake2d || dims.changed || single !== lastSingle) {
                        forceRebake2d = false;
                        lastSingle = single;
                        paintSculptedGrimoireBase(staticCanvas, dims.cssW, dims.cssH, dims.dpr, single, isLoginBook);
                    }
                    const w = canvas.width;
                    const h = canvas.height;
                    ctx.clearRect(0, 0, w, h);
                    ctx.drawImage(staticCanvas, 0, 0, w, h);
                }
            }
            if (!reducedMotion) {
                nextFrame(draw);
            }
        }
        rebakeCallbacks.push(() => {
            forceRebake2d = true;
            draw(nowMs());
        });
        if (typeof ResizeObserver === "function") {
            const ro = new ResizeObserver(() => {
                if (reducedMotion) {
                    draw(nowMs());
                }
            });
            ro.observe(canvas);
        } else {
            window.addEventListener("resize", () => {
                if (reducedMotion) {
                    draw(nowMs());
                }
            }, { passive: true });
        }
        draw(nowMs());
        if (!reducedMotion) {
            nextFrame(draw);
        }
    }

    function initBookAtmosphereFx(book, fxCanvas, reducedMotion) {
        if (!fxCanvas) {
            return;
        }
        if (reducedMotion) {
            fxCanvas.style.display = "none";
            return;
        }
        const ctx = fxCanvas.getContext("2d");
        if (!ctx) {
            fxCanvas.style.display = "none";
            return;
        }
        fxCanvas.style.display = "block";
        const isLogin = Boolean(book && book.id === "login-book");
        const motes = createMotes(isLogin ? 22 : 14);
        const start = nowMs();
        let lastDraw = 0;

        function draw(now) {
            if (!document.hidden && (now - lastDraw) >= 42) {
                const dims = resizeCanvas(fxCanvas, null, 1.25);
                if (dims) {
                    lastDraw = now;
                    const w = fxCanvas.width;
                    const h = fxCanvas.height;
                    const dpr = dims.dpr;
                    const t = (now - start) * 0.001;
                    ctx.clearRect(0, 0, w, h);

                    for (let i = 0; i < motes.length; i += 1) {
                        const m = motes[i];
                        const nx = (m.x + Math.sin(t * m.swayFreq + m.phase) * m.swayAmp + 1) % 1;
                        const ny = ((m.y + t * m.vy) % 1 + 1) % 1;

                        let edgeBias = 1.0;
                        if (!isLogin) {
                            const dx = Math.abs(nx - 0.5) * 2.0;
                            const dy = Math.abs(ny - 0.5) * 2.0;
                            const marginDist = Math.max(dx, dy);
                            edgeBias = marginDist > 0.72 ? 1.0 : 0.24;
                        } else if (nx > 0.52) {
                            edgeBias = 0.35;
                        }

                        const twinkle = 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(t * (1.2 + m.z * 1.6) + m.phase), 1.6);
                        const alpha = (isLogin ? 0.44 : 0.28) * twinkle * edgeBias * (0.45 + 0.55 * m.z);
                        if (alpha < 0.015) {
                            continue;
                        }
                        const px = nx * w;
                        const py = ny * h;
                        const r = Math.max(0.9, m.size * (isLogin ? 1.25 : 0.95) * dpr);
                        const rgb = "232, 198, 130";

                        const g = ctx.createRadialGradient(px, py, 0, px, py, r * 3.4);
                        g.addColorStop(0, `rgba(${rgb}, ${alpha.toFixed(3)})`);
                        g.addColorStop(0.35, `rgba(${rgb}, ${(alpha * 0.42).toFixed(3)})`);
                        g.addColorStop(1, `rgba(${rgb}, 0)`);
                        ctx.fillStyle = g;
                        ctx.beginPath();
                        ctx.arc(px, py, r * 3.4, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }
            nextFrame(draw);
        }
        nextFrame(draw);
    }

    function attachBookShader(book, canvas, fxCanvas, reducedMotion) {
        if (!book || !canvas) {
            return;
        }

        const staticCanvas = document.createElement("canvas");
        const state = {
            targetX: 0.5,
            targetY: 0.5,
            mouseX: 0.5,
            mouseY: 0.5,
            targetActive: 0.0,
            active: 0.0,
            velX: 0,
            velY: 0,
            lastMoveAt: 0,
            flareX: 0.5,
            flareY: 0.5,
            flareStart: 0,
            flareActive: false,
            sparks: [],
        };

        initBookAtmosphereFx(book, fxCanvas, reducedMotion);

        if (!reducedMotion) {
            book.addEventListener("pointermove", (ev) => {
                const rect = book.getBoundingClientRect();
                if (rect.width < 8 || rect.height < 8) {
                    return;
                }
                state.targetX = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
                state.targetY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
                state.targetActive = 1.0;
                state.lastMoveAt = nowMs();
            }, { passive: true });
            book.addEventListener("pointerleave", () => {
                state.targetActive = 0.0;
            }, { passive: true });
        }

        const gl = getWebGLContext(canvas, true);
        if (!gl) {
            initBookCanvas2DFallback(book, canvas, staticCanvas, state, reducedMotion);
            return;
        }

        let prog = null;
        let locs = null;
        let bookTex = null;
        let contextLost = false;
        let lastSingle = null;
        let lastBakedW = 0;
        let lastBakedH = 0;
        let forceRebake = false;

        function setupGL() {
            prog = createProgram(gl, VS_SRC, BOOK_FS_SRC);
            if (!prog) {
                return false;
            }
            gl.useProgram(prog);
            setupQuad(gl, prog);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            bookTex = gl.createTexture();
            if (!bookTex) {
                return false;
            }
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, bookTex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

            locs = {
                uBookTex: gl.getUniformLocation(prog, "uBookTex"),
                uCssSize: gl.getUniformLocation(prog, "uCssSize"),
                uTime: gl.getUniformLocation(prog, "uTime"),
                uMouse: gl.getUniformLocation(prog, "uMouse"),
                uMouseActive: gl.getUniformLocation(prog, "uMouseActive"),
                uSingle: gl.getUniformLocation(prog, "uSinglePage"),
                uAccent: gl.getUniformLocation(prog, "uAccent"),
                uFlarePos: gl.getUniformLocation(prog, "uFlarePos"),
                uFlare: gl.getUniformLocation(prog, "uFlare"),
            };
            gl.uniform1i(locs.uBookTex, 0);
            lastBakedW = 0;
            lastBakedH = 0;
            return true;
        }

        if (!setupGL()) {
            const fallbackCanvas = replaceCanvasFor2D(canvas);
            initBookCanvas2DFallback(book, fallbackCanvas, staticCanvas, state, reducedMotion);
            return;
        }

        canvas.addEventListener("webglcontextlost", (ev) => {
            ev.preventDefault();
            contextLost = true;
        }, false);
        canvas.addEventListener("webglcontextrestored", () => {
            contextLost = false;
            setupGL();
        }, false);

        const isLoginBook = Boolean(book && book.id === "login-book");
        const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
        const start = nowMs();
        let lastDraw = 0;
        let rafPending = false;

        function draw(now, force) {
            const dims = !contextLost && !document.hidden ? resizeCanvas(canvas, gl, 1.25) : null;
            if (!dims) {
                return;
            }
            const single = window.innerWidth <= 960;
            const needsBake = forceRebake || dims.cssW !== lastBakedW || dims.cssH !== lastBakedH || single !== lastSingle;
            if (!force && !needsBake && !state.flareActive && (now - lastDraw) < 38) {
                return;
            }
            lastDraw = now;
            if (needsBake) {
                forceRebake = false;
                lastBakedW = dims.cssW;
                lastBakedH = dims.cssH;
                lastSingle = single;
                const maxSide = Math.max(dims.cssW, dims.cssH, 1);
                const bakeDpr = Math.min(dims.dpr, 1.5, maxTex / maxSide);
                paintSculptedGrimoireBase(staticCanvas, dims.cssW, dims.cssH, bakeDpr, single, isLoginBook);
                gl.activeTexture(gl.TEXTURE0);
                gl.bindTexture(gl.TEXTURE_2D, bookTex);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, staticCanvas);
            }
            state.mouseX += (state.targetX - state.mouseX) * 0.12;
            state.mouseY += (state.targetY - state.mouseY) * 0.12;
            state.active += (state.targetActive - state.active) * 0.08;
            let flareVal = 0.0;
            if (state.flareActive) {
                const elapsed = (now - state.flareStart) * 0.001;
                if (elapsed >= 1.05) {
                    state.flareActive = false;
                } else {
                    flareVal = Math.max(0, 1.0 - elapsed / 1.05);
                }
            }
            const acc = readLiveAccent();
            gl.uniform2f(locs.uCssSize, dims.cssW, dims.cssH);
            gl.uniform1f(locs.uTime, (now - start) * 0.001);
            gl.uniform2f(locs.uMouse, state.mouseX, state.mouseY);
            gl.uniform1f(locs.uMouseActive, state.active);
            gl.uniform1f(locs.uSingle, single ? 1.0 : 0.0);
            gl.uniform3f(locs.uAccent, acc[0], acc[1], acc[2]);
            gl.uniform2f(locs.uFlarePos, state.flareX, state.flareY);
            gl.uniform1f(locs.uFlare, flareVal);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        function scheduleDraw() {
            if (rafPending) return;
            rafPending = true;
            nextFrame((now) => {
                rafPending = false;
                draw(now, true);
            });
        }

        function tick(now) {
            draw(now, false);
            if (!reducedMotion) {
                nextFrame(tick);
            }
        }

        rebakeCallbacks.push(() => {
            forceRebake = true;
            scheduleDraw();
        });
        flareTargets.push((nx, ny) => {
            state.flareX = typeof nx === "number" ? nx : 0.5;
            state.flareY = typeof ny === "number" ? ny : 0.45;
            state.flareStart = nowMs();
            state.flareActive = true;
            scheduleDraw();
        });

        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(() => {
                forceRebake = true;
                scheduleDraw();
            });
        }

        if (typeof ResizeObserver === "function") {
            const ro = new ResizeObserver(() => scheduleDraw());
            ro.observe(canvas);
        } else {
            window.addEventListener("resize", () => scheduleDraw(), { passive: true });
        }
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) scheduleDraw();
        });
        canvas.addEventListener("webglcontextrestored", () => scheduleDraw(), false);
        scheduleDraw();
        if (!reducedMotion) {
            nextFrame(tick);
        }
    }

    function initBookShader(reducedMotion) {
        const spreads = [
            ["dashboard-book", "book-shader-canvas", "book-fx-canvas"],
            ["login-book", "login-shader-canvas", "login-fx-canvas"],
        ];
        for (let i = 0; i < spreads.length; i += 1) {
            const ids = spreads[i];
            attachBookShader(
                document.getElementById(ids[0]),
                document.getElementById(ids[1]),
                document.getElementById(ids[2]),
                reducedMotion
            );
        }
    }

    function measureLoadingStage(canvas, dpr) {
        const cRect = canvas.getBoundingClientRect();
        const stage = document.getElementById("loading-magic-stage");
        if (stage && cRect.width > 1 && cRect.height > 1) {
            const sRect = stage.getBoundingClientRect();
            if (sRect.width > 1 && sRect.height > 1) {
                return {
                    ux: (sRect.left + sRect.width * 0.5 - cRect.left) / cRect.width,
                    uy: (sRect.top + sRect.height * 0.5 - cRect.top) / cRect.height,
                    radius: Math.max(12, Math.min(sRect.width, sRect.height) * 0.5 * dpr),
                };
            }
        }
        const cw = Math.max(1, cRect.width * dpr);
        const ch = Math.max(1, cRect.height * dpr);
        return {
            ux: 0.5,
            uy: 0.435,
            radius: Math.max(12, Math.min(cw, ch) * 0.22),
        };
    }

    function runLoadingCanvas2D(screen, canvas, mouse, reducedMotion, cleanup) {
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            canvas.style.display = "none";
            cleanup(null);
            return;
        }
        const motes = createMotes(26);
        const start2d = nowMs();
        let lastDraw2d = 0;

        function draw2d(now) {
            if (screen.classList.contains("hidden") || screen.style.display === "none") {
                cleanup(null);
                return;
            }
            if (!reducedMotion && (now - lastDraw2d) < 34) {
                nextFrame(draw2d);
                return;
            }
            lastDraw2d = now;
            const dims = resizeCanvas(canvas, null, 1.25);
            if (!document.hidden && dims) {
                const w = canvas.width;
                const h = canvas.height;
                const dpr = dims.dpr;
                mouse.x += (mouse.tx - mouse.x) * 0.08;
                mouse.y += (mouse.ty - mouse.y) * 0.08;

                ctx.fillStyle = "#110C0F";
                ctx.fillRect(0, 0, w, h);

                const t = (now - start2d) * 0.001;
                const stage = measureLoadingStage(canvas, dpr);
                const cx = stage.ux * w;
                const cy = stage.uy * h;
                const rOuter = stage.radius * 2.6;
                const breath = 0.88 + 0.12 * Math.sin(t * 1.45);

                const plum = ctx.createRadialGradient(cx, cy, 0, cx, cy, rOuter);
                plum.addColorStop(0, "rgba(43, 31, 39, 0.48)");
                plum.addColorStop(0.5, "rgba(24, 18, 22, 0.22)");
                plum.addColorStop(1, "rgba(17, 12, 15, 0)");
                ctx.fillStyle = plum;
                ctx.fillRect(0, 0, w, h);

                const rGold = stage.radius * 1.5;
                const gold = ctx.createRadialGradient(cx, cy, 0, cx, cy, rGold);
                gold.addColorStop(0, `rgba(212, 174, 106, ${(0.18 * breath).toFixed(3)})`);
                gold.addColorStop(0.4, `rgba(212, 174, 106, ${(0.09 * breath).toFixed(3)})`);
                gold.addColorStop(1, "rgba(212, 174, 106, 0)");
                ctx.fillStyle = gold;
                ctx.fillRect(0, 0, w, h);

                for (let i = 0; i < motes.length; i += 1) {
                    const m = motes[i];
                    const mx = ((m.x + t * 0.006 * m.z) % 1) * w;
                    const my = (((m.y - t * 0.012 * m.z) % 1 + 1) % 1) * h;
                    const d = Math.sqrt((mx - cx) * (mx - cx) + (my - cy) * (my - cy)) / Math.max(rOuter, 1);
                    if (d < 0.95) {
                        const tw = 0.35 + 0.65 * Math.sin(t * (1.8 + m.z * 2.4) + m.phase);
                        const alpha = Math.max(0, (1 - d) * 0.42 * tw);
                        const sz = Math.max(0.8, m.size * 0.55 * dpr);
                        ctx.fillStyle = `rgba(245, 221, 164, ${alpha.toFixed(3)})`;
                        ctx.beginPath();
                        ctx.arc(mx, my, sz, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }
            if (!reducedMotion) {
                nextFrame(draw2d);
            }
        }
        draw2d(start2d);
    }

    function initLoadingShader(reducedMotion) {
        const screen = document.getElementById("loading-screen");
        const canvas = document.getElementById("loading-shader-canvas");
        if (!screen || !canvas || screen.classList.contains("hidden")) {
            return;
        }
        const mouse = { tx: 0.5, ty: 0.5, x: 0.5, y: 0.5 };
        let cleanedUp = false;
        function cleanup(webgl) {
            if (cleanedUp) {
                return;
            }
            cleanedUp = true;
            if (webgl && typeof webgl.getExtension === "function") {
                const ext = webgl.getExtension("WEBGL_lose_context");
                if (ext && typeof ext.loseContext === "function") {
                    ext.loseContext();
                }
            }
        }

        const gl = getWebGLContext(canvas, true);
        if (!gl) {
            runLoadingCanvas2D(screen, canvas, mouse, reducedMotion, cleanup);
            return;
        }

        const prog = createProgram(gl, VS_SRC, LOADING_FS_SRC);
        if (!prog) {
            if (typeof gl.getExtension === "function") {
                const ext = gl.getExtension("WEBGL_lose_context");
                if (ext && typeof ext.loseContext === "function") {
                    ext.loseContext();
                }
            }
            const fallbackCanvas = replaceCanvasFor2D(canvas);
            runLoadingCanvas2D(screen, fallbackCanvas, mouse, reducedMotion, cleanup);
            return;
        }
        gl.useProgram(prog);
        setupQuad(gl, prog);

        const uRes = gl.getUniformLocation(prog, "uRes");
        const uTime = gl.getUniformLocation(prog, "uTime");
        const uMouse = gl.getUniformLocation(prog, "uMouse");
        const uCenter = gl.getUniformLocation(prog, "uCenter");
        const uRadius = gl.getUniformLocation(prog, "uRadius");
        const start = nowMs();

        function draw(now) {
            if (screen.classList.contains("hidden") || screen.style.display === "none") {
                cleanup(gl);
                return;
            }
            const dims = !document.hidden ? resizeCanvas(canvas, gl, 1.25) : null;
            if (dims) {
                const stage = measureLoadingStage(canvas, dims.dpr);
                mouse.x += (mouse.tx - mouse.x) * 0.08;
                mouse.y += (mouse.ty - mouse.y) * 0.08;
                gl.uniform2f(uRes, canvas.width, canvas.height);
                gl.uniform1f(uTime, (now - start) * 0.001);
                gl.uniform2f(uMouse, mouse.x, mouse.y);
                gl.uniform2f(uCenter, stage.ux, stage.uy);
                gl.uniform1f(uRadius, stage.radius);
                gl.drawArrays(gl.TRIANGLES, 0, 3);
            }
            if (!reducedMotion) {
                nextFrame(draw);
            }
        }
        draw(start);
        if (!reducedMotion) {
            nextFrame(draw);
        }
    }

    window.SweepyArt = {
        triggerFlare: function (nx, ny) {
            for (let i = 0; i < flareTargets.length; i += 1) {
                flareTargets[i](nx, ny);
            }
        },
    };

    function boot() {
        const reduced = Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        initLoadingShader(reduced);
        initBookShader(reduced);
        initCompanionLeaves();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", boot, { once: true });
    } else {
        boot();
    }
})();

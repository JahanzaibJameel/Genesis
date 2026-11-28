import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ═══════════════════════════════════════════════════════════
   0. ENVIRONMENT / UTILITIES
═══════════════════════════════════════════════════════════ */
const mqMobile = window.matchMedia('(max-width: 768px)');
const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');

const isMobile = mqMobile.matches;
const isTouch = window.matchMedia('(hover: none)').matches;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep01 = (a, b, x) => {
    const t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};
const damp = (dt, lambda) => 1 - Math.exp(-dt * lambda);

function trackValue(t, times, values) {
    const n = times.length;
    if (t <= times[0]) return values[0];
    if (t >= times[n - 1]) return values[n - 1];
    for (let i = 1; i < n; i++) {
        if (t <= times[i]) {
            const k = (t - times[i - 1]) / (times[i] - times[i - 1]);
            return lerp(values[i - 1], values[i], smoothstep01(0, 1, k));
        }
    }
    return values[n - 1];
}

function supportsWebGL() {
    try {
        const c = document.createElement('canvas');
        const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
        if (!gl) return false;
        // Some environments return a context but cannot render.
        return typeof gl.getParameter === 'function';
    } catch (e) {
        return false;
    }
}

/* ═══════════════════════════════════════════════════════════
   1. DOM REFERENCES
═══════════════════════════════════════════════════════════ */
const dom = {
    container: document.getElementById('canvas-container'),
    loader: document.getElementById('loader'),
    loaderBar: document.getElementById('loader-bar'),
    loaderPct: document.getElementById('loader-pct'),
    loaderSub: document.getElementById('loader-sub'),
    fallback: document.getElementById('fallback'),
    fallbackTitle: document.getElementById('fallback-title'),
    fallbackText: document.getElementById('fallback-text'),
    notice: document.getElementById('notice'),
    hint: document.getElementById('hint'),
    progressFill: document.getElementById('progress-fill'),
    progressTrack: document.getElementById('progress-track'),
    chIndex: document.getElementById('ch-index'),
    chName: document.getElementById('ch-name'),
    fps: document.getElementById('stat-fps'),
    quality: document.getElementById('stat-quality'),
    tc: document.getElementById('stat-tc'),
    motionToggle: document.getElementById('motion-toggle'),
    announcer: document.getElementById('sr-announcer'),
    scrollDriver: document.getElementById('scroll-driver'),
    experience: document.getElementById('experience'),
};

/* ═══════════════════════════════════════════════════════════
   2. LOADER UI (real progress)
═══════════════════════════════════════════════════════════ */
const Loader = {
    set(value, message) {
        const v = clamp01(value);
        dom.loaderBar.style.transform = `scaleX(${v})`;
        dom.loaderPct.textContent = `${Math.round(v * 100)}%`;
        if (message) dom.loaderSub.textContent = message;
    },
    hide() {
        dom.loader.classList.add('hidden');
        dom.loader.setAttribute('aria-hidden', 'true');
    },
    showError(message) {
        dom.loaderSub.textContent = message || 'Unable to start';
        dom.loaderPct.textContent = '—';
    },
};

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

/* ═══════════════════════════════════════════════════════════
   3. GLOBAL STATE
═══════════════════════════════════════════════════════════ */
const state = {
    reducedMotion: mqReduced.matches,
    paused: false,
    webglOK: false,
    booted: false,
    scrollProgress: 0,
    velocity: 0,
    chapter: 0,
    qualityIndex: 1,
    maxQualityIndex: 1,
};

/* ═══════════════════════════════════════════════════════════
   4. FALLBACK EXPERIENCE
═══════════════════════════════════════════════════════════ */
function enterFallback(reason) {
    state.webglOK = false;
    document.body.classList.add('no-webgl');
    dom.fallback.classList.add('visible');
    dom.fallback.classList.remove('sr-only');

    if (reason === 'context') {
        dom.fallbackTitle.textContent = 'Graphics unavailable';
        dom.fallbackText.textContent =
            'The 3D context could not be created on this device. The full written story is below — scroll to read.';
    } else if (reason === 'error') {
        dom.fallbackTitle.textContent = 'Simplified experience';
        dom.fallbackText.textContent =
            'Something went wrong while starting the 3D scene. The full written story is below — scroll to read.';
    }
    Loader.hide();
}

function showNotice(message) {
    dom.notice.textContent = message;
    dom.notice.classList.add('visible');
}
function hideNotice() {
    dom.notice.classList.remove('visible');
}

/* ═══════════════════════════════════════════════════════════
   5. QUALITY TIERS + ADAPTIVE CONTROLLER
═══════════════════════════════════════════════════════════ */
const TIERS = [
    { name: 'LOW', dpr: 0.70, draw: 0.45, stars: 0.55, dust: 0.45, bloom: 0.60, grain: 0.030, ab: 0.0008, warp: false },
    { name: 'MEDIUM', dpr: 0.90, draw: 0.70, stars: 0.80, dust: 0.75, bloom: 0.85, grain: 0.045, ab: 0.0012, warp: true },
    { name: 'HIGH', dpr: 1.00, draw: 1.00, stars: 1.00, dust: 1.00, bloom: 1.00, grain: 0.055, ab: 0.0016, warp: true },
];

function pickInitialTier() {
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || 4;
    if (isMobile || cores <= 4 || mem <= 3) return 0;
    if (cores >= 8 && mem >= 8 && !isMobile) return 2;
    return 1;
}

const Quality = {
    index: 1,
    maxIndex: 1,
    cooldown: 0,
    windowTime: 0,
    windowFrames: 0,
    goodStreak: 0,
    apply: null,   // wired after scene is built
};

/* ═══════════════════════════════════════════════════════════
   6. SCENE MANAGER (renderer, camera, context handling)
═══════════════════════════════════════════════════════════ */
class SceneManager {
    constructor(container) {
        this.container = container;
        this.disposed = false;
        this.contextLost = false;

        this.renderer = new THREE.WebGLRenderer({
            antialias: !isMobile,
            alpha: false,
            powerPreference: 'high-performance',
            stencil: false,
            depth: true,
        });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(1);
        this.renderer.setClearColor(0x02020a, 1);
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.05;
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        container.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();

        this.camera = new THREE.PerspectiveCamera(
            58, window.innerWidth / window.innerHeight, 0.1, 400
        );
        this.camera.position.set(0, 0, 12);
        this.scene.add(this.camera); // camera-attached dust needs this

        this.clock = new THREE.Clock();

        /* context loss handling (High priority: robustness) */
        this.onLost = (e) => {
            e.preventDefault();
            this.contextLost = true;
            state.paused = true;
            showNotice('Graphics context lost — recovering…');
        };
        this.onRestored = () => {
            this.contextLost = false;
            state.paused = false;
            hideNotice();
        };
        this.renderer.domElement.addEventListener('webglcontextlost', this.onLost, false);
        this.renderer.domElement.addEventListener('webglcontextrestored', this.onRestored, false);
    }

    setPixelRatio(r) {
        this.renderer.setPixelRatio(r);
    }

    setSize(w, h) {
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }

    render() {
        this.renderer.render(this.scene, this.camera);
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;

        this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost);
        this.renderer.domElement.removeEventListener('webglcontextrestored', this.onRestored);

        this.scene.traverse((obj) => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) {
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                for (const m of mats) {
                    for (const key in m) {
                        const v = m[key];
                        if (v && v.isTexture) v.dispose();
                    }
                    if (m.uniforms) {
                        for (const key in m.uniforms) {
                            const u = m.uniforms[key];
                            if (u && u.value && u.value.isTexture) u.value.dispose();
                        }
                    }
                    m.dispose();
                }
            }
        });
        this.scene.clear();

        this.renderer.dispose();
        if (this.renderer.forceContextLoss) this.renderer.forceContextLoss();
        if (this.renderer.domElement.parentNode) {
            this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
        }
    }
}

/* ═══════════════════════════════════════════════════════════
   7. SHADER LIBRARY
═══════════════════════════════════════════════════════════ */
const NOISE_GLSL = /* glsl */`
      vec3 mod289(vec3 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
      vec4 mod289(vec4 x){ return x - floor(x * (1.0 / 289.0)) * 289.0; }
      vec4 permute(vec4 x){ return mod289(((x * 34.0) + 1.0) * x); }
      vec4 taylorInvSqrt(vec4 r){ return 1.79284291400159 - 0.85373472095314 * r; }

      float snoise(vec3 v) {
        const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
        const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

        vec3 i  = floor(v + dot(v, C.yyy));
        vec3 x0 = v - i + dot(i, C.xxx);

        vec3 g  = step(x0.yzx, x0.xyz);
        vec3 l  = 1.0 - g;
        vec3 i1 = min(g.xyz, l.zxy);
        vec3 i2 = max(g.xyz, l.zxy);

        vec3 x1 = x0 - i1 + C.xxx;
        vec3 x2 = x0 - i2 + C.yyy;
        vec3 x3 = x0 - D.yyy;

        i = mod289(i);
        vec4 p = permute(permute(permute(
                   i.z + vec4(0.0, i1.z, i2.z, 1.0))
                 + i.y + vec4(0.0, i1.y, i2.y, 1.0))
                 + i.x + vec4(0.0, i1.x, i2.x, 1.0));

        float n_ = 0.142857142857;
        vec3 ns = n_ * D.wyz - D.xzx;

        vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
        vec4 x_ = floor(j * ns.z);
        vec4 y_ = floor(j - 7.0 * x_);

        vec4 x = x_ * ns.x + ns.yyyy;
        vec4 y = y_ * ns.x + ns.yyyy;
        vec4 h = 1.0 - abs(x) - abs(y);

        vec4 b0 = vec4(x.xy, y.xy);
        vec4 b1 = vec4(x.zw, y.zw);

        vec4 s0 = floor(b0) * 2.0 + 1.0;
        vec4 s1 = floor(b1) * 2.0 + 1.0;
        vec4 sh = -step(h, vec4(0.0));

        vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
        vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

        vec3 p0 = vec3(a0.xy, h.x);
        vec3 p1 = vec3(a0.zw, h.y);
        vec3 p2 = vec3(a1.xy, h.z);
        vec3 p3 = vec3(a1.zw, h.w);

        vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
        p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;

        vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
        m = m * m;
        return 42.0 * dot(m * m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
      }
    `;

const PARTICLE_VERT = /* glsl */`
      uniform float uTime;
      uniform float uMorph1;
      uniform float uMorph2;
      uniform float uMorph3;
      uniform float uBurst;
      uniform float uPulse;
      uniform float uProgress;
      uniform float uSize;
      uniform float uPixelRatio;
      uniform float uMouseStrength;
      uniform float uFocusDist;
      uniform float uFocusRange;
      uniform float uMotion;
      uniform float uFlowScale;
      uniform vec2  uMouse;

      attribute vec3  positionB;
      attribute vec3  positionC;
      attribute vec3  positionD;
      attribute vec3  aDir;
      attribute float aScale;
      attribute float aRandom;
      attribute float aSeed;

      varying float vMix1;
      varying float vMix2;
      varying float vMix3;
      varying float vRandom;
      varying float vGlow;
      varying float vFocus;
      varying float vTwinkle;
      varying float vSpike;

      ${NOISE_GLSL}

      void main() {
        /* ---- chained morph ---- */
        vec3 p = mix(position, positionB, uMorph1);
        p = mix(p, positionC, uMorph2);
        p = mix(p, positionD, uMorph3);

        /* ---- 3D simplex flow field ---- */
        vec3 q = p * 0.42 + vec3(0.0, uTime * 0.05, 0.0);
        float n1 = snoise(q + aSeed * 13.1);
        float n2 = snoise(q.yzx * 1.6 + aSeed * 7.7 - uTime * 0.04);
        float n3 = snoise(q.zxy * 2.1 + aSeed * 3.3 + uTime * 0.06);
        vec3 flow = vec3(n1, n2, n3);
        float amp = (0.10 + aRandom * 0.16) * uFlowScale
                  * mix(0.22, 1.0, uProgress) * uMotion;
        p += flow * amp;

        /* ---- transition burst ---- */
        p += aDir * uBurst * (0.6 + aRandom * 1.8);

        /* ---- click shockwave ---- */
        p += normalize(p + 0.0001) * uPulse * (1.4 + aRandom * 3.0);

        /* ---- breathing ---- */
        p += normalize(p + 0.0001) * sin(uTime * 1.1 + aSeed * 21.0) * 0.05 * uMotion;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);

        /* ---- pointer interaction (view space) ---- */
        vec4 clip = projectionMatrix * mv;
        vec2 ndc  = clip.xy / max(abs(clip.w), 0.0001);
        vec2 diff = ndc - uMouse;
        float dist = length(diff);
        float infl = smoothstep(0.55, 0.0, dist) * uMouseStrength;

        mv.xy += normalize(diff + 0.0001) * infl * 1.2;
        mv.z  -= infl * 0.9;

        gl_Position = projectionMatrix * mv;

        float size = uSize * aScale * uPixelRatio / max(-mv.z, 0.1);
        size *= 0.70 + infl * 1.8;
        gl_PointSize = clamp(size, 0.5, 90.0);

        vMix1    = uMorph1;
        vMix2    = uMorph2;
        vMix3    = uMorph3;
        vRandom  = aRandom;
        vGlow    = infl;
        vTwinkle = mix(0.82, 0.60 + 0.40 * sin(uTime * 2.4 + aSeed * 118.0), uMotion);
        vFocus   = clamp(1.0 - abs(-mv.z - uFocusDist) / uFocusRange, 0.16, 1.0);
        vSpike   = step(0.86, aRandom);
      }
    `;

const PARTICLE_FRAG = /* glsl */`
      uniform vec3  uColorA;
      uniform vec3  uColorB;
      uniform vec3  uColorC;
      uniform vec3  uColorD;
      uniform float uOpacity;

      varying float vMix1;
      varying float vMix2;
      varying float vMix3;
      varying float vRandom;
      varying float vGlow;
      varying float vFocus;
      varying float vTwinkle;
      varying float vSpike;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;

        float core = smoothstep(0.5, 0.0, d);
        float glow = pow(core, 3.0);
        float alpha = core * 0.25 + glow * 0.90;

        /* anamorphic 4-point glint on a few particles */
        float sx = exp(-abs(uv.y) * 40.0) * exp(-abs(uv.x) * 6.0);
        float sy = exp(-abs(uv.x) * 40.0) * exp(-abs(uv.y) * 6.0);
        alpha += (sx + sy) * 0.35 * vSpike;

        vec3 col = mix(uColorA, uColorB, vMix1);
        col = mix(col, uColorC, vMix2);
        col = mix(col, uColorD, vMix3);

        col += vec3(0.45, 0.72, 1.0) * vGlow * 1.6;
        col *= 1.0 + vGlow * 1.2;

        alpha *= vTwinkle * vFocus * (0.55 + vRandom * 0.55) * uOpacity;

        if (alpha < 0.002) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `;

/* ═══════════════════════════════════════════════════════════
   8. SCENE BUILDERS
═══════════════════════════════════════════════════════════ */

/* ---------- 8.1 Nebula backdrop ---------- */
function createNebula() {
    const uniforms = { uTime: { value: 0 } };

    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(160, 48, 32),
        new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            uniforms,
            vertexShader: /* glsl */`
            varying vec3 vDir;
            void main() {
              vDir = normalize(position);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
            fragmentShader: /* glsl */`
            uniform float uTime;
            varying vec3 vDir;

            float hash(vec3 p) {
              return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
            }
            float noise(vec3 p) {
              vec3 i = floor(p), f = fract(p);
              f = f * f * (3.0 - 2.0 * f);
              return mix(
                mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                    mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                    mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
            }
            float fbm(vec3 p) {
              float v = 0.0, a = 0.5;
              for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
              return v;
            }

            void main() {
              vec3 d = normalize(vDir);
              float t = uTime * 0.028;

              float n1 = fbm(d * 2.4 + vec3(t, t * 0.7, -t * 0.5));
              float n2 = fbm(d * 5.6 + vec3(-t * 0.8, t * 0.45, t));
              float cloud = smoothstep(0.30, 0.95, n1 * 0.72 + n2 * 0.48);

              vec3 base = vec3(0.012, 0.014, 0.045);
              vec3 mid  = vec3(0.055, 0.045, 0.185);
              vec3 hot  = vec3(0.28, 0.09, 0.34);

              vec3 col = mix(base, mid, cloud);
              col = mix(col, hot, pow(cloud, 3.0) * 0.55);

              float glow = pow(max(0.0, 1.0 - length(d.xy) * 1.05), 3.5);
              col += vec3(0.04, 0.10, 0.26) * glow * 0.75;

              col *= 0.85 + 0.15 * (1.0 - abs(d.z));

              gl_FragColor = vec4(col, 1.0);
            }
          `,
        })
    );
    mesh.frustumCulled = false;
    return { mesh, uniforms };
}

/* ---------- 8.2 Particle field ---------- */
function createParticleField(count) {
    const posA = new Float32Array(count * 3);
    const posB = new Float32Array(count * 3);
    const posC = new Float32Array(count * 3);
    const posD = new Float32Array(count * 3);
    const aDir = new Float32Array(count * 3);
    const aScale = new Float32Array(count);
    const aRandom = new Float32Array(count);
    const aSeed = new Float32Array(count);

    /* A : Fibonacci sphere */
    const R_SPHERE = 2.0;
    for (let i = 0; i < count; i++) {
        const phi = Math.acos(1 - 2 * (i + 0.5) / count);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        posA[i * 3] = R_SPHERE * Math.cos(theta) * Math.sin(phi) + (Math.random() - 0.5) * 0.06;
        posA[i * 3 + 1] = R_SPHERE * Math.sin(theta) * Math.sin(phi) + (Math.random() - 0.5) * 0.06;
        posA[i * 3 + 2] = R_SPHERE * Math.cos(phi) + (Math.random() - 0.5) * 0.06;
    }

    /* B : torus knot */
    const P = 2, Q = 3, T_R = 1.8, T_r = 0.55;
    for (let i = 0; i < count; i++) {
        const t = (i / count) * Math.PI * 4;
        const r = T_R + T_r * Math.cos(Q * t);
        posB[i * 3] = r * Math.cos(P * t) + (Math.random() - 0.5) * 0.20;
        posB[i * 3 + 1] = r * Math.sin(P * t) + (Math.random() - 0.5) * 0.20;
        posB[i * 3 + 2] = T_r * Math.sin(Q * t) + (Math.random() - 0.5) * 0.20;
    }

    /* C : spiral galaxy */
    const ARMS = 3, G_R = 3.6;
    for (let i = 0; i < count; i++) {
        if (Math.random() < 0.70) {
            const arm = i % ARMS;
            const armAngle = (arm / ARMS) * Math.PI * 2;
            const t = Math.pow(Math.random(), 0.62);
            const radius = t * G_R;
            const angle = armAngle + radius * 1.18 + (Math.random() - 0.5) * 0.58;
            posC[i * 3] = Math.cos(angle) * radius;
            posC[i * 3 + 1] = (Math.random() - 0.5) * 0.36 * (1.0 - t * 0.85);
            posC[i * 3 + 2] = Math.sin(angle) * radius;
        } else {
            const radius = Math.pow(Math.random(), 0.5) * G_R;
            const angle = Math.random() * Math.PI * 2;
            posC[i * 3] = Math.cos(angle) * radius;
            posC[i * 3 + 1] = (Math.random() - 0.5) * 1.0 * (1.0 - radius / G_R * 0.5);
            posC[i * 3 + 2] = Math.sin(angle) * radius;
        }
    }

    /* D : lemniscate of Bernoulli */
    const LEM_A = 3.0, LEM_Y = 1.85, LEM_TUBE = 0.55;
    for (let i = 0; i < count; i++) {
        const tt = Math.random() * Math.PI * 2;
        const denom = 1 + Math.sin(tt) * Math.sin(tt);
        const lx = LEM_A * Math.cos(tt) / denom;
        const ly = LEM_A * Math.sin(tt) * Math.cos(tt) / denom * LEM_Y;

        const rr = Math.pow(Math.random(), 0.42) * LEM_TUBE;
        const th = Math.random() * Math.PI * 2;
        const ph = Math.acos(2 * Math.random() - 1);

        posD[i * 3] = lx + rr * Math.sin(ph) * Math.cos(th);
        posD[i * 3 + 1] = ly + rr * Math.sin(ph) * Math.sin(th);
        posD[i * 3 + 2] = rr * Math.cos(ph) + Math.sin(tt * 3.0) * 0.22;
    }

    for (let i = 0; i < count; i++) {
        aScale[i] = 0.42 + Math.pow(Math.random(), 1.8) * 1.75;
        aRandom[i] = Math.random();
        aSeed[i] = Math.random();

        const u = Math.random() * 2 - 1;
        const th = Math.random() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        aDir[i * 3] = s * Math.cos(th);
        aDir[i * 3 + 1] = u;
        aDir[i * 3 + 2] = s * Math.sin(th);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(posA, 3));
    geometry.setAttribute('positionB', new THREE.BufferAttribute(posB, 3));
    geometry.setAttribute('positionC', new THREE.BufferAttribute(posC, 3));
    geometry.setAttribute('positionD', new THREE.BufferAttribute(posD, 3));
    geometry.setAttribute('aDir', new THREE.BufferAttribute(aDir, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(aScale, 1));
    geometry.setAttribute('aRandom', new THREE.BufferAttribute(aRandom, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));

    const uniforms = {
        uTime: { value: 0 },
        uMorph1: { value: 0 },
        uMorph2: { value: 0 },
        uMorph3: { value: 0 },
        uBurst: { value: 0 },
        uPulse: { value: 0 },
        uProgress: { value: 0 },
        uSize: { value: isMobile ? 30.0 : 22.0 },
        uPixelRatio: { value: 1 },
        uMouse: { value: new THREE.Vector2(0, 0) },
        uMouseStrength: { value: 0 },
        uFocusDist: { value: 9.0 },
        uFocusRange: { value: 11.0 },
        uOpacity: { value: 1.0 },
        uMotion: { value: 1.0 },
        uFlowScale: { value: 1.0 },
        uColorA: { value: new THREE.Color(0x4a9eff) },
        uColorB: { value: new THREE.Color(0xa855f7) },
        uColorC: { value: new THREE.Color(0xff6b9d) },
        uColorD: { value: new THREE.Color(0x5eead4) },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: PARTICLE_VERT,
        fragmentShader: PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;

    return { points, geometry, material, uniforms, count };
}

/* ---------- 8.3 Starfield ---------- */
function createStars(count) {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const scale = new Float32Array(count);
    const seed = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const r = 30 + Math.pow(Math.random(), 0.6) * 90;
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        pos[i * 3 + 2] = r * Math.cos(phi);

        const tint = Math.random();
        const c = new THREE.Color().setHSL(0.55 + tint * 0.18, 0.55, 0.6 + Math.random() * 0.35);
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;

        scale[i] = 0.4 + Math.random() * 1.6;
        seed[i] = Math.random();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(scale, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

    const uniforms = {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uMotion: { value: 1 },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */`
          uniform float uTime;
          uniform float uPixelRatio;
          uniform float uMotion;
          attribute vec3  aColor;
          attribute float aScale;
          attribute float aSeed;
          varying vec3  vColor;
          varying float vTw;
          void main() {
            vColor = aColor;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            float tw = mix(0.85, 0.55 + 0.45 * sin(uTime * 1.7 + aSeed * 100.0), uMotion);
            vTw = tw;
            gl_PointSize = aScale * uPixelRatio * 70.0 / max(-mv.z, 1.0) * (0.55 + tw * 0.7);
          }
        `,
        fragmentShader: /* glsl */`
          varying vec3  vColor;
          varying float vTw;
          void main() {
            vec2 uv = gl_PointCoord - 0.5;
            float d = length(uv);
            if (d > 0.5) discard;
            float a = smoothstep(0.5, 0.0, d);
            a = pow(a, 1.8) * 0.85 * vTw;
            gl_FragColor = vec4(vColor * (0.7 + vTw * 0.6), a);
          }
        `,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return { points, geometry, material, uniforms, count };
}

/* ---------- 8.4 Camera-attached near-field dust ---------- */
function createDust(count) {
    const pos = new Float32Array(count * 3);
    const scale = new Float32Array(count);
    const seed = new Float32Array(count);

    for (let i = 0; i < count; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 18;
        pos[i * 3 + 1] = (Math.random() - 0.5) * 11;
        pos[i * 3 + 2] = -1 - Math.random() * 15;
        scale[i] = 0.4 + Math.random() * 1.4;
        seed[i] = Math.random();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(scale, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

    const uniforms = {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uMotion: { value: 1 },
        uColor: { value: new THREE.Color(0x8ab4ff) },
    };

    const material = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */`
          uniform float uTime;
          uniform float uPixelRatio;
          uniform float uMotion;
          attribute float aScale;
          attribute float aSeed;
          varying float vA;
          void main() {
            vec3 p = position;
            p.x += sin(uTime * 0.30 + aSeed * 20.0) * 0.35 * uMotion;
            p.y += cos(uTime * 0.24 + aSeed * 17.0) * 0.28 * uMotion;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = aScale * uPixelRatio * 130.0 / max(-mv.z, 0.5);
            vA = smoothstep(0.6, 3.0, -mv.z) * (1.0 - smoothstep(9.0, 16.0, -mv.z));
          }
        `,
        fragmentShader: /* glsl */`
          uniform vec3 uColor;
          varying float vA;
          void main() {
            vec2 uv = gl_PointCoord - 0.5;
            float d = length(uv);
            if (d > 0.5) discard;
            float a = smoothstep(0.5, 0.0, d);
            a = pow(a, 1.7) * 0.35 * vA;
            gl_FragColor = vec4(uColor, a);
          }
        `,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return { points, geometry, material, uniforms, count };
}

/* ---------- 8.5 Core orb ---------- */
function createCore() {
    const uniforms = {
        uColor: { value: new THREE.Color(0x3a7bff) },
        uIntensity: { value: 1.0 },
        uTime: { value: 0 },
        uMotion: { value: 1.0 },
    };

    const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(1.0, 48, 32),
        new THREE.ShaderMaterial({
            uniforms,
            transparent: true,
            depthWrite: false,
            depthTest: false,
            blending: THREE.AdditiveBlending,
            vertexShader: /* glsl */`
            varying vec3 vN;
            varying vec3 vV;
            void main() {
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vN = normalize(normalMatrix * normal);
              vV = normalize(-mv.xyz);
              gl_Position = projectionMatrix * mv;
            }
          `,
            fragmentShader: /* glsl */`
            uniform vec3  uColor;
            uniform float uIntensity;
            uniform float uTime;
            uniform float uMotion;
            varying vec3 vN;
            varying vec3 vV;
            void main() {
              float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
              float pulse = 0.85 + 0.15 * sin(uTime * 1.6) * uMotion;
              float a = f * uIntensity * pulse;
              gl_FragColor = vec4(uColor * a * 1.6, a);
            }
          `,
        })
    );
    mesh.frustumCulled = false;
    return { mesh, uniforms };
}

/* ---------- 8.6 Orbital rings ---------- */
function createRings() {
    const radii = [3.1, 4.0, 5.0];
    const colors = [0x4a9eff, 0xa855f7, 0x5eead4];
    const list = [];

    radii.forEach((radius, i) => {
        const geo = new THREE.TorusGeometry(radius, 0.012, 6, 200);
        const mat = new THREE.MeshBasicMaterial({
            color: colors[i],
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            depthTest: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = Math.PI * 0.5 + (i - 1) * 0.55;
        mesh.rotation.y = i * 0.85;
        mesh.userData.baseX = mesh.rotation.x;
        mesh.userData.baseY = mesh.rotation.y;
        mesh.userData.phase = i * 2.1;
        list.push(mesh);
    });

    return list;
}

/* ---------- 8.7 Wireframe shell ---------- */
function createShell() {
    const geometry = new THREE.IcosahedronGeometry(3.9, 2);
    const material = new THREE.MeshBasicMaterial({
        color: 0x4a9eff,
        wireframe: true,
        transparent: true,
        opacity: 0.055,
        depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    return { mesh, material };
}

/* ═══════════════════════════════════════════════════════════
   9. POST-PROCESSING PIPELINE
═══════════════════════════════════════════════════════════ */
class PostFX {
    constructor(renderer, scene, camera) {
        this.renderer = renderer;
        this.composer = new EffectComposer(renderer);
        this.composer.setSize(window.innerWidth, window.innerHeight);

        this.composer.addPass(new RenderPass(scene, camera));

        this.bloomPass = new UnrealBloomPass(
            new THREE.Vector2(window.innerWidth, window.innerHeight),
            0.72, 0.85, 0.14
        );
        this.composer.addPass(this.bloomPass);

        /* ---- radial warp / velocity blur ---- */
        this.warpPass = new ShaderPass({
            uniforms: {
                tDiffuse: { value: null },
                uAmount: { value: 0.0 },
            },
            vertexShader: /* glsl */`
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
            fragmentShader: /* glsl */`
            uniform sampler2D tDiffuse;
            uniform float uAmount;
            varying vec2 vUv;

            void main() {
              vec3 sharp = texture2D(tDiffuse, vUv).rgb;
              if (uAmount < 0.001) {
                gl_FragColor = vec4(sharp, 1.0);
                return;
              }
              vec2 dir = vUv - 0.5;
              vec3 sum = vec3(0.0);
              float total = 0.0;
              for (int i = 0; i < 8; i++) {
                float k = float(i) / 7.0;
                float w = 1.0 - k * 0.85;
                vec2 off = dir * k * uAmount * 0.085;
                sum += texture2D(tDiffuse, vUv - off).rgb * w;
                total += w;
              }
              vec3 blurred = sum / total;
              gl_FragColor = vec4(mix(sharp, blurred, clamp(uAmount, 0.0, 1.0)), 1.0);
            }
          `,
        });
        this.composer.addPass(this.warpPass);

        this.composer.addPass(new OutputPass());

        /* ---- cinematic finishing pass ---- */
        this.cinematicPass = new ShaderPass({
            uniforms: {
                tDiffuse: { value: null },
                uTime: { value: 0 },
                uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
                uVignette: { value: 1.0 },
                uGrain: { value: 0.055 },
                uAberration: { value: 0.0016 },
                uFlash: { value: 0.0 },
            },
            vertexShader: /* glsl */`
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
            fragmentShader: /* glsl */`
            uniform sampler2D tDiffuse;
            uniform float uTime;
            uniform float uVignette;
            uniform float uGrain;
            uniform float uAberration;
            uniform float uFlash;
            uniform vec2  uResolution;
            varying vec2 vUv;

            float rand(vec2 co) {
              return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
            }

            void main() {
              vec2 uv = vUv;
              vec2 center = uv - 0.5;
              float dist = length(center);
              vec2 dir = normalize(center + 0.0001);

              float ab = uAberration * (0.28 + dist * 1.85);
              float r = texture2D(tDiffuse, uv + dir * ab).r;
              float g = texture2D(tDiffuse, uv).g;
              float b = texture2D(tDiffuse, uv - dir * ab).b;
              vec3 col = vec3(r, g, b);

              /* grade: cool shadows, gentle S-curve */
              col = pow(col, vec3(0.98, 1.0, 1.05));
              col = mix(col, col * col * (3.0 - 2.0 * col), 0.12);

              float vig = smoothstep(1.10, 0.20, dist * 1.30);
              col *= mix(1.0, vig, uVignette);

              float n = rand(uv * uResolution + fract(uTime) * 731.0);
              col += (n - 0.5) * uGrain;

              col *= 1.0 - 0.012 * sin(uv.y * uResolution.y * 1.4 + uTime * 6.0);

              col += uFlash * vec3(0.55, 0.75, 1.0);

              gl_FragColor = vec4(col, 1.0);
            }
          `,
        });
        this.composer.addPass(this.cinematicPass);
    }

    setSize(w, h) {
        this.composer.setSize(w, h);
        this.bloomPass.setSize(w, h);
        this.cinematicPass.uniforms.uResolution.value.set(w, h);
    }

    setPixelRatio(r) {
        this.composer.setPixelRatio(r);
    }

    render(dt) {
        this.composer.render(dt);
    }

    reset() {
        if (this.composer.reset) this.composer.reset();
    }

    dispose() {
        for (const pass of this.composer.passes) {
            if (pass.dispose) pass.dispose();
            if (pass.material) pass.material.dispose();
            if (pass.fsQuad && pass.fsQuad.dispose) pass.fsQuad.dispose();
        }
        if (this.composer.dispose) this.composer.dispose();
        this.composer = null;
    }
}

/* ═══════════════════════════════════════════════════════════
   10. BOOT SEQUENCE
═══════════════════════════════════════════════════════════ */
const world = {
    sm: null,
    fx: null,
    nebula: null,
    particles: null,
    stars: null,
    dust: null,
    core: null,
    rings: [],
    shell: null,
    rafId: null,
    abort: new AbortController(),
    pointer: { x: 0, y: 0, sx: 0, sy: 0, strength: 0, target: 0 },
    pulse: 0,
    flash: 0,
    fxState: { bloom: 0.55 },
    camTarget: { x: 0, y: 0, z: 12 },
    camLook: { x: 0, y: 0, z: 0 },
    actEls: [],
    master: null,
    hasGSAP: false,
    lastTime: 0,
    frames: 0,
    fpsWindowTime: 0,
    fpsWindowFrames: 0,
    hudTimer: 0,
    currentFps: 60,
};

function splitChars(el) {
    const text = el.textContent.trim();
    el.textContent = '';
    const frag = document.createDocumentFragment();
    for (const ch of text) {
        const span = document.createElement('span');
        span.textContent = ch === ' ' ? '\u00A0' : ch;
        frag.appendChild(span);
    }
    el.appendChild(frag);
    return Array.from(el.querySelectorAll('span'));
}

function collectActs() {
    const acts = Array.from(document.querySelectorAll('.act'));
    return acts.map((el) => ({
        el,
        chars: splitChars(el.querySelector('h2')),
        sub: el.querySelector('.act-sub'),
        rule: el.querySelector('.rule'),
    }));
}

function applyQuality(index, silent) {
    const tier = TIERS[clamp(index, 0, TIERS.length - 1)];
    Quality.index = clamp(index, 0, TIERS.length - 1);
    state.qualityIndex = Quality.index;

    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    const dpr = clamp(baseDpr * tier.dpr, 0.6, 2);

    world.sm.setPixelRatio(dpr);
    world.fx.setPixelRatio(dpr);

    const p = world.particles;
    const s = world.stars;
    const d = world.dust;

    p.uniforms.uPixelRatio.value = dpr;
    s.uniforms.uPixelRatio.value = dpr;
    d.uniforms.uPixelRatio.value = dpr;

    p.geometry.setDrawRange(0, Math.floor(p.count * tier.draw));
    s.geometry.setDrawRange(0, Math.floor(s.count * tier.stars));
    d.geometry.setDrawRange(0, Math.floor(d.count * tier.dust));

    dom.quality.textContent = tier.name;

    // grain + aberration are applied in applyMotionPrefs (so motion prefs win)
    if (!silent) applyMotionPrefs();
}

function applyMotionPrefs() {
    const r = state.reducedMotion;
    const tier = TIERS[Quality.index];

    world.particles.uniforms.uMotion.value = r ? 0 : 1;
    world.particles.uniforms.uFlowScale.value = r ? 0.30 : 1;
    world.stars.uniforms.uMotion.value = r ? 0 : 1;
    world.dust.uniforms.uMotion.value = r ? 0 : 1;
    world.core.uniforms.uMotion.value = r ? 0 : 1;

    world.fx.cinematicPass.uniforms.uGrain.value = r ? 0.010 : tier.grain;
    world.fx.cinematicPass.uniforms.uAberration.value = r ? 0.0004 : tier.ab;

    dom.motionToggle.setAttribute('aria-pressed', String(r));
    dom.motionToggle.textContent = r ? 'Enable motion' : 'Reduce motion';
    document.body.classList.toggle('reduce-motion', r);
}

function buildTimeline() {
    if (!world.hasGSAP) return null;

    const { gsap, ScrollTrigger } = window;
    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.config({ ignoreMobileResize: true });

    const acts = world.actEls;
    const u = world.particles.uniforms;
    const camTarget = world.camTarget;

    /* initial hidden states for non-reduced mode */
    if (!state.reducedMotion) {
        for (const a of acts) {
            gsap.set(a.chars, { yPercent: 118, opacity: 0, rotateX: -82 });
            gsap.set(a.sub, { opacity: 0, y: 16 });
            gsap.set(a.rule, { scaleY: 0, opacity: 0 });
        }
    }

    const master = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
            trigger: dom.scrollDriver,
            start: 'top top',
            end: 'bottom bottom',
            scrub: state.reducedMotion ? true : 1.15,
            invalidateOnRefresh: true,
            onUpdate: (self) => {
                state.scrollProgress = self.progress;
                state.velocity = self.getVelocity();
            },
        },
    });

    /* ---- morph drivers ---- */
    master.to(u.uMorph1, { value: 1, duration: 0.26, ease: 'power2.inOut' }, 0.240);
    master.to(u.uMorph2, { value: 1, duration: 0.24, ease: 'power2.inOut' }, 0.520);
    master.to(u.uMorph3, { value: 1, duration: 0.20, ease: 'power2.inOut' }, 0.780);
    master.to(u.uProgress, { value: 1, duration: 1.0 }, 0);

    /* ---- camera path (eased keyframes) ---- */
    const CAM = [
        { t: 0.00, dur: 0.18, x: 0.00, y: 0.00, z: 12.0 },
        { t: 0.18, dur: 0.24, x: 0.00, y: 1.40, z: 8.40 },
        { t: 0.42, dur: 0.24, x: 3.40, y: 2.70, z: 5.60 },
        { t: 0.66, dur: 0.20, x: -3.10, y: -1.30, z: 4.40 },
        { t: 0.86, dur: 0.14, x: 0.00, y: 2.80, z: 14.5 },
    ];
    for (const k of CAM) {
        master.to(camTarget, {
            x: k.x, y: k.y, z: k.z,
            duration: k.dur,
            ease: 'power1.inOut',
        }, k.t);
    }

    /* ---- camera look-at drift ---- */
    master.to(world.camLook, { x: 0.0, y: 0.20, duration: 0.24, ease: 'power1.inOut' }, 0.18);
    master.to(world.camLook, { x: 0.40, y: 0.10, duration: 0.24, ease: 'power1.inOut' }, 0.42);
    master.to(world.camLook, { x: -0.40, y: -0.20, duration: 0.20, ease: 'power1.inOut' }, 0.66);
    master.to(world.camLook, { x: 0.0, y: 0.60, duration: 0.14, ease: 'power1.inOut' }, 0.86);

    /* ---- object rotation ---- */
    master.to(world.particles.points.rotation, { y: Math.PI * 3.4, x: Math.PI * 0.42, duration: 1.0 }, 0);
    master.to(world.shell.mesh.rotation, { y: Math.PI * 2.2, x: Math.PI * 0.9, duration: 1.0 }, 0);
    master.to(world.shell.mesh.scale, { x: 1.75, y: 1.75, z: 1.75, duration: 1.0 }, 0);
    master.to(world.shell.material, { opacity: 0.014, duration: 0.35 }, 0.55);

    /* ---- bloom base curve ---- */
    master.to(world.fxState, { bloom: 1.15, duration: 0.26, ease: 'power2.inOut' }, 0.24);
    master.to(world.fxState, { bloom: 0.70, duration: 0.26, ease: 'power2.inOut' }, 0.50);
    master.to(world.fxState, { bloom: 1.00, duration: 0.22, ease: 'power2.inOut' }, 0.78);
    master.to(world.fxState, { bloom: 1.20, duration: 0.22, ease: 'power2.inOut' }, 0.86);

    /* ---- act text ---- */
    const WINDOWS = [
        { in: 0.000, out: 0.205 },
        { in: 0.305, out: 0.475 },
        { in: 0.560, out: 0.730 },
        { in: 0.805, out: null },
    ];

    acts.forEach((act, i) => {
        const win = WINDOWS[i];

        if (state.reducedMotion) {
            /* simple fades only */
            master.to(act.rule, { scaleY: 1, opacity: 1, duration: 0.05 }, win.in);
            master.to(act.chars, { opacity: 1, duration: 0.06, stagger: 0.008 }, win.in + 0.01);
            master.to(act.sub, { opacity: 0.85, duration: 0.05 }, win.in + 0.04);
            if (win.out !== null) {
                master.to(act.chars, { opacity: 0, duration: 0.05, stagger: 0.005 }, win.out);
                master.to(act.sub, { opacity: 0, duration: 0.04 }, win.out);
                master.to(act.rule, { scaleY: 0, opacity: 0, duration: 0.04 }, win.out);
            }
        } else {
            master.to(act.rule, { scaleY: 1, opacity: 1, duration: 0.030, ease: 'power2.out' }, win.in);
            master.to(act.chars, {
                yPercent: 0, opacity: 1, rotateX: 0,
                duration: 0.055, stagger: 0.012, ease: 'power3.out',
            }, win.in + 0.008);
            master.to(act.sub, { opacity: 0.85, y: 0, duration: 0.040, ease: 'power2.out' }, win.in + 0.038);

            if (win.out !== null) {
                master.to(act.chars, {
                    yPercent: -118, opacity: 0, rotateX: 62,
                    duration: 0.050, stagger: 0.007, ease: 'power2.in',
                }, win.out);
                master.to(act.sub, { opacity: 0, y: -12, duration: 0.030, ease: 'power2.in' }, win.out);
                master.to(act.rule, { scaleY: 0, opacity: 0, duration: 0.030, ease: 'power2.in' }, win.out);
            }
        }
    });

    /* ---- hint fade ---- */
    gsap.to(dom.hint, {
        opacity: 0,
        duration: 0.4,
        scrollTrigger: {
            trigger: dom.scrollDriver,
            start: 'top top',
            end: '4% top',
            scrub: true,
        },
    });

    return master;
}

function buildFallbackScroll() {
    /* Manual scroll mapping used if GSAP fails to load. */
    const ACT_WINDOWS = [
        { in: 0.000, out: 0.205 },
        { in: 0.305, out: 0.475 },
        { in: 0.560, out: 0.730 },
        { in: 0.805, out: null },
    ];

    return {
        progress() {
            const max = document.documentElement.scrollHeight - window.innerHeight;
            return max > 0 ? clamp01(window.scrollY / max) : 0;
        },
        apply(p) {
            const u = world.particles.uniforms;
            u.uProgress.value = p;
            u.uMorph1.value = smoothstep01(0.240, 0.500, p);
            u.uMorph2.value = smoothstep01(0.520, 0.760, p);
            u.uMorph3.value = smoothstep01(0.780, 0.960, p);

            world.camTarget.x = trackValue(p, [0, 0.18, 0.42, 0.66, 0.86, 1], [0, 0, 3.4, -3.1, 0, 0]);
            world.camTarget.y = trackValue(p, [0, 0.18, 0.42, 0.66, 0.86, 1], [0, 1.4, 2.7, -1.3, 1.1, 2.8]);
            world.camTarget.z = trackValue(p, [0, 0.18, 0.42, 0.66, 0.86, 1], [12, 8.4, 5.6, 4.4, 8.8, 14.5]);

            world.fxState.bloom = trackValue(p, [0, 0.24, 0.50, 0.78, 1.0], [0.55, 1.15, 0.70, 1.00, 1.20]);

            world.actEls.forEach((act, i) => {
                const w = ACT_WINDOWS[i];
                const kIn = smoothstep01(w.in, w.in + 0.06, p);
                const kOut = w.out === null ? 0 : smoothstep01(w.out, w.out + 0.06, p);
                const o = kIn * (1 - kOut);
                act.chars.forEach((c) => { c.style.opacity = o.toFixed(3); });
                act.sub.style.opacity = (o * 0.85).toFixed(3);
                act.rule.style.opacity = o.toFixed(3);
                act.rule.style.transform = `scaleY(${o.toFixed(3)})`;
            });
        },
    };
}

async function boot() {
    Loader.set(0.02, 'Checking graphics support');

    if (!supportsWebGL()) {
        enterFallback('context');
        return;
    }

    await nextFrame();

    try {
        Loader.set(0.08, 'Creating renderer');
        world.sm = new SceneManager(dom.container);
        state.webglOK = true;

        await nextFrame();

        /* ---------- scene content ---------- */
        Loader.set(0.18, 'Building nebula');
        world.nebula = createNebula();
        world.sm.scene.add(world.nebula.mesh);

        await nextFrame();

        Loader.set(0.30, 'Seeding particles');
        const PARTICLE_COUNT = isMobile ? 14000 : 42000;
        world.particles = createParticleField(PARTICLE_COUNT);
        world.sm.scene.add(world.particles.points);

        await nextFrame();

        Loader.set(0.42, 'Placing stars');
        const STAR_COUNT = isMobile ? 900 : 2400;
        world.stars = createStars(STAR_COUNT);
        world.sm.scene.add(world.stars.points);

        const DUST_COUNT = isMobile ? 150 : 420;
        world.dust = createDust(DUST_COUNT);
        world.sm.camera.add(world.dust.points);

        Loader.set(0.52, 'Igniting core');
        world.core = createCore();
        world.sm.scene.add(world.core.mesh);

        world.rings = createRings();
        world.rings.forEach((r) => world.sm.scene.add(r));

        world.shell = createShell();
        world.sm.scene.add(world.shell.mesh);

        await nextFrame();

        /* ---------- post-processing ---------- */
        Loader.set(0.64, 'Compositing passes');
        world.fx = new PostFX(world.sm.renderer, world.sm.scene, world.sm.camera);

        await nextFrame();

        /* ---------- text ---------- */
        world.actEls = collectActs();

        /* ---------- quality ---------- */
        const initial = pickInitialTier();
        Quality.maxIndex = initial;
        Quality.index = initial;

        /* ---------- compile shaders (real loading progress) ---------- */
        Loader.set(0.72, 'Compiling shaders');
        await nextFrame();

        try {
            if (typeof world.sm.renderer.compileAsync === 'function') {
                await world.sm.renderer.compileAsync(world.sm.scene, world.sm.camera);
            } else {
                world.sm.renderer.compile(world.sm.scene, world.sm.camera);
            }
        } catch (compileErr) {
            console.warn('[Genesis] Shader pre-compile failed, continuing.', compileErr);
        }

        Loader.set(0.88, 'Warming up pipeline');
        await nextFrame();

        applyQuality(initial, true);
        applyMotionPrefs();

        /* warm-up render so all render targets exist before reveal */
        world.fx.render(0.016);

        Loader.set(1.0, 'Ready');

        await new Promise((r) => setTimeout(r, 380));

        /* ---------- GSAP ---------- */
        world.hasGSAP = !!(window.gsap && window.ScrollTrigger);
        if (world.hasGSAP) {
            world.master = buildTimeline();
        } else {
            console.warn('[Genesis] GSAP unavailable — using direct scroll mapping.');
            world.master = buildFallbackScroll();
            if (!state.reducedMotion) {
                /* make text visible statically */
                world.actEls.forEach((a) => {
                    a.chars.forEach((c) => { c.style.opacity = '1'; c.style.transform = 'none'; });
                });
            }
        }

        /* ---------- listeners ---------- */
        attachRuntimeListeners();

        /* ---------- start ---------- */
        world.sm.clock.getDelta();
        startLoop();

        state.booted = true;
        Loader.hide();
        dom.loader.setAttribute('aria-hidden', 'true');

    } catch (err) {
        console.error('[Genesis] Boot failed:', err);
        enterFallback('error');
    }
}

/* ═══════════════════════════════════════════════════════════
   11. RUNTIME LISTENERS (abortable)
═══════════════════════════════════════════════════════════ */
function attachRuntimeListeners() {
    const { signal } = world.abort;

    window.addEventListener('pointermove', (e) => {
        world.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
        world.pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
        world.pointer.target = isTouch ? 0.55 : 1.0;
    }, { passive: true, signal });

    window.addEventListener('pointerdown', () => {
        if (state.reducedMotion) return;
        world.pulse = 1.0;
        world.flash = 0.09;
    }, { passive: true, signal });

    window.addEventListener('pointerleave', () => {
        world.pointer.target = 0.0;
    }, { signal });

    /* resize (debounced) */
    let resizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(onResize, 120);
    }, { signal });

    /* pause rendering when hidden (High priority) */
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stopLoop();
        } else {
            world.sm.clock.getDelta(); // discard the jump
            if (!state.paused) startLoop();
        }
    }, { signal });

    /* full cleanup */
    window.addEventListener('pagehide', disposeAll, { signal });
    window.addEventListener('beforeunload', disposeAll, { signal });

    /* motion toggle */
    dom.motionToggle.addEventListener('click', () => {
        state.reducedMotion = !state.reducedMotion;
        applyMotionPrefs();
        if (world.hasGSAP && window.ScrollTrigger) window.ScrollTrigger.refresh();
        dom.announcer.textContent = state.reducedMotion
            ? 'Reduced motion enabled.'
            : 'Full motion enabled.';
    }, { signal });

    /* react to OS-level preference changes */
    const onPrefChange = (e) => {
        state.reducedMotion = e.matches;
        applyMotionPrefs();
    };
    if (mqReduced.addEventListener) mqReduced.addEventListener('change', onPrefChange, { signal });
    else if (mqReduced.addListener) mqReduced.addListener(onPrefChange);
}

function onResize() {
    if (!world.sm) return;
    const w = window.innerWidth;
    const h = window.innerHeight;

    world.sm.setSize(w, h);
    world.fx.setSize(w, h);

    /* re-apply DPR for the current tier */
    applyQuality(Quality.index, true);

    if (world.hasGSAP && window.ScrollTrigger) window.ScrollTrigger.refresh();
}

/* ═══════════════════════════════════════════════════════════
   12. RENDER LOOP
═══════════════════════════════════════════════════════════ */
function startLoop() {
    if (world.rafId === null) {
        world.sm.clock.getDelta();
        world.rafId = requestAnimationFrame(tick);
    }
}

function stopLoop() {
    if (world.rafId !== null) {
        cancelAnimationFrame(world.rafId);
        world.rafId = null;
    }
}

function tick() {
    world.rafId = requestAnimationFrame(tick);

    if (state.paused || !world.sm) return;

    const sm = world.sm;
    const dt = Math.min(sm.clock.getDelta(), 0.05);
    const t = sm.clock.elapsedTime;

    /* ---------- progress source ---------- */
    let p;
    if (world.hasGSAP && world.master && world.master.progress) {
        p = clamp01(world.master.progress());
    } else if (world.master && world.master.apply) {
        p = world.master.progress();
        world.master.apply(p);
    } else {
        p = 0;
    }

    const u = world.particles.uniforms;
    const m1 = u.uMorph1.value;
    const m2 = u.uMorph2.value;
    const m3 = u.uMorph3.value;

    /* burst peaks at each morph midpoint */
    const burst = clamp01(
        (4 * m1 * (1 - m1) + 4 * m2 * (1 - m2) + 4 * m3 * (1 - m3)) * 0.33
    );

    /* ---------- scroll velocity influence ---------- */
    const velNorm = clamp(Math.abs(state.velocity) / 3500, 0, 1);
    const velDamped = velNorm * (state.reducedMotion ? 0 : 1);

    /* ---------- uniforms ---------- */
    u.uTime.value = t;
    u.uBurst.value = burst * 0.85 + velDamped * 0.25;
    u.uPulse.value = world.pulse * 0.55;

    world.nebula.uniforms.uTime.value = state.reducedMotion ? 0 : t;
    world.stars.uniforms.uTime.value = t;
    world.dust.uniforms.uTime.value = t;
    world.core.uniforms.uTime.value = t;

    world.fx.cinematicPass.uniforms.uTime.value = t;

    /* ---------- impulse decay ---------- */
    world.pulse *= Math.exp(-dt * 2.4);
    world.flash *= Math.exp(-dt * 4.5);
    if (world.pulse < 0.001) world.pulse = 0;
    if (world.flash < 0.001) world.flash = 0;

    /* ---------- pointer ---------- */
    const ptr = world.pointer;
    const pk = damp(dt, 6.0);
    ptr.sx += (ptr.x - ptr.sx) * pk;
    ptr.sy += (ptr.y - ptr.sy) * pk;
    ptr.strength += (ptr.target - ptr.strength) * damp(dt, 3.0);

    u.uMouse.value.set(ptr.sx, ptr.sy);
    u.uMouseStrength.value = state.reducedMotion ? 0 : ptr.strength;

    /* ---------- camera ---------- */
    const parallaxX = state.reducedMotion ? 0 : ptr.sx * 1.1;
    const parallaxY = state.reducedMotion ? 0 : ptr.sy * 0.75;

    const ck = damp(dt, 3.2);
    sm.camera.position.x += ((world.camTarget.x + parallaxX) - sm.camera.position.x) * ck;
    sm.camera.position.y += ((world.camTarget.y + parallaxY) - sm.camera.position.y) * ck;
    sm.camera.position.z += (world.camTarget.z - sm.camera.position.z) * ck;

    sm.camera.lookAt(world.camLook.x, world.camLook.y, world.camLook.z);

    if (!state.reducedMotion) {
        sm.camera.rotateZ(
            Math.sin(p * Math.PI * 2.0) * 0.022 + ptr.sx * 0.012
        );
    }

    /* focus plane follows the subject */
    u.uFocusDist.value = sm.camera.position.length();
    u.uFocusRange.value = 10.0 + burst * 6.0;

    /* ---------- idle motion ---------- */
    if (!state.reducedMotion) {
        world.particles.points.rotation.z = Math.sin(t * 0.13) * 0.06;
        world.shell.mesh.rotation.y += dt * 0.045;
        world.shell.mesh.rotation.z += dt * 0.030;
        world.stars.points.rotation.y += dt * 0.006;
        world.stars.points.rotation.x += dt * 0.0018;
        world.nebula.mesh.rotation.y += dt * 0.0025;
    }
    world.shell.mesh.rotation.x = p * Math.PI * 0.9;
    world.shell.mesh.scale.setScalar(1 + p * 0.75 + burst * 0.20);
    world.shell.material.opacity = lerp(0.055, 0.012, smoothstep01(0.45, 0.85, p));

    /* ---------- core orb ---------- */
    world.core.mesh.scale.setScalar(
        0.55 + Math.sin(t * 0.9) * 0.04 * (state.reducedMotion ? 0 : 1)
        + burst * 0.85 + world.pulse * 0.6
    );
    world.core.uniforms.uIntensity.value = 0.35 + burst * 1.6 + world.pulse * 2.0;
    world.core.uniforms.uColor.value.setHSL(0.60 - m2 * 0.10 + m3 * 0.12, 0.75, 0.55);

    /* ---------- rings ---------- */
    const ringFade = smoothstep01(0.28, 0.62, p) * (1 - smoothstep01(0.90, 1.0, p) * 0.6);
    world.rings.forEach((ring, i) => {
        ring.rotation.x = ring.userData.baseX
            + Math.sin(t * 0.25 + ring.userData.phase) * 0.16 * (state.reducedMotion ? 0 : 1)
            + p * 0.9;
        ring.rotation.y = ring.userData.baseY + t * (0.05 + i * 0.02) * (state.reducedMotion ? 0 : 1);
        ring.scale.setScalar(1 + burst * 0.42 + world.pulse * 0.35);
        ring.material.opacity = ringFade * (0.10 + burst * 0.55) * (1 - i * 0.18);
    });

    /* ---------- post-processing ---------- */
    const tier = TIERS[Quality.index];
    const warpAmount = (tier.warp && !state.reducedMotion)
        ? clamp01(burst * 0.55 + world.pulse * 0.65 + velDamped * 0.7)
        : 0;
    world.fx.warpPass.uniforms.uAmount.value = warpAmount;

    world.fx.bloomPass.strength =
        world.fxState.bloom * tier.bloom
        + burst * 0.45
        + world.pulse * 0.9;

    world.fx.cinematicPass.uniforms.uFlash.value = world.flash;

    world.fx.render(dt);

    /* ---------- FPS + adaptive quality ---------- */
    world.fpsWindowTime += dt;
    world.fpsWindowFrames++;
    world.hudTimer += dt;

    if (world.fpsWindowTime >= 1.2) {
        const fps = world.fpsWindowFrames / world.fpsWindowTime;
        world.currentFps = clamp(fps, 0, 999);
        world.fpsWindowTime = 0;
        world.fpsWindowFrames = 0;

        Quality.cooldown = Math.max(0, Quality.cooldown - 1.2);

        if (!state.reducedMotion && Quality.cooldown <= 0) {
            if (fps < 42 && Quality.index > 0) {
                applyQuality(Quality.index - 1);
                Quality.cooldown = 2.4;
                Quality.goodStreak = 0;
            } else if (fps > 57) {
                Quality.goodStreak++;
                if (Quality.goodStreak >= 2 && Quality.index < Quality.maxIndex) {
                    applyQuality(Quality.index + 1);
                    Quality.cooldown = 3.0;
                    Quality.goodStreak = 0;
                }
            } else {
                Quality.goodStreak = 0;
            }
        }
    }

    /* ---------- HUD ---------- */
    if (world.hudTimer >= 0.25) {
        world.hudTimer = 0;

        dom.fps.textContent = String(Math.round(world.currentFps)).padStart(2, '0');

        const total = p * 90;
        const mm = String(Math.floor(total / 60)).padStart(2, '0');
        const ss = String(Math.floor(total % 60)).padStart(2, '0');
        const ff = String(Math.floor((total % 1) * 24)).padStart(2, '0');
        dom.tc.textContent = `${mm}:${ss}:${ff}`;

        const chapter = p < 0.28 ? 0 : p < 0.53 ? 1 : p < 0.78 ? 2 : 3;
        if (chapter !== state.chapter) {
            state.chapter = chapter;
            const names = ['Genesis', 'Transformation', 'Resonance', 'Infinity'];
            dom.chIndex.textContent = String(chapter + 1).padStart(2, '0');
            dom.chName.textContent = names[chapter];
            dom.announcer.textContent = `Chapter ${chapter + 1}: ${names[chapter]}`;
        }

        dom.hint.style.opacity = (
            (1 - smoothstep01(0.0, 0.05, p)) *
            (0.25 + 0.55 * Math.abs(Math.sin(t * 1.3)))
        ).toFixed(3);

        dom.progressFill.style.transform = `scaleX(${p.toFixed(4)})`;
        dom.progressTrack.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    }
}

/* ═══════════════════════════════════════════════════════════
   13. CLEANUP (High priority)
═══════════════════════════════════════════════════════════ */
let disposed = false;

function disposeAll() {
    if (disposed) return;
    disposed = true;

    stopLoop();
    world.abort.abort();

    try {
        if (world.master && world.master.scrollTrigger) world.master.scrollTrigger.kill();
        if (world.master && world.master.kill) world.master.kill();
        if (window.ScrollTrigger) window.ScrollTrigger.getAll().forEach((st) => st.kill());
    } catch (e) { /* noop */ }

    try { if (world.fx) world.fx.dispose(); } catch (e) { /* noop */ }
    try { if (world.sm) world.sm.dispose(); } catch (e) { /* noop */ }

    world.fx = null;
    world.sm = null;
}

/* ═══════════════════════════════════════════════════════════
   14. GO
═══════════════════════════════════════════════════════════ */
boot();

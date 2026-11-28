<div align="center">

# ✦ GENESIS

### A Cinematic 3D Journey Through Scroll

**A single-file WebGL experience where 42,000 particles morph through four elemental forms — driven entirely by scroll.**

![Three.js](https://img.shields.io/badge/Three.js-r160-000000?style=for-the-badge&logo=three.js&logoColor=white)
![GSAP](https://img.shields.io/badge/GSAP-3.12-88CE02?style=for-the-badge&logo=greensock&logoColor=white)
![WebGL](https://img.shields.io/badge/WebGL-GLSL-990000?style=for-the-badge&logo=webgl&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-4a9eff?style=for-the-badge)

*Sphere → Torus Knot → Spiral Galaxy → Infinity Ribbon*

</div>

---

## 📖 Table of Contents

- [Overview](#-overview)
- [The Four Acts](#-the-four-acts)
- [Feature Highlights](#-feature-highlights)
- [Quick Start](#-quick-start)
- [Architecture](#-architecture)
- [Technical Deep Dive](#-technical-deep-dive)
- [Performance & Adaptive Quality](#-performance--adaptive-quality)
- [Accessibility](#-accessibility)
- [Robustness & Fallbacks](#-robustness--fallbacks)
- [Customization Guide](#-customization-guide)
- [Browser Support](#-browser-support)
- [File Structure](#-file-structure)
- [Design Decisions](#-design-decisions)
- [Credits](#-credits)
- [License](#-license)

---

## ✦ Overview

**Genesis** is a self-contained, scroll-driven 3D narrative built in  HTML file. It transforms a single `Points` buffer through four distinct geometric formations while choreographing camera movement, post-processing effects, and typography — all synchronized to scroll position using GSAP `ScrollTrigger`.

It was engineered around three principles:

| Principle | Implementation |
|---|---|
| 🎬 **Cinematic Experience** | ACES tone mapping, UnrealBloom, chromatic aberration, film grain, radial warp blur |
| ⚡ **Performance First** | Adaptive quality tiers, DPR clamping, GPU-side morphing, tab-visibility pause |
| ♿ **Accessibility & Resilience** | Reduced-motion support, WebGL fallback, semantic HTML, keyboard skip-link |

**No build step. No bundler. No `node_modules`. Open it and go.**

---

## 🎭 The Four Acts

| Act | Name | Geometric Form | Color Palette | Camera Movement |
|---|---|---|---|---|
| 01 | Genesis | Fibonacci Sphere | Nebula Blue | Slow dolly-in |
| 02 | Transformation | Torus Knot (p=2, q=3) | Violet | Orbital drift |
| 03 | Resonance | 3-Arm Spiral Galaxy | Magenta | Descending arc |
| 04 | Infinity | Lemniscate Ribbon | Teal | Rise & pull-back |

Each transition features a **radial burst effect** — individual particles move along precomputed random unit vectors, reaching peak displacement around the midpoint of each morph.

---

## ✨ Feature Highlights

### 🎨 Rendering

- **42,000 GPU particles** (14,000 on mobile) rendered through a single `BufferGeometry`.
- Four chained morph targets inside one vertex shader.
- 3D simplex noise flow field (Ashima Arts).
- Fresnel volumetric core with additive blending.
- Custom starfield shader with per-star twinkle.
- Camera-attached dust particles for near-field bokeh parallax.

### 🎥 Post-Processing

- EffectComposer pipeline: Render → Bloom → Warp → Output → Cinematic.
- UnrealBloomPass with scroll-modulated intensity.
- Custom radial warp pass driven by scroll velocity.
- Cinematic grading featuring vignette, S-curve, film grain, chromatic aberration, and flash effects.

### 🎬 Choreography

- GSAP ScrollTrigger master timeline.
- Eased camera keyframes using `power1.inOut`.
- Character-level text reveals with stagger and 3D rotation.
- Velocity-reactive effects, including warp blur and radial bursts.

### 🛠️ Engineering

- Three-tier adaptive quality controller with FPS monitoring and hysteresis.
- WebGL context-loss recovery with user notifications.
- Complete resource disposal on `pagehide`.
- Graceful fallback when WebGL or GSAP fails.

---

## 🚀 Quick Start

### Option 1: Open Directly

Download `genesis.html` and open it in your browser.

```bash
# macOS
open genesis.html

# Linux
xdg-open genesis.html

# Windows
start genesis.html
```

### Option 2: Run a Local Server (Recommended)

Some browsers restrict ES module loading through `file://`. Running a local HTTP server avoids these restrictions.

**Python 3**

```bash
python3 -m http.server 8000
```

**Node.js**

```bash
npx serve .
```

**PHP**

```bash
php -S localhost:8000
```

Open the following URL:

```text
http://localhost:8000/genesis.html
```

### Option 3: Deploy

Deploy the single HTML file to any static hosting provider.

- **Netlify:** Drag and drop the project.
- **Vercel:** Deploy using `vercel --prod`.
- **GitHub Pages:** Push the file to a `gh-pages` branch.
- **Cloudflare Pages:** Deploy as a static project.

No dependencies need to be installed. Three.js and GSAP load through CDN imports and import maps.

---

## 🏗️ Architecture

### Boot Sequence

```text
┌─────────────────────────────────────────────────────────────┐
│                        BOOT SEQUENCE                        │
├─────────────────────────────────────────────────────────────┤
│  1. WebGL support check  ──fail──▶  Fallback layout         │
│  2. SceneManager (renderer, camera, context-loss hooks)     │
│  3. Build content: Nebula, Particles, Stars, Dust,          │
│                    Core, Rings, Shell                       │
│  4. PostFX (composer + 5 passes)                            │
│  5. Split text into <span> elements                         │
│  6. Select initial quality tier using hardware heuristics   │
│  7. compileAsync() — shader compilation progress           │
│  8. Warm-up render                                          │
│  9. Build GSAP timeline (or fallback scroll mapper)        │
│ 10. Attach runtime listeners and start render loop          │
└─────────────────────────────────────────────────────────────┘
```

### Data Flow

```text
scrollY
   │
   ▼
ScrollTrigger
   │
   ▼
master.progress()
   │
   ├──▶ Scene Uniforms
   │      ├── uMorph1..3
   │      ├── uProgress
   │      ├── camTarget (xyz)
   │      └── fxState.bloom
   │
   ├──▶ DOM Transforms
   │      ├── Act characters
   │      ├── Act subtitles
   │      ├── Act rules
   │      └── Hint opacity
   │
   ▼
Render Loop (damped delta time)
   │
   ▼
EffectComposer
   │
   ▼
WebGL Canvas
```

### Module Map

| Module | Responsibility |
|---|---|
| `SceneManager` | Renderer lifecycle, camera, context-loss hooks |
| `PostFX` | Composer, bloom, warp, cinematic pass |
| `createParticleField` | Four morph targets, attributes, custom shader material |
| `createNebula` | Procedural FBM skydome |
| `createStars` | Custom twinkling shader particles |
| `createDust` | Camera-attached bokeh particles |
| `createCore` | Fresnel volumetric sphere |
| `createRings` | Orbital energy torus rings |
| `createShell` | Icosahedron wireframe depth cue |
| `Quality` | Adaptive FPS-driven quality controller |
| `Loader` | Real shader compilation progress |
| `buildTimeline` | GSAP ScrollTrigger master choreography |

---

## 🔬 Technical Deep Dive

### 1. Particle Morphing Shader

All four geometric forms exist inside one `BufferGeometry`.

```glsl
// Vertex shader — chained morph interpolation

vec3 p = mix(position, positionB, uMorph1);
p = mix(p, positionC, uMorph2);
p = mix(p, positionD, uMorph3);
```

The `uMorph1`, `uMorph2`, and `uMorph3` uniforms are independently controlled by the GSAP timeline.

This allows transitions to overlap, creating organic, non-linear particle evolution.

### 2. Radial Burst Effect

Particles are displaced along precomputed random unit directions.

```glsl
// Displace particles along random unit directions

p += aDir * uBurst * (0.6 + aRandom * 1.8);
```

The burst intensity peaks around each morph midpoint through a triangular window.

```js
const burst = clamp01(
  (
    4 * m1 * (1 - m1) +
    4 * m2 * (1 - m2) +
    4 * m3 * (1 - m3)
  ) * 0.33
);
```

### 3. Depth-of-Field Approximation

Each particle receives a focus value based on its view-space depth.

```glsl
vFocus = clamp(
  1.0 - abs(-mv.z - uFocusDist) / uFocusRange,
  0.16,
  1.0
);
```

`uFocusDist` tracks the camera's distance from the origin, keeping the primary subject visually focused while foreground and background particles fade.

### 4. Velocity-Reactive Warp

Scroll velocity controls the intensity of the radial warp effect.

```js
const velNorm = clamp(
  Math.abs(state.velocity) / 3500,
  0,
  1
);

const warpAmt = clamp01(
  burst * 0.55 +
  world.pulse * 0.65 +
  velNorm * 0.7
);

world.fx.warpPass.uniforms.uAmount.value = warpAmt;
```

Fast scrolling produces stronger motion distortion, while slower scrolling maintains a crisp image.

---

## ⚡ Performance & Adaptive Quality

### Three Quality Tiers

| Setting | LOW | MEDIUM | HIGH |
|---|---:|---:|---:|
| DPR | 0.70 | 0.90 | 1.00 |
| Particle Draw % | 45% | 70% | 100% |
| Stars % | 55% | 80% | 100% |
| Dust % | 45% | 75% | 100% |
| Bloom | 0.60 | 0.85 | 1.00 |
| Grain | 0.030 | 0.045 | 0.055 |
| Warp | Disabled | Enabled | Enabled |

### Adaptive Quality Controller

Rolling 1.2-second FPS windows determine when quality should change.

```text
FPS < 42
   └──▶ Step DOWN
        Cooldown: 2.4 seconds

FPS > 57
   └──▶ Step UP
        Cooldown: 3.0 seconds
        Requires 2 consecutive good windows
```

The maximum quality tier is determined during boot using hardware heuristics.

```js
const cores = navigator.hardwareConcurrency || 4;
const mem = navigator.deviceMemory || 4;

if (isMobile || cores <= 4 || mem <= 3) {
  return 0; // LOW
}

if (cores >= 8 && mem >= 8) {
  return 2; // HIGH
}

return 1; // MEDIUM
```

The quality controller never exceeds the initial hardware-based cap, preventing unstable quality changes on lower-end devices.

### Additional Performance Optimizations

- `setDrawRange()` reduces rendered particles without reallocating the geometry buffer.
- Tab-visibility detection pauses rendering when the document is hidden.
- Delta-time clamping prevents large simulation jumps after tab switching.
- `compileAsync()` reduces first-frame shader compilation interruptions.
- `powerPreference: 'high-performance'` requests a high-performance WebGL context.

---

## ♿ Accessibility

Genesis treats motion as an enhancement, not a requirement.

### Reduced-Motion Support

The experience respects the `prefers-reduced-motion` media query at startup and during runtime.

| Effect | Reduced-Motion Behavior |
|---|---|
| Particle flow field | Reduced to `0.30` |
| Breathing pulse | Disabled |
| Camera rotation | Disabled |
| Dust drift | Disabled |
| Star twinkle | Flattened |
| Text transformations | Fade-only |
| Warp blur | `0.0` |
| Chromatic aberration | `0.0004` |
| Film grain | `0.010` |

A manual **Reduce Motion** toggle allows users to override motion preferences at any time.

OS preference changes are detected through `matchMedia.addEventListener('change')`.

### Semantic HTML

- `<main>`, `<section>`, `<h1>`, and `<h2>` landmarks.
- Screen-reader-only heading describing the experience.
- Accessible progress indicator with `aria-valuenow`.
- `aria-live="polite"` chapter announcements.
- Keyboard-accessible skip link targeting `#summary`.
- Visible `:focus-visible` outlines on interactive elements.
- `<noscript>` fallback message.

### Contrast

HUD text maintains a minimum 4.5:1 contrast ratio against the dark background, with additional text shadows for readability.

---

## 🛡️ Robustness & Fallbacks

### 1. WebGL Failure

If WebGL is unavailable, the experience switches to a static, scrollable text layout.

```js
if (!supportsWebGL()) {
  enterFallback('no-webgl');
}
```

The fallback preserves all four acts as readable HTML sections.

### 2. Boot Error Recovery

Exceptions during scene initialization are caught and redirected to the fallback experience.

```js
try {
  // Initialize the complete 3D experience.
} catch (err) {
  console.error('[Genesis] Boot failed:', err);
  enterFallback('error');
}
```

### 3. WebGL Context Loss

The renderer listens for context-loss and restoration events.

```js
renderer.domElement.addEventListener(
  'webglcontextlost',
  (e) => {
    e.preventDefault();
    state.paused = true;
    showNotice('Graphics context lost — recovering…');
  }
);

renderer.domElement.addEventListener(
  'webglcontextrestored',
  () => {
    state.paused = false;
    hideNotice();
  }
);
```

### 4. GSAP Failure

If GSAP fails to load because of a CDN or network issue, `buildFallbackScroll()` provides direct `scrollY` to progress mapping.

The experience remains functional without GSAP's scroll-scrubbing animation.

### 5. Resource Disposal

On `pagehide` and `beforeunload`, the application releases allocated resources.

```js
scene.traverse((obj) => {
  obj.geometry?.dispose();

  // Dispose every material and texture.
  // Dispose composer passes and fullscreen quads.
  // Dispose renderer and release WebGL resources.
});
```

All tracked resources are released to minimize memory leaks.

---

## 🎨 Customization Guide

### Change the Four Geometric Forms

Find the four particle-generation loops inside `createParticleField()`.

```js
/* A: Fibonacci Sphere */  // Modify posA
/* B: Torus Knot */        // Modify posB
/* C: Spiral Galaxy */     // Modify posC
/* D: Lemniscate */        // Modify posD
```

You can replace these mathematical surfaces with other geometric structures, including:

- Helix
- Klein Bottle
- Möbius Strip
- Parametric Surfaces

The existing shader handles the morph interpolation.

### Change the Color Palette

```js
uColorA: new THREE.Color(0x4a9eff), // Sphere
uColorB: new THREE.Color(0xa855f7), // Torus Knot
uColorC: new THREE.Color(0xff6b9d), // Galaxy
uColorD: new THREE.Color(0x5eead4)  // Infinity
```

### Change the Text

Update the `.act` sections and `ACT_NAMES` array.

```js
const ACT_NAMES = [
  'Genesis',
  'Transformation',
  'Resonance',
  'Infinity'
];
```

The `splitChars()` function automatically handles character-level animations.

### Change the Scroll Length

Find `#scroll-driver` in the CSS.

```css
#scroll-driver {
  height: 800vh;
}
```

Increasing the height creates a longer scroll journey.

### Change Morph Timing

Modify the morph animation positions inside `buildTimeline()`.

```js
master.to(
  u.uMorph1,
  { value: 1, duration: 0.26 },
  0.240
);

master.to(
  u.uMorph2,
  { value: 1, duration: 0.24 },
  0.520
);

master.to(
  u.uMorph3,
  { value: 1, duration: 0.20 },
  0.780
);
```

---

## 🌐 Browser Support

| Browser | Minimum Version | Support |
|---|---:|---|
| Chrome | 90+ | Full |
| Edge | 90+ | Full |
| Firefox | 88+ | Full |
| Safari | 15+ | Full |
| Safari iOS | 15+ | Full (LOW tier) |
| Firefox Android | 90+ | Full (LOW tier) |
| Chrome Android | 90+ | Full (LOW tier) |

### Requirements

- WebGL 2 (WebGL 1 fallback with reduced quality).
- ES modules and import map support.
- ResizeObserver for the composer.

### Graceful Degradation

| Missing Feature | Fallback |
|---|---|
| WebGL | Static HTML layout |
| GSAP | Direct scroll mapping |
| `compileAsync()` | Synchronous `compile()` |
| `deviceMemory` | Default 4GB heuristic |

---


## 🏆 Design Decisions

<details>
<summary><strong>Why a single HTML file?</strong></summary>

Portability and zero-friction sharing.

The experience can run as a CodePen, a GitHub Gist, an email attachment, or a production deployment without requiring a build process.

</details>

<details>
<summary><strong>Why four morph targets instead of instancing?</strong></summary>

For a fixed particle count, four equally sized `Float32Array` buffers provide straightforward indexed correspondence.

The shader performs the interpolation directly, keeping the implementation simple and efficient.

</details>

<details>
<summary><strong>Why custom simplex noise instead of a texture?</strong></summary>

Texture-based noise requires additional texture fetches for every particle.

Inline simplex noise performs the calculations directly in the shader, avoiding an additional noise texture dependency.

</details>

<details>
<summary><strong>Why linear morph interpolation?</strong></summary>

Linear interpolation between corresponding vertices creates the flowing transformation aesthetic.

Quaternion spherical interpolation would produce a more uniform rotational effect, which is less suitable for the intended organic particle movement.

</details>

<details>
<summary><strong>Why is bloom tied to scroll?</strong></summary>

Each transformation is designed to feel like an ignition.

Bloom intensity peaks around the morph midpoint and gradually settles, creating a rhythmic visual experience.

</details>

---

## 🙏 Credits

| Layer | Library / Technique | Author |
|---|---|---|
| 3D Engine | Three.js r160 | mrdoob & contributors |
| Animation | GSAP 3.12 | GreenSock |
| Noise | Simplex 3D Noise | Ashima Arts / Stefan Gustavson |
| Fibonacci Sphere | Golden-angle distribution | Martin Roberts |
| Torus Knot | Classic (p,q) parametrisation | — |
| Lemniscate | Bernoulli's curve (1694) | Jacob Bernoulli |
| Bloom | UnrealBloomPass | Three.js addons |

---

## 📜 License

**MIT License**

Copyright (c) 2025

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.

---

<div align="center">

**✦ From a single point of light — to infinity ✦**

[Back to Top](#-genesis)

</div>


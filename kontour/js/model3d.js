// The 3D showcase: a strip art piece and an egg-crate grid built from the same pattern
// fields as the sketches. Designs morph into each other while the camera drifts around,
// so you can see how the relief changes with the viewing angle.
import * as THREE from 'three';
import { DESIGNS, LABELS, designField } from './patterns.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

// World units: 1 = 100 mm. The piece is 600 × 600 mm.
const W = 6, H = 6;
const M = 72;                  // samples along each strip / rib
export const STRIPS = 40;
export const RIBS = 10;
const BASE = 0.25, RELIEF = 0.85;

const PLAYLIST = [
  { style: 'strips', design: 'ripple', paint: 'ember' },
  { style: 'strips', design: 'flow', paint: 'ember' },
  { style: 'strips', design: 'chevron', paint: 'birch' },
  { style: 'grid', design: 'interference', paint: 'twotone' },
  { style: 'grid', design: 'ripple', paint: 'twotone' },
  { style: 'grid', design: 'spiral', paint: 'walnut' },
  { style: 'strips', design: 'dunes', paint: 'walnut' },
  { style: 'strips', design: 'raindrops', paint: 'ember' },
  { style: 'grid', design: 'wave', paint: 'birch' },
];
const HOLD = 3.4, MORPH = 2.2;
const STYLE_MORPH = 6;          // Strips <-> Grid takes longer: flatten, gather, lay in, rise

// ---------------------------------------------------------------------------
// Paint: one colour per blade (strip or rib), as sRGB hex → linear RGB.
// ---------------------------------------------------------------------------
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function gradient(stops, t) {
  const cs = stops.map(lin);
  const x = clamp(t) * (cs.length - 1);
  const i = Math.min(cs.length - 2, Math.floor(x));
  return mix(cs[i], cs[i + 1], x - i);
}
// Wood tones from the editor (stripart/src/core/wood.ts).
const BIRCH = ['#d8b986', '#cfae7a', '#dcc090', '#d3b37f'];
const WALNUT = ['#6b4a33', '#634430', '#73513a', '#5d3f2b'];
const PAINTS = {
  ember: (i, n) => gradient(['#22170f', '#4a3426', '#8a5a2b', '#c99a3b', '#e6c983', '#f3e6c6'], i / (n - 1)),
  birch: (i) => lin(BIRCH[i % 4]),
  walnut: (i) => lin(WALNUT[i % 4]),
  // Grid: rows gold, columns espresso.
  twotone: (i, n, set) => (set === 'rows' ? lin(['#c99a3b', '#c39434', '#cea345'][i % 3]) : lin(['#3b2a1f', '#35251b', '#412e22'][i % 3])),
};

// ---------------------------------------------------------------------------
// Blades: a strip or a rib is a "blade" standing out of the wall. It runs along
// `dir` from `origin`, is `t` thick, and its front edge follows z(s).
// All blades of one style live in one BufferGeometry, rewritten each frame.
// ---------------------------------------------------------------------------
const VERTS_PER_BLADE = M * 18 + 12;

export class Blades {
  constructor(specs, material) {
    this.specs = specs;
    const n = specs.length * VERTS_PER_BLADE;
    this.pos = new Float32Array(n * 3);
    this.nor = new Float32Array(n * 3);
    this.col = new Float32Array(n * 3);
    this.face = new Float32Array(n);  // shade per vertex: front edge brighter than the sides
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.z = new Float32Array(M + 1);
  }

  /** heights: Float32Array blades × (M+1) of 0..1 relief; amps: per-blade scale 0..1. */
  update(heights, amps) {
    const { pos, nor, face, z } = this;
    let o = 0; // vertex cursor
    const put = (p, nm, shade) => {
      pos[o * 3] = p[0]; pos[o * 3 + 1] = p[1]; pos[o * 3 + 2] = p[2];
      nor[o * 3] = nm[0]; nor[o * 3 + 1] = nm[1]; nor[o * 3 + 2] = nm[2];
      face[o] = shade;
      o++;
    };
    // Counter-clockwise as seen from the side the normal points to.
    const quad = (a, b, c, d, na, nb, nc, nd, want, shade) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      if (cx * want[0] + cy * want[1] + cz * want[2] < 0) { [b, d] = [d, b]; [nb, nd] = [nd, nb]; }
      put(a, na, shade); put(b, nb, shade); put(c, nc, shade);
      put(a, na, shade); put(c, nc, shade); put(d, nd, shade);
    };

    this.specs.forEach((sp, bi) => {
      const amp = amps[bi];
      const { ox, oy, dx, dy, len, t } = sp;
      const lift = sp.lift || 0;        // the whole blade held off the wall (rows being laid in)
      const nx = -dy, ny = dx;           // across the thickness
      const h2 = t / 2;
      for (let j = 0; j <= M; j++) z[j] = amp * (BASE + RELIEF * heights[bi * (M + 1) + j]);
      const P = (j, side, zz) => {
        const s = (j / M) * len;
        return [ox + dx * s + nx * side * h2, oy + dy * s + ny * side * h2, zz + lift];
      };
      const ds = len / M;
      const frontN = (j) => {
        const a = Math.max(0, j - 1), b = Math.min(M, j + 1);
        const dz = (z[b] - z[a]) / ((b - a) * ds);
        const l = Math.hypot(dz, 1);
        return [(-dz * dx) / l, (-dz * dy) / l, 1 / l];
      };
      const nPlus = [nx, ny, 0], nMinus = [-nx, -ny, 0];
      for (let j = 0; j < M; j++) {
        const fa = frontN(j), fb = frontN(j + 1);
        // front edge (the cut face you see)
        quad(P(j, -1, z[j]), P(j, 1, z[j]), P(j + 1, 1, z[j + 1]), P(j + 1, -1, z[j + 1]), fa, fa, fb, fb, [(fa[0] + fb[0]) / 2, (fa[1] + fb[1]) / 2, 1], 1.06);
        // the two broad faces
        quad(P(j, 1, 0), P(j + 1, 1, 0), P(j + 1, 1, z[j + 1]), P(j, 1, z[j]), nPlus, nPlus, nPlus, nPlus, nPlus, 0.9);
        quad(P(j, -1, 0), P(j + 1, -1, 0), P(j + 1, -1, z[j + 1]), P(j, -1, z[j]), nMinus, nMinus, nMinus, nMinus, nMinus, 0.9);
      }
      // end caps
      const e0 = [-dx, -dy, 0], e1 = [dx, dy, 0];
      quad(P(0, -1, 0), P(0, 1, 0), P(0, 1, z[0]), P(0, -1, z[0]), e0, e0, e0, e0, e0, 0.85);
      quad(P(M, -1, 0), P(M, 1, 0), P(M, 1, z[M]), P(M, -1, z[M]), e1, e1, e1, e1, e1, 0.85);
    });
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
  }

  /** colours: Float32Array blades × 3 (linear RGB). */
  paint(colors) {
    const { col, face } = this;
    for (let bi = 0; bi < this.specs.length; bi++) {
      const r = colors[bi * 3], g = colors[bi * 3 + 1], b = colors[bi * 3 + 2];
      for (let v = bi * VERTS_PER_BLADE, e = v + VERTS_PER_BLADE; v < e; v++) {
        const k = face[v] || 1;
        col[v * 3] = Math.min(1, r * k); col[v * 3 + 1] = Math.min(1, g * k); col[v * 3 + 2] = Math.min(1, b * k);
      }
    }
    this.geo.attributes.color.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Layouts: which blades each style has, and how to sample a field onto them.
// ---------------------------------------------------------------------------
export function stripSpecs() {
  const p = W / STRIPS;
  return Array.from({ length: STRIPS }, (_, i) => ({
    ox: -W / 2 + (i + 0.5) * p, oy: -H / 2, dx: 0, dy: 1, len: H, t: p * 0.6,
    u: (i + 0.5) / STRIPS, set: 'strips', index: i, order: i / (STRIPS - 1),
  }));
}
export function gridSpecs() {
  const t = 0.12, out = [];
  for (let r = 0; r < RIBS; r++) {
    out.push({ ox: -W / 2, oy: -H / 2 + (r + 0.5) * (H / RIBS), dx: 1, dy: 0, len: W, t, set: 'rows', index: r, order: r / (RIBS - 1) });
  }
  for (let c = 0; c < RIBS; c++) {
    out.push({ ox: -W / 2 + (c + 0.5) * (W / RIBS), oy: -H / 2, dx: 0, dy: 1, len: H, t, set: 'cols', index: c, order: c / (RIBS - 1) });
  }
  return out;
}

export function sampleHeights(specs, key, n) {
  const f = designField(key, { n, aspect: W / H });
  const out = new Float32Array(specs.length * (M + 1));
  specs.forEach((sp, bi) => {
    for (let j = 0; j <= M; j++) {
      const s = j / M;
      // piece coordinates 0..1: x across, y up
      const x = (sp.ox + W / 2 + sp.dx * s * sp.len) / W;
      const y = (sp.oy + H / 2 + sp.dy * s * sp.len) / H;
      out[bi * (M + 1) + j] = (f(clamp(x), clamp(y)) + 1) / 2;
    }
  });
  return out;
}

export function paintColors(specs, paint) {
  const fn = PAINTS[paint] || PAINTS.birch;
  const out = new Float32Array(specs.length * 3);
  specs.forEach((sp, bi) => {
    const n = sp.set === 'strips' ? STRIPS : RIBS;
    const c = fn(sp.index, n, sp.set);
    out.set(c, bi * 3);
  });
  return out;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
/** The paper wall, its lights and the wood material, shared by the showcase and the cards. */
export function wallScene(renderer, shadowSize = 2048) {
  const paper = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--paper').trim() || '#f6f3ec');
  renderer.setClearColor(paper, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#fff8ec', '#8a7660', 1.2));
  const sun = new THREE.DirectionalLight('#fff3df', 2.4);
  sun.position.set(-5, 7, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  scene.add(sun);

  // The page is the wall: only the shadows show on it.
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ color: '#3a2618', opacity: 0.22 }));
  wall.receiveShadow = true;
  scene.add(wall);

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  return { scene, mat };
}

export function mountShowcase(stage) {
  const canvas = stage.querySelector('canvas');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    stage.classList.add('no-webgl');
    return;
  }
  const { scene, mat } = wallScene(renderer);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 100);
  const styles = {
    strips: new Blades(stripSpecs(), mat),
    grid: new Blades(gridSpecs(), mat),
  };
  for (const b of Object.values(styles)) scene.add(b.mesh);

  // Pre-sample every playlist entry for its style.
  const entries = PLAYLIST.map((e) => {
    const b = styles[e.style];
    const n = e.style === 'strips' ? STRIPS : RIBS;
    return { ...e, heights: sampleHeights(b.specs, e.design, n), colors: paintColors(b.specs, e.paint) };
  });

  // Scratch buffers per style
  const scratch = {};
  for (const [k, b] of Object.entries(styles)) {
    scratch[k] = {
      h: new Float32Array(b.specs.length * (M + 1)),
      c: new Float32Array(b.specs.length * 3),
      a: new Float32Array(b.specs.length),
    };
  }

  // A staggered rise: blades come out of the wall one after another.
  const STAGGER = 0.6;
  const setAmps = (style, A) => {
    const { a } = scratch[style];
    styles[style].specs.forEach((sp, i) => { a[i] = smooth(clamp(A * (1 + STAGGER) - STAGGER * sp.order)); });
    return a;
  };

  // Changing style uses a third set of blades: the 40 strips, which flatten and gather
  // into the grid's 10 columns, plus the grid's 10 rows, which are laid in across them.
  const sSpecs = styles.strips.specs, gSpecs = styles.grid.specs;
  const PER_COL = STRIPS / RIBS;
  const morphSpecs = [
    ...sSpecs.map((sp, i) => ({ ...sp, col: Math.floor(i / PER_COL), primary: i % PER_COL === 1 })),
    ...gSpecs.filter((sp) => sp.set === 'rows').map((sp) => ({ ...sp })),
  ];
  const morph = new Blades(morphSpecs, mat);
  morph.mesh.visible = false;
  scene.add(morph.mesh);
  const mH = new Float32Array(morphSpecs.length * (M + 1));
  const mC = new Float32Array(morphSpecs.length * 3);
  const mA = new Float32Array(morphSpecs.length);
  const R1 = M + 1;
  const copyH = (dst, b, src, sb, scale) => { for (let j = 0; j < R1; j++) dst[b * R1 + j] = src[sb * R1 + j] * scale; };
  const mixC = (b, ca, ia, cb, ib, t) => { for (let c = 0; c < 3; c++) mC[b * 3 + c] = lerp(ca[ia * 3 + c], cb[ib * 3 + c], t); };

  /** k = 0 shows strip entry S exactly, k = 1 shows grid entry G exactly. */
  function morphFrame(S, G, k) {
    const seg = (a, b) => clamp((k - a) / (b - a));
    const stag = (t, order, sp = 0.5) => smooth(clamp(t * (1 + sp) - sp * order));
    const flat = seg(0, 0.26), gather = seg(0.24, 0.52), lay = seg(0.46, 0.8), rise = smooth(seg(0.76, 1));
    morphSpecs.forEach((sp, b) => {
      if (b < STRIPS) {
        const from = sSpecs[b], ci = RIBS + sp.col, to = gSpecs[ci];
        const g = stag(gather, from.order, 0.4);
        // strips spread out to the grid's spacing and thickness; the extra ones sink away
        sp.ox = lerp(from.ox, to.ox, g);
        sp.t = lerp(from.t, to.t, g);
        mA[b] = sp.primary ? 1 : 1 - g;
        if (sp.primary && rise > 0) copyH(mH, b, G.heights, ci, rise);
        else copyH(mH, b, S.heights, b, 1 - stag(flat, from.order));
        mixC(b, S.colors, b, G.colors, ci, g);
      } else {
        const r = b - STRIPS, to = gSpecs[r];
        // rows slide in from the side, top first, and settle onto the columns
        const l = stag(lay, 1 - to.order, 0.8);
        sp.ox = to.ox - (1 - l) * W * 1.9;
        sp.lift = (1 - l) * (1 - l) * 1.6;
        mA[b] = l > 0.001 ? 1 : 0;
        copyH(mH, b, G.heights, r, rise);
        mixC(b, G.colors, r, G.colors, r, 0);
      }
    });
    morph.update(mH, mA);
    morph.paint(mC);
  }

  const duration = (a, b) => (entries[a].style === entries[b].style ? MORPH : STYLE_MORPH);

  let idx = 0, nextIdx = 1, phase = 0, shown = -1;
  function frameDesign() {
    const cur = entries[idx], nxt = entries[nextIdx];
    const k = phase < HOLD ? 0 : clamp((phase - HOLD) / duration(idx, nextIdx));
    let show;
    if (cur.style !== nxt.style && k > 0) {
      styles.strips.mesh.visible = styles.grid.mesh.visible = false;
      morph.mesh.visible = true;
      if (cur.style === 'strips') morphFrame(cur, nxt, k);
      else morphFrame(nxt, cur, 1 - k);
      show = k < 0.5 ? idx : nextIdx;
    } else if (cur.style !== nxt.style) {
      morph.mesh.visible = false;
      styles[nxt.style].mesh.visible = false;
      styles[cur.style].mesh.visible = true;
      styles[cur.style].paint(cur.colors);
      styles[cur.style].update(cur.heights, setAmps(cur.style, 1));
      show = idx;
    } else {
      morph.mesh.visible = false;
      const s = smooth(k), sc = scratch[cur.style];
      for (let i = 0; i < sc.h.length; i++) sc.h[i] = lerp(cur.heights[i], nxt.heights[i], s);
      for (let i = 0; i < sc.c.length; i++) sc.c[i] = lerp(cur.colors[i], nxt.colors[i], s);
      styles[cur.style].mesh.visible = true;
      styles[cur.style === 'strips' ? 'grid' : 'strips'].mesh.visible = false;
      styles[cur.style].paint(sc.c);
      styles[cur.style].update(sc.h, setAmps(cur.style, 1));
      show = k < 0.5 ? idx : nextIdx;
    }
    if (show !== shown) {
      shown = show;
      const e = entries[show];
      const label = `${LABELS[DESIGNS[e.design].preset]} · ${e.style === 'strips' ? 'Strips' : 'Grid'}`;
      dispatchEvent(new CustomEvent('kontour:design', { detail: { label, style: e.style, design: e.design } }));
    }
  }

  // Camera: slow drift around the piece, plus a nudge from scrolling past it.
  const target = new THREE.Vector3(0, 0, 0.35);
  let aspect = 1;
  function placeCamera(time) {
    const r = stage.getBoundingClientRect();
    const prog = clamp(((r.top + r.height / 2) - innerHeight / 2) / innerHeight, -1, 1);
    const az = (reduced ? 0.45 : Math.sin(time * 0.17) * 0.62) - prog * 0.35;
    const el = (reduced ? 0.18 : 0.12 + Math.sin(time * 0.11 + 1) * 0.16) + prog * 0.18;
    const fit = 16 * Math.max(1, 1.05 / aspect);
    const dist = fit * (1 - (1 - Math.abs(prog)) * 0.06);
    camera.position.set(
      target.x + dist * Math.sin(az) * Math.cos(el),
      target.y + dist * Math.sin(el),
      target.z + dist * Math.cos(az) * Math.cos(el),
    );
    camera.lookAt(target);
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    aspect = w / h;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  let visible = false, raf = 0, last = 0, clock = 0;
  function render() {
    placeCamera(clock);
    renderer.render(scene, camera);
  }
  function tick(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    phase += dt;
    const total = HOLD + duration(idx, nextIdx);
    if (phase >= total) { phase -= total; idx = nextIdx; nextIdx = (idx + 1) % entries.length; }
    frameDesign();
    render();
    raf = requestAnimationFrame(tick);
  }
  function start() {
    if (reduced) { frameDesign(); render(); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }

  new ResizeObserver(() => { resize(); if (reduced || !raf) { frameDesign(); render(); } }).observe(stage);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); }, { rootMargin: '100px' }).observe(stage);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && visible) start(); });
  addEventListener('scroll', () => { if (visible && reduced) render(); }, { passive: true });

  // Jump straight to a style from the buttons under the stage.
  stage.parentElement.querySelectorAll('[data-show-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const want = btn.dataset.showStyle;
      if (phase >= HOLD) return;              // already changing
      if (entries[idx].style === want) return; // already showing it
      const after = entries.findIndex((e, i) => i > idx && e.style === want);
      nextIdx = after >= 0 ? after : entries.findIndex((e) => e.style === want);
      phase = HOLD;                           // start the transition now
      if (reduced) { idx = nextIdx; nextIdx = (idx + 1) % entries.length; phase = 0; frameDesign(); render(); }
    });
  });

  resize();
  frameDesign();
  render();
}

const stage = document.querySelector('[data-showcase]');
if (stage) mountShowcase(stage);

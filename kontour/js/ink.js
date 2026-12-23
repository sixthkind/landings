// Pen-on-paper: every [data-ink] element is redrawn with a single-stroke font and
// "written" stroke by stroke as a reading line moves down the page with scroll.
// Adapted from the hew.me pen engine, with parametric sketches of the Kontour designs:
//   data-ink-shape="field"   strip art cut lines (the curvy-line motif)
//   data-ink-shape="grid"    an egg-crate grid sketched in oblique view
//   data-ink-shape="ribbon"  a bundle of flowing lines that runs between sections
import { designField } from './patterns.js';

const root = document.documentElement;
const SVGNS = 'http://www.w3.org/2000/svg';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TAU = Math.PI * 2;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const range = (v, a, b) => clamp((v - a) / (b - a));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const smooth = (t) => t * t * (3 - 2 * t);
const el = (tag, attrs = {}) => {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
// Small seeded RNG so the hand-drawn wobble is the same on every load.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const hash = (str) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const pts = (list) => list.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------
const FONT_FILES = { pen: '/fonts/EMSReadability.json' };
const fonts = {};

// Stroke weight grows gently with size, like a fineliner vs. a felt tip.
const weight = (size) => 0.75 + size * 0.032;

// ---------------------------------------------------------------------------
// Builders: each returns a list of strokes { path, len (local units), w (on-screen length) }
// A stroke with `sync` starts together with the stroke before it.
// ---------------------------------------------------------------------------
function wobbleLine(x0, y0, x1, y1, amp, r) {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const n = Math.max(2, Math.ceil(len / 22));
  const nx = -dy / len, ny = dx / len;
  const phase = r() * 6.28, freq = 1 + r() * 1.5;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const edge = Math.sin(t * Math.PI); // no wobble at the ends
    const o = (Math.sin(t * Math.PI * freq + phase) * amp + (r() - 0.5) * amp * 0.5) * edge;
    d += `${i ? 'L' : 'M'}${(x0 + dx * t + nx * o).toFixed(2)} ${(y0 + dy * t + ny * o).toFixed(2)}`;
  }
  return d;
}

function measure(strokes, scale = 1) {
  for (const s of strokes) {
    s.len = s.path.getTotalLength() || 0.001;
    s.w = s.w ?? s.len * scale;
    s.path.style.strokeDasharray = `${s.len} ${s.len + 1}`;
    s.path.style.strokeDashoffset = s.len;
    s.f = 0;
  }
  return strokes;
}

function buildText(part) {
  const F = fonts[part.dataset.ink || 'pen'];
  const text = (part.dataset.text ??= part.textContent.trim());
  const cs = getComputedStyle(part);
  const size = parseFloat(cs.fontSize);
  const lh = parseFloat(cs.lineHeight) || size * 1.4;
  const wrap = part.hasAttribute('data-wrap');
  const maxW = wrap ? part.clientWidth : Infinity;

  const k = size / 1000;
  const adv = (c) => (F.g[c] ? F.g[c][0] * k : 0);
  const clean = [...text].filter((c) => c === ' ' || F.g[c]).join('').replace(/\s+/g, ' ').trim();
  const words = clean.split(' ');
  const space = adv(' ') || size * 0.3;
  const lines = [];
  let line = [], lineW = 0;
  for (const w of words) {
    const ww = [...w].reduce((s, c) => s + adv(c), 0);
    const add = line.length ? space + ww : ww;
    if (line.length && lineW + add > maxW) { lines.push(line); line = [w]; lineW = ww; }
    else { line.push(w); lineW += add; }
  }
  if (line.length) lines.push(line);

  part.textContent = '';
  const src = document.createElement('span');
  src.className = 'src';
  src.textContent = text;
  part.append(src);

  const r = rng(hash(text));
  const svg = el('svg', { class: 'ink-svg', 'aria-hidden': 'true' });
  const g = el('g', { 'stroke-width': (weight(size) / k).toFixed(2) });
  svg.append(g);
  const strokes = [];
  let width = 0;
  const center = cs.textAlign === 'center' && wrap;
  lines.forEach((ws, li) => {
    const lw = ws.reduce((s, w, wi) => s + (wi ? space : 0) + [...w].reduce((t, c) => t + adv(c), 0), 0);
    let x = center ? (maxW - lw) / 2 : 0;
    const base = li * lh + (lh - size) / 2 + size * 0.8;
    ws.forEach((w, wi) => {
      if (wi) x += space;
      for (const c of w) {
        const glyph = F.g[c];
        if (glyph[1]) {
          // a touch of hand: tiny rotation / baseline drift per letter
          const rot = (r() - 0.5) * 2.2;
          const dy = (r() - 0.5) * size * 0.025;
          const p = el('path', {
            d: glyph[1],
            transform: `translate(${x.toFixed(2)} ${(base + dy).toFixed(2)}) rotate(${rot.toFixed(2)}) scale(${k} ${-k})`,
          });
          g.append(p);
          strokes.push({ path: p, gapBefore: wi === 0 && li > 0 ? size * 0.8 : size * 0.12 });
        }
        x += adv(c);
      }
      width = Math.max(width, x);
    });
  });
  const height = lines.length * lh;
  const W = wrap ? maxW : Math.ceil(width + 2);
  svg.setAttribute('width', W);
  svg.setAttribute('height', Math.ceil(height));
  svg.setAttribute('viewBox', `0 0 ${W} ${Math.ceil(height)}`);

  // Hover underline for links (not part of the writing timeline)
  if (part.closest('a') && !part.closest('.btn') && !part.classList.contains('s') && lines.length === 1) {
    const y = (lh - size) / 2 + size * 0.98;
    const sw = el('path', {
      class: 'swoosh', pathLength: 1, 'stroke-width': weight(size) * 0.8,
      d: `M${-size * 0.05} ${y + size * 0.02} Q${width * 0.5} ${y + size * 0.1} ${width + size * 0.08} ${y - size * 0.04}`,
    });
    svg.append(sw);
  }

  part.append(svg);
  return measure(strokes, k);
}

// The Kontour mark: a few strips' worth of cut lines inside a rough square.
function buildGlyph(part) {
  const S = 64;
  const svg = el('svg', { class: 'ink-svg', viewBox: `0 0 ${S} ${S}`, width: '100%', height: '100%', 'stroke-width': 2.2 });
  const r = rng(7);
  const strokes = [];
  for (let i = 0; i < 4; i++) {
    const list = [];
    for (let j = 0; j <= 24; j++) {
      const v = j / 24;
      const x = 14 + i * 12 + 5 * Math.sin(TAU * (v * 0.9 + i * 0.13)) * Math.sin(Math.PI * v);
      list.push(i % 2 ? [x, 56 - v * 48] : [x, 8 + v * 48]);
    }
    const p = el('path', { d: pts(list) });
    svg.append(p);
    strokes.push({ path: p, gapBefore: 8 });
  }
  const frame = el('path', { d: wobbleLine(3, 3, 61, 3.5, 0.4, r) + wobbleLine(61, 3, 60.5, 61, 0.4, r) + wobbleLine(61, 61, 3, 60.5, 0.4, r) + wobbleLine(3, 61, 3.5, 3, 0.4, r), 'stroke-width': 1.4 });
  svg.append(frame);
  strokes.push({ path: frame, gapBefore: 8 });
  part.textContent = '';
  part.append(svg);
  return measure(strokes, part.clientWidth / S);
}

function buildArrow(part) {
  const r = rng(hash(part.closest('a')?.href || 'a'));
  const s = 13;
  const svg = el('svg', { class: 'ink-svg', width: s, height: s, viewBox: `0 0 ${s} ${s}`, 'stroke-width': 1.25 });
  const j = () => (r() - 0.5) * 1.2;
  const shaft = el('path', { d: `M${1.5 + j()} ${11.5 + j()} L${11.5} ${1.5}` });
  const head = el('path', { d: `M${4 + j()} ${1.5 + j() * 0.4} L11.5 1.5 L${11.5 + j() * 0.4} ${9 + j()}` });
  svg.append(shaft, head);
  part.textContent = '';
  part.append(svg);
  return measure([{ path: shaft, gapBefore: 10 }, { path: head, gapBefore: 4 }]);
}

function buildRule(part) {
  const W = part.clientWidth, H = 8;
  const r = rng(hash(part.dataset.seed || part.closest('a')?.href || 'rule'));
  const svg = el('svg', { class: 'ink-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'stroke-width': 1 });
  const p = el('path', { d: wobbleLine(r() * 4, 4 + (r() - 0.5), W - r() * 6, 4 + (r() - 0.5), 0.9, r) });
  svg.append(p);
  part.textContent = '';
  part.append(svg);
  // Rules are long; write them a little faster than letters.
  return measure([{ path: p, gapBefore: 14, w: W * 0.5 }]);
}

// Line icons (24×24, single strokes so the pen can draw them).
// Mail is adapted from Feather Icons (MIT); the rest are drawn for this page.
const ICONS = {
  mail: [
    'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
    'M22 7l-10 7L2 7',
  ],
  design: [
    'M2.5 20.5c2.5-1.2 3.5 1 6 0s3-2.5 5-2',
    'M15.5 3.5l5 5L10 19H5v-5z',
    'M13 6l5 5',
  ],
  kit: [
    'M3 7.5l9-4.5 9 4.5v9l-9 4.5-9-4.5z',
    'M3 7.5l9 4.5 9-4.5',
    'M12 12v9',
    'M7.5 5.2l9 4.6',
  ],
  assemble: [
    'M2 8.5h20', 'M2 15.5h20',
    'M8.5 2v20', 'M15.5 2v20',
  ],
  hang: [
    'M12 1.5v3',
    'M12 4.5L5 9.5', 'M12 4.5l7 5',
    'M3 9.5h18v12H3z',
    'M6.5 18.5c2-4 3.5 1 5.5-1.5s3.5-1 5.5-3',
  ],
};

function buildIcon(part) {
  const svg = el('svg', { class: 'ink-svg', viewBox: '0 0 24 24', width: '100%', height: '100%', 'stroke-width': 1.4 });
  part.textContent = '';
  part.append(svg);
  const scale = part.clientWidth / 24;
  const strokes = (ICONS[part.dataset.icon] || []).map((d) => {
    const p = el('path', { d });
    svg.append(p);
    return { path: p, gapBefore: 6 };
  });
  return measure(strokes, scale);
}

let maskId = 0;
// A thick pen zig-zagging down a rectangle, like shading it in. Used as a mask over a photo.
function scribblePath(x0, y0, W, H, r) {
  const sw = Math.max(34, W * 0.11);
  let y = y0 - sw * 0.3, left = true;
  let d = `M${x0 - sw} ${y}`;
  while (y < y0 + H + sw) {
    y += sw * 0.4;
    d += ` L${(left ? x0 + W + sw * 0.6 + r() * 14 : x0 - sw * 0.6 - r() * 14).toFixed(1)} ${(y + (r() - 0.5) * sw * 0.3).toFixed(1)}`;
    left = !left;
  }
  return { d, sw };
}

function roughRect(x, y, W, H, r, o = 3, amp = 0.7) {
  return [
    wobbleLine(x - o, y, x + W + o, y + 0.5, amp, r),
    wobbleLine(x + W, y - o, x + W - 0.5, y + H + o, amp, r),
    wobbleLine(x + W + o, y + H, x - o, y + H - 0.5, amp, r),
    wobbleLine(x, y + H + o, x + 0.5, y - o, amp, r),
  ].join(' ');
}

// A rough pen box around a button; `data-fill` washes the inside in as the box closes.
function buildFrame(part) {
  const W = part.clientWidth, H = part.clientHeight;
  const r = rng(hash(part.parentElement?.textContent || 'frame'));
  const svg = el('svg', { class: 'ink-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  const fill = el('rect', { class: 'fill', x: 1, y: 1, width: W - 2, height: H - 2, rx: 2, opacity: 0 });
  const outline = el('path', { d: roughRect(1.5, 1.5, W - 3, H - 3, r, 4, 0.8), 'stroke-width': 1.3 });
  if (part.hasAttribute('data-fill')) svg.append(fill);
  svg.append(outline);
  part.textContent = '';
  part.append(svg);
  return measure([{
    path: outline, gapBefore: 10, w: (W + H) * 2 * 0.45,
    onProgress: (f) => fill.setAttribute('opacity', smooth(range(f, 0.5, 1)).toFixed(3)),
  }]);
}

// A polaroid: the pen outlines the card (which fills in white as it goes),
// then shades the square photo in.
function buildPolaroid(part) {
  const W = part.clientWidth;
  const H = Math.round(W * 107 / 88);           // real polaroid proportions
  const side = W * 0.051, top = W * 0.068, S = W - side * 2;
  const r = rng(hash(part.dataset.src));
  const id = `scribble-${maskId++}`;
  if (part.dataset.alt == null) part.dataset.alt = part.querySelector('img')?.alt || '';
  part.setAttribute('role', 'img');
  part.setAttribute('aria-label', part.dataset.alt);

  const svg = el('svg', { class: 'ink-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
  const card = el('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff', stroke: 'none', opacity: 0 });
  const outline = el('path', { d: roughRect(0, 0, W, H, r), 'stroke-width': 1 });

  const sc = scribblePath(side, top, S, S, r);
  const defs = el('defs');
  const mask = el('mask', { id, maskUnits: 'userSpaceOnUse', x: side, y: top, width: S, height: S });
  const scrib = el('path', { d: sc.d, stroke: '#fff', 'stroke-width': sc.sw });
  mask.append(scrib);
  defs.append(mask);
  const img = el('image', { href: part.dataset.src, x: side, y: top, width: S, height: S, preserveAspectRatio: 'xMidYMid slice', mask: `url(#${id})` });

  svg.append(defs, card, img, outline);

  // Caption written on the white strip, like marker on a real polaroid.
  const caption = part.dataset.caption;
  const capG = el('g');
  const capStrokes = [];
  let k = 1;
  if (caption && fonts.pen) {
    const F = fonts.pen;
    const size = W * 0.085;
    k = size / 1000;
    const adv = (c) => (F.g[c] ? F.g[c][0] * k : size * 0.3);
    const width = [...caption].reduce((t, c) => t + adv(c), 0);
    const stripTop = top + S, stripH = H - stripTop;
    const base = stripTop + stripH * 0.5 + size * 0.36;
    capG.setAttribute('stroke-width', (weight(size) * 1.25 / k).toFixed(2));
    capG.setAttribute('transform', `rotate(${((r() - 0.5) * 3).toFixed(2)} ${W / 2} ${base})`);
    // Side cards are partly under the centre one, so their captions lean to the visible edge.
    const align = part.dataset.captionAlign;
    let x = align === 'start' ? side + size * 0.4 : align === 'end' ? W - side - size * 0.4 - width : (W - width) / 2;
    for (const c of caption) {
      const glyph = F.g[c];
      if (glyph && glyph[1]) {
        const p = el('path', {
          d: glyph[1],
          transform: `translate(${x.toFixed(2)} ${(base + (r() - 0.5) * size * 0.04).toFixed(2)}) rotate(${((r() - 0.5) * 3).toFixed(2)}) scale(${k} ${-k})`,
        });
        capG.append(p);
        capStrokes.push({ path: p, gapBefore: size * 0.15 });
      }
      x += adv(c);
    }
    svg.append(capG);
    part.setAttribute('aria-label', `${part.dataset.alt}. Caption: ${caption}`);
  }

  part.textContent = '';
  part.append(svg);
  const strokes = measure([
    { path: outline, gapBefore: 30, w: (W + H) * 2 * 0.4, onProgress: (f) => card.setAttribute('opacity', smooth(f).toFixed(3)) },
    { path: scrib, gapBefore: 10, w: S * 2.4 },
  ]);
  return strokes.concat(measure(capStrokes, k));
}

// ---------------------------------------------------------------------------
// Parametric sketches
// ---------------------------------------------------------------------------
const num = (v, d) => (v == null || v === '' ? d : +v);

function sketchSvg(part, W, H, sw) {
  const svg = el('svg', { class: 'ink-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true', 'stroke-width': sw });
  part.textContent = '';
  part.append(svg);
  return svg;
}

// Strip art cut lines: the sheet is cut along curves x_i(v) = i·pitch + amp·d(u_i, v).
// This is literally the cutting template, and the curvy-line motif of the brand.
function buildField(part) {
  const W = part.clientWidth, H = part.clientHeight;
  if (!W || !H) return [];
  const N = Math.max(4, Math.round(Math.min(num(part.dataset.lines, W / 16), W / 10))); // thinner on small screens
  const sync = part.hasAttribute('data-sync');
  const pitch0 = W / N;
  const amp = pitch0 * num(part.dataset.amp, 1.1);
  const pad = part.hasAttribute('data-bleed') ? 0 : amp;
  const pitch = (W - pad * 2) / N;
  const f = designField(part.dataset.design, { n: N, aspect: W / H });
  const M = Math.max(30, Math.round(H / 7));
  const svg = sketchSvg(part, W, H, num(part.dataset.weight, 1));
  const strokes = [];
  // Like the real template, neighbouring cuts never cross: every strip keeps a minimum width.
  const minGap = pitch * 0.3;
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const list = [];
    for (let j = 0; j <= M; j++) {
      const v = j / M;
      let x = pad + i * pitch + amp * f(u, 1 - v);
      if (prev) x = Math.max(x, prev[j] + minGap);
      list.push([x, v * H]);
    }
    prev = list.map((q) => q[0]);
    if (!sync && i % 2) list.reverse(); // the pen goes up and down, not back to the top every time
    const p = el('path', { d: pts(list) });
    svg.append(p);
    strokes.push(sync
      ? { path: p, gapBefore: 0, sync: i > 0, w: H * 0.85 }
      : { path: p, gapBefore: 4, w: H * num(part.dataset.speed, 0.28) });
  }
  return measure(strokes);
}

// An egg-crate grid in oblique view: each rib is drawn as its back corner, front profile
// and other back corner; rows first, then columns slotted through them.
function buildGrid(part) {
  const W = part.clientWidth, H = part.clientHeight;
  if (!W || !H) return [];
  const R = Math.round(num(part.dataset.ribs, 9));
  const f = designField(part.dataset.design, { n: R, aspect: 1 });
  // Seen from a little below and to the side: relief lifts the ribs mostly upwards on screen,
  // so rows read as waves and columns as the slotted crossings.
  const depth = num(part.dataset.depth, 0.16);
  const ox = W * depth * 0.3, oy = H * depth;
  const pad = Math.min(W, H) * 0.03;
  const Wp = W - ox - pad * 2, Hp = H - oy - pad * 2;
  const proj = (x, y, z) => [pad + x * Wp + z * ox, pad + oy + (1 - y) * Hp - z * oy];
  const zAt = (x, y) => 0.3 + 0.7 * (f(x, y) + 1) / 2;
  const M = 48;
  const svg = sketchSvg(part, W, H, num(part.dataset.weight, 1));
  const strokes = [];
  const rib = (at) => {
    const list = [at(0, 0)];
    for (let j = 0; j <= M; j++) list.push(at(j / M, 1));
    list.push(at(1, 0));
    const p = el('path', { d: pts(list) });
    svg.append(p);
    strokes.push({ path: p, gapBefore: 6 });
  };
  for (let r = R - 1; r >= 0; r--) {
    const y = (r + 0.5) / R;
    rib((x, top) => proj(x, y, top ? zAt(x, y) : 0));
  }
  for (let c = 0; c < R; c++) {
    const x = (c + 0.5) / R;
    rib((y, top) => proj(x, y, top ? zAt(x, y) : 0));
  }
  return measure(strokes, num(part.dataset.speed, 0.3));
}

// A bundle of flowing lines that meanders down the page between sections.
function buildRibbon(part) {
  const W = part.clientWidth, H = part.clientHeight;
  if (!W || !H) return [];
  const L = Math.round(num(part.dataset.lines, 7));
  const gap = num(part.dataset.gap, 11);
  const swing = num(part.dataset.swing, 0.36);
  const phase = num(part.dataset.phase, 0);
  const f = designField(part.dataset.design, { n: L, aspect: 1 });
  const M = Math.max(40, Math.round(H / 8));
  const svg = sketchSvg(part, W, H, num(part.dataset.weight, 1));
  const strokes = [];
  for (let k = 0; k < L; k++) {
    const list = [];
    for (let j = 0; j <= M; j++) {
      const v = j / M;
      const cx = W * (0.5 + swing * Math.sin(TAU * (0.6 * v + phase)) + 0.05 * Math.sin(TAU * (2.2 * v + phase * 3)));
      const spread = 1 + 0.9 * f(k / L, v);
      list.push([cx + (k - (L - 1) / 2) * gap * spread, v * H]);
    }
    const p = el('path', { d: pts(list) });
    svg.append(p);
    strokes.push({ path: p, gapBefore: 0, sync: k > 0, w: H * 0.9 });
  }
  return measure(strokes);
}

const SHAPES = {
  glyph: buildGlyph, arrow: buildArrow, rule: buildRule, polaroid: buildPolaroid, icon: buildIcon,
  frame: buildFrame, field: buildField, grid: buildGrid, ribbon: buildRibbon,
};

// ---------------------------------------------------------------------------
// Groups: a group is written as one continuous sequence of strokes.
// ---------------------------------------------------------------------------
let groups = [];

function collectGroups() {
  const parts = [...document.querySelectorAll('[data-ink], [data-ink-shape]')];
  const byGroup = new Map();
  for (const p of parts) {
    const g = p.closest('[data-ink-group]') || p;
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(p);
  }
  return [...byGroup.entries()].map(([node, ps]) => ({ node, parts: ps }));
}

function timeline(strokes) {
  let t = 0, prev = null;
  for (const s of strokes) {
    if (s.sync && prev) s.start = prev.start;
    else { t += s.gapBefore || 0; s.start = t; }
    t = Math.max(t, s.start + s.w);
    prev = s;
  }
  return t;
}

function build() {
  const list = collectGroups();
  // Frames are sized from the pen text they surround, so build them last.
  const built = new Map();
  const make = (p) => built.set(p, p.dataset.inkShape ? SHAPES[p.dataset.inkShape](p) : buildText(p));
  // Without the pen font, text stays as plain text, but the sketches are still drawn.
  const all = list.flatMap((g) => g.parts).filter((p) => fonts.pen || (p.dataset.inkShape && p.dataset.inkShape !== 'frame'));
  all.filter((p) => p.dataset.inkShape !== 'frame').forEach(make);
  all.filter((p) => p.dataset.inkShape === 'frame').forEach(make);
  groups = list.map(({ node, parts }) => {
    const strokes = parts.flatMap((p) => built.get(p) || []);
    const pace = parseFloat(node.dataset.inkPace) || 1;
    return { node, strokes, total: timeline(strokes), pace, top: 0, height: 0, p: -1 };
  });
  layout();
}

function layout() {
  for (const g of groups) {
    const r = g.node.getBoundingClientRect();
    g.top = r.top + scrollY;
    g.height = r.height;
  }
  for (const g of groups) g.p = -1; // force redraw
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------
const nib = document.querySelector('.nib');
const INTRO_SPEED = 300; // px of page per second for the first screen
let t0 = performance.now();
let lineS = -200;
let scrolled = false;

function targetLine(now) {
  if (reduced) return 1e9;
  const vh = innerHeight;
  const maxScroll = Math.max(0, root.scrollHeight - vh);
  // Reading line sits low in the viewport; near the end of the page it sweeps
  // past the bottom so the last things still get finished.
  const end = smooth(range(scrollY, maxScroll - vh * 0.45, maxScroll + 1));
  const scrollLine = scrollY + vh * 0.85 + end * vh * 0.9;
  // On load the first screen writes itself at a steady pace; once you start
  // scrolling, the writing simply follows the scroll position.
  if (scrollY > 0) scrolled = true;
  if (scrolled) return scrollLine;
  const introLine = ((now - t0) / 1000) * INTRO_SPEED - 40;
  return Math.min(scrollLine, introLine);
}

function draw(line) {
  let tip = null;
  for (const g of groups) {
    // Pace: the group is written while the line travels its height plus a run-out.
    const span = (g.height + 140) * g.pace;
    const p = clamp((line - g.top) / span);
    if (p === g.p) continue;
    g.p = p;
    const ink = p * g.total;
    for (const s of g.strokes) {
      const f = clamp((ink - s.start) / s.w);
      if (f !== s.f) {
        s.f = f;
        s.path.style.strokeDashoffset = (s.len * (1 - f)).toFixed(2);
        s.onProgress?.(f);
      }
      if (f > 0 && f < 1) tip = s;
    }
  }
  return tip;
}

function placeNib(s) {
  if (!s || reduced) { nib.classList.remove('on'); return; }
  const pt = s.path.getPointAtLength(s.len * s.f);
  const m = s.path.getScreenCTM();
  if (!m) return;
  const q = new DOMPoint(pt.x, pt.y).matrixTransform(m);
  nib.style.transform = `translate(${q.x}px, ${q.y}px)`;
  if (s.path !== placeNib.last) { // ink colour follows whatever is being written
    placeNib.last = s.path;
    nib.style.backgroundColor = getComputedStyle(s.path).stroke;
  }
  nib.classList.add('on');
}

let running = false, last = 0;
function wake() {
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(tick);
}
function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const target = targetLine(now);
  lineS = reduced ? target : damp(lineS, target, 5, dt);
  const tip = draw(lineS);
  placeNib(tip);
  const introRunning = (now - t0) / 1000 * INTRO_SPEED < scrollY + innerHeight * 2;
  if (Math.abs(target - lineS) > 0.5 || introRunning) requestAnimationFrame(tick);
  else { running = false; if (!tip) nib.classList.remove('on'); }
}

// ---------------------------------------------------------------------------
// Live labels: [data-ink-live] text is rewritten on a 'kontour:design' event,
// on its own short timeline rather than the scroll line.
// ---------------------------------------------------------------------------
function rewrite(part, text) {
  if (!fonts.pen) { part.textContent = text; return; }
  part.dataset.text = text;
  const strokes = buildText(part);
  const total = timeline(strokes);
  if (reduced) { for (const s of strokes) s.path.style.strokeDashoffset = 0; return; }
  const start = performance.now(), dur = 700 + total * 2;
  const step = (now) => {
    const ink = clamp((now - start) / dur) * total;
    for (const s of strokes) s.path.style.strokeDashoffset = (s.len * (1 - clamp((ink - s.start) / s.w))).toFixed(2);
    if (ink < total) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
let lastLabel = null;
addEventListener('kontour:design', (e) => {
  lastLabel = e.detail.label;
  for (const part of document.querySelectorAll('[data-ink-live]')) rewrite(part, lastLabel);
});

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
// Other scripts can add or change ink elements (e.g. the gallery's no-WebGL sketches).
let booted = null;
addEventListener('kontour:rebuild', () => {
  if (!booted) return; // boot() builds everything anyway
  build();
  if (booted === 'failed') draw(1e9); else wake();
});

async function boot() {
  try {
    await Promise.all(Object.entries(FONT_FILES).map(async ([k, url]) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(url);
      fonts[k] = await res.json();
    }));
  } catch (e) {
    root.classList.add('ink-failed'); // plain text stays visible
    booted = 'failed';
    build();
    draw(1e9); // sketches appear fully drawn
    addEventListener('load', () => { build(); draw(1e9); });
    return;
  }
  booted = 'ok';
  build();
  root.classList.add('ink-ready');
  for (const part of document.querySelectorAll('[data-ink-live]')) rewrite(part, lastLabel || part.textContent.trim());
  t0 = performance.now();
  addEventListener('scroll', wake, { passive: true });
  let lastW = innerWidth;
  addEventListener('resize', () => {
    clearTimeout(boot.rt);
    boot.rt = setTimeout(() => {
      if (innerWidth !== lastW) { lastW = innerWidth; build(); } else layout();
      wake();
    }, 150);
  });
  addEventListener('load', () => { layout(); wake(); });
  wake();
}
boot();

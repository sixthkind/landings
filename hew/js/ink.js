// Pen-on-paper: every [data-ink] element is redrawn with a single-stroke font and
// "written" stroke by stroke as a reading line moves down the page with scroll.

const root = document.documentElement;
const SVGNS = 'http://www.w3.org/2000/svg';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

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

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------
const FONT_FILES = { pen: '/fonts/EMSReadability.json' };
const fonts = {};

// Stroke weight grows gently with size, like a fineliner vs. a felt tip.
const weight = (size) => 0.75 + size * 0.032;

// ---------------------------------------------------------------------------
// Builders: each returns a list of strokes { path, len (local units), w (on-screen length) }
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
  const kind = part.dataset.ink;
  const F = fonts[kind];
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
  lines.forEach((ws, li) => {
    let x = 0;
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
          strokes.push({ path: p, gapBefore: wi === 0 && x === 0 && li > 0 ? size * 0.8 : size * 0.12 });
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
  if (part.closest('a') && !part.classList.contains('s') && lines.length === 1) {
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

function buildGlyph(part) {
  const svg = el('svg', { class: 'ink-svg', viewBox: '0 0 1024 1024', width: '100%', height: '100%', 'stroke-width': 30 });
  const ds = [
    'M330 158 C378 122 432 104 480 132 C505 150 510 200 510 245 L510 795 C512 880 600 920 682 858',
    'M436 432 L586 432',
    'M428 568 L656 568',
  ];
  part.textContent = '';
  part.append(svg);
  const scale = part.clientWidth / 1024;
  const strokes = ds.map((d) => { const p = el('path', { d }); svg.append(p); return { path: p, gapBefore: 30 }; });
  return measure(strokes, scale);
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
  const r = rng(hash(part.closest('a')?.href || 'rule'));
  const svg = el('svg', { class: 'ink-svg', width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'stroke-width': 1 });
  const p = el('path', { d: wobbleLine(r() * 4, 4 + (r() - 0.5), W - r() * 6, 4 + (r() - 0.5), 0.9, r) });
  svg.append(p);
  part.textContent = '';
  part.append(svg);
  // Rules are long; write them a little faster than letters.
  return measure([{ path: p, gapBefore: 14, w: W * 0.5 }]);
}

// Line icons (24×24, single strokes so the pen can draw them).
// Github, LinkedIn and mail are adapted from Feather Icons (MIT); SoundCloud is drawn for this page.
const ICONS = {
  github: [
    'M9 19c-5 1.5-5-2.5-7-3',
    'M16 22v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22',
  ],
  linkedin: [
    'M2 9h4v12H2z',
    'M4 2a2 2 0 1 0 0 4a2 2 0 1 0 0-4',
    'M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z',
  ],
  mail: [
    'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z',
    'M22 7l-10 7L2 7',
  ],
  soundcloud: [
    'M2 16v-2.5', 'M5 16v-5', 'M8 16v-6.5', 'M11 16V8',
    'M14 16.5V7.6a5.2 5.2 0 0 1 5.7 3.9A2.6 2.6 0 1 1 20.4 16.5H14',
  ],
};

function buildIcon(part) {
  const svg = el('svg', { class: 'ink-svg', viewBox: '0 0 24 24', width: '100%', height: '100%', 'stroke-width': 1.5 });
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

function roughRect(x, y, W, H, r, o = 3) {
  return [
    wobbleLine(x - o, y, x + W + o, y + 0.5, 0.7, r),
    wobbleLine(x + W, y - o, x + W - 0.5, y + H + o, 0.7, r),
    wobbleLine(x + W + o, y + H, x - o, y + H - 0.5, 0.7, r),
    wobbleLine(x, y + H + o, x + 0.5, y - o, 0.7, r),
  ].join(' ');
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

const SHAPES = { glyph: buildGlyph, arrow: buildArrow, rule: buildRule, polaroid: buildPolaroid, icon: buildIcon };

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

function build() {
  const list = collectGroups();
  groups = list.map(({ node, parts }) => {
    const strokes = [];
    for (const p of parts) {
      const s = p.dataset.inkShape ? SHAPES[p.dataset.inkShape](p) : buildText(p);
      strokes.push(...s);
    }
    let t = 0;
    for (const s of strokes) { t += s.gapBefore || 0; s.start = t; t += s.w; }
    return { node, strokes, total: t, top: 0, height: 0, p: -1 };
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
const INTRO_SPEED = 260; // px of page per second for the first screen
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
  const scrollLine = scrollY + vh * 0.8 + end * vh * 0.9;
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
    const span = g.height + 140;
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
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  try {
    await Promise.all(Object.entries(FONT_FILES).map(async ([k, url]) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(url);
      fonts[k] = await res.json();
    }));
  } catch (e) {
    root.classList.add('ink-failed'); // plain text stays visible
    return;
  }
  build();
  root.classList.add('ink-ready');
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

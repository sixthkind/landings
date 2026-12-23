// Parametric relief patterns, ported from the Kontour editor (stripart/src/core/patterns).
// The 2D sketches and the 3D model both sample these, so they always agree.

const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Perlin noise (seeded gradient noise, fBm and domain warp)
// ---------------------------------------------------------------------------
const GRADS = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * TAU;
  return [Math.cos(a), Math.sin(a)];
});
const permCache = new Map();

function perm(seed) {
  const key = Math.round(seed) | 0;
  let p = permCache.get(key);
  if (p) return p;
  let s = (key * 2654435761) >>> 0 || 1;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const base = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [base[i], base[j]] = [base[j], base[i]];
  }
  p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];
  permCache.set(key, p);
  return p;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

function perlin2(x, y, seed) {
  const p = perm(seed);
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const X = xi & 255, Y = yi & 255;
  const dot = (h, dx, dy) => { const g = GRADS[h & 15]; return g[0] * dx + g[1] * dy; };
  const aa = dot(p[p[X] + Y], xf, yf);
  const ba = dot(p[p[X + 1] + Y], xf - 1, yf);
  const ab = dot(p[p[X] + Y + 1], xf, yf - 1);
  const bb = dot(p[p[X + 1] + Y + 1], xf - 1, yf - 1);
  const u = fade(xf), v = fade(yf);
  const top = aa + (ba - aa) * u;
  const bot = ab + (bb - ab) * u;
  return (top + (bot - top) * v) * Math.SQRT2;
}

function perlinFbm(x, y, seed, octaves, roughness) {
  const oct = Math.max(1, Math.min(8, Math.round(octaves)));
  const pers = Math.min(0.95, Math.max(0.05, roughness));
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * perlin2(x * freq + o * 19.19, y * freq + o * 7.77, seed + o * 101);
    norm += amp; amp *= pers; freq *= 2;
  }
  return sum / norm;
}

function warpedPerlin(x, y, seed, octaves, roughness, warp) {
  if (warp <= 0) return perlinFbm(x, y, seed, octaves, roughness);
  const qx = perlinFbm(x + 5.2, y + 1.3, seed + 11, 3, 0.5);
  const qy = perlinFbm(x + 1.7, y + 9.2, seed + 23, 3, 0.5);
  return perlinFbm(x + warp * qx, y + warp * qy, seed, octaves, roughness);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
function tri(x) { const f = x - Math.floor(x); return 1 - 4 * Math.abs(f - 0.5); }
function softTri(x) { return Math.asin(-0.7 * Math.cos(TAU * x)) / Math.asin(0.7); }
function roundDist(dx, dy) { return Math.sqrt(dx * dx + dy * dy + 0.0016) - 0.04; }
function skewWave(x, a) { const th = TAU * x; return Math.atan2(a * Math.sin(th), 1 - a * Math.cos(th)) / Math.asin(a); }
function hash(ix, iy, seed) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------
export const LABELS = {
  wave: 'Travelling wave',
  standing: 'Standing wave',
  ripple: 'Ripple',
  perlin: 'Perlin noise',
  flow: 'Flowing waves',
  chirp: 'Accelerating twist',
  diamond: 'Diamond lattice',
  dunes: 'Sand dunes',
  spiral: 'Spiral',
  interference: 'Interference',
  raindrops: 'Raindrops',
  chevron: 'Chevron',
};

export const DEFAULTS = {
  frequency: 2, phaseStep: 0.02, across: 1, falloff: 1.5, cx: 0.5, cy: 0.5,
  seed: 1, octaves: 3, roughness: 0.45, warp: 1.2, count: 5,
};

/**
 * Relief displacement in [-1, 1].
 * u: 0..1 across the piece (strip index direction), v: 0..1 along the strips.
 * ctx.n is the strip count (the phase step works per strip), ctx.aspect is width / height.
 */
export function displacement(name, params, u, v, ctx = {}) {
  const p = { ...DEFAULTS, ...params };
  const n = ctx.n ?? 48;
  const aspect = ctx.aspect ?? 1;
  const i = u * n;
  switch (name) {
    case 'wave':
      return Math.sin(TAU * (p.frequency * v + p.phaseStep * i));
    case 'standing':
      return Math.sin(TAU * p.frequency * v) * Math.cos(TAU * (p.across * u + p.phaseStep * i));
    case 'ripple': {
      const r = Math.hypot((u - p.cx) * aspect, v - p.cy);
      return Math.sin(TAU * (p.frequency * r - p.phaseStep * i)) * Math.exp(-p.falloff * r);
    }
    case 'perlin': {
      const x = u * Math.max(0.05, p.across) * 2;
      const y = v * Math.max(0.05, p.frequency) + p.phaseStep * i;
      return Math.tanh(2.6 * warpedPerlin(x, y, p.seed, p.octaves, p.roughness, p.warp));
    }
    case 'flow': {
      const x = u * Math.max(0.05, p.across);
      const y = v * Math.max(0.05, p.frequency) * 0.5;
      const bend = warpedPerlin(x, y, p.seed, p.octaves, p.roughness, p.warp * 0.5);
      return Math.sin(TAU * (p.frequency * v + p.phaseStep * i + p.warp * 0.6 * bend));
    }
    case 'chirp':
      return Math.sin(TAU * (p.frequency * v + p.phaseStep * i * (0.25 + (1.5 * i) / Math.max(1, n))));
    case 'diamond':
      return 0.5 * (tri(p.frequency * v + p.phaseStep * i) + tri(p.frequency * v - p.phaseStep * i));
    case 'dunes': {
      const x = u * Math.max(0.05, p.across);
      const y = v * Math.max(0.05, p.frequency) * 0.5;
      const bend = warpedPerlin(x, y, p.seed, p.octaves, p.roughness, 0.6);
      const a = clamp(0.35 + 0.1 * p.warp, 0.2, 0.8);
      return skewWave(p.frequency * v + p.phaseStep * i + p.warp * 0.4 * bend, a);
    }
    case 'spiral': {
      const dx = (u - p.cx) * aspect, dy = v - p.cy;
      const r = Math.hypot(dx, dy);
      const arms = Math.max(1, Math.round(p.across));
      const core = 1 - Math.exp(-((r / 0.06) ** 2));
      return Math.sin(arms * Math.atan2(dy, dx) + TAU * (p.frequency * r - p.phaseStep * i)) * core * Math.exp(-p.falloff * r);
    }
    case 'interference': {
      const ring = (sx) => {
        const r = roundDist((u - sx) * aspect, v - p.cy);
        return Math.sin(TAU * (1.5 * p.frequency * r - p.phaseStep * i)) * Math.exp(-p.falloff * r);
      };
      const half = (0.25 * p.across) / Math.max(0.1, aspect);
      return Math.tanh(1.1 * (ring(p.cx - half) + ring(p.cx + half))) / Math.tanh(2.2);
    }
    case 'raindrops': {
      const seed = Math.round(p.seed);
      const drops = clamp(Math.round(p.count), 1, 12);
      let sum = 0;
      for (let k = 0; k < drops; k++) {
        const sx = 0.1 + 0.8 * hash(k, 1, seed);
        const sy = 0.1 + 0.8 * hash(k, 2, seed);
        const size = 0.5 + hash(k, 3, seed);
        const r = roundDist((u - sx) * aspect, v - sy);
        sum += size * Math.sin(TAU * (2 * p.frequency * r - hash(k, 4, seed) - p.phaseStep * i)) * Math.exp(-p.falloff * r);
      }
      return Math.tanh(sum);
    }
    case 'chevron': {
      const zig = (softTri(Math.max(1, Math.round(p.count)) * u + 0.5) + 1) / 2;
      return Math.sin(TAU * (p.frequency * v + 0.5 * p.across * zig + p.phaseStep * i));
    }
    default:
      return 0;
  }
}

/** A ready-made sampler: field(u, v) -> [-1, 1]. Results are cached on a grid for speed. */
export function sampler(name, params = {}, ctx = {}) {
  return (u, v) => displacement(name, params, u, v, ctx);
}

/** Curated designs used across the page (and in the 3D playlist). */
export const DESIGNS = {
  ripple:       { preset: 'ripple', params: { frequency: 3, phaseStep: 0, falloff: 1.2 } },
  flow:         { preset: 'flow', params: { frequency: 2, phaseStep: 0.015, across: 1.2, warp: 1.4, seed: 3 } },
  wave:         { preset: 'wave', params: { frequency: 1.5, phaseStep: 0.02 } },
  chevron:      { preset: 'chevron', params: { frequency: 1.5, across: 1, count: 3, phaseStep: 0 } },
  spiral:       { preset: 'spiral', params: { frequency: 2.5, across: 3, falloff: 1, phaseStep: 0 } },
  interference: { preset: 'interference', params: { frequency: 2.4, across: 1.4, falloff: 0.8, phaseStep: 0 } },
  dunes:        { preset: 'dunes', params: { frequency: 2.5, across: 1, warp: 1.5, seed: 5, phaseStep: 0.01 } },
  raindrops:    { preset: 'raindrops', params: { frequency: 2, count: 5, falloff: 2, seed: 7, phaseStep: 0 } },
  perlin:       { preset: 'perlin', params: { frequency: 1.4, across: 1, seed: 4, octaves: 2, roughness: 0.4, warp: 1, phaseStep: 0 } },
  standing:     { preset: 'standing', params: { frequency: 1.5, across: 1.5, phaseStep: 0 } },
  diamond:      { preset: 'diamond', params: { frequency: 2, phaseStep: 0.03 } },
  twist:        { preset: 'chirp', params: { frequency: 1, phaseStep: 0.04 } },
};

export function designField(key, ctx) {
  const d = DESIGNS[key] || DESIGNS.ripple;
  return sampler(d.preset, d.params, ctx);
}

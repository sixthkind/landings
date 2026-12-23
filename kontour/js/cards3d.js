// The pattern gallery: each card is a small 3D model of one design, built with the same
// engine as the showcase. One shared WebGL renderer draws every card in turn and copies
// the picture into the card's own canvas, so eight cards cost one WebGL context.
import * as THREE from 'three';
import { Blades, stripSpecs, gridSpecs, sampleHeights, paintColors, wallScene, STRIPS, RIBS } from './model3d.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// No WebGL: turn each card into the pen sketch of the same design instead.
function fallBackToSketches(cards) {
  for (const el of cards) {
    const grid = el.dataset.modelStyle === 'grid';
    el.className = 'sketch';
    el.textContent = '';
    el.dataset.inkShape = grid ? 'grid' : 'field';
    if (grid) el.dataset.ribs = '8';
    else { el.dataset.lines = '18'; el.dataset.speed = '0.2'; }
    el.setAttribute('aria-label', el.getAttribute('aria-label').replace('3D model', 'Sketch'));
  }
  dispatchEvent(new Event('kontour:rebuild'));
}

function mountCards(cards) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    fallBackToSketches(cards);
    return;
  }
  const { scene, mat } = wallScene(renderer, 1024);
  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 100);
  const target = new THREE.Vector3(0, 0, 0.35);

  const items = cards.map((el, i) => {
    const style = el.dataset.modelStyle === 'grid' ? 'grid' : 'strips';
    const blades = new Blades(style === 'grid' ? gridSpecs() : stripSpecs(), mat);
    const heights = sampleHeights(blades.specs, el.dataset.design, style === 'grid' ? RIBS : STRIPS);
    blades.update(heights, new Float32Array(blades.specs.length).fill(1));
    blades.paint(paintColors(blades.specs, el.dataset.paint || 'ember'));
    blades.mesh.visible = false;
    scene.add(blades.mesh);
    const canvas = el.querySelector('canvas');
    return { el, canvas, ctx: canvas.getContext('2d'), blades, phase: i * 0.9, visible: false, hover: 0, hoverTo: 0 };
  });

  // Every card is the same size, so the shared renderer only needs one size.
  let px = 0;
  function resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = Math.round(Math.max(...items.map((it) => it.el.clientWidth)) * dpr);
    if (!w) return;
    px = w;
    renderer.setPixelRatio(1);
    renderer.setSize(px, px, false);
    for (const it of items) { it.canvas.width = px; it.canvas.height = px; }
  }

  function draw(it, time) {
    // A slow, gentle sway; hovering swings the card further round to show the depth.
    const sway = reduced ? 0 : Math.sin(time * 0.35 + it.phase);
    const az = 0.42 * sway + 0.35 * it.hover * Math.sign(sway || 1);
    const el = 0.16 + (reduced ? 0 : 0.08 * Math.sin(time * 0.27 + it.phase * 1.7));
    const dist = 15;
    camera.position.set(dist * Math.sin(az) * Math.cos(el), dist * Math.sin(el), target.z + dist * Math.cos(az) * Math.cos(el));
    camera.lookAt(target);
    it.blades.mesh.visible = true;
    renderer.render(scene, camera);
    it.blades.mesh.visible = false;
    it.ctx.drawImage(renderer.domElement, 0, 0);
  }

  let raf = 0, last = 0, clock = 0, even = false;
  function tick(now) {
    raf = 0;
    const live = items.filter((it) => it.visible);
    if (!live.length || document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    // Draw at about 30 fps: half the cards one frame, the rest the next.
    even = !even;
    live.forEach((it, i) => {
      it.hover += (it.hoverTo - it.hover) * (1 - Math.exp(-6 * dt));
      if ((i % 2 === 0) === even) draw(it, clock);
    });
    raf = requestAnimationFrame(tick);
  }
  function start() {
    if (reduced) { for (const it of items) if (it.visible) draw(it, 0); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }

  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const it = items.find((x) => x.el === e.target);
      it.visible = e.isIntersecting;
      if (it.visible) draw(it, clock);
    }
    start();
  }, { rootMargin: '80px' });
  for (const it of items) {
    io.observe(it.el);
    it.el.addEventListener('pointerenter', () => { it.hoverTo = 1; });
    it.el.addEventListener('pointerleave', () => { it.hoverTo = 0; });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  new ResizeObserver(() => { resize(); for (const it of items) if (it.visible || reduced) draw(it, clock); }).observe(cards[0].closest('ul') || cards[0]);
  resize();
}

const cards = [...document.querySelectorAll('[data-model-style]')];
if (cards.length) mountCards(cards);

import { Quaternion, Vector3 } from 'three';
import { BOOK, PER_SIGNATURE, SIDES, TURNS, exposed, pad } from './binding';
import { createBookRenderer, type View } from './bookRenderer';
import { arrayLayout, pickSignature } from './explosion';
import { flatRenderer } from './flatRenderer';
import { FACE } from './paperTexture';
import { clamp, createTransport, createViews, ease, focusScale, followLeaf, modelScale } from './readingMotion';
import type { Journey } from './journey';
import type { Proof } from './composition';

const AUTO_SPEED = 0.185; // radians per second
const WHEEL_GAIN = 0.0015;
const identity = new Quaternion();
const controlled = (e: Event) => e.target instanceof Element && e.target.closest('[data-controls]');
export type Download = 'pages' | 'sheets' | 'json';

export function mountReader(root: HTMLElement, canvas: HTMLCanvasElement, axis: HTMLInputElement, run: Journey,
  download: (which: Download, proof: Proof, gap: number) => void) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
  const webgl = context ? createBookRenderer(canvas, run, context) : null;
  const renderer = webgl ?? flatRenderer(canvas, run);
  root.dataset.renderer = context ? '3d' : 'flat';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mm100 = Number(new URLSearchParams(location.search).get('mm100'));
  const actual = mm100 > 50 && mm100 < 2500 ? mm100 / 100 : 96 / 25.4;
  const progress = root.querySelector<HTMLInputElement>('#progress')!;
  const shadows = root.querySelector<HTMLInputElement>('#shadows')!;
  const stops = [...root.querySelectorAll<HTMLButtonElement>('[data-start]')];
  const label = root.querySelector<HTMLOutputElement>('output[for="progress"]')!;
  const separation = root.querySelector<HTMLOutputElement>('output[for="separation"]')!;
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const pages = createTransport(), modes = createViews();
  const view: View = {
    attitude: new Quaternion(), at: 0, band: 1, gap: 0, focus: 0, explosion: 0,
    panX: 0, panY: 0, scale: 1, zoom: 1, shade: 1, lifts: new Float32Array(SIDES.length * BOOK.signatures),
    width: innerWidth, height: innerHeight, grid: false, proof: 'white',
  };
  const pose = new Quaternion(), spin = new Quaternion(), direction = new Vector3();
  const phase = Math.random() * Math.PI * 2;
  let auto = !!context && !reduced, elapsed = 0;
  let zoom = 1, fullSize = false;
  let shiftX = 0, shiftY = 0, panX = 0, panY = 0;
  let focusX = 0, destinationX = 0, opening = true, reverse = false;
  let followFrom = 0, followStart = 0;
  let hover = -1, scrubbing = false;
  let drag: { id: number; x: number; y: number; pan: boolean; moved: boolean; slot: number } | undefined;
  let raf = 0, last = 0;
  const animate = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const baseScale = () => {
    const { width: w, height: h, focus, explosion } = view;
    const base = modelScale(w,h);
    return base + (focusScale(w,h) - base) * focus + (arrayLayout(w,h).scale - base) * explosion;
  };
  function frame() {
    const half = view.width * .48 / (focusScale(view.width, view.height) * zoom);
    destinationX = opening ? 0 : followLeaf(pages.target, destinationX, view.gap, half, reverse);
  }
  function follow() {
    followFrom = focusX;
    followStart = pages.at;
    frame();
  }
  function point(slot: number) {
    if (slot === hover) return;
    hover = slot;
    if (slot < 0) delete root.dataset.hover;
    else root.dataset.hover = (slot < BOOK.signatures ? 'L' : 'R') + pad(1 + slot % BOOK.signatures);
    animate();
  }
  let previous = '';
  function publish() {
    const at = Math.round(view.at);
    const state = [at, view.gap, view.grid, view.proof, pages.active, modes.mode, modes.active, fullSize, auto, shadows.checked, scrubbing].join('/');
    if (previous === state) return;
    previous = state;
    const q = Math.min(BOOK.signatures - 1, Math.floor(at / PER_SIGNATURE));
    if (!scrubbing) progress.valueAsNumber = at;
    label.value = pad(at,3) + ' / ' + TURNS;
    progress.setAttribute('aria-valuetext', `第 ${q+1} 首，已翻 ${at} 叶，共 ${TURNS} 叶`);
    stops.forEach((button, i) => button.setAttribute('aria-current', String(q === i)));
    Object.assign(root.dataset, {
      turn: at, visible: exposed(at, view.gap).map(s => s.id).join(','),
      phase: modes.active ? 'switching' : pages.active ? 'turning' : 'reading',
      mode: modes.mode, proof: view.proof, grid: view.grid, size: fullSize ? 'actual' : 'fit',
      gap: view.gap, auto, shadows: shadows.checked,
    });
  }

  function tick(time: number) {
    raf = 0;
    const dt = last ? clamp(time - last, 0, 64) : 16;
    last = time;
    let pending = false;
    const damp = (x: number, goal: number, ms: number, epsilon = .0001) => {
      if (reduced || Math.abs(goal - x) < epsilon) return goal;
      pending = true;
      return x + (goal - x) * (1 - Math.exp(-dt / ms));
    };
    if (auto) {
      elapsed += dt / 1000;
      const a = phase + elapsed * .155;
      direction.set(.58 * Math.cos(a), Math.sin(a), .32 * Math.sin(a * 1.38)).normalize();
      pose.premultiply(spin.setFromAxisAngle(direction, AUTO_SPEED * dt * .001 * ease((elapsed - .34) / 1.4))).normalize();
    }
    if (reduced || auto || view.attitude.angleTo(pose) < .001) view.attitude.copy(pose);
    else {
      view.attitude.slerp(pose, 1 - Math.exp(-dt / (drag ? 39 : 76)));
      pending = true;
    }
    const front = view.attitude.angleTo(identity) < .001 && pose.angleTo(identity) < .001;
    // Never turn a paper while the spines are separated or the model is
    // facing away. An exploded selection folds back before its page seek.
    if (pages.active && front && !modes.explosion) {
      pages.advance(dt, reduced);
      view.at = pages.at;
      view.band = pages.band;
      if (!pages.running) frame();
    }
    modes.advance(dt, reduced, front && !pages.active);
    view.focus = modes.focus;
    view.explosion = modes.explosion;
    view.shade = damp(view.shade, Number(shadows.checked), 55);
    for (let i = 0; i < view.lifts.length; i++) {
      view.lifts[i] = damp(view.lifts[i], Number(hover === i), 71);
    }
    view.zoom = damp(view.zoom, zoom, 78);
    view.scale = baseScale() * view.zoom;
    // Wait for the lift before following a landing. In a fast run keep
    // the camera still, then follow the final leaf once on release.
    if (pages.active && !pages.running && pages.target !== followStart) {
      const t = (pages.at - followStart) / (pages.target - followStart);
      focusX = followFrom + (destinationX - followFrom) * ease((t - .15) / .85);
    } else if (!pages.running) focusX = damp(focusX, destinationX, 86, .012);
    panX = damp(panX, shiftX, drag ? 34 : 74, .01);
    panY = damp(panY, shiftY, drag ? 34 : 74, .01);
    view.panX = panX - view.focus * focusX * view.scale;
    view.panY = panY;
    renderer.render(view);
    publish();
    Object.assign(canvas.dataset, {
      scale: view.scale, zoom: view.zoom, rotation: view.attitude.angleTo(identity),
      focus: view.focus, explosion: view.explosion, center: focusX * view.focus, at: view.at,
    });
    if (pending || auto || modes.active || pages.active) animate();
    else last = 0;
  }

  function freeze() {
    if (auto) pose.identity();
    auto = false;
    animate();
  }
  function faceFront() {
    freeze();
    pose.identity();
    shiftX = shiftY = 0;
    drag = undefined;
    delete root.dataset.drag;
    point(-1);
  }
  function navigate(delta: number, hold = false) {
    faceFront();
    if (modes.mode === 'exploded') modes.go('model');
    reverse = delta < 0;
    opening = false;
    pages.step(delta, hold);
    webgl?.prepareLanding(pages.at, pages.target);
    follow();
  }
  function seek(target: number, signature = false, lock = false) {
    faceFront();
    if (lock || modes.mode === 'exploded') modes.go('focus');
    reverse = false;
    opening = signature || target === 0;
    pages.seek(target);
    webgl?.prepareLanding(pages.at, pages.target);
    follow();
  }
  function releaseKey() {
    if (!pages.hold) return;
    const wasRunning = pages.running;
    pages.release();
    if (wasRunning) follow();
    animate();
  }
  function key(e: KeyboardEvent) {
    if (e.defaultPrevented || e.altKey) return;
    const code = e.code;
    if (code === 'Digit1' || code === 'Numpad1') {
      e.preventDefault();
      faceFront();
      if (modes.mode === 'exploded') modes.go('model');
      fullSize = true;
      zoom = actual / (modes.mode === 'focus' ? focusScale : modelScale)(view.width, view.height);
      frame();
      return;
    }
    if (e.metaKey || e.ctrlKey) return;
    if (code === 'ArrowRight' || code === 'ArrowLeft') {
      e.preventDefault();
      if (!e.repeat) navigate(code === 'ArrowRight' ? 1 : -1, true);
      return;
    }
    if (e.repeat) { if (code === 'Tab') e.preventDefault(); return; }
    switch (code) {
      case 'Tab':
        releaseKey();
        faceFront();
        fullSize = false;
        modes.cycle();
        break;
      case 'Escape': case 'Digit0':
        faceFront();
        releaseKey();
        modes.go('model');
        fullSize = false;
        zoom = 1;
        frame();
        break;
      case 'KeyG': view.grid = !view.grid; break;
      case 'KeyV': view.proof = view.proof === 'path' ? 'white' : 'path'; break;
      case 'KeyB': view.proof = view.proof === 'blank' ? 'white' : 'blank'; break;
      case 'KeyP': download('pages', view.proof, view.gap); break;
      case 'KeyI': download('sheets', view.proof, view.gap); break;
      case 'KeyJ': download('json', view.proof, view.gap); break;
      default: return;
    }
    e.preventDefault();
    freeze();
  }

  function pick(e: PointerEvent) {
    if (modes.mode !== 'exploded' || modes.active || controlled(e)) return -1;
    return pickSignature(e.clientX, e.clientY, view.width, view.height, view.zoom, hover);
  }
  function press(e: PointerEvent) {
    if (e.button !== 0 || controlled(e) || drag) return;
    const slot = pick(e);
    if (modes.mode === 'exploded' && slot < 0) return;
    auto = false;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: e.shiftKey, moved: false, slot };
    if (e.pointerType !== 'touch') root.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) { point(pick(e)); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx,dy) < 4) return;
    drag.moved = true;
    if (pages.active || modes.active || modes.mode !== 'model' || e.pointerType === 'touch') return;
    root.dataset.drag = 'true';
    if (drag.pan) {
      shiftX += dx;
      shiftY += dy;
    } else if (context) {
      direction.set(dy, dx, 0).normalize();
      pose.premultiply(spin.setFromAxisAngle(direction, Math.hypot(dx,dy) * .006)).normalize();
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    animate();
  }
  function release(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const { moved, slot } = drag;
    drag = undefined;
    delete root.dataset.drag;
    if (e.type !== 'pointerup' || moved) return;
    if (slot >= 0 && slot === pick(e)) seek((slot % BOOK.signatures) * PER_SIGNATURE, true, true);
    else faceFront();
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    if (controlled(e) || !e.deltaY) return;
    freeze();
    point(-1);
    const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.height : 1);
    const factor = Math.exp(clamp(-pixels * WHEEL_GAIN * (e.ctrlKey ? 5 : 1), -.55, .55));
    fullSize = false;
    zoom = clamp(zoom * factor, .24, 7);
    frame();
  }
  function distance() {
    view.gap = axis.valueAsNumber;
    axis.setAttribute('aria-valuetext', view.gap + ' mm');
    separation.value = view.gap + ' mm';
    frame();
    animate();
  }
  function resize() {
    view.width = innerWidth;
    view.height = innerHeight;
    if (fullSize) zoom = actual / baseScale();
    frame();
    animate();
  }
  root.addEventListener('pointerdown', press, options);
  root.addEventListener('pointermove', move, options);
  root.addEventListener('pointerup', release, options);
  root.addEventListener('pointercancel', release, options);
  root.addEventListener('lostpointercapture', release, options);
  root.addEventListener('pointerleave', () => point(-1), options);
  root.addEventListener('wheel', wheel, { ...options, passive: false, capture: true });
  root.addEventListener('contextmenu', e => {
    if (e.button !== 2 || controlled(e) || e.ctrlKey) return;
    e.preventDefault();
    navigate(1);
  }, options);
  axis.addEventListener('input', () => { freeze(); distance(); }, options);
  shadows.addEventListener('change', freeze, options);
  progress.addEventListener('pointerdown', () => { scrubbing = true; }, options);
  progress.addEventListener('input', () => seek(progress.valueAsNumber), options);
  const stopScrub = () => { if (scrubbing) { scrubbing = false; previous = ''; animate(); } };
  window.addEventListener('pointerup', stopScrub, options);
  window.addEventListener('pointercancel', stopScrub, options);
  for (const button of stops) button.addEventListener('click', () => seek(Number(button.dataset.start), true), options);
  window.addEventListener('keydown', key, { ...options, capture: true });
  window.addEventListener('keyup', e => {
    if (e.code === (pages.hold > 0 ? 'ArrowRight' : 'ArrowLeft')) releaseKey();
  }, options);
  window.addEventListener('blur', () => { releaseKey(); stopScrub(); }, options);
  window.addEventListener('resize', resize, options);
  canvas.addEventListener('webglcontextrestored', animate, options);
  distance();
  let warm = 0;
  void document.fonts.load(`16px ${FACE}`).then(() => {
    if (abort.signal.aborted) return;
    renderer.invalidate();
    animate();
    if (webgl) warm = window.setTimeout(() => webgl.prepare(view), 120);
  });
  return () => {
    window.clearTimeout(warm);
    cancelAnimationFrame(raf);
    abort.abort();
    renderer.dispose();
  };
}

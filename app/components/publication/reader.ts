import { BOOK, exposed, SPAN, TURNS } from './binding';
import { createBookRenderer, type View } from './bookRenderer';
import { flatRenderer } from './flatRenderer';
import { FACE } from './paperTexture';
import type { Journey } from './journey';
import type { Proof } from './composition';

const REST = { pitch: -0.42, yaw: -0.31 };
const CLOSE_MS = 2680;
const TURN_MS = 660;
const smooth = (t: number) => t * t * (3 - 2 * t);
const limit = (x: number, max = 1) => Math.max(0, Math.min(max, x));

export type Download = 'pages' | 'sheets' | 'json';
export function mountReader(root: HTMLElement, canvas: HTMLCanvasElement, axis: HTMLInputElement, run: Journey,
  download: (which: Download, proof: Proof, gap: number) => void) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
  const renderer = context ? createBookRenderer(canvas, run, context) : flatRenderer(canvas, run);
  root.dataset.renderer = context ? '3d' : 'flat';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const params = new URLSearchParams(location.search);
  const mm100 = Number(params.get('mm100'));
  const actual = mm100 > 50 && mm100 < 2500 ? mm100 / 100 : 96 / 25.4;
  let closing = !reduced;
  let start = 0, raf = 0, last = 0;
  let turns = 0, requested = 0;
  let flip: { start: number; to: number; duration: number } | undefined;
  let fullSize = false;
  let drag: { id: number; x: number; y: number; pan: boolean } | undefined;
  const target = { ...REST, panX: 0, panY: 0 };
  const view: View = {
    ...target, at: closing ? TURNS : 0, band: 1, scale: 0, gap: 0,
    width: innerWidth, height: innerHeight, grid: false, proof: 'white',
  };
  const animate = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const publish = () => {
    root.dataset.turn = String(turns);
    root.dataset.visible = exposed(turns, view.gap).map(s => s.id).join(',');
    root.dataset.phase = closing ? 'closing' : flip ? 'turning' : 'reading';
    root.dataset.proof = view.proof;
    root.dataset.grid = String(view.grid);
    root.dataset.size = fullSize ? 'actual' : 'fit';
    root.dataset.gap = String(view.gap);
  };
  function tick(time: number) {
    raf = 0;
    if (!start) start = time;
    const dt = Math.min(64, time - (last || time - 16));
    last = time;
    if (closing) {
      const u = limit((time - start - 440) / CLOSE_MS);
      view.at = TURNS * (1 - smooth(u)) ** 1.65;
      view.band = 1 + Math.min(39, view.at * 0.9, (TURNS - view.at) * 0.9);
      if (u >= 1) {
        closing = false;
        publish();
      }
    }
    if (!closing && turns !== requested && !flip) {
      // A later keystroke can queue another leaf, but must not retime the
      // one already in flight. Otherwise the paper jumps mid-arc.
      flip = { start: time, to: turns + Math.sign(requested - turns),
        duration: Math.abs(requested - turns) > 1 ? 300 : TURN_MS };
      publish();
    }
    if (flip) {
      const u = reduced ? 1 : limit((time - flip.start) / flip.duration);
      view.at = turns + (flip.to - turns) * smooth(u);
      if (u >= 1) {
        turns = flip.to;
        flip = undefined;
        publish();
      }
    }
    // Fit the whole metre when open. Never change the scale of one page
    // relative to another. Command+1 ignores all viewport fitting.
    const open = smooth(limit(view.at / 2));
    const span = SPAN + view.gap + 2 * BOOK.long * open;
    let pending = false;
    const damp = (x: number, goal: number, ms: number, epsilon: number) => {
      if (reduced || Math.abs(goal - x) < epsilon) return goal;
      pending = true;
      return x + (goal - x) * (1 - Math.exp(-dt / ms));
    };
    for (const k of ['pitch', 'yaw', 'panX', 'panY'] as const) {
      view[k] = damp(view[k], target[k], drag ? 34 : 88, 0.00012);
    }
    const depth = span * Math.abs(Math.sin(view.yaw)) + BOOK.caliper * TURNS;
    const projectedHeight = BOOK.height * Math.abs(Math.cos(view.pitch)) + depth * Math.abs(Math.sin(view.pitch));
    const fit = Math.min(view.width * 0.905 / span, view.height * 0.624 / BOOK.height,
      view.height * 0.84 / projectedHeight);
    const wanted = fullSize ? actual : fit;
    view.scale = fullSize || !view.scale || wanted < view.scale ? wanted : damp(view.scale, wanted, 68, 0.0002);
    renderer.render(view);
    canvas.dataset.scale = String(view.scale);
    canvas.dataset.rotation = [view.pitch, view.yaw].join(',');
    if (pending || closing || flip || turns !== requested) animate();
  }

  function step(delta: number) {
    if (closing) { closing = false; view.at = 0; view.band = 1; }
    requested = limit(requested + delta, TURNS);
    publish();
    animate();
  }
  function reset() {
    fullSize = false;
    Object.assign(target, REST, { panX: 0, panY: 0 });
    publish();
    animate();
  }
  function key(e: KeyboardEvent) {
    if (e.defaultPrevented || e.altKey) return;
    const code = e.code;
    if (code === 'Digit1' || code === 'Numpad1') {
      e.preventDefault();
      fullSize = true;
      Object.assign(target, { pitch: 0, yaw: 0, panX: 0, panY: 0 });
      publish();
      animate();
      return;
    }
    if (e.metaKey || e.ctrlKey) return;
    if (e.target === axis && (code === 'ArrowDown' || code === 'ArrowUp')) return;
    if (code === 'ArrowRight' || code === 'ArrowLeft') {
      e.preventDefault();
      if (!e.repeat) step(code === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (e.repeat) return;
    switch (code) {
      case 'Escape': case 'Digit0': reset(); break;
      case 'KeyG': view.grid = !view.grid; break;
      case 'KeyV': view.proof = view.proof === 'path' ? 'white' : 'path'; break;
      case 'KeyB': view.proof = view.proof === 'blank' ? 'white' : 'blank'; break;
      case 'KeyP': download('pages', view.proof, view.gap); break;
      case 'KeyI': download('sheets', view.proof, view.gap); break;
      case 'KeyJ': download('json', view.proof, view.gap); break;
      default: return;
    }
    e.preventDefault();
    publish();
    animate();
  }
  function press(e: PointerEvent) {
    if (e.button !== 0 || e.target === axis || drag || e.pointerType === 'touch') return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: e.shiftKey };
    root.setPointerCapture(e.pointerId);
    root.dataset.drag = 'true';
  }
  function move(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (drag.pan) {
      target.panX += dx;
      target.panY += dy;
    } else {
      target.pitch += dy * 0.006;
      target.yaw += dx * 0.006;
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    animate();
  }
  function release(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    drag = undefined;
    delete root.dataset.drag;
  }
  function distance() {
    view.gap = axis.valueAsNumber;
    axis.setAttribute('aria-valuetext', view.gap + ' mm');
    root.querySelector('output')!.value = view.gap + ' mm';
    publish();
    animate();
  }
  function resize() {
    view.width = innerWidth;
    view.height = innerHeight;
    animate();
  }

  const abort = new AbortController();
  const options = { signal: abort.signal };
  root.addEventListener('pointerdown', press, options);
  root.addEventListener('pointermove', move, options);
  root.addEventListener('pointerup', release, options);
  root.addEventListener('pointercancel', release, options);
  root.addEventListener('lostpointercapture', release, options);
  root.addEventListener('contextmenu', e => {
    if (e.button !== 2 || e.target === axis || e.ctrlKey) return;
    e.preventDefault();
    step(1);
  }, options);
  root.addEventListener('dblclick', e => { if (e.target !== axis) reset(); }, options);
  axis.addEventListener('input', distance, options);
  window.addEventListener('keydown', key, { ...options, capture: true });
  window.addEventListener('resize', resize, options);
  canvas.addEventListener('webglcontextrestored', animate, options);
  distance();
  void document.fonts.load(`16px ${FACE}`).then(() => {
    if (abort.signal.aborted) return;
    renderer.invalidate();
    animate();
  });
  return () => {
    cancelAnimationFrame(raf);
    abort.abort();
    renderer.dispose();
  };
}

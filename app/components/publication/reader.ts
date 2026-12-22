import { Quaternion, Vector3 } from 'three';
import { BOOK, PAGES, PER_SIGNATURE, TURNS, exposed, pad } from './binding';
import { createBookRenderer, type View } from './bookRenderer';
import { advanceFolds, advanceInk, createFoldField, foldArea, isUnfolded, PARTS, pickWing, wingCenter } from './foldLayout';
import { flatRenderer } from './flatRenderer';
import { preloadFace } from './paperTexture';
import { boundFrame, clamp, createTransport, createViews, ease, focusScale, followLeaf, modelScale,
  IDLE_MS, SPIN_ZOOM, STATIC_ZOOM, REST_ZOOM, type Mode } from './readingMotion';
import type { Journey } from './journey';
import type { Proof } from './composition';

const AUTO_SPEED = 2 * Math.PI / 32;
const WHEEL_GAIN = 0.0015;
const ROW_CROSSING_MS = 140;
const identity = new Quaternion();
const controlled = (e: Event) => e.target instanceof Element && e.target.closest('[data-controls]');

function pairReadout(root:HTMLElement,reduced:boolean) {
  const labels = ['original','mirror'].map(key=>root.querySelector<HTMLElement>(`[data-${key}]`)!);
  let previous = 0;
  return (page:number) => {
    if (page===previous) return;
    for (const [i,label] of labels.entries()) {
      label.textContent = pad(page,3);
      if (reduced || !previous) continue;
      label.getAnimations().forEach(a=>a.cancel());
      const sign = Math.sign(page-previous)*(i ? -1 : 1);
      label.animate([{ transform:`translateY(${sign*70}%)` },{ transform:'translateY(0)' }],
        { duration:210, easing:'cubic-bezier(.18,.82,.24,1)' });
    }
    previous = page;
  };
}
export type Download = 'pages' | 'sheets' | 'json';

export function mountReader(root: HTMLElement, canvas: HTMLCanvasElement, axis: HTMLInputElement, run: Journey,
  download: (which: Download, proof: Proof, gap: number) => void) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
  const webgl = context ? createBookRenderer(canvas, run, context) : null;
  const renderer = webgl ?? flatRenderer(canvas, run);
  root.dataset.renderer = context ? '3d' : 'flat';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const query = new URLSearchParams(location.search);
  const startExploded = location.pathname.endsWith('/prototypes/book/') && query.get('view') === 'exploded';
  const mm100 = Number(query.get('mm100'));
  const actual = mm100 > 50 && mm100 < 2500 ? mm100 / 100 : 96 / 25.4;
  const progress = root.querySelector<HTMLInputElement>('#progress')!;
  const shadows = root.querySelector<HTMLInputElement>('#shadows')!;
  const stops = [...root.querySelectorAll<HTMLButtonElement>('[data-start]')];
  const label = root.querySelector<HTMLOutputElement>('output[for="progress"]')!;
  const separation = root.querySelector<HTMLOutputElement>('output[for="separation"]')!;
  const abort = new AbortController();
  const options = { signal: abort.signal };
  const pages = createTransport(), modes = createViews();
  const displayPage = pairReadout(root,reduced);
  const controls = root.querySelector<HTMLElement>('[data-controls]')!;
  let auto = !!context && !reduced && !startExploded, elapsed = 0;
  let zoom: number = auto ? SPIN_ZOOM : STATIC_ZOOM, modelZoom = zoom, fullSize = false;
  const view: View = {
    attitude: new Quaternion(), at: 0, band: 1, gap: 0, focus: 0, explosion: 0,
    panX: 0, panY: 0, scale: 1, zoom, shade: 1, selected: -1, folds:createFoldField(innerWidth,innerHeight),
    width: innerWidth, height: innerHeight, grid: false, proof: 'white',
  };
  const pose = new Quaternion(), spin = new Quaternion(), direction = new Vector3();
  const orbitStart = new Quaternion();
  const phase = Math.random() < .5 ? -1 : 1;
  let idleTimer = 0, modelShadow = true, picked = -1;
  let shiftX = 0, shiftY = 0, panX = 0, panY = 0;
  let focusX = 0, destinationX = 0, opening = true, reverse = false;
  let followFrom = 0, followStart = 0;
  let hover = -1, scrubbing = false;
  let activeSlot = -1, hoverX = -1, hoverY = -1, crossingTimer = 0;
  let drag: { id: number; x: number; y: number; pan: boolean; moved: boolean; slot: number } | undefined;
  let raf = 0, last = 0, lastMask = -1, painted = false;
  const animate = () => { if (!raf) raf = requestAnimationFrame(tick); };
  function idle() {
    window.clearTimeout(idleTimer);
    if (!webgl || reduced || modes.mode !== 'model' || auto) return;
    idleTimer = window.setTimeout(() => {
      if (pages.active || modes.active || drag || scrubbing) { idle(); return; }
      elapsed = 0;
      orbitStart.copy(pose);
      auto = true;
      shiftX = shiftY = 0;
      fullSize = false;
      zoom = SPIN_ZOOM;
      animate();
    },IDLE_MS);
  }
  function changeMode(to: Mode, selected = -1) {
    if (to === modes.mode) return;
    if (to === 'exploded' && modes.explosion && pages.active) {
      pages.land(pages.target);
      view.at = pages.at;
      view.band = 1;
    }
    if (modes.mode === 'model') modelShadow = shadows.checked;
    shadows.checked = to === 'model' && modelShadow;
    controls.inert = to === 'exploded';
    if (to === 'exploded') {
      const reading = opening ? pages.target+1
        : reverse ? Math.floor(pages.target/2)*2+1 : Math.ceil(pages.target/2)*2;
      displayPage(picked >= 0 ? PARTS[picked].page.page : clamp(reading,1,PAGES));
    }
    view.selected = selected;
    fullSize = false;
    delete root.dataset.tools;
    modes.go(to,selected >= 0);
    idle();
    animate();
  }
  function frame() {
    const half = view.width / (2 * focusScale(view.width, view.height));
    const x = picked >= 0 ? wingCenter(PARTS[picked],view.gap)
      : opening ? 0 : followLeaf(pages.target, destinationX, view.gap, half, reverse);
    destinationX = boundFrame(pages.target,x,view.gap,half);
  }
  function follow() {
    followFrom = focusX;
    followStart = pages.at;
    frame();
  }
  function point(hit: number) {
    if (hit === hover) return;
    hover = hit;
    if (hit < 0) delete root.dataset.hover;
    else {
      root.dataset.hover = PARTS[hit].page.id;
      displayPage(PARTS[hit].page.page);
    }
    animate();
  }
  function leaveFolds() {
    window.clearTimeout(crossingTimer);
    if (activeSlot<0 && hover<0) return;
    activeSlot = hoverX = hoverY = -1;
    delete root.dataset.signature;
    point(-1);
    animate();
  }
  let previous = '';
  function publish() {
    const at = Math.round(view.at);
    const state = [at, view.gap, view.grid, view.proof, pages.active, modes.mode, modes.active, fullSize, auto, shadows.checked, scrubbing, picked].join('/');
    if (previous === state) return;
    previous = state;
    const q = picked >= 0 ? PARTS[picked].page.signature - 1 : Math.min(BOOK.signatures - 1, Math.floor(at / PER_SIGNATURE));
    if (picked >= 0) root.dataset.page = PARTS[picked].page.id;
    else delete root.dataset.page;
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
      const a = phase * AUTO_SPEED * elapsed * ease(elapsed / 1.4);
      pose.copy(orbitStart)
        .premultiply(spin.setFromAxisAngle(direction.set(0,1,0),a))
        .premultiply(spin.setFromAxisAngle(direction.set(1,0,0),.78*Math.sin(a*1.5)))
        .premultiply(spin.setFromAxisAngle(direction.set(0,0,1),.19*Math.sin(a*.5)));
    }
    if (reduced || auto || view.attitude.angleTo(pose) < .001) view.attitude.copy(pose);
    else {
      view.attitude.slerp(pose, 1 - Math.exp(-dt / (drag ? 39 : 76)));
      pending = true;
    }
    const front = view.attitude.angleTo(identity) < .001 && pose.angleTo(identity) < .001;
    // Only the keys and progress rail trigger the physical flipping sequence.
    if (pages.active && front && !modes.explosion && view.selected < 0) {
      pages.advance(dt, reduced);
      view.at = pages.at;
      view.band = pages.band;
      if (!pages.running) frame();
      if (!pages.active) focusX = destinationX;
    }
    modes.advance(dt, reduced, front && !pages.active);
    const wasExploded = view.explosion > 0;
    view.focus = modes.focus;
    view.explosion = modes.explosion;
    if (!modes.active) view.selected = -1;
    view.shade = damp(view.shade, Number(shadows.checked), 55);
    if (view.selected<0 && (wasExploded || view.explosion > 0)) {
      const changed = advanceFolds(view.folds,activeSlot,dt,reduced || view.explosion===0);
      // Let the fold settle before updating the readout. Otherwise a
      // stationary cursor can appear to choose a dozen passing pages.
      if (changed && isUnfolded(view.folds,activeSlot) && !drag) {
        const hit = pickWing(hoverX,hoverY,view.folds);
        point(hit>=0 && PARTS[hit].slot===activeSlot ? hit : -1);
      }
      const inkChanged = advanceInk(view.folds,hover,dt,reduced || view.explosion===0);
      if (changed || inkChanged) pending = true;
    }
    const { width:w, height:h, focus, explosion } = view;
    modelZoom = damp(modelZoom, zoom, auto ? 255 : 107);
    const share = Math.max(0,1-focus-explosion);
    view.zoom = 1 + share*(modelZoom-1);
    view.scale = view.selected >= 0 ? focusScale(w,h)
      : modelScale(w,h)*modelZoom*share + focusScale(w,h)*focus + view.folds.grid.scale*explosion;
    const mask = view.selected >= 0 ? ease(focus/.34) : ease(focus);
    if (lastMask !== mask) {
      canvas.style.setProperty('--paper-mask', String(mask));
      root.toggleAttribute('data-covered', mask === 1);
      lastMask = mask;
    }
    // Wait for the lift before following a landing. In a fast run keep
    // the camera still, then follow the final leaf once on release.
    if (pages.active && !pages.running && pages.target !== followStart) {
      const t = (pages.at - followStart) / (pages.target - followStart);
      focusX = followFrom + (destinationX - followFrom) * ease((t - .15) / .85);
    } else if (!pages.running) focusX = damp(focusX, destinationX, 86, .012);
    panX = damp(panX, shiftX, drag ? 34 : 74, .01);
    panY = damp(panY, shiftY, drag ? 34 : 74, .01);
    const center = view.selected >= 0 ? focusX : view.focus * focusX;
    view.panX = panX - center * view.scale;
    view.panY = panY;
    renderer.render(view);
    painted = true;
    publish();
    Object.assign(canvas.dataset, {
      scale: view.scale, zoom: view.zoom, rotation: view.attitude.angleTo(identity),
      focus: view.focus, explosion: view.explosion, center, at: view.at,
    });
    if (pending || auto || modes.active || pages.active) animate();
    else last = 0;
  }

  function freeze() {
    if (auto) pose.identity();
    auto = false;
    idle();
    animate();
  }
  function faceFront() {
    freeze();
    pose.identity();
    shiftX = shiftY = 0;
    drag = undefined;
    delete root.dataset.drag;
    leaveFolds();
  }
  function navigate(delta: number, hold = false) {
    faceFront();
    picked = -1;
    if (modes.mode === 'exploded') changeMode('focus');
    reverse = delta < 0;
    opening = false;
    pages.step(delta, hold);
    webgl?.prepareLanding(pages.at, pages.target, modes.mode === 'focus');
    follow();
  }
  function seek(target: number, signature = false) {
    faceFront();
    picked = -1;
    if (modes.mode === 'exploded') changeMode('focus');
    reverse = false;
    opening = signature || target === 0;
    pages.seek(target);
    webgl?.prepareLanding(pages.at, pages.target, modes.mode === 'focus');
    follow();
  }
  function extract(slot: number) {
    faceFront();
    picked = slot;
    pages.land(PARTS[slot].turn);
    view.at = pages.at;
    view.band = 1;
    follow();
    focusX = destinationX;
    changeMode('focus',slot);
  }
  function releaseKey() {
    if (!pages.hold) return;
    const wasRunning = pages.running;
    pages.release();
    if (wasRunning) {
      webgl?.prepareLanding(pages.at, pages.target, modes.mode === 'focus');
      follow();
    }
    animate();
  }
  function key(e: KeyboardEvent) {
    if (e.defaultPrevented || e.altKey) return;
    const code = e.code;
    if (code === 'Digit1' || code === 'Numpad1') {
      e.preventDefault();
      if (modes.mode !== 'model') return;
      faceFront();
      fullSize = true;
      zoom = actual / modelScale(view.width, view.height);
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
        changeMode(modes.mode === 'model' ? 'focus' : modes.mode === 'focus' ? 'exploded' : 'model');
        break;
      case 'Escape': case 'Digit0':
        faceFront();
        releaseKey();
        changeMode('model');
        fullSize = false;
        zoom = REST_ZOOM;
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

  function pick(e: PointerEvent, pressed = false) {
    if (modes.mode !== 'exploded' || modes.active || controlled(e)) return -1;
    window.clearTimeout(crossingTimer);
    hoverX = e.clientX;
    hoverY = e.clientY;
    const hit = pickWing(hoverX,hoverY,view.folds);
    if (hit>=0) {
      if (activeSlot!==PARTS[hit].slot) {
        activeSlot = PARTS[hit].slot;
        root.dataset.signature = PARTS[hit].side+pad(PARTS[hit].page.signature);
        animate();
      }
      if (!pressed && !isUnfolded(view.folds,activeSlot)) return -1;
    } else {
      const area = foldArea(hoverX,hoverY,view.folds,activeSlot);
      if (area==='outside') leaveFolds();
      // Keep both rows in place while the pointer traverses the white gap.
      if (area==='between') crossingTimer = window.setTimeout(leaveFolds,ROW_CROSSING_MS);
    }
    return hit;
  }
  function press(e: PointerEvent) {
    if (e.button !== 0 || controlled(e) || drag) return;
    const slot = pick(e,true);
    point(slot);
    auto = false;
    idle();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: e.shiftKey, moved: false, slot };
    if (e.pointerType !== 'touch') root.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (modes.mode === 'focus') {
      if (e.clientY >= view.height - Math.max(88,.096*view.height) || controlled(e) || scrubbing) root.dataset.tools = 'true';
      else delete root.dataset.tools;
    }
    if (!auto && modes.mode === 'model') idle();
    if (!drag || drag.id !== e.pointerId) { point(pick(e)); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx,dy) < 4) return;
    drag.moved = true;
    if (modes.mode === 'exploded') {
      point(pick(e));
      return;
    }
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
    if (e.type !== 'pointerup') { leaveFolds(); return; }
    if (modes.mode === 'exploded') {
      if (!moved && slot >= 0) extract(slot);
      else point(pick(e));
      return;
    }
    if (moved) return;
    faceFront();
    if (modes.mode === 'model') { fullSize = false; zoom = REST_ZOOM; }
    if (modes.mode === 'focus' && e.pointerType === 'touch') root.toggleAttribute('data-tools');
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    if (modes.mode !== 'model' || controlled(e) || !e.deltaY) return;
    auto = false;
    idle();
    leaveFolds();
    const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.height : 1);
    const background = root.querySelector<HTMLElement>('[data-intro-scroller]');
    if (background) background.scrollTop += pixels;
    const factor = Math.exp(clamp(-pixels * WHEEL_GAIN * (e.ctrlKey ? 5 : 1), -.55, .55));
    fullSize = false;
    zoom = clamp(zoom * factor, .24, 7);
    animate();
  }
  function distance() {
    view.gap = axis.valueAsNumber;
    axis.setAttribute('aria-valuetext', view.gap + ' mm');
    separation.value = view.gap + ' mm';
    frame();
    if (!pages.active) focusX = destinationX;
    animate();
  }
  function resize() {
    view.width = innerWidth;
    view.height = innerHeight;
    if (fullSize) zoom = actual / modelScale(view.width,view.height);
    frame();
    if (!pages.active) focusX = destinationX;
    leaveFolds();
    view.folds = createFoldField(view.width,view.height);
    animate();
  }
  root.addEventListener('pointerdown', press, options);
  root.addEventListener('pointermove', move, options);
  root.addEventListener('pointerup', release, options);
  root.addEventListener('pointercancel', release, options);
  root.addEventListener('lostpointercapture', release, options);
  root.addEventListener('pointerleave', () => { leaveFolds(); delete root.dataset.tools; }, options);
  root.addEventListener('click', () => root.dispatchEvent(new Event('book-align')), options);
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
  window.addEventListener('blur', () => { releaseKey(); stopScrub(); leaveFolds(); }, options);
  window.addEventListener('resize', resize, options);
  canvas.addEventListener('webglcontextrestored', () => { renderer.invalidate(); animate(); }, options);
  distance();
  if (startExploded) {
    faceFront();
    changeMode('exploded');
    modes.advance(0,true,true);
  }
  void preloadFace()?.then(() => {
    if (abort.signal.aborted || !painted) return;
    renderer.invalidate();
    animate();
  }).catch(() => { /* Keep the same fallback face as the controls. */ });
  return () => {
    window.clearTimeout(crossingTimer);
    window.clearTimeout(idleTimer);
    cancelAnimationFrame(raf);
    abort.abort();
    renderer.dispose();
    // Esc removes the canvas. A React development remount can reuse it.
    queueMicrotask(() => {
      if (!canvas.isConnected) {
        context?.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.width = canvas.height = 1;
      }
    });
  };
}

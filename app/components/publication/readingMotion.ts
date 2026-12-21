import { BOOK, LEAVES, PER_SIGNATURE, SIDES, SPAN, TURNS, exposed, leafWidth, position } from './binding';

export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
export const ease = (n: number) => {
  const t = clamp(n);
  return t * t * (3 - 2 * t);
};
export const SIGNATURE_STARTS = Array.from({ length: BOOK.signatures }, (_, i) => i * PER_SIGNATURE);
export const TURN_MS = 580;
export const HOLD_MS = 325;
const RATE = 13; // leaves / second when held
export type Mode = 'model' | 'focus' | 'exploded';

export const FOCUS_MS = 540, EXPLODE_MS = 690, EXTRACT_MS = 740;
export const IDLE_MS = 20_000;
export const SPIN_ZOOM = 2.25, STATIC_ZOOM = 1.5, REST_ZOOM = .8;

export function createViews() {
  let mode: Mode = 'model';
  let focus = 0, explosion = 0, fromFocus = 0, fromExplosion = 0;
  let elapsed = 0, duration = 0;
  function go(to: Mode, extracting = false) {
    if (to === mode) return;
    fromFocus = focus;
    fromExplosion = explosion;
    elapsed = 0;
    duration = extracting ? EXTRACT_MS : to === 'exploded' || mode === 'exploded' ? EXPLODE_MS : FOCUS_MS;
    mode = to;
  }
  function advance(dt: number, instant: boolean, ready: boolean) {
    if (elapsed >= duration || (!ready && mode === 'exploded' && explosion === 0)) return;
    elapsed = instant ? duration : Math.min(duration,elapsed+dt);
    const t = ease(elapsed / duration);
    focus = (1-t)*fromFocus + t*Number(mode === 'focus');
    explosion = (1-t)*fromExplosion + t*Number(mode === 'exploded');
  }
  return {
    get mode() { return mode; },
    get active() { return elapsed < duration; },
    get focus() { return focus; },
    get explosion() { return explosion; },
    go, advance,
  };
}

export const modelScale = (w: number, h: number) => Math.min(w / 1070, h / 510);
export const focusScale = (_w: number, h: number) => h / BOOK.height;

// Limit travel to actual trim edges. A spread narrower than the window
// stays centred on unprinted white, at the same scale as the other leaves.
export function boundFrame(turn: number, x: number, gap: number, half: number) {
  const spans = exposed(turn,gap);
  const left = spans[0].start, right = spans[spans.length - 1].end;
  if (right - left < 2*half) return (left+right)/2;
  return clamp(x,left+half,right-half);
}

// The two bindings are fixed. Use a 400 mm horizontal viewing window, not
// a bounding box around the union of everything that happens to be visible.
export function readingFrame(turn: number, gap: number) {
  if (!turn) return { x: 0, kind: 'cover' };
  const i = turn - 1;
  const side = SIDES[i % 2], leaf = Math.floor(i / 2);
  const width = leafWidth(side, leaf);
  const dir = side === 'L' ? -1 : 1;
  const { edge } = position(side, leaf, true, gap);
  const long = width === BOOK.long;
  // Align the 400 mm frame to the newly opened outer edge. Short pages
  // can keep more of the previous view if the full screen has room.
  const x = edge - dir * SPAN / 2;
  if (turn === 1) return { x, kind: 'first' };
  if (leaf === LEAVES - 1 && turn === TURNS) return { x, kind: 'last' };
  return { x, kind: side + (long ? '-long' : '-short') };
}

export function followLeaf(turn: number, previous: number, gap: number, halfVisible: number, reverse = false) {
  if (!turn) return 0;
  const frame = readingFrame(reverse && turn < TURNS ? turn + 1 : turn, gap);
  // A reverse turn lands inside the two spines, exposing a recto.
  const direction = Math.sign(frame.x);
  if (reverse && frame.kind.endsWith('-long')) return direction * gap / 2;
  if (frame.kind.endsWith('-short') || frame.kind === 'first' || frame.kind === 'last') {
    const edge = direction * (Math.abs(frame.x) + SPAN / 2 - (reverse ? BOOK.short : 0));
    const safe = Math.max(BOOK.short / 2, halfVisible);
    return clamp(previous, edge - safe + (edge < 0 ? BOOK.short : 0), edge + safe - (edge > 0 ? BOOK.short : 0));
  }
  return frame.x;
}

// Drive the paper and camera from one continuous coordinate. A seek can
// reverse mid-turn without resetting a leaf to a different integer pose.
export function createTransport() {
  let at = 0, goal = 0, speed = 0;
  let held = 0, heldFor = 0, running = false;
  let segment: { from: number; to: number; elapsed: number; duration: number; velocity: number } | null = null;
  const setGoal = (next: number, milliseconds?: number) => {
    goal = clamp(Math.round(next), 0, TURNS);
    const distance = goal - at;
    if (Math.abs(distance) < 1e-7) {
      at = goal;
      segment = null;
      speed = 0;
      return;
    }
    const length = Math.abs(distance);
    const duration = milliseconds ?? (length <= 1 ? TURN_MS * Math.max(0.48, Math.sqrt(length)) :
      Math.min(2450, 440 + Math.sqrt(length) * 108));
    const velocity = clamp(speed * duration / 1000 / distance, 0, 2.45);
    segment = { from: at, to: goal, elapsed: 0, duration, velocity };
  };
  function release() {
    held = 0;
    heldFor = 0;
    if (!running) return;
    running = false;
    setGoal(Math.round(at + speed * 0.065), 220);
  }
  function advance(dt: number, reduced: boolean) {
    if (held) {
      heldFor += dt;
      if (heldFor >= HOLD_MS && !running) {
        segment = null;
        running = true;
      }
    }
    if (running) {
      const ramp = ease((heldFor - HOLD_MS) / 480);
      speed = held * (2.7 + (RATE - 2.7) * ramp);
      at = clamp(at + speed * dt / 1000, 0, TURNS);
      goal = Math.round(at);
      if (at === 0 || at === TURNS) release();
    } else if (segment) {
      const s = segment;
      s.elapsed += dt;
      const u = reduced ? 1 : clamp(s.elapsed / s.duration);
      const dist = s.to - s.from;
      at = s.from + dist * (ease(u) + s.velocity * u * (1 - u) ** 2);
      speed = 1000 * dist * (6 * u * (1 - u) + s.velocity * (1 - u) * (1 - 3 * u)) / s.duration;
      if (u === 1) { at = s.to; speed = 0; segment = null; }
    }
  }
  return {
    get at() { return at; },
    get target() { return goal; },
    get speed() { return speed; },
    get active() { return Boolean(held || segment || running); },
    get hold() { return held; },
    get running() { return running; },
    get band() {
      // Overlap only leaves away from the two endpoints. At low speeds a
      // single sheet is always in flight. Long seeks are grouped in fans.
      return 1 + Math.min(Math.max(0, Math.abs(speed) - 3.5) * 0.16, 31, at * 1.3, (TURNS - at) * 1.3);
    },
    land(n: number) {
      release();
      segment = null;
      speed = 0;
      at = goal = clamp(Math.round(n),0,TURNS);
    },
    seek(n: number) { release(); setGoal(n); },
    step(direction: number, hold = false) {
      release();
      if (hold) held = direction;
      setGoal(goal + direction);
    },
    release, advance,
  };
}

import {
  DODECAHEDRON_MAP_RADIUS,
  findNearestDodecahedronCell,
  type DodecahedronMapCell,
} from './dodecahedronMapModel';
import type { PentagonPoint } from './pentagonPatchTopology';

export const ZOOM_PERCENT = [10, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300];
export const MAX_ZOOM = ZOOM_PERCENT[ZOOM_PERCENT.length - 1] / 100;
const PAN_GAIN = 2.65;
const PAN_EXPONENT = 0.5;
const WHEEL_IDLE_MS = 138;
const PAN_RESPONSE = 42;
const SNAP_RESPONSE = 27;
const ZOOM_RESPONSE = 24;

function axis(value: number) {
  return { value, target: value, speed: 0 };
}

// Exact critically damped response. Retargeting carries the current velocity
// through a stream of wheel deltas without starting an animation per event.
function follow(a: ReturnType<typeof axis>, frequency: number, seconds: number, tolerance: number) {
  const distance = a.value - a.target;
  const impulse = a.speed + frequency * distance;
  const decay = Math.exp(-frequency * seconds);
  a.value = a.target + (distance + impulse * seconds) * decay;
  a.speed = (a.speed - frequency * impulse * seconds) * decay;
  if (Math.abs(a.target - a.value) > tolerance || Math.abs(a.speed) > frequency * tolerance) return false;
  a.value = a.target;
  a.speed = 0;
  return true;
}

export function wheelDistance(event: WheelEvent, width: number, height: number, zoom: number): PentagonPoint {
  const unit = event.deltaMode;
  let dx = event.deltaX, dy = event.deltaY;
  if (event.shiftKey && !dx) [dx, dy] = [dy, 0];
  const x = dx * (unit === 1 ? 22 : unit === 2 ? width : 1);
  const y = dy * (unit === 1 ? 22 : unit === 2 ? height : 1);
  // Screen distance grows as sqrt(zoom), world distance as 1/sqrt(zoom).
  const multiplier = PAN_GAIN * zoom ** (PAN_EXPONENT - 1);
  return { x: x * multiplier, y: y * multiplier };
}

export function createMapNavigation(initial: DodecahedronMapCell) {
  const x = axis(initial.x), y = axis(initial.y);
  const logZoom = axis(0);
  const position = { x: initial.x, y: initial.y };
  let level = ZOOM_PERCENT.indexOf(100);
  let zoom = 1;
  let cell = initial;
  let mode: 'still' | 'wheel' | 'snap' | 'step' | 'roll' = 'still';
  let deadline = 0;

  function aim(next: DodecahedronMapCell, kind: 'snap' | 'step' | 'roll') {
    cell = next;
    x.target = next.x;
    y.target = next.y;
    mode = kind;
  }

  return {
    position,
    get zoom() { return zoom; },
    get cell() { return cell; },

    changeZoom(direction: -1 | 1) {
      const next = Math.max(0, Math.min(ZOOM_PERCENT.length - 1, level + direction));
      if (level === next) return false;
      level = next;
      logZoom.target = Math.log(ZOOM_PERCENT[level] / 100);
      return true;
    },

    wheel(delta: PentagonPoint, now: number) {
      if (mode !== 'wheel') {
        x.target = x.value;
        y.target = y.value;
        x.speed = y.speed = 0;
      }
      x.target += delta.x;
      y.target += delta.y;
      deadline = now + WHEEL_IDLE_MS;
      mode = 'wheel';
    },

    step(direction: -1 | 1) {
      const anchor = mode === 'step' ? cell : position;
      aim(findNearestDodecahedronCell({
        x: anchor.x + direction * 2 * DODECAHEDRON_MAP_RADIUS, y: anchor.y,
      }), 'step');
    },

    roll(next: DodecahedronMapCell) {
      aim(next, 'roll');
    },

    advance(now: number, elapsed: number, reduced: boolean) {
      if (mode === 'wheel' && now >= deadline) {
        aim(findNearestDodecahedronCell({ x: x.target, y: y.target }), 'snap');
      }
      const dt = reduced ? 10 : elapsed;
      if (mode !== 'still') {
        const response = mode === 'wheel' ? PAN_RESPONSE : mode === 'roll' ? 22 : SNAP_RESPONSE;
        const doneX = follow(x, response, dt, 0.08 / zoom);
        const doneY = follow(y, response, dt, 0.08 / zoom);
        position.x = x.value;
        position.y = y.value;
        if (doneX && doneY && mode !== 'wheel') mode = 'still';
      }
      // A zoom requested in transit starts on the destination hole.
      if (mode !== 'still') return false;
      const done = follow(logZoom, ZOOM_RESPONSE, dt, 0.00008);
      zoom = done ? ZOOM_PERCENT[level] / 100 : Math.exp(logZoom.value);
      return done;
    },
  };
}

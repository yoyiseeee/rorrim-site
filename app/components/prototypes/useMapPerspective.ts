import { useReducedMotion } from 'framer-motion';
import { useLayoutEffect, useRef, useState } from 'react';
import { createMapProjection } from './mapProjection';
import type { DodecahedronMapCell } from './dodecahedronMapModel';

// The drag length is relative to the short edge of the viewport.
const PULL_LENGTH = 0.36;
const DRAG_THRESHOLD = 3;
const FOLLOW = { frequency: 48, damping: 0.97 };
const RETURN = { frequency: 15, damping: 0.82 };
const MAX_RELEASE_SPEED = 3;

type Phase = 'flat' | 'pulling' | 'returning';
type Viewport = { width: number; height: number };
type Press = { id: number; x: number; y: number };

export function useMapPerspective(
  center: DodecahedronMapCell, viewport: Viewport, enabled: boolean, dotDiameter: number, titleOpacity: number,
) {
  const field = useRef<HTMLDivElement>(null);
  const projection = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState<Phase>('flat');
  const reduced = useReducedMotion();
  const { width, height } = viewport;

  useLayoutEffect(() => {
    const surface = field.current;
    const canvas = projection.current;
    if (!surface || !canvas || !enabled || !width || !height) return;
    const draw = createMapProjection(canvas, { width, height }, center, dotDiameter, titleOpacity);
    if (!draw) return;
    const size = Math.min(width, height);
    let press: Press | null = null;
    let frame = 0, previous = 0;
    let x = 0, y = 0, vx = 0, vy = 0, targetX = 0, targetY = 0;
    let pulling = false;

    const update = (now: number) => {
      frame = 0;
      const { frequency, damping } = pulling ? FOLLOW : RETURN;
      // Integrate both components together. Re-grabbing continues from the
      // exact orientation and velocity of the return, including on 120Hz screens.
      let elapsed = Math.max(0, Math.min((now - previous) / 1000, 0.05));
      previous = now;
      while (elapsed > 0) {
        const dt = Math.min(elapsed, 1 / 240);
        vx += ((targetX - x) * frequency ** 2 - 2 * damping * frequency * vx) * dt;
        vy += ((targetY - y) * frequency ** 2 - 2 * damping * frequency * vy) * dt;
        x += vx * dt;
        y += vy * dt;
        elapsed -= dt;
      }
      const still = reduced || (Math.hypot(x - targetX, y - targetY) < 0.00008 && Math.hypot(vx, vy) < 0.002);
      if (still) {
        x = targetX;
        y = targetY;
        vx = vy = 0;
        if (!pulling) setPhase('flat');
      } else {
        frame = requestAnimationFrame(update);
      }
      if (still && x === 0 && y === 0) {
        canvas.style.removeProperty('visibility');
      } else {
        draw(x, y);
        // Blend only the last subpixel of travel back into the original art.
        canvas.style.opacity = String(Math.min(1, Math.hypot(x, y) / 0.0009));
        canvas.style.visibility = 'visible';
      }
    };

    function wake() {
      if (frame) return;
      previous = performance.now() - 1000 / 120;
      frame = requestAnimationFrame(update);
    }

    const begin = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || press) return;
      press = { id: event.pointerId, x: event.clientX, y: event.clientY };
      surface.setPointerCapture(event.pointerId);
    };

    function move(event: PointerEvent) {
      if (!press || event.pointerId !== press.id) return;
      if (!(event.buttons & 1)) return release(event);
      const dx = event.clientX - press.x, dy = event.clientY - press.y;
      const length = Math.hypot(dx, dy);
      if (!pulling) {
        if (length <= DRAG_THRESHOLD) return;
        pulling = true;
        setPhase('pulling');
      }
      const force = Math.tanh(Math.max(0, length - DRAG_THRESHOLD) / (size * PULL_LENGTH));
      const gain = force * (reduced ? 0.14 : 1) / Math.max(length, 1);
      targetX = dx * gain;
      targetY = dy * gain;
      wake();
    }

    const release = (event?: PointerEvent) => {
      if (!press || (event && event.pointerId !== press.id)) return;
      const id = press.id;
      press = null;
      if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
      if (!pulling) return;
      pulling = false;
      targetX = targetY = 0;
      // Carry flick momentum into the return without allowing a second swing.
      const brake = MAX_RELEASE_SPEED / Math.max(MAX_RELEASE_SPEED, Math.hypot(vx, vy));
      vx *= brake;
      vy *= brake;
      setPhase('returning');
      wake();
    };

    const blur = () => release();
    const events = new AbortController();
    const options = { signal: events.signal };
    surface.addEventListener('pointerdown', begin, options);
    surface.addEventListener('pointermove', move, options);
    surface.addEventListener('pointerup', release, options);
    surface.addEventListener('pointercancel', release, options);
    surface.addEventListener('lostpointercapture', release, options);
    window.addEventListener('blur', blur, options);
    document.addEventListener('visibilitychange', blur, options);
    return () => {
      events.abort();
      cancelAnimationFrame(frame);
      if (press && surface.hasPointerCapture(press.id)) surface.releasePointerCapture(press.id);
      if (pulling || frame) setPhase('flat');
      canvas.style.removeProperty('visibility');
    };
  }, [center, dotDiameter, enabled, height, reduced, titleOpacity, width]);

  return { field, projection, phase };
}

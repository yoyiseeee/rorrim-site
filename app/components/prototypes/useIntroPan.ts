import { animate, useMotionTemplate, useMotionValue, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useRef } from 'react';

type Point = { x: number; y: number };

export function useIntroPan() {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const xPx = useMotionTemplate`${x}px`;
  const yPx = useMotionTemplate`${y}px`;
  const animation = useRef<{ stop: () => void } | null>(null);
  const reducedMotion = useReducedMotion();

  const stop = useCallback(() => {
    animation.current?.stop();
    animation.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  const move = useCallback((target: Point, duration: number, onComplete?: () => void) => {
    stop();
    const fromX = x.get();
    const fromY = y.get();
    animation.current = animate(0, 1, {
      duration,
      ease: [0.45, 0.08, 0.66, 0.93],
      onUpdate: (progress) => {
        x.set(reducedMotion ? target.x : fromX + (target.x - fromX) * progress);
        y.set(reducedMotion ? target.y : fromY + (target.y - fromY) * progress);
      },
      onComplete: () => {
        x.set(target.x);
        y.set(target.y);
        animation.current = null;
        onComplete?.();
      },
    });
  }, [reducedMotion, stop, x, y]);

  return { x, y, xPx, yPx, move };
}

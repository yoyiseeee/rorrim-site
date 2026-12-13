import { animate, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import { useCallback, useEffect, useRef } from 'react';

type Point = { x: number; y: number };

export function useIntroPan() {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const backdropX = useTransform(x, (position) => -position);
  const backdropY = useTransform(y, (position) => -position);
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
      ease: [0.24, 0.72, 0.28, 1],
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

  return { x, y, backdropX, backdropY, move, stop };
}

export type IntroCamera = ReturnType<typeof useIntroPan>;

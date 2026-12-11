'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { LetterPoint } from './introLetterPhysics';

const FULL_TILT_DEGREES = 30;

type MotionPermission = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

const angleChange = (now: number, base: number) => now - base - 360 * Math.round((now - base) / 360);
const unitClamp = (value: number) => Math.max(-1, Math.min(1, value));

export function useIntroTilt(onTilt: (point: LetterPoint) => void) {
  const disconnectRef = useRef<(() => void) | null>(null);
  const stop = useCallback(() => {
    disconnectRef.current?.();
    disconnectRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  const start = () => {
    stop();
    const orientation = window.DeviceOrientationEvent as MotionPermission | undefined;
    if (!orientation || !window.isSecureContext) return;

    let active = true;
    let neutral: { beta: number; gamma: number; screenAngle: number } | null = null;
    let filtered = { x: 0, y: 0 };
    let lastOutput: LetterPoint | null = null;
    const onOrientation = (event: DeviceOrientationEvent) => {
      const { beta, gamma } = event;
      if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return;

      const screenAngle = window.screen.orientation?.angle ?? window.orientation ?? 0;
      if (!neutral || neutral.screenAngle !== screenAngle) {
        neutral = { beta, gamma, screenAngle };
        filtered = { x: 0, y: 0 };
        lastOutput = null;
      }
      const degreesX = angleChange(gamma, neutral.gamma) / FULL_TILT_DEGREES;
      const degreesY = angleChange(beta, neutral.beta) / FULL_TILT_DEGREES;
      const angle = screenAngle * Math.PI / 180;
      const x = unitClamp(degreesX * Math.cos(angle) + degreesY * Math.sin(angle));
      const y = unitClamp(degreesY * Math.cos(angle) - degreesX * Math.sin(angle));
      filtered = { x: filtered.x + (x - filtered.x) * 0.22, y: filtered.y + (y - filtered.y) * 0.22 };
      if (!lastOutput || Math.hypot(filtered.x - lastOutput.x, filtered.y - lastOutput.y) >= 0.012) {
        lastOutput = filtered;
        onTilt(filtered);
      }
    };

    const listen = () => {
      if (active) window.addEventListener('deviceorientation', onOrientation, { passive: true });
    };
    disconnectRef.current = () => {
      active = false;
      window.removeEventListener('deviceorientation', onOrientation);
    };

    if (orientation.requestPermission) {
      void orientation.requestPermission().then((result) => {
        if (result === 'granted') listen();
      }).catch(() => {});
    } else {
      listen();
    }
  };

  return { start, stop };
}

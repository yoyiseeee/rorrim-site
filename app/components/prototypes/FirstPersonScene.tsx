'use client';

import dynamic from 'next/dynamic';
import { useMotionValue, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import { findDodecahedronRollDestination, type DodecahedronMapCell } from './dodecahedronMapModel';
import { getIntroViewportScale } from './introArtworkLayout';
import MapCursor from './MapCursor';
import { createMapNavigation, wheelDistance } from './mapNavigation';
import { createMapProjection } from './mapProjection';
import type { PentagonPoint } from './pentagonPatchTopology';
import { useMapPerspective } from './useMapPerspective';
import styles from './FirstPersonScene.module.css';

const D12Throw = dynamic(() => import('./D12Throw'), { ssr: false });
type Viewport = { width: number; height: number };

export default function FirstPersonScene({ lastMouse, titleOpacity, viewport, initialCell, standalone, dotDiameter, modelScale }: {
  lastMouse: RefObject<PentagonPoint | null>;
  titleOpacity: number;
  viewport: Viewport;
  initialCell: DodecahedronMapCell;
  standalone: boolean;
  dotDiameter: number;
  modelScale: number;
}) {
  const [navigation] = useState(() => createMapNavigation(initialCell));
  const [current, setCurrent] = useState(initialCell);
  const [moving, setMoving] = useState(false);
  const [flying, setFlying] = useState(false);
  const [result, setResult] = useState<DodecahedronMapCell | null>(null);
  const zoom = useMotionValue(1);
  const reduced = useReducedMotion();
  const frame = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<HTMLDivElement>(null);
  const renderer = useRef<ReturnType<typeof createMapProjection>>(undefined);
  const rolling = useRef(false);
  const { width, height } = viewport;

  const paint = useCallback((pullX = 0, pullY = 0) => {
    renderer.current?.(navigation.position, navigation.zoom, pullX, pullY);
  }, [navigation]);

  const { field, phase } = useMapPerspective(viewport, !flying && !moving, paint);
  const looking = phase !== 'flat';
  const chapterLabel = d12ChapterNumberAssets[current.chapter].label;

  useLayoutEffect(() => {
    if (!canvas.current || !width || !height) return;
    renderer.current = createMapProjection(canvas.current, { width, height }, dotDiameter, standalone ? 0 : titleOpacity);
    paint();
  }, [width, height, dotDiameter, standalone, titleOpacity, paint]);

  useEffect(() => {
    if (!standalone) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('hole') === current.address) return;
    url.searchParams.set('hole', current.address);
    window.history.replaceState(window.history.state, '', url);
  }, [current.address, standalone]);

  const startMotion = useCallback(() => {
    if (frame.current) return;
    setMoving(true);
    let previous = performance.now() - 8;
    const tick = (now: number) => {
      const done = navigation.advance(now, Math.max(0, (now - previous) / 1000), Boolean(reduced));
      previous = now;
      if (navigation.zoom !== zoom.get()) {
        game.current?.style.setProperty('--map-zoom', String(navigation.zoom));
        zoom.set(navigation.zoom);
      }
      paint();
      if (!done) {
        frame.current = requestAnimationFrame(tick);
        return;
      }
      frame.current = 0;
      rolling.current = false;
      setResult(last => last?.address === navigation.cell.address ? last : null);
      setCurrent(navigation.cell);
      setMoving(false);
    };
    frame.current = requestAnimationFrame(tick);
  }, [navigation, paint, reduced, zoom]);

  useLayoutEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    const root = game.current;
    if (!root) return;
    const fit = Math.max(0.001, getIntroViewportScale(viewport));
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      event.preventDefault();
      if (looking || rolling.current || (!event.deltaX && !event.deltaY)) return;
      const delta = wheelDistance(event, width, height, navigation.zoom);
      navigation.wheel({ x: delta.x / fit, y: delta.y / fit }, performance.now());
      startMotion();
    };
    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]'))) return;
      const { key } = event;
      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) return;
      event.preventDefault();
      if (looking || rolling.current) return;
      if (key === 'ArrowUp' || key === 'ArrowDown') {
        if (!navigation.changeZoom(key === 'ArrowUp' ? 1 : -1)) return;
      } else {
        navigation.step(key === 'ArrowLeft' ? -1 : 1);
      }
      startMotion();
    };
    root.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => {
      root.removeEventListener('wheel', wheel);
      window.removeEventListener('keydown', key);
    };
  }, [height, looking, navigation, startMotion, viewport, width]);

  function startThrow() {
    if (rolling.current || looking || frame.current) return false;
    rolling.current = true;
    setResult(null);
    setFlying(true);
    return true;
  }

  function land(faceIndex: number) {
    const next = findDodecahedronRollDestination(navigation.position, faceIndex);
    setFlying(false);
    setResult(next);
    if (next.address === current.address) rolling.current = false;
    else {
      navigation.roll(next);
      startMotion();
    }
  }

  return (
    <div className={styles.game} ref={game}>
      <canvas ref={canvas} data-map-projection className={styles.projection} aria-hidden="true" />
      <div
        ref={field}
        className={styles.field}
        data-first-person
        data-d12-map
        data-dragging={phase === 'pulling' || undefined}
        data-map-view={phase}
        data-d12-moving={looking || flying || moving || undefined}
        data-rabbit-hole={current.address}
        data-chapter={current.chapter}
        role="region"
        aria-label={`第一人称，当前落点为${chapterLabel}，上下键缩放，滚动平移，左右键切换落点，拖动改变视角`}
        tabIndex={0}
        inert={flying}
      >
        <span aria-hidden="true" className={styles.holeHint}>
          <span>{chapterLabel}</span>
        </span>
      </div>
      <D12Throw
        viewport={viewport}
        zoom={zoom}
        modelScale={modelScale}
        faceIndex={result?.faceIndex ?? current.faceIndex}
        flying={flying}
        blocked={looking || moving}
        showResult={result !== null}
        onStart={startThrow}
        onLand={land}
      />
      <MapCursor lastMouse={lastMouse} zoom={zoom} />
    </div>
  );
}

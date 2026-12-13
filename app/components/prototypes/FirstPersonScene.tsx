'use client';

import dynamic from 'next/dynamic';
import { motion, useMotionValueEvent, useTransform } from 'framer-motion';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import {
  DODECAHEDRON_MAP_RADIUS,
  DODECAHEDRON_MAP_TILE,
  DODECAHEDRON_NET,
  findDodecahedronRollDestination,
  findNearestDodecahedronCell,
  getDodecahedronMapCell,
  type DodecahedronMapCell,
} from './dodecahedronMapModel';
import { getIntroViewportScale } from './introArtworkLayout';
import type { PentagonPoint } from './pentagonPatchTopology';
import type { IntroCamera } from './useIntroPan';
import styles from './FirstPersonScene.module.css';

const D12Throw = dynamic(() => import('./D12Throw'), { ssr: false });
const SNAP_SECONDS = 0.36;
const RESULT_PAN_SECONDS = 0.62;
const DRAG_THRESHOLD = 3;
const DIRECTIONS = new Map<string, PentagonPoint>([
  ['ArrowUp', { x: 0, y: -1 }], ['ArrowDown', { x: 0, y: 1 }],
  ['ArrowLeft', { x: -1, y: 0 }], ['ArrowRight', { x: 1, y: 0 }],
]);

type Viewport = { width: number; height: number };
type Drag = { id: number; pointer: PentagonPoint; start: PentagonPoint; moved: boolean };

export default function FirstPersonScene({ camera, viewport, initialCell, standalone, dotDiameter, modelScale }: {
  camera: IntroCamera;
  viewport: Viewport;
  initialCell: DodecahedronMapCell;
  standalone: boolean;
  dotDiameter: number;
  modelScale: number;
}) {
  const [home] = useState(() => ({
    x: camera.x.get() + initialCell.x,
    y: camera.y.get() + initialCell.y,
  }));
  const [current, setCurrent] = useState(initialCell);
  const [destination, setDestination] = useState<DodecahedronMapCell | null>(null);
  const [flying, setFlying] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag | null>(null);
  const rolling = useRef(false);
  const activeCell = destination ?? current;
  const chapterLabel = d12ChapterNumberAssets[current.chapter].label;
  const sceneScale = Math.max(0.001, getIntroViewportScale(viewport));

  useEffect(() => {
    if (!standalone) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('hole') === current.address) return;
    url.searchParams.set('hole', current.address);
    window.history.replaceState(window.history.state, '', url);
  }, [current.address, standalone]);

  function position() {
    return { x: home.x - camera.x.get(), y: home.y - camera.y.get() };
  }

  function arrive(next: DodecahedronMapCell, duration: number) {
    setDestination(next);
    camera.move({ x: home.x - next.x, y: home.y - next.y }, duration, () => {
      rolling.current = false;
      setCurrent(next);
      setDestination(null);
    });
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || rolling.current) return;
    drag.current = { id: event.pointerId, pointer: { x: event.clientX, y: event.clientY }, start: position(), moved: false };
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.pointer.x;
    const dy = event.clientY - gesture.pointer.y;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      setShowResult(false);
      gesture.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      camera.stop();
      gesture.start = position();
      setDestination(null);
      setDragging(true);
    }
    camera.x.set(home.x - gesture.start.x + dx / sceneScale);
    camera.y.set(home.y - gesture.start.y + dy / sceneScale);
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    drag.current = null;
    if (!gesture.moved) return;
    setDragging(false);
    arrive(findNearestDodecahedronCell(position()), SNAP_SECONDS);
  }

  function moveByKey(event: KeyboardEvent<HTMLDivElement>) {
    const direction = DIRECTIONS.get(event.key);
    if (!direction || drag.current || rolling.current) return;
    event.preventDefault();
    setShowResult(false);
    const distance = 2 * DODECAHEDRON_MAP_RADIUS;
    arrive(findNearestDodecahedronCell({ x: activeCell.x + direction.x * distance, y: activeCell.y + direction.y * distance }), SNAP_SECONDS);
  }

  function startThrow() {
    if (rolling.current || drag.current || destination) return false;
    rolling.current = true;
    setShowResult(false);
    setFlying(true);
    return true;
  }

  function land(faceIndex: number) {
    const next = findDodecahedronRollDestination(position(), faceIndex);
    setFlying(false);
    setShowResult(true);
    if (next.address === current.address) rolling.current = false;
    else arrive(next, RESULT_PAN_SECONDS);
  }

  return (
    <>
      <NearbyHoles camera={camera} home={home} viewport={viewport} scale={sceneScale} dotDiameter={dotDiameter} />
      <div
        className={styles.field}
        data-first-person
        data-d12-map
        data-dragging={dragging || undefined}
        data-d12-moving={flying || Boolean(destination) || undefined}
        data-rabbit-hole={current.address}
        data-chapter={current.chapter}
        role="region"
        aria-label={`第一人称，当前落点为${chapterLabel}，拖动或使用方向键寻找兔子洞`}
        tabIndex={0}
        inert={flying}
        onPointerDown={beginDrag}
        onPointerMove={pan}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={(event) => {
          if (!drag.current?.moved) release(event);
        }}
        onLostPointerCapture={release}
        onKeyDown={moveByKey}
      >
        {!dragging && !flying && !destination && (
          <span aria-hidden="true" className={styles.holeHint}>
            <span>{chapterLabel}</span>
          </span>
        )}
      </div>
      <D12Throw
        viewport={viewport}
        modelScale={modelScale}
        faceIndex={activeCell.faceIndex}
        flying={flying}
        blocked={dragging || Boolean(destination)}
        showResult={showResult}
        onStart={startThrow}
        onLand={land}
      />
    </>
  );
}

function NearbyHoles({ camera, home, viewport, scale, dotDiameter }: {
  camera: IntroCamera;
  home: PentagonPoint;
  viewport: Viewport;
  scale: number;
  dotDiameter: number;
}) {
  const tile = DODECAHEDRON_MAP_TILE;
  function cameraTile() {
    return {
      column: Math.floor((home.x - camera.x.get() - tile.left) / tile.width),
      row: Math.floor((home.y - camera.y.get() - tile.top) / tile.height),
    };
  }
  const [anchor, setAnchor] = useState(cameraTile);

  function updateAnchor() {
    const next = cameraTile();
    if (next.column !== anchor.column || next.row !== anchor.row) setAnchor(next);
  }

  useMotionValueEvent(camera.x, 'change', updateAnchor);
  useMotionValueEvent(camera.y, 'change', updateAnchor);
  const originX = anchor.column * tile.width;
  const originY = anchor.row * tile.height;
  const x = useTransform(camera.x, (panX) => viewport.width / 2 + (panX - home.x + originX) * scale);
  const y = useTransform(camera.y, (panY) => viewport.height / 2 + (panY - home.y + originY) * scale);
  const columns = Math.ceil(viewport.width / (2 * scale * tile.width));
  const rows = Math.ceil(viewport.height / (2 * scale * tile.height));
  const holes: DodecahedronMapCell[] = [];
  for (let row = anchor.row - rows; row <= anchor.row + rows; row++) {
    for (let column = anchor.column - columns; column <= anchor.column + columns; column++) {
      for (const face of DODECAHEDRON_NET.faces) holes.push(getDodecahedronMapCell(face.faceIndex, column, row));
    }
  }

  return (
    <svg data-nearby-rabbit-holes className={styles.nearby} aria-hidden="true">
      <motion.g style={{ x, y }}>
        {holes.map((hole) => (
          <circle key={hole.address} data-world-hole={hole.address}
            cx={(hole.x - originX) * scale} cy={(hole.y - originY) * scale} r={dotDiameter * scale / 2} />
        ))}
      </motion.g>
    </svg>
  );
}

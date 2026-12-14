'use client';

import dynamic from 'next/dynamic';
import { motion, useMotionValueEvent, useTransform } from 'framer-motion';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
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
import { useMapPerspective } from './useMapPerspective';
import styles from './FirstPersonScene.module.css';

const D12Throw = dynamic(() => import('./D12Throw'), { ssr: false });
const SNAP_SECONDS = 0.36;
const RESULT_PAN_SECONDS = 0.62;
const DIRECTIONS = new Map<string, PentagonPoint>([
  ['ArrowUp', { x: 0, y: -1 }], ['ArrowDown', { x: 0, y: 1 }],
  ['ArrowLeft', { x: -1, y: 0 }], ['ArrowRight', { x: 1, y: 0 }],
]);

type Viewport = { width: number; height: number };

export default function FirstPersonScene({ camera, titleOpacity, viewport, initialCell, standalone, dotDiameter, modelScale }: {
  camera: IntroCamera;
  titleOpacity: number;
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
  const { field, projection, phase } = useMapPerspective(
    current, viewport, !flying && !destination, dotDiameter, standalone ? 0 : titleOpacity,
  );
  const looking = phase !== 'flat';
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

  function moveByKey(event: KeyboardEvent<HTMLDivElement>) {
    const direction = DIRECTIONS.get(event.key);
    if (!direction || looking || rolling.current) return;
    event.preventDefault();
    setShowResult(false);
    const distance = 2 * DODECAHEDRON_MAP_RADIUS;
    arrive(findNearestDodecahedronCell({ x: activeCell.x + direction.x * distance, y: activeCell.y + direction.y * distance }), SNAP_SECONDS);
  }

  function startThrow() {
    if (rolling.current || looking || destination) return false;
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
      <canvas ref={projection} data-map-projection className={styles.projection} aria-hidden="true" />
      <div
        ref={field}
        className={styles.field}
        data-first-person
        data-d12-map
        data-dragging={phase === 'pulling' || undefined}
        data-map-view={phase}
        data-d12-moving={looking || flying || Boolean(destination) || undefined}
        data-rabbit-hole={current.address}
        data-chapter={current.chapter}
        role="region"
        aria-label={`第一人称，当前落点为${chapterLabel}，拖动改变视角，松手回正，使用方向键寻找兔子洞`}
        tabIndex={0}
        inert={flying}
        onKeyDown={moveByKey}
      >
        {!looking && !flying && !destination && (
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
        blocked={looking || Boolean(destination)}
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

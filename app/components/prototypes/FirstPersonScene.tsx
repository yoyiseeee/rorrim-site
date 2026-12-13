'use client';

import dynamic from 'next/dynamic';
import { motion, useTransform } from 'framer-motion';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { assetPath } from '../../utils/assetPath';
import { ChapterImage } from './ChapterImage';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import {
  DODECAHEDRON_MAP_RADIUS,
  DODECAHEDRON_MAP_TILE,
  DODECAHEDRON_NET,
  findDodecahedronRollDestination,
  findNearestDodecahedronCell,
  rollDodecahedron,
  type DodecahedronMapCell,
} from './dodecahedronMapModel';
import { CHAPTERS, FIXED_CHAPTERS_BY_DIRECTION, type ChapterId } from './infiniteNodeMapModel';
import { getIntroViewportScale } from './introArtworkLayout';
import type { PentagonPoint } from './pentagonPatchTopology';
import type { IntroCamera } from './useIntroPan';
import mapStyles from './InfiniteNodeMapPrototype.module.css';
import styles from './FirstPersonScene.module.css';

const DodecahedronNavigator = dynamic(() => import('./DodecahedronNavigator'), { ssr: false });
const PLAYER_DISTANCE_SCALE = 1.6;
const SNAP_SECONDS = 0.36;
const ROLL_SECONDS = 0.62;
const DRAG_THRESHOLD = 3;
const DIRECTIONS = new Map<string, PentagonPoint>([
  ['ArrowUp', { x: 0, y: -1 }], ['ArrowDown', { x: 0, y: 1 }],
  ['ArrowLeft', { x: -1, y: 0 }], ['ArrowRight', { x: 1, y: 0 }],
]);

type Viewport = { width: number; height: number };
type Drag = { id: number; pointer: PentagonPoint; start: PentagonPoint; moved: boolean };
const wrap = (value: number, period: number) => ((value % period) + period) % period;

export default function FirstPersonScene({ camera, viewport, initialCell, showMarker, modelScale }: {
  camera: IntroCamera;
  viewport: Viewport;
  initialCell: DodecahedronMapCell;
  showMarker: boolean;
  modelScale: number;
}) {
  const [home] = useState(() => ({
    x: camera.x.get() + initialCell.x * PLAYER_DISTANCE_SCALE,
    y: camera.y.get() + initialCell.y * PLAYER_DISTANCE_SCALE,
  }));
  const [current, setCurrent] = useState(initialCell);
  const [destination, setDestination] = useState<DodecahedronMapCell | null>(null);
  const [rollSignal, setRollSignal] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [chapterEntrance, setChapterEntrance] = useState<ChapterId | null>(null);
  const drag = useRef<Drag | null>(null);
  const rolling = useRef(false);
  const movedSincePress = useRef(false);
  const portal = useRef<HTMLButtonElement>(null);
  const activeCell = destination ?? current;
  const sceneScale = Math.max(0.001, getIntroViewportScale(viewport));

  useEffect(() => {
    if (!showMarker) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('hole') === current.address) return;
    url.searchParams.set('hole', current.address);
    window.history.replaceState(window.history.state, '', url);
  }, [current.address, showMarker]);

  function position() {
    return { x: (home.x - camera.x.get()) / PLAYER_DISTANCE_SCALE, y: (home.y - camera.y.get()) / PLAYER_DISTANCE_SCALE };
  }

  function arrive(next: DodecahedronMapCell, duration: number) {
    setDestination(next);
    camera.move({ x: home.x - next.x * PLAYER_DISTANCE_SCALE, y: home.y - next.y * PLAYER_DISTANCE_SCALE }, duration, () => {
      rolling.current = false;
      setCurrent(next);
      setDestination(null);
    });
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || rolling.current) return;
    movedSincePress.current = false;
    drag.current = { id: event.pointerId, pointer: { x: event.clientX, y: event.clientY }, start: position(), moved: false };
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.pointer.x;
    const dy = event.clientY - gesture.pointer.y;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      gesture.moved = true;
      movedSincePress.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      camera.stop();
      gesture.start = position();
      setDestination(null);
      setDragging(true);
    }
    camera.x.set(home.x - gesture.start.x * PLAYER_DISTANCE_SCALE + dx / sceneScale);
    camera.y.set(home.y - gesture.start.y * PLAYER_DISTANCE_SCALE + dy / sceneScale);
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
    const distance = 2 * DODECAHEDRON_MAP_RADIUS;
    arrive(findNearestDodecahedronCell({ x: activeCell.x + direction.x * distance, y: activeCell.y + direction.y * distance }), SNAP_SECONDS);
  }

  function roll() {
    if (rolling.current || drag.current || chapterEntrance) return;
    const result = rollDodecahedron();
    rolling.current = true;
    setRollSignal((value) => value + 1);
    arrive(findDodecahedronRollDestination(position(), result.faceIndex, result.chapter), ROLL_SECONDS);
  }

  function closeEntrance() {
    setChapterEntrance(null);
    window.requestAnimationFrame(() => portal.current?.focus({ preventScroll: true }));
  }

  return (
    <>
      <NearbyHoles camera={camera} home={home} viewport={viewport} sceneScale={sceneScale} />
      <div
        className={styles.field}
        data-first-person
        data-d12-map
        data-dragging={dragging || undefined}
        data-d12-moving={Boolean(destination) || undefined}
        data-rabbit-hole={current.address}
        data-chapter={current.chapter}
        role="region"
        aria-label="第一人称，拖动或使用方向键寻找兔子洞"
        tabIndex={0}
        inert={Boolean(chapterEntrance)}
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
        <button
          ref={portal}
          className={styles.portal}
          type="button"
          data-rabbit-portal
          disabled={dragging || Boolean(destination)}
          aria-label={`进入${d12ChapterNumberAssets[current.chapter].label}章节入口`}
          onClick={(event) => {
            if ((event.detail > 0 && movedSincePress.current) || destination || dragging) return;
            setChapterEntrance(current.chapter);
          }}
        >
          {showMarker && <span aria-hidden="true" className={styles.centerDot} data-d12-center-marker />}
          <span aria-hidden="true" className={styles.portalLabel}>{d12ChapterNumberAssets[current.chapter].label}</span>
        </button>
      </div>
      <aside className={mapStyles.d12MapChrome} inert={Boolean(chapterEntrance)}>
        <DodecahedronNavigator
          currentFaceIndex={activeCell.faceIndex}
          chaptersByDirection={FIXED_CHAPTERS_BY_DIRECTION}
          modelScale={modelScale}
          lineWidth={1}
          visualMode="numbers"
          interactive
          rollSignal={rollSignal}
          rollDuration={ROLL_SECONDS * 1000}
          readoutChapter={activeCell.chapter}
          onClick={roll}
        />
        <output className={mapStyles.d12MapReadout} aria-live="polite">
          {rollSignal > 0 && !dragging ? d12ChapterNumberAssets[current.chapter].label : ''}
        </output>
      </aside>
      {chapterEntrance && <ChapterEntrance chapter={chapterEntrance} onClose={closeEntrance} />}
    </>
  );
}

function NearbyHoles({ camera, home, viewport, sceneScale }: {
  camera: IntroCamera;
  home: PentagonPoint;
  viewport: Viewport;
  sceneScale: number;
}) {
  const id = useId();
  const tile = DODECAHEDRON_MAP_TILE;
  const scale = sceneScale * PLAYER_DISTANCE_SCALE;
  const width = tile.width * scale;
  const height = tile.height * scale;
  const phaseX = useTransform(camera.x, (x) => wrap(viewport.width / 2 + (x - home.x) * sceneScale + tile.left * scale, width));
  const phaseY = useTransform(camera.y, (y) => wrap(viewport.height / 2 + (y - home.y) * sceneScale + tile.top * scale, height));

  return (
    <svg data-nearby-rabbit-holes className={styles.nearby} aria-hidden="true">
      <defs>
        <pattern id={id} width={width} height={height} patternUnits="userSpaceOnUse">
          {DODECAHEDRON_NET.faces.map(({ faceIndex, centerPoint }) => (
            <circle key={faceIndex} cx={(centerPoint.x - tile.left) * scale} cy={(centerPoint.y - tile.top) * scale} r="3" />
          ))}
        </pattern>
      </defs>
      <motion.g style={{ x: phaseX, y: phaseY }}>
        <rect x={-width} y={-height} width={viewport.width + width} height={viewport.height + height} fill={`url(#${id})`} />
      </motion.g>
    </svg>
  );
}

function ChapterEntrance({ chapter, onClose }: { chapter: ChapterId; onClose: () => void }) {
  const artwork = CHAPTERS.find(({ id }) => id === chapter)!;
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);

  return (
    <section
      className={styles.entrance}
      role="dialog"
      aria-modal="true"
      aria-label={`${artwork.label} 章节入口`}
      data-chapter-entrance={chapter}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
        if (event.key === 'Tab') event.preventDefault();
      }}
    >
      <button ref={back} type="button" className={styles.back} onClick={onClose}>← 返回落点</button>
      <div className={styles.wordmark}><ChapterImage src={artwork.src} label={artwork.label} /></div>
      <div className={styles.mirror} style={{ backgroundImage: `url(${assetPath('/Mirror.png')})` }} aria-hidden="true" />
    </section>
  );
}

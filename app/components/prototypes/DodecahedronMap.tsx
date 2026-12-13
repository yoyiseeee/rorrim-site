'use client';

import dynamic from 'next/dynamic';
import { motion, useTransform } from 'framer-motion';
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import {
  DODECAHEDRON_MAP_RADIUS,
  DODECAHEDRON_MAP_TILE,
  DODECAHEDRON_NET,
  findNearestDodecahedronCell,
  getDodecahedronMapCell,
  rollDodecahedron,
  type DodecahedronMapCell,
} from './dodecahedronMapModel';
import { FIXED_CHAPTERS_BY_DIRECTION, type ChapterId } from './infiniteNodeMapModel';
import { getIntroViewportScale } from './introArtworkLayout';
import { getEdge, type PentagonPoint } from './pentagonPatchTopology';
import type { IntroCamera } from './useIntroPan';
import styles from './InfiniteNodeMapPrototype.module.css';

const DodecahedronNavigator = dynamic(() => import('./DodecahedronNavigator'), { ssr: false });
const MAP_SNAP_SECONDS = 0.36;
const MAP_ROLL_SECONDS = 0.62;
const DRAG_THRESHOLD = 3;
const DIRECTIONS: Record<string, PentagonPoint> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

type Viewport = { width: number; height: number };
type Arrival = { cell: DodecahedronMapCell; chapter?: ChapterId };
type Drag = { id: number; pointer: PentagonPoint; start: PentagonPoint; moved: boolean };
type Edge = ReturnType<typeof getEdge>;

const edgeKey = ({ start, end }: Edge) => [start, end].map(({ x, y }) => `${Math.round(x * 10000)},${Math.round(y * 10000)}`).sort().join('/');
const foldKeys = new Set(DODECAHEDRON_NET.foldLines.map(edgeKey));
const netBoundary = new Map<string, Edge>();
for (const { vertices } of DODECAHEDRON_NET.faces) {
  vertices.forEach((_, index) => {
    const edge = getEdge(vertices, index);
    const key = edgeKey(edge);
    if (!foldKeys.has(key)) netBoundary.set(key, edge);
  });
}
const pathFromEdges = (edges: Iterable<Edge>) => Array.from(edges, ({ start, end }) =>
  `M${start.x},${start.y}L${end.x},${end.y}`).join('');
const outlinePath = pathFromEdges(netBoundary.values());
const foldPath = pathFromEdges(DODECAHEDRON_NET.foldLines);
const wrap = (value: number, period: number) => ((value % period) + period) % period;
const faceNumber = (faceIndex: number) => String(faceIndex + 1).padStart(2, '0');

export default function DodecahedronMap({ camera, viewport, showMarker, modelScale }: {
  camera: IntroCamera;
  viewport: Viewport;
  showMarker: boolean;
  modelScale: number;
}) {
  const [home] = useState(() => ({ x: camera.x.get(), y: camera.y.get() }));
  const [current, setCurrent] = useState<Arrival>(() => ({ cell: getDodecahedronMapCell(0) }));
  const [destination, setDestination] = useState<Arrival | null>(null);
  const [rollSignal, setRollSignal] = useState(0);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<Drag | null>(null);
  const rolling = useRef(false);
  const activeCell = destination?.cell ?? current.cell;
  const activeChapter = destination ? destination.chapter : current.chapter;
  const scale = getIntroViewportScale(viewport);
  const usableScale = Math.max(0.001, scale);

  function position() {
    return { x: home.x - camera.x.get(), y: home.y - camera.y.get() };
  }

  function arrive(next: Arrival, duration: number) {
    setDestination(next);
    const { x, y } = next.cell;
    camera.move({ x: home.x - x, y: home.y - y }, duration, () => {
      rolling.current = false;
      setCurrent(next);
      setDestination(null);
    });
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || rolling.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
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
      camera.stop();
      gesture.start = position();
      setDestination(null);
      setDragging(true);
    }
    camera.x.set(home.x - gesture.start.x + dx / usableScale);
    camera.y.set(home.y - gesture.start.y + dy / usableScale);
  }

  function release(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    drag.current = null;
    if (!gesture.moved) return;
    setDragging(false);
    arrive({ cell: findNearestDodecahedronCell(position()) }, MAP_SNAP_SECONDS);
  }

  function moveByKey(event: KeyboardEvent<HTMLDivElement>) {
    const direction = DIRECTIONS[event.key];
    if (!direction || drag.current || rolling.current) return;
    event.preventDefault();
    const distance = 2 * DODECAHEDRON_MAP_RADIUS;
    arrive({ cell: findNearestDodecahedronCell({ x: activeCell.x + direction.x * distance, y: activeCell.y + direction.y * distance }) }, MAP_SNAP_SECONDS);
  }

  function roll() {
    if (rolling.current || drag.current) return;
    const local = findNearestDodecahedronCell(position());
    const result = rollDodecahedron();
    rolling.current = true;
    setRollSignal((value) => value + 1);
    arrive({ cell: getDodecahedronMapCell(result.faceIndex, local.column, local.row), chapter: result.chapter }, MAP_ROLL_SECONDS);
  }

  return (
    <>
      <MapPattern camera={camera} home={home} viewport={viewport} scale={usableScale} cell={activeCell} chapter={activeChapter} />
      {showMarker && <div className={styles.d12Center} data-d12-center-marker aria-hidden="true" />}
      <div
        className={styles.d12MapInput}
        data-d12-map
        data-d12-dragging={dragging || undefined}
        data-d12-moving={Boolean(destination) || undefined}
        data-d12-cell={`${current.cell.column},${current.cell.row},${current.cell.faceIndex}`}
        role="region"
        aria-label="十二面地图，拖动或用方向键探索"
        tabIndex={0}
        onPointerDown={beginDrag}
        onPointerMove={pan}
        onPointerUp={release}
        onLostPointerCapture={release}
        onKeyDown={moveByKey}
      />
      <aside className={styles.d12MapChrome}>
        <DodecahedronNavigator
          currentFaceIndex={activeCell.faceIndex}
          chaptersByDirection={FIXED_CHAPTERS_BY_DIRECTION}
          modelScale={modelScale}
          lineWidth={1}
          visualMode="numbers"
          interactive
          rollSignal={rollSignal}
          rollDuration={MAP_ROLL_SECONDS * 1000}
          readoutChapter={activeChapter}
          onClick={roll}
        />
        <output className={styles.d12MapReadout} data-d12-outcome={current.chapter} aria-live="polite">
          面 {faceNumber(current.cell.faceIndex)}{current.chapter ? ` · ${d12ChapterNumberAssets[current.chapter].label}` : ''}
        </output>
      </aside>
    </>
  );
}

function MapPattern({ camera, home, viewport, scale, cell, chapter }: {
  camera: IntroCamera;
  home: PentagonPoint;
  viewport: Viewport;
  scale: number;
  cell: DodecahedronMapCell;
  chapter?: ChapterId;
}) {
  const id = useId().replaceAll(':', '');
  const box = DODECAHEDRON_MAP_TILE;
  const width = box.width * scale;
  const height = box.height * scale;
  const phaseX = useTransform(camera.x, (x) => wrap(viewport.width / 2 + (x - home.x + box.left) * scale, width));
  const phaseY = useTransform(camera.y, (y) => wrap(viewport.height / 2 + (y - home.y + box.top) * scale, height));
  const selectedX = useTransform(camera.x, (x) => viewport.width / 2 + (x - home.x + cell.x) * scale);
  const selectedY = useTransform(camera.y, (y) => viewport.height / 2 + (y - home.y + cell.y) * scale);
  const face = DODECAHEDRON_NET.faces[cell.faceIndex];
  const local = face.vertices.map(({ x, y }) => ({ x: (x - face.centerPoint.x) * scale, y: (y - face.centerPoint.y) * scale }));
  const selectedEdge = chapter ? getEdge(local, face.chapters.indexOf(chapter)) : null;

  return (
    <svg className={styles.d12MapPlane} aria-hidden="true">
      <defs>
        <pattern id={id} width={width} height={height} patternUnits="userSpaceOnUse">
          <g transform={`scale(${scale}) translate(${-box.left} ${-box.top})`}>
            <path className={styles.d12NetOutline} d={outlinePath} />
            <path className={styles.d12NetCrease} d={foldPath} />
            {DODECAHEDRON_NET.faces.map(({ faceIndex, centerPoint }) => (
              <g key={faceIndex} transform={`translate(${centerPoint.x} ${centerPoint.y})`}>
                <circle className={styles.d12MapHole} r="4.2" />
                <text className={styles.d12MapFaceNumber} y="-17">{faceNumber(faceIndex)}</text>
              </g>
            ))}
          </g>
        </pattern>
      </defs>
      <motion.g style={{ x: phaseX, y: phaseY }}>
        <rect x={-width} y={-height} width={viewport.width + width} height={viewport.height + height} fill={`url(#${id})`} />
      </motion.g>
      <motion.g style={{ x: selectedX, y: selectedY }}>
        <polygon className={styles.d12SelectedFace} points={local.map(({ x, y }) => `${x},${y}`).join(' ')} />
        {selectedEdge && <path className={styles.d12SelectedEdge} d={pathFromEdges([selectedEdge])} />}
      </motion.g>
    </svg>
  );
}

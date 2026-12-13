'use client';

import { animate, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPentagonUnit } from '../../components/prototypes/infiniteNodeMapModel';
import {
  CUBE_MAP_FACES,
  CUBE_MAP_ORIGIN,
  CUBE_MAP_PERIOD,
  CUBE_TO_PENTAGON_ROTATION,
  getCubeMapCell,
  getCubeMapDestination,
  rollCubeMapFace,
  type CubeMapFace,
  type MapPoint,
} from '../../components/prototypes/cubeMapModel';
import styles from './CubeMap.module.css';

const CELL = 152;
const pentagon = createPentagonUnit({ radius: 43, chapterEdgeOffset: 0, rotation: 0 }).vertices
  .map(({ x, y }) => `${x},${y}`).join(' ');
const repeatCells = Array.from({ length: CUBE_MAP_PERIOD.x * CUBE_MAP_PERIOD.y }, (_, index) =>
  getCubeMapCell({ x: index % CUBE_MAP_PERIOD.x, y: Math.floor(index / CUBE_MAP_PERIOD.x) }));
const keySteps: Record<string, MapPoint> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

function cubeFaceRotation([x, y, z]: CubeMapFace['normal'], inverse = 1) {
  if (x !== 0) return `rotateY(${inverse * 90 * x}deg)`;
  if (y !== 0) return `rotateX(${inverse * 90 * y}deg)`;
  return `rotateY(${z < 0 ? 180 : 0}deg)`;
}

export default function CubeMapPage() {
  const map = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [position, setPosition] = useState<MapPoint>(CUBE_MAP_ORIGIN);
  const positionRef = useRef<MapPoint>(CUBE_MAP_ORIGIN);
  const animationRef = useRef<{ stop: () => void } | null>(null);
  const destinationRef = useRef<ReturnType<typeof getCubeMapCell> | null>(null);
  const drag = useRef<{ id: number; cursor: MapPoint; origin: MapPoint } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [destination, setDestination] = useState<ReturnType<typeof getCubeMapCell> | null>(null);
  const reducedMotion = useReducedMotion();
  const current = getCubeMapCell(position);
  const net = destination?.net ?? current.net;
  const face = destination?.face ?? current.face;
  const panX = size.width / 2 - position.x * CELL;
  const panY = size.height / 2 - position.y * CELL;

  useEffect(() => {
    const field = map.current;
    if (!field) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(field);
    return () => {
      observer.disconnect();
      animationRef.current?.stop();
    };
  }, []);

  function locate(point: MapPoint) {
    positionRef.current = point;
    setPosition(point);
  }

  function markDestination(cell: ReturnType<typeof getCubeMapCell> | null) {
    destinationRef.current = cell;
    setDestination(cell);
  }

  function moveTo(point: MapPoint) {
    animationRef.current?.stop();
    animationRef.current = null;
    const from = positionRef.current;
    if (reducedMotion || (from.x === point.x && from.y === point.y)) {
      locate(point);
      markDestination(null);
      return;
    }
    markDestination(getCubeMapCell(point));
    animationRef.current = animate(0, 1, {
      duration: 0.52,
      ease: [0.24, 0.72, 0.28, 1],
      onUpdate: (progress) => locate({ x: from.x + (point.x - from.x) * progress, y: from.y + (point.y - from.y) * progress }),
      onComplete: () => {
        animationRef.current = null;
        markDestination(null);
      },
    });
  }

  function selectFace(nextFace: CubeMapFace) {
    const origin = destinationRef.current ?? getCubeMapCell(positionRef.current);
    moveTo(getCubeMapDestination(origin.net, nextFace));
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    animationRef.current?.stop();
    animationRef.current = null;
    markDestination(null);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, cursor: { x: event.clientX, y: event.clientY }, origin: positionRef.current };
    setDragging(true);
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    locate({ x: start.origin.x - (event.clientX - start.cursor.x) / CELL, y: start.origin.y - (event.clientY - start.cursor.y) / CELL });
  }

  function stopDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
  }

  function moveByKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = keySteps[event.key];
    if (!step) return;
    event.preventDefault();
    const from = destinationRef.current ?? getCubeMapCell(positionRef.current);
    moveTo({ x: from.x + step.x, y: from.y + step.y });
  }

  return (
    <main className={styles.layout}>
      <div
        ref={map}
        className={styles.field}
        data-cube-field
        data-dragging={dragging || undefined}
        aria-label="平面地图。拖动或使用方向键浏览。"
        role="region"
        tabIndex={0}
        onPointerDown={beginDrag}
        onPointerMove={pan}
        onPointerUp={stopDrag}
        onLostPointerCapture={stopDrag}
        onKeyDown={moveByKey}
      >
        <svg className={styles.plane} aria-hidden="true">
          <defs>
            <pattern id="rabbit-holes" x={panX - CELL / 2} y={panY - CELL / 2}
              width={CUBE_MAP_PERIOD.x * CELL} height={CUBE_MAP_PERIOD.y * CELL} patternUnits="userSpaceOnUse">
              {repeatCells.map(({ x, y, face: cellFace }) => (
                <g key={`${x},${y}`} transform={`translate(${x * CELL} ${y * CELL})`}>
                  <path className={styles.grid} d={`M0 ${CELL}V0H${CELL}`} />
                  <g transform={`translate(${CELL / 2} ${CELL / 2})`}>
                    <polygon className={styles.pentagon} points={pentagon} />
                    <circle className={styles.hole} r="2.4" />
                    <text className={styles.cellNumber} y="-19">{String(cellFace.number).padStart(2, '0')}</text>
                    <text className={styles.cellChapter} y="65">{cellFace.chapter.label}</text>
                  </g>
                </g>
              ))}
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#rabbit-holes)" />
          <g transform={`translate(${panX} ${panY})`}>
            {CUBE_MAP_FACES.map((cell) => (
              <rect key={cell.number} className={styles.netCell}
                x={(net.x + cell.x - 0.5) * CELL} y={(net.y + cell.y - 0.5) * CELL} width={CELL} height={CELL} />
            ))}
            <rect className={styles.targetCell} x={(net.x + face.x - 0.5) * CELL} y={(net.y + face.y - 0.5) * CELL}
              width={CELL} height={CELL} />
          </g>
        </svg>
        <span className={styles.center} aria-hidden="true" />
        <p className={styles.position} aria-hidden="true">[{current.x}, {current.y}]</p>
      </div>

      <aside className={styles.panel}>
        <Link href="/" className={styles.back}>← 回到 Intro</Link>
        <h1>六面地图</h1>
        <p className={styles.note}>拖动画布探索，点选任一面查看对应兔子洞。</p>
        <div className={styles.cubeScene} aria-hidden="true">
          <div className={styles.cube} style={{ transform: `rotateX(-15deg) rotateY(25deg) ${cubeFaceRotation(face.normal, -1)}` }}>
            {CUBE_MAP_FACES.map((cell) => (
              <div key={cell.number} className={styles.face} data-selected={cell.number === face.number || undefined}
                style={{ transform: `${cubeFaceRotation(cell.normal)} translateZ(var(--half-cube))` }}>
                <strong>{String(cell.number).padStart(2, '0')}</strong>
                <span>{cell.chapter.label}</span>
              </div>
            ))}
          </div>
        </div>
        <p className={styles.location} data-cube-current={face.number} aria-live="polite">
          {String(face.number).padStart(2, '0')} · {face.chapter.label}
        </p>
        <button className={styles.roll} type="button" onClick={() => selectFace(rollCubeMapFace())}>掷骰</button>
        <ul className={styles.outcomes}>
          {CUBE_MAP_FACES.map((cell) => (
            <li key={cell.number}>
              <button type="button" aria-pressed={cell.number === face.number} onClick={() => selectFace(cell)}>
                <span>{String(cell.number).padStart(2, '0')}</span><span>{cell.chapter.label}</span><span>1/6</span>
              </button>
            </li>
          ))}
        </ul>
        <details className={styles.rules}>
          <summary>平铺与分配规则</summary>
          <p>六格展开图可沿向量 (6, 0) 与 (−2, 1) 重复。灰色六格是一组可以折成立方体的展开图，跨组边缘用于平面浏览。</p>
          <p>从立方体体对角线看，六面法线的投影相隔 60°。本稿把投影顺时针偏转 {CUBE_TO_PENTAGON_ROTATION}°，按 Intro 的五个 72° 扇区分配章节。</p>
        </details>
      </aside>
    </main>
  );
}

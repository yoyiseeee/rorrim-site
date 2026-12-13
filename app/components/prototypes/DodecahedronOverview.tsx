'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import {
  DODECAHEDRON_MAP_RADIUS,
  DODECAHEDRON_MAP_TILE,
  DODECAHEDRON_NET,
  FIRST_PERSON_PATH,
  getDodecahedronMapCell,
  parseRabbitHoleAddress,
  type DodecahedronMapCell,
} from './dodecahedronMapModel';
import { getEdge, type PentagonPoint } from './pentagonPatchTopology';
import styles from './DodecahedronOverview.module.css';

type Edge = ReturnType<typeof getEdge>;
type Viewport = { width: number; height: number };
type Drag = { id: number; start: PentagonPoint; center: PentagonPoint; moved: boolean };

const tile = DODECAHEDRON_MAP_TILE;
const scaleBarUnits = Math.round(2 * DODECAHEDRON_MAP_RADIUS / 100) * 100;
const edges = new Map<string, Edge>();
const edgeKey = ({ start, end }: Edge) => [start, end].map(({ x, y }) => `${Math.round(x * 10000)},${Math.round(y * 10000)}`).sort().join('/');
const creases = new Set(DODECAHEDRON_NET.foldLines.map(edgeKey));
for (const { vertices } of DODECAHEDRON_NET.faces) {
  vertices.forEach((_, index) => {
    const edge = getEdge(vertices, index);
    const key = edgeKey(edge);
    if (!creases.has(key)) edges.set(key, edge);
  });
}
const makePath = (lines: Iterable<Edge>) => Array.from(lines, ({ start, end }) => `M${start.x},${start.y}L${end.x},${end.y}`).join('');
const boundaryPath = makePath(edges.values());
const creasePath = makePath(DODECAHEDRON_NET.foldLines);
const faceNumber = (faceIndex: number) => String(faceIndex + 1).padStart(2, '0');
const DIRECTIONS = new Map<string, PentagonPoint>([
  ['ArrowUp', { x: 0, y: -1 }], ['ArrowDown', { x: 0, y: 1 }],
  ['ArrowLeft', { x: -1, y: 0 }], ['ArrowRight', { x: 1, y: 0 }],
]);

function groupCenter(cell: DodecahedronMapCell): PentagonPoint {
  return { x: tile.left + (cell.column + 0.5) * tile.width, y: tile.top + (cell.row + 0.5) * tile.height };
}

export default function DodecahedronOverview() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return mounted ? <Overview /> : <main className={styles.layout} />;
}

function Overview() {
  const [selected, setSelected] = useState(() =>
    parseRabbitHoleAddress(new URLSearchParams(window.location.search).get('hole')) ?? getDodecahedronMapCell(0));
  const [center, setCenter] = useState(() => groupCenter(selected));
  const [size, setSize] = useState<Viewport>({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const field = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const movedSincePress = useRef(false);
  const figure = useId();
  const groupsAcross = size.width >= 750 ? 2.65 : 1.55;
  const scale = Math.max(0.001, Math.min(size.width / (tile.width * groupsAcross), size.height / (tile.height * 1.6)));
  const view = { x: center.x - size.width / (2 * scale), y: center.y - size.height / (2 * scale), width: size.width / scale, height: size.height / scale };
  const groups = [];
  for (let row = Math.floor((view.y - tile.top) / tile.height); row <= Math.floor((view.y + view.height - tile.top) / tile.height); row++) {
    for (let column = Math.floor((view.x - tile.left) / tile.width); column <= Math.floor((view.x + view.width - tile.left) / tile.width); column++) {
      groups.push({ column, row });
    }
  }

  useEffect(() => {
    if (!field.current) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(field.current);
    return () => observer.disconnect();
  }, []);

  function select(next: DodecahedronMapCell) {
    setSelected(next);
    const url = new URL(window.location.href);
    url.searchParams.set('hole', next.address);
    window.history.replaceState(window.history.state, '', url);
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    movedSincePress.current = false;
    drag.current = { id: event.pointerId, start: { x: event.clientX, y: event.clientY }, center, moved: false };
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    const dx = event.clientX - gesture.start.x;
    const dy = event.clientY - gesture.start.y;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < 3) return;
      gesture.moved = true;
      movedSincePress.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    setCenter({ x: gesture.center.x - dx / scale, y: gesture.center.y - dy / scale });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== drag.current?.id) return;
    drag.current = null;
    setDragging(false);
  }

  function moveByKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = DIRECTIONS.get(event.key);
    if (!step) return;
    event.preventDefault();
    setCenter((point) => ({ x: point.x + step.x * tile.width, y: point.y + step.y * tile.height }));
  }

  const title = d12ChapterNumberAssets[selected.chapter].label;

  return (
    <main className={styles.layout} data-world-overview>
      <header className={styles.heading}>
        <h1>上帝视角</h1>
        <p>拖动画布浏览世界。点选黑点查看它对应的章节。</p>
      </header>

      <div
        ref={field}
        className={styles.field}
        data-overview-field
        data-dragging={dragging || undefined}
        role="region"
        aria-label="世界架构图"
        tabIndex={0}
        onPointerDown={beginDrag}
        onPointerMove={pan}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onPointerLeave={(event) => {
          if (!drag.current?.moved) endDrag(event);
        }}
        onKeyDown={moveByKey}
      >
        {size.width > 0 && size.height > 0 && (
          <svg className={styles.diagram} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}>
            <defs>
              <g id={figure}>
                <path className={styles.boundary} d={boundaryPath} />
                <path className={styles.crease} d={creasePath} />
              </g>
            </defs>
            {groups.map(({ column, row }) => {
              const selectedGroup = selected.column === column && selected.row === row;
              return (
                <g key={`${column},${row}`} transform={`translate(${column * tile.width} ${row * tile.height})`}>
                  {selectedGroup && <polygon
                    className={styles.selectedFace}
                    points={DODECAHEDRON_NET.faces[selected.faceIndex].vertices.map(({ x, y }) => `${x},${y}`).join(' ')}
                  />}
                  <use href={`#${figure}`} aria-hidden="true" />
                  <text className={styles.groupLabel} x={tile.left + 10 / scale} y={tile.top + 13 / scale}
                    fontSize={11 / scale} aria-hidden="true">[{column}, {row}]</text>
                  {DODECAHEDRON_NET.faces.map((face) => {
                    const point = getDodecahedronMapCell(face.faceIndex, column, row);
                    const active = selected.address === point.address;
                    return (
                      <g key={face.faceIndex} className={styles.hole} role="button" tabIndex={0} aria-pressed={active}
                        data-overview-hole={point.address} data-chapter={point.chapter}
                        aria-label={`区块 ${column}, ${row} 落点 ${faceNumber(face.faceIndex)}，${d12ChapterNumberAssets[point.chapter].label}`}
                        transform={`translate(${face.centerPoint.x} ${face.centerPoint.y})`}
                        onClick={() => { if (!movedSincePress.current) select(point); }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            select(point);
                          }
                        }}
                      >
                        <circle className={styles.hitArea} r={15 / scale} />
                        <circle className={styles.focusRing} r={8 / scale} />
                        <circle className={styles.dot} r={3.8 / scale} />
                        <text className={styles.faceNumber} y={-10 / scale} fontSize={10 / scale} aria-hidden="true">{faceNumber(face.faceIndex)}</text>
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        )}
        <div className={styles.scale} aria-hidden="true">
          <span style={{ width: scaleBarUnits * scale }} />{scaleBarUnits} 地图单位
        </div>
      </div>

      <aside className={styles.details} data-selected-hole={selected.address}>
        <h2>当前落点</h2>
        <p className={styles.chapter}>{title}</p>
        <dl className={styles.address}>
          <dt>区块</dt><dd>{selected.column}, {selected.row}</dd>
          <dt>面号</dt><dd>{faceNumber(selected.faceIndex)}</dd>
          <dt>世界坐标</dt><dd>{Math.round(selected.x)}, {Math.round(selected.y)}</dd>
        </dl>
        <Link className={styles.open} href={{ pathname: FIRST_PERSON_PATH, query: { hole: selected.address } }} target="_blank" rel="noopener">
          在第一人称查看 <span aria-hidden="true">↗</span>
        </Link>

        <div className={styles.legend}>
          <h2>图例</h2>
          <ul>
            <li><span className={styles.outlineKey} />展开图边界</li>
            <li><span className={styles.creaseKey} />十二面体折边</li>
            <li><span className={styles.holeKey} />章节入口</li>
          </ul>
          <p>每个面被掷中的概率都是 1/12。相同面号在所有区块都对应同一章。</p>
        </div>
      </aside>
    </main>
  );
}

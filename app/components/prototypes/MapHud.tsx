import { motion, useTransform, type MotionValue } from 'framer-motion';
import { useEffect, useState, type CSSProperties } from 'react';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import type { DodecahedronMapCell } from './dodecahedronMapModel';
import { DODECAHEDRON_EDGE_CHAPTERS } from './dodecahedronTopology';
import type { MapExploration } from './mapExploration';
import styles from './InfiniteNodeMapPrototype.module.css';

const digits = (value: number) => String(value).padStart(2, '0');

// Keep the hover strip on the drag surface, below the clickable die.
export function MapHudTrigger() {
  return <div className={styles.hudTrigger} aria-hidden="true" />;
}

export default function MapHud({ current, exploration, zoom }: {
  current: DodecahedronMapCell;
  exploration: MapExploration;
  zoom: MotionValue<number>;
}) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), 3400);
    return () => window.clearTimeout(timer);
  }, []);

  const zoomLabel = useTransform(zoom, value => `${Math.round(value * 100)}%`);
  const unit = exploration.units.get(current.address);
  const rows = [
    ['STEP', unit ? digits(unit.step) : '—'],
    ['CH', digits(d12ChapterNumberAssets[current.chapter].number)],
    ['FACE', digits(current.faceIndex + 1)],
    ['FOUND', `${digits(exploration.chaptersFound)}/${digits(DODECAHEDRON_EDGE_CHAPTERS.length)}`],
    ['ZOOM', zoomLabel],
  ] as const;

  return (
    <div data-map-hud className={`${styles.hudDock} ${styles.mapHud}${settled ? ` ${styles.hudDockSettled}` : ''}`}>
      <div className={`${styles.topHud} ${styles.hudEnglish}`} lang="en">
        {rows.map(([label, value], index) => (
          <span key={label} style={{ '--hud-row-index': index } as CSSProperties}>
            <span>{label}</span>{' '}<motion.span>{value}</motion.span>
          </span>
        ))}
      </div>
    </div>
  );
}

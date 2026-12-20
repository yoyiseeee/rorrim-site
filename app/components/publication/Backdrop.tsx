'use client';

import { useMotionValue } from 'framer-motion';
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { IntroArtworkUnit } from '../prototypes/IntroScene';
import { INTRO_SCROLL_RANGE, useIntroLoop } from '../prototypes/useIntroLoop';
import { getIntroViewportScale, INTRO_DESIGN_VIEWPORT, INTRO_STAGE_CENTER, INTRO_UNIT_HEIGHT } from '../prototypes/introArtworkLayout';
import styles from '../prototypes/InfiniteNodeMapPrototype.module.css';

// Reuse the actual Intro canvas, including its scroll anchors and spring,
// without instantiating its panels, letter bodies, mirror or hotspots.
export function Backdrop({ width, height }: { width: number; height: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const pan = useMotionValue(0);
  const cursor = useRef<{ x: number; y: number } | null>(null);
  const pointer = useMotionValue<{ x: number; y: number } | null>(null);
  const scale = Math.max(0.001, getIntroViewportScale({ width, height }));
  const { anchor, trackOffset, unit, units, getScrollY, updateWindow } =
    useIntroLoop(scroller, height / scale, pan, false, false);
  const stage = {
    width: width / scale, height: height / scale, transform: `translate(-50%, -50%) scale(${scale})`,
    '--intro-stage-width': INTRO_DESIGN_VIEWPORT.width + 'px',
    '--intro-stage-height': INTRO_DESIGN_VIEWPORT.height + 'px',
    '--intro-scroll-range': INTRO_SCROLL_RANGE + 'px',
  } as CSSProperties;

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const x = INTRO_STAGE_CENTER.x + (e.clientX - width / 2) / scale;
      const y = INTRO_STAGE_CENTER.y + (e.clientY - height / 2) / scale;
      cursor.current = { x, y };
      pointer.set({ x, y: y + getScrollY() });
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, [getScrollY, width, height, scale, pointer]);

  useLayoutEffect(() => {
    const p = cursor.current;
    if (p) pointer.set({ x: p.x, y: p.y + getScrollY() });
  }, [units, pointer, getScrollY]);

  return <section className={styles.introScene} style={stage} aria-hidden="true">
    <div ref={scroller} className={styles.introScroller} data-intro-scroller tabIndex={-1}
      onScroll={() => {
        updateWindow();
        const p = cursor.current;
        if (p) pointer.set({ x: p.x, y: p.y + getScrollY() });
      }}>
      <div className={styles.introArtworkField}>
        <div className={styles.introCanvas} style={{ top: `calc(50% + ${trackOffset - INTRO_STAGE_CENTER.y}px)` }}>
          <div className={styles.introBackdrop} style={{
            left: INTRO_STAGE_CENTER.x - width / (2 * scale), width: width / scale,
            top: (-units.length / 2) * INTRO_UNIT_HEIGHT, height: (units.length + 1) * INTRO_UNIT_HEIGHT,
          }} />
          {units.map(index => <IntroArtworkUnit key={index} index={index} current={index === unit}
            top={index * INTRO_UNIT_HEIGHT - anchor} animation="shown" pointer={pointer}
            showGuide={false} showDots={false} showChapters mirrorOpen={false} starting={false}
            lettersActive={false} interactive followingPointer resting={false} artworkOnly />)}
        </div>
      </div>
    </div>
  </section>;
}

import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { MotionValue } from 'framer-motion';
import { assetPath } from '../../utils/assetPath';
import type { PentagonPoint } from './pentagonPatchTopology';
import styles from './FirstPersonScene.module.css';

const OPEN = assetPath('/cursors/macos-open-hand-low.png');
const CLOSED = assetPath('/cursors/macos-closed-hand-low.png');
const ARROW = assetPath('/cursors/macos-arrow.png');

export default function MapCursor({ zoom, lastMouse }: {
  zoom: MotionValue<number>;
  lastMouse: RefObject<PentagonPoint | null>;
}) {
  const cursor = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const node = cursor.current;
    const game = node?.parentElement;
    if (!node || !game) return;
    let point = lastMouse.current;
    let ready = false;
    const events = new AbortController();
    const options = { passive: true, signal: events.signal };

    const update = () => {
      if (!point || !ready || !document.hasFocus()) {
        game.removeAttribute('data-custom-cursor');
        return;
      }
      // Raster at 300% so a magnified hand still has crisp edges.
      node.style.transform = `translate3d(${point.x}px, ${point.y}px, 0) scale(${zoom.get() / 3})`;
      if (!game.hasAttribute('data-custom-cursor')) game.setAttribute('data-custom-cursor', '');
    };
    const move = (e: PointerEvent) => {
      point = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null;
      update();
    };
    const leave = () => { point = null; update(); };
    game.addEventListener('pointermove', move, options);
    game.addEventListener('pointerdown', move, options);
    game.addEventListener('pointerenter', move, options);
    game.addEventListener('pointerleave', leave, options);
    window.addEventListener('blur', leave, options);
    const unsubscribe = zoom.on('change', update);
    // Leave the native cursor available until every shape is ready.
    Promise.all([OPEN, CLOSED, ARROW].map(src => {
      const img = new Image();
      img.src = src;
      return img.decode();
    })).then(() => {
      if (events.signal.aborted) return;
      ready = true;
      update();
    }).catch(() => {});
    return () => {
      events.abort();
      unsubscribe();
      game.removeAttribute('data-custom-cursor');
    };
  }, [lastMouse, zoom]);

  return (
    <span ref={cursor} className={styles.cursor} data-map-cursor aria-hidden="true">
      <span style={{ backgroundImage: `url("${OPEN}")` }} />
      <span style={{ backgroundImage: `url("${CLOSED}")` }} />
      <span style={{ backgroundImage: `url("${ARROW}")` }} />
    </span>
  );
}

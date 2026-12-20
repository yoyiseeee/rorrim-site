'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { assetPath } from '../../utils/assetPath';
import { readStoredSettings, SETTINGS_STORAGE_KEY, DEFAULT_PROTOTYPE_SETTINGS } from '../prototypes/infiniteNodeMapSettings';
import { Backdrop } from './Backdrop';
import { BOOK, allPages, printerSpreads } from './binding';
import { GRID, type Proof } from './composition';
import type { Journey } from './journey';
import { mountReader, type Download } from './reader';
import styles from './Publication.module.css';

function getOpacity() {
  try { return readStoredSettings(localStorage.getItem(SETTINGS_STORAGE_KEY)).titleOpacity; }
  catch { return DEFAULT_PROTOTYPE_SETTINGS.titleOpacity; }
}

function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function Publication({ journey }: { journey: Journey }) {
  const [viewport, setViewport] = useState(() => ({ width: innerWidth, height: innerHeight }));
  const [opacity] = useState(getOpacity);
  const root = useRef<HTMLElement>(null), book = useRef<HTMLCanvasElement>(null), axis = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const resize = () => setViewport({ width: innerWidth, height: innerHeight });
    const host = root.current!;
    let queue = Promise.resolve();
    async function exportBook(which: Download, proof: Proof, gap: number) {
      const name = `Rorrim-${journey.id}-${proof}`;
      if (which === 'json') {
        const manifest = { journey, proof, gap, dimensions: BOOK, grid: GRID,
          pages: Array.from(allPages()), sheets: Array.from(printerSpreads(), s => ({ ...s, left: s.left.id, right: s.right.id })) };
        save(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), name + '.json');
        return;
      }
      host.setAttribute('aria-busy', 'true');
      try {
        const { press } = await import('./press');
        const response = await fetch(assetPath('/fonts/AkzidenzGrotesk-Regular.otf'));
        if (!response.ok) throw new Error('Missing print typeface');
        const bytes = await press(journey, which, await response.arrayBuffer(), proof);
        save(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), name + '-' + which + '.pdf');
      } finally {
        host.removeAttribute('aria-busy');
      }
    }
    const dispose = mountReader(host, book.current!, axis.current!, journey, (...args) => {
      queue = queue.then(() => exportBook(...args)).catch(error => {
        console.error(error);
        window.alert('文件生成失败，请检查字体与本地存储后重试。');
      });
    });
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      dispose();
    };
  }, [journey]);

  return <main ref={root} className={styles.ending} data-edition={journey.id}
    aria-label="Rorrim. Left and right arrows turn a leaf. Drag to rotate. 1 for actual size, 0 to fit."
    style={{ '--title-opacity': opacity } as React.CSSProperties}>
    <Backdrop {...viewport} />
    <canvas ref={book} data-book className={styles.book} aria-label="Interleaved volumes L and R" />
    <div className={styles.rail}>
      <input aria-label="书脊额外间距，毫米" id="separation" ref={axis} type="range" min={0} max={BOOK.maxGap}
        step={0.5} defaultValue={0} aria-valuetext="0 mm" />
      <output htmlFor="separation">0 mm</output>
    </div>
    <div className={styles.dissolve} aria-hidden="true" />
  </main>;
}

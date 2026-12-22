'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { assetPath } from '../../utils/assetPath';
import { readStoredSettings, SETTINGS_STORAGE_KEY, DEFAULT_PROTOTYPE_SETTINGS } from '../prototypes/infiniteNodeMapSettings';
import { Backdrop } from './Backdrop';
import { BOOK, TURNS, allPages, pad, printerSpreads } from './binding';
import { SIGNATURE_STARTS } from './readingMotion';
import { GRID, type Proof } from './composition';
import type { Journey } from './journey';
import { mountReader, type Download } from './reader';
import styles from './Publication.module.css';
export { preloadFace } from './paperTexture';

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
    aria-label="镜中穿越。Tab 切换模型、阅读和爆炸图。左右键翻页，单击回正，滚轮缩放。"
    style={{ '--title-opacity': opacity } as React.CSSProperties}>
    <Backdrop {...viewport} />
    <canvas ref={book} data-book className={styles.book} aria-label="Interleaved volumes L and R" />
    <output className={styles.pair} data-page-pair aria-live="polite" aria-atomic="true">
      <span>original <b data-original /></span>
      <i aria-hidden="true" />
      <span>mirror <b data-mirror /></span>
    </output>
    <div className={styles.controls} data-controls>
      <label className={styles.switch} title="书页阴影">
        <input aria-label="书页阴影" id="shadows" type="checkbox" defaultChecked />
      </label>
      <div className={styles.rail}>
        <input aria-label="书脊额外间距，毫米" id="separation" ref={axis} type="range" min={0} max={BOOK.maxGap}
          step={0.5} defaultValue={3} aria-valuetext="3 mm" />
        <output htmlFor="separation">3 mm</output>
      </div>
      <div className={styles.rail}>
        <input aria-label="翻阅进度" id="progress" type="range" min={0} max={TURNS} step={1} defaultValue={0} />
        <output htmlFor="progress" />
        <div className={styles.marks}>
          {SIGNATURE_STARTS.map((at, i) =>
            <button key={at} type="button" data-start={at} aria-label={`第 ${i+1} 首`}
              style={{ left: `${100 * at / TURNS}%` }}><span>{pad(i+1)}</span></button>)}
        </div>
      </div>
    </div>
  </main>;
}

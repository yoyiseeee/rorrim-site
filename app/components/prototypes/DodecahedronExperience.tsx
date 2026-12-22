'use client';

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { lastEdition, type Journey } from '../publication/journey';
import { specimen } from '../publication/specimen';
import FirstPersonScene from './FirstPersonScene';
import IntroScene from './IntroScene';
import { getDodecahedronMapCell, parseRabbitHoleAddress } from './dodecahedronMapModel';
import { PX_PER_MM } from './infiniteNodeMapModel';
import { readStoredSettings, SETTINGS_STORAGE_KEY } from './infiniteNodeMapSettings';
import { RABBIT_HOLE_DIAMETER_SCALE } from './introArtworkLayout';
import { createMapStyle } from './mapSettingsStyle';
import { generateTypographyCSS, readStoredTypographyPreset, TYPOGRAPHY_RUNTIME_STYLE_ID, TYPOGRAPHY_STORAGE_KEY } from './typographyEngineState';
import type { PentagonPoint } from './pentagonPatchTopology';
import styles from './InfiniteNodeMapPrototype.module.css';

const getViewport = () => ({ width: window.innerWidth, height: window.innerHeight });
const loadPublication = () => import('../publication/Publication');
const Publication = dynamic(loadPublication, {
  ssr: false, loading: () => <div style={{ position: 'fixed', inset: 0, background: 'black' }} />,
});

export default function DodecahedronExperience({ skipIntro = false }: { skipIntro?: boolean }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return mounted ? <MountedExperience skipIntro={skipIntro} /> : <main className={styles.viewport} />;
}

function MountedExperience({ skipIntro }: { skipIntro: boolean }) {
  const [viewport, setViewport] = useState(getViewport);
  const [settings] = useState(() => readStoredSettings(window.localStorage.getItem(SETTINGS_STORAGE_KEY)));
  const [starting, setStarting] = useState(false);
  const [playing, setPlaying] = useState(skipIntro);
  const [finished, finish] = useState<Journey | null>(null);
  const [preview, setPreview] = useState<Journey | null>(null);
  const enterPlay = useCallback(() => setPlaying(true), []);
  const lastMouse = useRef<PentagonPoint | null>(null);
  const [initialCell] = useState(() => (skipIntro && parseRabbitHoleAddress(new URLSearchParams(window.location.search).get('hole'))) ||
    getDodecahedronMapCell(0));

  useEffect(() => {
    // Fetch the reader code after the Intro reveal. Do not mount WebGL,
    // compose a book or load the PDF engine until they are requested.
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (skipIntro || connection?.saveData || connection?.effectiveType?.includes('2g')) return;
    let idle = 0;
    const prepare = () => {
      if (!document.hidden) void loadPublication()
        .then(({ preloadFace }) => preloadFace())
        .catch(() => { /* Opening the reader can retry after a network failure. */ });
    };
    const timer = window.setTimeout(() => {
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(prepare);
      else prepare();
    }, 2500);
    return () => {
      clearTimeout(timer);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, [skipIntro]);

  useEffect(() => {
    const updateViewport = () => setViewport(getViewport());
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useEffect(() => {
    if (skipIntro) return;
    const preset = readStoredTypographyPreset(window.localStorage.getItem(TYPOGRAPHY_STORAGE_KEY)).preset;
    const style = document.createElement('style');
    style.id = TYPOGRAPHY_RUNTIME_STYLE_ID;
    style.textContent = generateTypographyCSS(preset);
    document.head.append(style);
    return () => style.remove();
  }, [skipIntro]);

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || finished) return;
    if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
        event.target.closest('input:not([type="range"]):not([type="checkbox"]), textarea, select'))) return;
    if (event.key === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
      // Temporary access never completes or replaces an unfinished journey.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) setPreview(preview ? null : lastEdition() ?? specimen());
      return;
    }
    if (!preview && !starting && event.code === 'Space' && !event.repeat) {
      event.preventDefault();
      setStarting(true);
    }
  });

  useEffect(() => {
    if (skipIntro || finished) return;
    const onKeyDown = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [skipIntro, finished]);

  if (finished) return <Publication journey={finished} />;

  return <>
    <main className={`${styles.viewport} ${styles.d12World}`} style={createMapStyle(settings)}
      hidden={!!preview} inert={!!preview}
      onPointerMoveCapture={playing ? undefined : event => {
        if (event.pointerType === 'mouse') lastMouse.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerLeave={() => { lastMouse.current = null; }}
    >
      {!skipIntro && (
        <IntroScene
          viewport={viewport}
          settings={settings}
          showDots
          showChapters
          starting={starting}
          playActive={playing}
          onEnterPlay={enterPlay}
        />
      )}
      {playing && (
        <FirstPersonScene
          onFinish={skipIntro ? undefined : finish}
          paused={!!preview}
          lastMouse={lastMouse}
          viewport={viewport}
          initialCell={initialCell}
          standalone={skipIntro}
          dotDiameter={settings.nodeDotSizeMM * PX_PER_MM * RABBIT_HOLE_DIAMETER_SCALE}
          titleOpacity={settings.titleOpacity}
          modelScale={settings.d12Scale}
        />
      )}
    </main>
    {preview && <Publication journey={preview} />}
  </>;
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Journey } from '../publication/journey';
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
const Publication = dynamic(() => import('../publication/Publication'), {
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
  const enterPlay = useCallback(() => setPlaying(true), []);
  const lastMouse = useRef<PentagonPoint | null>(null);
  const [initialCell] = useState(() => (skipIntro && parseRabbitHoleAddress(new URLSearchParams(window.location.search).get('hole'))) ||
    getDodecahedronMapCell(0));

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

  useEffect(() => {
    if (skipIntro || starting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      setStarting(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [skipIntro, starting]);

  if (finished) return <Publication journey={finished} />;

  return (
    <main className={`${styles.viewport} ${styles.d12World}`} style={createMapStyle(settings)}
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
  );
}

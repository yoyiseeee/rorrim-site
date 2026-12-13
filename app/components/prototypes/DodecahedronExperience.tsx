'use client';

import { useEffect, useState } from 'react';
import DodecahedronMap from './DodecahedronMap';
import IntroScene from './IntroScene';
import { readStoredSettings, SETTINGS_STORAGE_KEY } from './infiniteNodeMapSettings';
import { createMapStyle } from './mapSettingsStyle';
import { generateTypographyCSS, readStoredTypographyPreset, TYPOGRAPHY_RUNTIME_STYLE_ID, TYPOGRAPHY_STORAGE_KEY } from './typographyEngineState';
import { useIntroPan, type IntroCamera } from './useIntroPan';
import styles from './InfiniteNodeMapPrototype.module.css';

const getViewport = () => ({ width: window.innerWidth, height: window.innerHeight });

export default function DodecahedronExperience({ mapOnly = false }: { mapOnly?: boolean }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  return mounted ? <MountedExperience mapOnly={mapOnly} /> : <main className={styles.viewport} />;
}

function MountedExperience({ mapOnly }: { mapOnly: boolean }) {
  const [viewport, setViewport] = useState(getViewport);
  const [settings] = useState(() => readStoredSettings(window.localStorage.getItem(SETTINGS_STORAGE_KEY)));
  const [starting, setStarting] = useState(false);
  const [introCamera, setIntroCamera] = useState<IntroCamera | null>(null);
  const standaloneCamera = useIntroPan();
  const camera = mapOnly ? standaloneCamera : introCamera;

  useEffect(() => {
    const updateViewport = () => setViewport(getViewport());
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useEffect(() => {
    if (mapOnly) return;
    const preset = readStoredTypographyPreset(window.localStorage.getItem(TYPOGRAPHY_STORAGE_KEY)).preset;
    const style = document.createElement('style');
    style.id = TYPOGRAPHY_RUNTIME_STYLE_ID;
    style.textContent = generateTypographyCSS(preset);
    document.head.append(style);
    return () => style.remove();
  }, [mapOnly]);

  useEffect(() => {
    if (mapOnly || starting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      setStarting(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mapOnly, starting]);

  return (
    <main className={`${styles.viewport} ${styles.d12World}`} style={createMapStyle(settings)}>
      {!mapOnly && (
        <IntroScene
          viewport={viewport}
          settings={settings}
          showDots
          showChapters
          starting={starting}
          playActive={Boolean(introCamera)}
          onEnterPlay={setIntroCamera}
        />
      )}
      {camera && <DodecahedronMap camera={camera} viewport={viewport} showMarker={mapOnly} modelScale={settings.d12Scale} />}
    </main>
  );
}

'use client';

import { useReducedMotion } from 'framer-motion';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import { createDieMesh } from './d12DieMesh';
import {
  CAMERA_DISTANCE, FACE_UP, REST_RADIUS, THROW_SECONDS, chooseThrow, makeThrow, readUpperFace, type ThrowSeed,
} from './d12ThrowMotion';
import { rollDodecahedron } from './dodecahedronMapModel';
import { D12_FACE_CHAPTERS } from './dodecahedronTopology';
import { getIntroViewportScale } from './introArtworkLayout';
import styles from './FirstPersonScene.module.css';

type Viewport = { width: number; height: number };
type Cast = { seed: ThrowSeed; face: number };

function createView(die: Awaited<ReturnType<typeof createDieMesh>>, mount: HTMLDivElement) {
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  camera.position.z = CAMERA_DISTANCE;
  const scene = new THREE.Scene();
  scene.add(die.mesh);
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    mount.append(renderer.domElement);
  } catch {
    // A static number and the chapter link still work without WebGL.
  }
  let crop = 0;
  function resize({ width, height }: Viewport, radius: number) {
    if (!renderer) return;
    camera.fov = 2 * Math.atan(height / (2 * radius * CAMERA_DISTANCE)) * 180 / Math.PI;
    const offAxis = Math.max(width, height) / (2 * radius * CAMERA_DISTANCE);
    crop = Math.ceil(5.5 * radius * Math.hypot(1, offAxis));
    const pixels = Math.min(896, Math.ceil(crop * Math.max(1.5, window.devicePixelRatio)));
    if (renderer.domElement.width !== pixels) renderer.setSize(pixels, pixels, false);
    renderer.domElement.style.width = renderer.domElement.style.height = crop + 'px';
  }
  function draw(root: HTMLElement, { width, height }: Viewport, radius: number) {
    const p = die.mesh.position;
    const projection = radius * CAMERA_DISTANCE / (CAMERA_DISTANCE - p.z);
    const x = width / 2 + p.x * projection;
    const y = height / 2 - p.y * projection;
    root.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    if (!renderer) return;
    // Crop the actual top-down camera, retaining its vanishing point. Only
    // pixels around the die are drawn, even on a full-screen Retina display.
    camera.setViewOffset(width, height, x - crop / 2, y - crop / 2, crop, crop);
    renderer.render(scene, camera);
  }
  return {
    mesh: die.mesh, supported: Boolean(renderer), resize, draw,
    dispose() {
      renderer?.domElement.remove();
      renderer?.dispose();
      die.dispose();
    },
  };
}

export default function D12Throw({
  viewport, modelScale, faceIndex, flying, blocked, showResult, onStart, onLand, onOpen,
}: {
  viewport: Viewport;
  modelScale: number;
  faceIndex: number;
  flying: boolean;
  blocked: boolean;
  showResult: boolean;
  onStart: () => boolean;
  onLand: (face: number) => void;
  onOpen: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ReturnType<typeof createView> | null>(null);
  const [cast, setCast] = useState<Cast | null>(null);
  const start = useRef<number | null>(null);
  const initialized = useRef(false);
  const reducedMotion = useReducedMotion();
  const finish = useEffectEvent(onLand);
  const scale = getIntroViewportScale(viewport);
  const radius = Math.min(REST_RADIUS * modelScale * scale, Math.min(viewport.width, viewport.height) / 17);
  const chapter = D12_FACE_CHAPTERS[faceIndex];
  const label = d12ChapterNumberAssets[chapter].label;

  useEffect(() => {
    let cancelled = false;
    let instance: ReturnType<typeof createView> | undefined;
    void createDieMesh().then(die => {
      if (cancelled || !mount.current) {
        die.dispose();
        return;
      }
      instance = createView(die, mount.current);
      setView(instance);
    });
    return () => {
      cancelled = true;
      instance?.dispose();
    };
  }, []);

  useLayoutEffect(() => {
    const host = root.current;
    if (!host || !view || !radius) return;
    const { position, quaternion } = view.mesh;
    const { width, height } = viewport;
    const path = cast && makeThrow(cast.seed, width, height, radius);
    view.resize(viewport, radius);
    let frame = 0;

    if (flying && cast && path) {
      const animate = (now: number) => {
        start.current ??= now - path.entry * 1000;
        const time = reducedMotion || !view.supported ? THROW_SECONDS : (now - start.current) / 1000;
        path.pose(time, cast.face, position, quaternion);
        view.draw(host, viewport, radius);
        if (time < THROW_SECONDS) frame = requestAnimationFrame(animate);
        else finish(readUpperFace(quaternion));
      };
      animate(performance.now());
    } else {
      if (path) position.set(path.endX, path.endY, 0);
      else position.set(
        (width / 2 - Math.max(113 * scale, radius * 1.25)) / radius,
        (height / 2 - Math.max(88 * scale, radius * 1.25)) / radius, 0,
      );
      // Keep the existing navigator response to a manual map move.
      const target = FACE_UP[faceIndex];
      if (!initialized.current || reducedMotion || !view.supported) quaternion.copy(target);
      initialized.current = true;
      const turn = () => {
        if (quaternion.angleTo(target) < 0.003) quaternion.copy(target);
        else {
          quaternion.slerp(target, 0.22);
          frame = requestAnimationFrame(turn);
        }
        view.draw(host, viewport, radius);
      };
      turn();
    }
    return () => cancelAnimationFrame(frame);
  }, [cast, faceIndex, flying, radius, reducedMotion, scale, view, viewport]);

  function throwDie() {
    if (!view || blocked || flying || !onStart()) return;
    start.current = null;
    setCast({ seed: chooseThrow(cast?.seed.side), face: rollDodecahedron() });
  }

  return (
    <div ref={root} className={styles.die} data-d12-throw={flying ? 'flying' : cast ? 'landed' : 'ready'}
      data-d12-side={cast?.seed.side} style={{ visibility: view ? 'visible' : 'hidden' }}>
      <button
        type="button" className={styles.dieButton} style={{ width: radius * 2, height: radius * 2 }}
        data-d12-model="numbers" data-d12-front={flying ? undefined : faceIndex}
        data-d12-readout={flying ? undefined : chapter}
        aria-label={flying ? '骰子投掷中' : `投掷正十二面体，当前为第 ${faceIndex + 1} 面，${label}`}
        aria-disabled={blocked || flying} onClick={throwDie}
        onKeyDown={event => { if (event.repeat && (event.code === 'Space' || event.key === 'Enter')) event.preventDefault(); }}
      >
        <div ref={mount} className={styles.dieCanvas} aria-hidden="true" />
        {view && !view.supported && <span className={styles.dieFallback}>{d12ChapterNumberAssets[chapter].number}</span>}
      </button>
      <div aria-live="polite">
        {showResult && !flying && (
          <button className={styles.dieResult} type="button" data-d12-result={faceIndex + 1}
            style={{ top: radius + 6 }} disabled={blocked} onClick={onOpen}>{label}</button>
        )}
      </div>
    </div>
  );
}

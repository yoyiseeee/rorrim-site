'use client';

import { useReducedMotion, type MotionValue } from 'framer-motion';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import { createDieMesh } from './d12DieMesh';
import { projectRestingDie } from './d12ViewProjection';
import {
  CAMERA_DISTANCE, FACE_UP, REST_RADIUS, THROW_SECONDS, chooseThrow, makeThrow, readUpperFace, type ThrowSeed,
} from './d12ThrowMotion';
import type { DodecahedronMapCell } from './dodecahedronMapModel';
import { D12_FACE_CHAPTERS } from './dodecahedronTopology';
import { getIntroViewportScale } from './introArtworkLayout';
import { MAX_ZOOM } from './mapNavigation';
import type { MapCamera } from './mapCamera';
import styles from './FirstPersonScene.module.css';

type Viewport = { width: number; height: number };
type Cast = { seed: ThrowSeed; destination: DodecahedronMapCell };

function fitDie(viewport: Viewport, path: ReturnType<typeof makeThrow> | null,
  endX: number, endY: number, radius: number, zoom: number) {
  const { width, height } = viewport;
  const travel = 1 / Math.sqrt(Math.max(1, zoom));
  const edge = Math.max(22, 1.25 * radius * zoom);
  const label = path ? Math.min(50 * zoom, width / 2) : 0;
  const left = Math.max(label, edge + (path?.left ?? 0) * travel);
  const right = width - Math.max(label, edge + (path?.right ?? 0) * travel);
  const top = edge + (path?.top ?? 0) * travel;
  const bottom = height - Math.max(edge + (path?.bottom ?? 0) * travel, path ? (radius + 30) * zoom : 0);
  let x = Math.max(left, Math.min(right, endX));
  let y = Math.max(top, Math.min(bottom, endY));

  // Keep the central hole clear of both the die and the text below it.
  if (path) {
    const dx = x - width / 2, dy = y - height / 2;
    const clearance = Math.hypot(48, radius + 28) * zoom + 12;
    if (Math.hypot(dx, dy) < clearance) {
      const offset = Math.sqrt(Math.max(0, clearance ** 2 - dy ** 2));
      x = Math.max(left, Math.min(right, width / 2 + (endX < width / 2 ? -offset : offset)));
      if (Math.hypot(x - width / 2, dy) < clearance - 0.01) {
        y = Math.max(top, Math.min(bottom, height / 2 + (dy < 0 ? -clearance : clearance)));
      }
    }
  }
  return { x, y, travel };
}

function createView(die: Awaited<ReturnType<typeof createDieMesh>>, mount: HTMLDivElement) {
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  const tilted = new THREE.Camera();
  camera.position.z = CAMERA_DISTANCE;
  const scene = new THREE.Scene();
  scene.add(die.mesh);
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    mount.append(renderer.domElement);
  } catch {
    // A static number and the chapter result still work without WebGL.
  }
  let crop = 0;
  function resize({ width, height }: Viewport, radius: number) {
    camera.fov = 2 * Math.atan(height / (2 * radius * CAMERA_DISTANCE)) * 180 / Math.PI;
    const offAxis = Math.max(width, height) / (2 * radius * CAMERA_DISTANCE);
    crop = Math.ceil(5.5 * radius * Math.hypot(1, offAxis));
    if (!renderer) return;
    const pixels = Math.min(896, Math.ceil(crop * Math.max(1.5, window.devicePixelRatio)));
    if (renderer.domElement.width !== pixels) renderer.setSize(pixels, pixels, false);
    renderer.domElement.style.width = renderer.domElement.style.height = crop + 'px';
  }
  function draw({ width, height }: Viewport, x: number, y: number) {
    if (!renderer) return;
    // Crop the actual top-down camera, retaining its vanishing point. Only
    // pixels around the die are drawn, even on a full-screen Retina display.
    camera.setViewOffset(width, height, x - crop / 2, y - crop / 2, crop, crop);
    renderer.render(scene, camera);
  }
  return {
    mesh: die.mesh, supported: Boolean(renderer), resize, draw,
    get crop() { return crop; },
    supportHeight: die.supportHeight,
    drawTilt(clip: THREE.Matrix4) {
      // The projection is in local coordinates around the die's centre.
      tilted.position.copy(die.mesh.position);
      tilted.projectionMatrix.copy(clip);
      tilted.projectionMatrixInverse.copy(clip).invert();
      renderer?.render(scene, tilted);
    },
    dispose() {
      renderer?.domElement.remove();
      renderer?.dispose();
      die.dispose();
    },
  };
}

export default function D12Throw({
  viewport, camera, zoom, modelScale, faceIndex, flying, blocked, showResult, onStart, onLand,
}: {
  viewport: Viewport;
  camera: MotionValue<MapCamera>;
  zoom: MotionValue<number>;
  modelScale: number;
  faceIndex: number;
  flying: boolean;
  blocked: boolean;
  showResult: boolean;
  onStart: () => DodecahedronMapCell | null;
  onLand: (cell: DodecahedronMapCell) => void;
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
    const endX = path ? width / 2 + path.endX * radius : width - Math.max(113 * scale, radius * 1.25);
    const endY = path ? height / 2 - path.endY * radius : Math.max(88 * scale, radius * 1.25);
    view.resize(viewport, radius);
    let frame = 0;
    // Fit the two endpoints once. Interpolation avoids a sideways jolt when
    // the growing result first reaches the edge or the middle rabbit hole.
    const normal = fitDie(viewport, path, endX, endY, radius, 1);
    const enlarged = fitDie(viewport, path, endX, endY, radius, MAX_ZOOM);
    const place = (magnification: number, dx = 0, dy = 0, lead = 0) => {
      const t = Math.max(0, magnification - 1) / (MAX_ZOOM - 1);
      const travel = normal.travel + t * (enlarged.travel - normal.travel);
      const aimX = normal.x + t * (enlarged.x - normal.x) + travel * dx;
      const aimY = normal.y + t * (enlarged.y - normal.y) + travel * dy;
      // Ease the extra distance from outside the screen to zero by first contact.
      const extra = 2.6 * radius * Math.max(0, magnification - 1);
      const side = cast?.seed.side;
      const shiftX = side === 'left' ? -extra : side === 'right' ? extra : 0;
      const shiftY = side === 'top' ? -extra : side === 'bottom' ? extra : 0;
      const x = aimX * (1 - lead) + (endX + dx + shiftX) * lead;
      const y = aimY * (1 - lead) + (endY + dy + shiftY) * lead;
      return { x, y };
    };
    const transform = (x: number, y: number, size: number) => {
      host.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${size})`;
    };
    const placeFlat = (size: number) => {
      const { x, y } = place(size);
      transform(x, y, size);
    };
    // A stationary die is composited during a zoom without WebGL redraws.
    const unsubscribe = zoom.on('change', placeFlat);
    let stopTilt: (() => void) | undefined;

    if (flying && cast && path) {
      const animate = (now: number) => {
        start.current ??= now - path.entry * 1000;
        const time = reducedMotion || !view.supported ? THROW_SECONDS : (now - start.current) / 1000;
        const face = cast.destination.faceIndex;
        path.pose(time, face, position, quaternion);
        if (time >= THROW_SECONDS && readUpperFace(quaternion) !== face) quaternion.copy(FACE_UP[face]);
        const projection = radius * CAMERA_DISTANCE / (CAMERA_DISTANCE - position.z);
        const x = width / 2 + position.x * projection;
        const y = height / 2 - position.y * projection;
        const lead = Math.max(0, (path.impact - time) / (path.impact - path.entry));
        const size = zoom.get();
        const aim = place(size, x - endX, y - endY, lead * lead);
        transform(aim.x, aim.y, size);
        view.draw(viewport, x, y);
        if (time < THROW_SECONDS) frame = requestAnimationFrame(animate);
        else finish(cast.destination);
      };
      animate(performance.now());
    } else {
      position.set((endX - width / 2) / radius, (height / 2 - endY) / radius, 0);
      const original = { x: endX - width / 2, y: endY - height / 2 };
      const drawResting = () => {
        const tilt = camera.get();
        const size = zoom.get();
        if (!tilt) {
          host.style.removeProperty('--die-plane');
          placeFlat(size);
          view.draw(viewport, endX, endY);
          return;
        }
        const aim = place(size);
        const anchor = { x: aim.x - width / 2, y: aim.y - height / 2 };
        const pose = projectRestingDie(tilt, anchor, original, radius, view.supportHeight(), size, view.crop);
        if (!pose) {
          transform(0, 0, 0);
          return;
        }
        transform(width / 2 + pose.x, height / 2 + pose.y, pose.scale);
        host.style.setProperty('--die-plane', 'matrix3d(' + pose.caption.elements.join(',') + ')');
        view.drawTilt(pose.clip);
      };
      stopTilt = camera.on('change', drawResting);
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
        drawResting();
      };
      turn();
    }
    return () => {
      unsubscribe();
      stopTilt?.();
      cancelAnimationFrame(frame);
    };
  }, [camera, cast, faceIndex, flying, radius, reducedMotion, scale, view, viewport, zoom]);

  function throwDie() {
    if (!view || blocked || flying) return;
    const destination = onStart();
    if (!destination) return;
    start.current = null;
    setCast({ seed: chooseThrow(cast?.seed.side), destination });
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
        onMouseDown={event => { if (event.button === 0) event.preventDefault(); }}
        onKeyDown={event => { if (event.repeat && (event.code === 'Space' || event.key === 'Enter')) event.preventDefault(); }}
      >
        <div ref={mount} className={styles.dieCanvas} aria-hidden="true" />
        {view && !view.supported && <span className={styles.dieFallback}>{d12ChapterNumberAssets[chapter].number}</span>}
      </button>
      <div className={styles.dieCaption} aria-live="polite">
        {showResult && !flying && (
          <span className={styles.dieResult} data-d12-result={faceIndex + 1}
            style={{ top: radius + 6 }}>{label}</span>
        )}
      </div>
    </div>
  );
}

'use client';

import { animate, useMotionValueEvent, type MotionValue } from 'framer-motion';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { INTRO_CHAPTER_FRAME_MARGIN, INTRO_STAGE_CENTER, INTRO_TITLES, INTRO_UNIT_HEIGHT } from './introArtworkLayout';
import {
  INTRO_LETTER_ARTWORK,
  INTRO_LETTER_EM,
  INTRO_NUMBER_EM,
  RORRIM_GLYPHS,
  RORRIM_UNITS_PER_EM,
} from './introLetterArtwork';
import {
  createIntroLetterBody,
  lettersOverlap,
  shortestLetterTurn,
  stepIntroLetters,
  type IntroLetterBody,
  type LetterFrame,
  type LetterPoint,
} from './introLetterPhysics';
import type { ChapterId } from './infiniteNodeMapModel';
import styles from './InfiniteNodeMapPrototype.module.css';

const REASSEMBLE_SECONDS = 0.66;

type LetterPhase = 'assembled' | 'scattered' | 'returning';

type LetterView = IntroLetterBody & {
  node: SVGGElement;
  reach: number;
  lastX: number;
  lastY: number;
  lastAngle: number;
  svgOriginX: number;
  svgOriginY: number;
};

type LetterRun = {
  chapters: LetterView[][];
  pointer: LetterPoint;
  inputAt: number;
  previousTime: number;
  stillFrames: number;
};

function getChapterLetters(chapter: ChapterId, width: number) {
  const artwork = INTRO_LETTER_ARTWORK[chapter];
  const scale = width / artwork.width;
  return artwork.anchors.map(([glyph, x, y]) => {
    const outline = RORRIM_GLYPHS[glyph];
    const em = /^\d$/.test(glyph) ? INTRO_NUMBER_EM : INTRO_LETTER_EM;
    const inkScale = scale * em / RORRIM_UNITS_PER_EM;
    return {
      glyph,
      homeX: (x - artwork.width / 2) * scale,
      homeY: (y - artwork.height / 2) * scale,
      width: outline.width * inkScale,
      height: outline.height * inkScale,
      path: outline.path,
      inkScale,
    };
  });
}

export const IntroTitleLetters = memo(function IntroTitleLetters({ chapter, width, height, paintSize }: {
  chapter: ChapterId;
  width: number;
  height: number;
  paintSize: number;
}) {
  const left = (width - paintSize) / 2;
  const top = (height - paintSize) / 2;

  return (
    <svg className={styles.introLetterLayer} viewBox={`${left} ${top} ${paintSize} ${paintSize}`} data-intro-letter-layer aria-hidden="true">
      {getChapterLetters(chapter, width).map(({ glyph, path, inkScale, homeX, homeY }, index) => (
        <g key={index} data-intro-letter={glyph} transform={`translate(${homeX + width / 2} ${homeY + height / 2})`}>
          <path d={path} transform={`scale(${inkScale})`} />
        </g>
      ))}
    </svg>
  );
});

function placeLetter(letter: LetterView) {
  letter.node.setAttribute(
    'transform',
    `translate(${(letter.x - letter.svgOriginX).toFixed(2)} ${(letter.y - letter.svgOriginY).toFixed(2)}) rotate(${(letter.angle * 180 / Math.PI).toFixed(2)})`,
  );
}

function collectChapterLetters(unit: HTMLElement) {
  const offset = Number(unit.dataset.introUnit) * INTRO_UNIT_HEIGHT;
  return INTRO_TITLES.map(({ edge, center: local, width, height, paintSize }) => {
    const chapter = edge.chapter.id;
    const center = { x: local.x, y: local.y + offset };
    const title = unit.querySelector(`[data-intro-chapter="${chapter}"]`);
    const artwork = title?.querySelector('[data-intro-artwork]');
    const nodes = title?.querySelectorAll<SVGGElement>('[data-intro-letter]');
    if (!artwork || !nodes) return [];

    const cssTransform = getComputedStyle(artwork).transform;
    const transform = new DOMMatrixReadOnly(cssTransform === 'none' ? undefined : cssTransform);
    const frame: LetterFrame = {
      center,
      angle: Math.atan2(transform.b, transform.a),
      halfWidth: width / 2 + INTRO_CHAPTER_FRAME_MARGIN,
      halfHeight: height / 2 + INTRO_CHAPTER_FRAME_MARGIN,
    };

    return getChapterLetters(chapter, width).flatMap((glyph, index) => {
      const node = nodes[index];
      if (!node) return [];

      const body = createIntroLetterBody(frame, glyph.homeX, glyph.homeY, glyph.width, glyph.height);
      const letter = {
        ...body,
        node,
        reach: paintSize / 2,
        lastX: body.x,
        lastY: body.y,
        lastAngle: body.angle,
        svgOriginX: center.x - width / 2,
        svgOriginY: center.y - height / 2,
      };
      placeLetter(letter);
      return [letter];
    });
  }).filter((chapter) => chapter.length > 0);
}

export function useIntroTitleLetters({
  sceneRef,
  units,
  viewportHeight,
  getScrollY,
  pointer,
}: {
  sceneRef: RefObject<HTMLElement | null>;
  units: number[];
  viewportHeight: number;
  getScrollY: () => number;
  pointer: MotionValue<LetterPoint | null>;
}) {
  const [phase, setPhase] = useState<LetterPhase>('assembled');
  const phaseRef = useRef<LetterPhase>('assembled');
  const frameId = useRef<number | null>(null);
  const returningAnimation = useRef<{ stop: () => void } | null>(null);
  const runRef = useRef<LetterRun | null>(null);
  const halfViewport = useRef(viewportHeight / 2);

  useLayoutEffect(() => {
    halfViewport.current = viewportHeight / 2;
  }, [viewportHeight]);

  const stopSimulation = useCallback(() => {
    if (frameId.current !== null) window.cancelAnimationFrame(frameId.current);
    frameId.current = null;
  }, []);

  const wakeSimulation = useCallback(() => {
    const run = runRef.current;
    if (!run || frameId.current !== null || phaseRef.current !== 'scattered') return;
    run.previousTime = 0;
    run.stillFrames = 0;

    const tick = (now: number) => {
      frameId.current = null;
      const seconds = run.previousTime ? Math.min((now - run.previousTime) / 1000, 1 / 30) : 1 / 60;
      run.previousTime = now;
      const idleFor = now - run.inputAt;
      const settling = Math.min(1, Math.max(0, (idleFor - 220) / 1050));
      const attraction = 1 - settling * settling * (3 - 2 * settling);
      const steps = Math.max(1, Math.ceil(seconds * 120));
      const viewCenter = getScrollY() + INTRO_STAGE_CENTER.y;
      let moved = false;
      for (const chapter of run.chapters) {
        const { frame, reach } = chapter[0];
        if (Math.abs(frame.center.y - viewCenter) > halfViewport.current + reach) continue;
        for (let step = 0; step < steps; step += 1) {
          stepIntroLetters(chapter, run.pointer, seconds / steps, attraction);
        }
        if (lettersOverlap(chapter)) {
          moved = true;
          continue;
        }
        for (const letter of chapter) {
          if (Math.hypot(letter.x - letter.lastX, letter.y - letter.lastY) <= 0.07 &&
              Math.abs(letter.angle - letter.lastAngle) <= 0.0015) continue;
          moved = true;
          letter.lastX = letter.x;
          letter.lastY = letter.y;
          letter.lastAngle = letter.angle;
          placeLetter(letter);
        }
      }

      run.stillFrames = moved ? 0 : run.stillFrames + 1;
      if (idleFor < 550 || (run.stillFrames < 9 && idleFor < 4500)) {
        frameId.current = window.requestAnimationFrame(tick);
      }
    };
    frameId.current = window.requestAnimationFrame(tick);
  }, [getScrollY]);

  // Maintain one simulation for every visible copy. Keep existing bodies and
  // velocities as a new pentagon enters the window, then release detached SVGs.
  const collect = useCallback((existing: LetterView[][] = []) => {
    const scene = sceneRef.current;
    if (!scene) return [];
    const retained = existing.filter(([letter]) => letter.node.isConnected);
    const active = new Set(retained.map(([letter]) => letter.node.closest('[data-intro-unit]')));
    for (const index of units) {
      const unit = scene.querySelector<HTMLElement>(`[data-intro-unit="${index}"]`);
      if (unit && !active.has(unit)) retained.push(...collectChapterLetters(unit));
    }
    return retained;
  }, [sceneRef, units]);

  useLayoutEffect(() => {
    const run = runRef.current;
    if (!run || phaseRef.current !== 'scattered') return;
    run.chapters = collect(run.chapters);
    wakeSimulation();
  }, [collect, wakeSimulation]);

  useMotionValueEvent(pointer, 'change', (next) => {
    const run = runRef.current;
    if (!next || !run || phaseRef.current !== 'scattered') return;
    if (Math.hypot(next.x - run.pointer.x, next.y - run.pointer.y) < 0.45) return;
    run.pointer = next;
    run.inputAt = performance.now();
    wakeSimulation();
  });

  useEffect(() => () => {
    stopSimulation();
    returningAnimation.current?.stop();
  }, [stopSimulation]);

  const reassemble = useCallback(() => {
    const run = runRef.current;
    if (phaseRef.current !== 'scattered' || !run) return;

    stopSimulation();
    phaseRef.current = 'returning';
    setPhase('returning');
    const letters = run.chapters.flat();
    const poses = letters.map(({ frame, homeX, homeY, lastX, lastY, lastAngle }) => ({
      x: lastX,
      y: lastY,
      angle: lastAngle,
      dx: frame.center.x + homeX - lastX,
      dy: frame.center.y + homeY - lastY,
      turn: shortestLetterTurn(lastAngle, 0),
    }));
    const frames = run.chapters.map(([{ frame }]) => ({ frame, angle: frame.angle, turn: shortestLetterTurn(frame.angle, 0) }));
    returningAnimation.current = animate(0, 1, {
      duration: REASSEMBLE_SECONDS,
      ease: [0.24, 0.72, 0.28, 1],
      onUpdate: (progress) => {
        for (const { frame, angle, turn } of frames) {
          frame.angle = angle + turn * progress;
        }
        letters.forEach((letter, index) => {
          const start = poses[index];
          letter.x = start.x + start.dx * progress;
          letter.y = start.y + start.dy * progress;
          letter.angle = start.angle + start.turn * progress;
          letter.vx = 0;
          letter.vy = 0;
          letter.lastX = letter.x;
          letter.lastY = letter.y;
          letter.lastAngle = letter.angle;
          placeLetter(letter);
        });
      },
      onComplete: () => {
        returningAnimation.current = null;
        runRef.current = null;
        phaseRef.current = 'assembled';
        setPhase('assembled');
      },
    });
  }, [stopSimulation]);

  const toggle = (target: LetterPoint) => {
    if (phaseRef.current === 'scattered') {
      reassemble();
      return false;
    }

    returningAnimation.current?.stop();
    returningAnimation.current = null;
    const chapters = collect(runRef.current?.chapters);
    if (!chapters.length) return false;

    runRef.current = {
      chapters,
      pointer: target,
      inputAt: performance.now(),
      previousTime: 0,
      stillFrames: 0,
    };
    phaseRef.current = 'scattered';
    setPhase('scattered');
    wakeSimulation();
    return true;
  };

  return { phase, toggle, reassemble };
}

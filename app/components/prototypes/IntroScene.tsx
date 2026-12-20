'use client';

import {
  MotionConfig,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  type MotionValue,
  type Variants,
} from 'framer-motion';
import {
  memo,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
} from 'react';
import { assetPath } from '../../utils/assetPath';
import { ChapterImage, preloadChapterImage } from './ChapterImage';
import { IntroTitleLetters, useIntroTitleLetters } from './IntroTitleLetters';
import { INTRO_SCROLL_RANGE, useIntroLoop } from './useIntroLoop';
import { useIntroPan, type IntroCamera } from './useIntroPan';
import { useIntroTilt } from './useIntroTilt';
import {
  getIntroViewportScale,
  INTRO_DESIGN_VIEWPORT,
  INTRO_PENTAGON,
  INTRO_RABBIT_HOLE,
  INTRO_STAGE_CENTER as STAGE_CENTER,
  INTRO_TITLES,
  INTRO_UNIT_HEIGHT,
  RABBIT_HOLE_DIAMETER_SCALE,
} from './introArtworkLayout';
import type { ChapterConfig, ChapterId } from './infiniteNodeMapModel';
import type { PrototypeSettings } from './infiniteNodeMapSettings';
import styles from './InfiniteNodeMapPrototype.module.css';

const INTRO_MIRROR_WIDTH = 810;
const INTRO_CHAPTER_HOTSPOT_SCALE = 0.84;
const INTRO_CHAPTER_DWELL_MS = 460;
const INTRO_DWELL_DRIFT = 16;
const INTRO_EXPLANATION_LEAVE_MS = 180;
const INTRO_IDLE_MS = 10_000;
const INTRO_TILT_ACTIVITY_DISTANCE = 0.03;
const INTRO_READING_APPROACH_RADIUS = 62;
const INTRO_READING_PAN_SECONDS = 0.62;
const INTRO_RETURN_PAN_SECONDS = 0.48;
const INTRO_WHEEL_PAN_SECONDS = 0.18;
const INTRO_READING_INSET = 20;
const INTRO_READING_COLUMN_WIDTH = 410;
const INTRO_RIGHT_COLUMN = INTRO_DESIGN_VIEWPORT.width - INTRO_READING_INSET - INTRO_READING_COLUMN_WIDTH;
const POINTER_DEAD_ZONE = 16;
const TITLE_TURN_SPRING = { stiffness: 180, damping: 24, mass: 0.78, restDelta: 0.14, restSpeed: 0.9 };
const TITLE_START = 0.42;
const TITLE_STAGGER = 0.19;
const TITLE_FADE = 0.32;
const COPY_START = TITLE_START + (INTRO_TITLES.length - 1) * TITLE_STAGGER + TITLE_FADE;
const ENTER_PLAY_RESET_SECONDS = 0.66;
const ENTER_PLAY_CENTER_SECONDS = 0.36;
const TITLE_IMAGES = INTRO_TITLES.map(({ edge }) => assetPath(edge.chapter.src));
const NO_PAN = { x: 0, y: 0 };

type Point = { x: number; y: number };
type Viewport = { width: number; height: number };
type StageBounds = { left: number; top: number; scale: number };
type ChapterTarget = { chapter: ChapterId; unit: number };
type ChapterDwell = ChapterTarget & { point: Point | null; timer: number };
type ReadingSide = 'above' | 'left' | 'right';
type IntroChromePanel = 'info' | 'manifesto';
type IntroReading = ChapterTarget & { kind: 'chapter'; center: Point; origin: Point | null; ready: boolean };
type IntroExplanation = IntroReading | { kind: IntroChromePanel };

// Column origins in the design viewport after the chapter reaches its center.
const INTRO_READING_COLUMNS: Record<ChapterId, { side: ReadingSide; left: number; top: number }> = {
  alphabet: { side: 'above', left: 120, top: 28 },
  noclipping: { side: 'right', left: INTRO_RIGHT_COLUMN, top: 419 },
  dimension: { side: 'right', left: INTRO_RIGHT_COLUMN, top: 329 },
  paradox: { side: 'left', left: INTRO_READING_INSET, top: 457 },
  noise: { side: 'left', left: INTRO_READING_INSET, top: 278 },
};

const introVariants: Variants = {
  hidden: { opacity: 0 },
  shown: (delay: number) => ({
    opacity: 1,
    transition: { delay, duration: TITLE_FADE, ease: 'easeOut' },
  }),
};

const chromeVariants: Variants = {
  ...introVariants,
  leaving: { opacity: 0, transition: { duration: 0.22, ease: 'easeOut' } },
};

function isAlongReadingApproach(point: Point, origin: Point, destination: Point) {
  const dx = destination.x - origin.x;
  const dy = destination.y - origin.y;
  const reach = dx * dx + dy * dy;
  const projection = reach ? ((point.x - origin.x) * dx + (point.y - origin.y) * dy) / reach : 0;
  const progress = Math.min(1, Math.max(0, projection));
  return Math.hypot(point.x - origin.x - dx * progress, point.y - origin.y - dy * progress) <=
    INTRO_READING_APPROACH_RADIUS;
}

function getChromePanel(target: Element | null): IntroChromePanel | undefined {
  const panel = target?.closest('[data-intro-panel]')?.getAttribute('data-intro-panel');
  return panel === 'info' || panel === 'manifesto' ? panel : undefined;
}

function getChapterHotspot(target: Element | null) {
  const button = target?.closest<HTMLButtonElement>('[data-intro-hotspot]:enabled');
  if (!button) return null;
  return {
    chapter: button.dataset.introHotspot as ChapterId,
    unit: Number(button.closest<HTMLElement>('[data-intro-unit]')?.dataset.introUnit),
  };
}

function sameTarget(a: ChapterTarget | null, b: ChapterTarget | null) {
  return Boolean(a && b && a.chapter === b.chapter && a.unit === b.unit);
}

export default function IntroScene({
  viewport,
  settings,
  showDots,
  showChapters,
  starting,
  playActive = false,
  onEnterPlay,
}: {
  viewport: Viewport;
  settings: PrototypeSettings;
  showDots: boolean;
  showChapters: boolean;
  starting: boolean;
  playActive?: boolean;
  onEnterPlay: (camera: IntroCamera) => void;
}) {
  const isPresent = !starting && !playActive;
  const sceneRef = useRef<HTMLElement>(null);
  const tiltRef = useRef<Point | null>(null);
  const tiltActivity = useRef<Point | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stageBounds = useRef<StageBounds | null>(null);
  const cursorRef = useRef<Point | null>(null);
  const pointerFrame = useRef<number | null>(null);
  const dwellRef = useRef<ChapterDwell | null>(null);
  const leaveTimer = useRef<number | null>(null);
  const reachedReading = useRef(false);
  const readingScroll = useRef<number | null>(null);
  const returningRef = useRef(false);
  const recheckHoverAfterReturn = useRef(false);
  const wheelTargetRef = useRef<Point | null>(null);
  const lastActivity = useRef(0);
  const restingRef = useRef(false);
  const pointerOnArtwork = useMotionValue<Point | null>(null);
  const { x: panX, y: panY, backdropX, backdropY, move: panTo, stop: stopPan } = useIntroPan();
  const [imagesReady, setImagesReady] = useState(false);
  const [copyVisible, setCopyVisible] = useState(false);
  const revealCopy = useCallback(() => setCopyVisible(true), []);
  const [explanation, setExplanation] = useState<IntroExplanation | null>(null);
  const [returning, setReturning] = useState(false);
  const [resting, setResting] = useState(false);
  const [mirrorUnit, setMirrorUnit] = useState<number | null>(null);
  const interactive = isPresent && copyVisible;
  const reading = explanation?.kind === 'chapter' ? explanation : null;
  const scale = Math.max(0.001, getIntroViewportScale(viewport));
  const stageWidth = viewport.width / scale;
  const stageHeight = viewport.height / scale;
  const { anchor, trackOffset, unit, units, getScrollY, updateWindow } =
    useIntroLoop(scrollerRef, stageHeight, panY, starting, playActive);

  const updatePointerOnArtwork = useCallback(() => {
    if (restingRef.current) return;

    const tilt = tiltRef.current;
    if (tilt) {
      pointerOnArtwork.set({
        x: INTRO_DESIGN_VIEWPORT.width * (0.5 + tilt.x * 0.46) - panX.get(),
        y: getScrollY() + INTRO_DESIGN_VIEWPORT.height * (0.5 + tilt.y * 0.46) - panY.get(),
      });
      return;
    }

    const cursor = cursorRef.current;
    const bounds = stageBounds.current;
    if (!cursor || !bounds?.scale) return;

    pointerOnArtwork.set({
      x: (cursor.x - bounds.left) / bounds.scale - panX.get(),
      y: (cursor.y - bounds.top) / bounds.scale + getScrollY() - panY.get(),
    });
  }, [getScrollY, panX, panY, pointerOnArtwork]);

  const clearDwell = useCallback(() => {
    if (dwellRef.current) window.clearTimeout(dwellRef.current.timer);
    dwellRef.current = null;
  }, []);

  const clearExplanationLeave = useCallback(() => {
    if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
  }, []);

  const dismissExplanation = () => {
    recheckHoverAfterReturn.current = false;
    clearDwell();
    clearExplanationLeave();
    if (!explanation) return;
    setExplanation(null);
    if (!reading) return;

    returningRef.current = true;
    wheelTargetRef.current = null;
    setReturning(true);
    panTo(NO_PAN, INTRO_RETURN_PAN_SECONDS, () => {
      readingScroll.current = null;
      returningRef.current = false;
      setReturning(false);
      updatePointerOnArtwork();
    });
  };

  const noteActivity = useCallback(() => {
    lastActivity.current = performance.now();
    if (restingRef.current) {
      restingRef.current = false;
      setResting(false);
    }
  }, []);

  useEffect(() => () => {
    clearDwell();
    clearExplanationLeave();
  }, [clearDwell, clearExplanationLeave]);

  useLayoutEffect(() => {
    stageBounds.current = {
      left: viewport.width / 2 - STAGE_CENTER.x * scale,
      top: viewport.height / 2 - STAGE_CENTER.y * scale,
      scale,
    };
    updatePointerOnArtwork();
  }, [viewport, scale, units, updatePointerOnArtwork]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (starting || !reading || reading.ready || !scroller) return;
    const scrollTop = readingScroll.current ?? scroller.scrollTop;
    readingScroll.current = scrollTop;
    scroller.scrollTo({ top: scrollTop, behavior: 'instant' });
    panTo({ x: STAGE_CENTER.x - reading.center.x, y: STAGE_CENTER.y + getScrollY() - reading.center.y },
      INTRO_READING_PAN_SECONDS, () => {
        setExplanation((current) => current === reading ? { ...current, ready: true } : current);
      });
  }, [getScrollY, panTo, reading, starting]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!isPresent || !scroller) return;

    const browseCanvas = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      clearDwell();
      if (!reading && !returningRef.current) return;
      const copy = event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-intro-description-ready]')
        : null;
      if (copy && !event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX) &&
          copy.scrollHeight > copy.clientHeight) return;
      event.preventDefault();
      if (!reading?.ready || returningRef.current) return;

      const factor = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientHeight : 1 / scale;
      const dx = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      const dy = event.shiftKey ? 0 : event.deltaY;
      const from = wheelTargetRef.current ?? { x: panX.get(), y: panY.get() };
      const target = { x: from.x - dx * factor, y: from.y - dy * factor };
      wheelTargetRef.current = target;
      panTo(target, INTRO_WHEEL_PAN_SECONDS, updatePointerOnArtwork);
    };

    scroller.addEventListener('wheel', browseCanvas, { passive: false });
    return () => scroller.removeEventListener('wheel', browseCanvas);
  }, [clearDwell, isPresent, panTo, panX, panY, reading, scale, updatePointerOnArtwork]);

  const { phase, reassemble, toggle } = useIntroTitleLetters({
    sceneRef,
    units,
    viewportHeight: stageHeight,
    getScrollY,
    pointer: pointerOnArtwork,
  });
  const lettersActive = phase !== 'assembled';
  const canExplain = interactive && !lettersActive;
  const handleTilt = useCallback((tilt: Point) => {
    const previous = tiltActivity.current;
    if (!previous || Math.hypot(tilt.x - previous.x, tilt.y - previous.y) >= INTRO_TILT_ACTIVITY_DISTANCE) {
      tiltActivity.current = tilt;
      noteActivity();
    }
    tiltRef.current = tilt;
    updatePointerOnArtwork();
  }, [noteActivity, updatePointerOnArtwork]);
  const { start: startTilt, stop: stopTilt } = useIntroTilt(handleTilt);

  const resetTilt = useCallback(() => {
    stopTilt();
    tiltRef.current = null;
    tiltActivity.current = null;
  }, [stopTilt]);

  const cancelPointerRead = useCallback(() => {
    if (pointerFrame.current !== null) window.cancelAnimationFrame(pointerFrame.current);
    pointerFrame.current = null;
  }, []);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!starting || !scroller) return;
    cancelPointerRead();
    clearDwell();
    clearExplanationLeave();
    resetTilt();
    reassemble();

    // Keep the visible copy and its actual scroll position through the handoff.
    const homeY = getScrollY() - unit * INTRO_UNIT_HEIGHT;
    let frame = 0;
    panTo({ x: 0, y: homeY }, ENTER_PLAY_RESET_SECONDS, () => {
      panTo({ x: STAGE_CENTER.x - INTRO_RABBIT_HOLE.x, y: homeY + STAGE_CENTER.y - INTRO_RABBIT_HOLE.y }, ENTER_PLAY_CENTER_SECONDS, () => {
        frame = window.requestAnimationFrame(() => {
          frame = window.requestAnimationFrame(() => onEnterPlay({ x: panX, y: panY, backdropX, backdropY, move: panTo, stop: stopPan }));
        });
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [backdropX, backdropY, cancelPointerRead, clearDwell, clearExplanationLeave, getScrollY, onEnterPlay, panTo, panX, panY, reassemble, resetTilt, starting, stopPan, unit]);

  const pointAt = (target: ChapterTarget, point: Point | null) => {
    if (!canExplain || !showChapters || returningRef.current || restingRef.current) return;
    if (reading && (!reading.ready || sameTarget(reading, target))) return;
    const pending = dwellRef.current;
    if (pending && sameTarget(pending, target) && (!point || !pending.point ||
      Math.hypot(point.x - pending.point.x, point.y - pending.point.y) < INTRO_DWELL_DRIFT)) return;

    clearDwell();
    const title = INTRO_TITLES.find(({ edge }) => edge.chapter.id === target.chapter);
    if (!title) return;
    const timer = window.setTimeout(() => {
      dwellRef.current = null;
      const cursor = cursorRef.current;
      if (point && (!cursor || !sameTarget(getChapterHotspot(document.elementFromPoint(cursor.x, cursor.y)), target))) return;

      clearExplanationLeave();
      reachedReading.current = false;
      wheelTargetRef.current = null;
      const bounds = stageBounds.current;
      const origin = point && bounds?.scale
        ? { x: (point.x - bounds.left) / bounds.scale, y: (point.y - bounds.top) / bounds.scale }
        : null;
      const center = { x: title.center.x, y: title.center.y + target.unit * INTRO_UNIT_HEIGHT };
      setExplanation({ kind: 'chapter', ...target, center, origin, ready: false });
    }, INTRO_CHAPTER_DWELL_MS);
    dwellRef.current = { ...target, point, timer };
  };

  const openChromePanel = (kind: IntroChromePanel) => {
    if (!canExplain || reading || returningRef.current || restingRef.current) return;
    clearDwell();
    clearExplanationLeave();
    if (explanation?.kind !== kind) setExplanation({ kind });
  };

  const readPointer = useEffectEvent((target: Element | null) => {
    const cursor = cursorRef.current;
    if (!cursor || returningRef.current || restingRef.current) return;
    if (!explanation) updatePointerOnArtwork();
    if (!canExplain) return;

    const panel = getChromePanel(target);
    if (panel && !reading) {
      openChromePanel(panel);
      return;
    }

    const chapter = getChapterHotspot(target);
    if (chapter && !sameTarget(chapter, reading)) pointAt(chapter, cursor);
    else clearDwell();
    if (!explanation) return;

    let keepExplanation = Boolean(chapter);
    if (reading) {
      const inReading = sameTarget(chapter, reading) || Boolean(target?.closest('[data-intro-description-ready]'));
      if (reading.ready && inReading) reachedReading.current = true;
      const bounds = stageBounds.current;
      const crossingToReading = reading.origin && !reachedReading.current && bounds?.scale &&
        isAlongReadingApproach({ x: (cursor.x - bounds.left) / bounds.scale, y: (cursor.y - bounds.top) / bounds.scale },
          reading.origin, STAGE_CENTER);
      keepExplanation = inReading || Boolean(crossingToReading) || Boolean(reading.ready && chapter);
    }
    if (keepExplanation) clearExplanationLeave();
    else if (leaveTimer.current === null) {
      leaveTimer.current = window.setTimeout(() => {
        dismissExplanation();
        if (reading && panel && cursorRef.current) recheckHoverAfterReturn.current = true;
      }, INTRO_EXPLANATION_LEAVE_MS);
    }
  });

  const leaveCanvas = useEffectEvent(() => {
    cursorRef.current = null;
    cancelPointerRead();
    dismissExplanation();
  });

  const handleEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || (event.target instanceof HTMLElement &&
        event.target.closest('input, textarea, select, [contenteditable="true"]'))) return;
    cancelPointerRead();
    dismissExplanation();
  });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!interactive || !scroller) return;
    let pointerTarget: Element | null = null;

    const onPointerMove = (event: PointerEvent) => {
      const mouse = event.pointerType === 'mouse';
      if (!mouse && (phase !== 'scattered' || tiltRef.current)) return;
      const previous = cursorRef.current;
      if (event.clientX === previous?.x && event.clientY === previous?.y) return;
      cursorRef.current = { x: event.clientX, y: event.clientY };
      noteActivity();
      if (returningRef.current && mouse) recheckHoverAfterReturn.current = true;
      pointerTarget = mouse && event.target instanceof Element ? event.target : null;
      if (pointerFrame.current === null) {
        pointerFrame.current = window.requestAnimationFrame(() => {
          pointerFrame.current = null;
          readPointer(pointerTarget);
        });
      }
    };
    const onPointerLeave = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') leaveCanvas();
    };
    const onWindowOut = (event: PointerEvent) => {
      if (!event.relatedTarget) onPointerLeave(event);
    };
    const onBlur = () => leaveCanvas();
    const onKeyDown = (event: KeyboardEvent) => handleEscape(event);

    scroller.addEventListener('pointermove', onPointerMove, { passive: true });
    scroller.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('pointerout', onWindowOut, { passive: true });
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelPointerRead();
      scroller.removeEventListener('pointermove', onPointerMove);
      scroller.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerout', onWindowOut);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cancelPointerRead, interactive, noteActivity, phase]);

  const resumeHover = useEffectEvent(() => {
    const cursor = cursorRef.current;
    if (cursor) readPointer(document.elementFromPoint(cursor.x, cursor.y));
  });

  useEffect(() => {
    if (returning || !recheckHoverAfterReturn.current) return;
    recheckHoverAfterReturn.current = false;
    const frame = window.requestAnimationFrame(() => resumeHover());
    return () => window.cancelAnimationFrame(frame);
  }, [returning]);

  const resetAfterIdle = useEffectEvent(() => {
    restingRef.current = true;
    setResting(true);
    cancelPointerRead();
    dismissExplanation();
    resetTilt();
    pointerOnArtwork.set(null);
    reassemble();
  });

  useEffect(() => {
    if (!interactive || resting) return;
    lastActivity.current = performance.now();
    const checkForIdle = () => {
      const remaining = INTRO_IDLE_MS - (performance.now() - lastActivity.current);
      if (remaining > 0) timer = window.setTimeout(checkForIdle, remaining);
      else resetAfterIdle();
    };
    let timer = window.setTimeout(checkForIdle, INTRO_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [interactive, resting]);

  useEffect(() => {
    let current = true;
    void Promise.all(TITLE_IMAGES.map(preloadChapterImage)).then(() => {
      if (current) setImagesReady(true);
    });
    return () => {
      current = false;
    };
  }, []);

  const handleFocus = (event: FocusEvent<HTMLElement>) => {
    if (!canExplain || !event.target.matches(':focus-visible')) return;
    const panel = getChromePanel(event.target);
    const chapter = getChapterHotspot(event.target);
    if (!panel && !chapter) return;
    noteActivity();
    if (panel) openChromePanel(panel);
    else if (chapter) pointAt(chapter, null);
  };

  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    const pending = dwellRef.current;
    if (pending?.point === null && sameTarget(getChapterHotspot(event.target), pending)) clearDwell();
  };

  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (!isPresent || event.button !== 0) return;
    noteActivity();
    cancelPointerRead();
    if (event.detail > 0) cursorRef.current = { x: event.clientX, y: event.clientY };
    if (explanation || returningRef.current) {
      dismissExplanation();
      return;
    }

    clearDwell();
    const clicked = event.target instanceof Element ? event.target : null;
    if (clicked?.closest('[data-intro-rabbit-hole]')) {
      const clickedUnit = Number(clicked.closest<HTMLElement>('[data-intro-unit]')?.dataset.introUnit);
      setMirrorUnit((open) => open === clickedUnit ? null : clickedUnit);
      return;
    }
    if (!interactive) return;

    const nativeEvent = event.nativeEvent as PointerEvent;
    const fromTouch = nativeEvent.pointerType === 'touch' ||
      (!nativeEvent.pointerType && window.matchMedia('(pointer: coarse)').matches);
    const panel = getChromePanel(clicked);
    if (fromTouch && !lettersActive && panel) {
      openChromePanel(panel);
      return;
    }
    if (!showChapters) return;

    resetTilt();
    updatePointerOnArtwork();
    const target = pointerOnArtwork.get() ?? {
      x: STAGE_CENTER.x - panX.get(),
      y: getScrollY() + STAGE_CENTER.y - panY.get(),
    };
    if (toggle(target) && fromTouch) startTilt();
  };

  const scrollArtwork = () => {
    clearDwell();
    const scroller = scrollerRef.current;
    if (scroller && readingScroll.current !== null && scroller.scrollTop !== readingScroll.current) {
      scroller.scrollTo({ top: readingScroll.current, behavior: 'instant' });
      return;
    }
    updateWindow();
    noteActivity();
    updatePointerOnArtwork();
  };

  const animation = imagesReady ? 'shown' : 'hidden';
  const followingPointer = isPresent && !explanation && !returning && !resting;
  const stageStyle = {
    width: stageWidth,
    height: stageHeight,
    transform: `translate(-50%, -50%) scale(${scale})`,
    '--intro-stage-width': `${INTRO_DESIGN_VIEWPORT.width}px`,
    '--intro-stage-height': `${INTRO_DESIGN_VIEWPORT.height}px`,
    '--intro-scroll-range': `${INTRO_SCROLL_RANGE}px`,
    '--intro-reading-inset': `${INTRO_READING_INSET}px`,
    '--intro-dot-size': `calc(var(--dot-size) * ${RABBIT_HOLE_DIAMETER_SCALE})`,
  } as CSSProperties;

  return (
    <MotionConfig reducedMotion="user">
      <section
        ref={sceneRef}
        className={styles.introScene}
        style={stageStyle}
        aria-label={playActive ? 'Original chapter artwork' : 'Looking-Glass World introduction'}
        data-intro-scene
        data-intro-leaving={starting || undefined}
        data-intro-in-map={playActive || undefined}
        data-intro-explanation={isPresent ? explanation?.kind : undefined}
        data-intro-reading={isPresent ? reading?.chapter : undefined}
        data-intro-scroll-locked={Boolean(reading || returning) || undefined}
        data-intro-letter-phase={phase}
        onClick={handleClick}
        onFocusCapture={handleFocus}
        onBlurCapture={handleBlur}
      >
        <div
          ref={scrollerRef}
          className={styles.introScroller}
          data-intro-scroller
          onScroll={isPresent ? scrollArtwork : undefined}
          role="region"
          aria-label="Introduction canvas"
          tabIndex={isPresent ? 0 : -1}
        >
          <div className={styles.introArtworkField}>
            <motion.div
              className={styles.introCanvas}
              style={{ x: panX, y: panY, top: `calc(50% + ${trackOffset - STAGE_CENTER.y}px)` }}
              data-intro-canvas
            >
              <motion.div
                className={styles.introBackdrop}
                style={{
                  x: backdropX, y: backdropY,
                  left: STAGE_CENTER.x - stageWidth / 2,
                  top: STAGE_CENTER.y - stageHeight / 2 - INTRO_UNIT_HEIGHT,
                  width: stageWidth,
                  height: stageHeight + 2 * INTRO_UNIT_HEIGHT,
                }}
                aria-hidden="true"
              />
              {units.map((index) => (
                <IntroArtworkUnit
                  key={index}
                  index={index}
                  current={index === unit}
                  top={index * INTRO_UNIT_HEIGHT - anchor}
                  showGuide={settings.showPentagonGuide}
                  showDots={showDots && !playActive}
                  showChapters={showChapters}
                  mirrorOpen={mirrorUnit === index}
                  animation={animation}
                  starting={starting}
                  lettersActive={lettersActive}
                  pointer={pointerOnArtwork}
                  interactive={canExplain}
                  followingPointer={followingPointer}
                  resting={resting || starting}
                />
              ))}

              {!playActive && showChapters && INTRO_TITLES.map(({ edge, center }) => (
                <IntroChapterDescription
                  key={edge.chapter.id}
                  chapter={edge.chapter.id}
                  center={{ x: center.x, y: center.y + (reading?.unit ?? unit) * INTRO_UNIT_HEIGHT - anchor }}
                  ready={Boolean(canExplain && reading?.ready && reading.chapter === edge.chapter.id)}
                  settings={settings}
                />
              ))}
            </motion.div>
          </div>
          {/* The labels stay mounted when the artwork recenters or swaps units. */}
          {!playActive && (
            <IntroChrome
              settings={settings}
              animation={animation}
              interactive={interactive}
              canExplain={canExplain}
              panel={explanation?.kind === 'chapter' ? undefined : explanation?.kind}
              leaving={starting}
              onReveal={revealCopy}
            />
          )}
        </div>
      </section>
    </MotionConfig>
  );
}

export const IntroArtworkUnit = memo(function IntroArtworkUnit({
  index, current, top, showGuide, showDots, showChapters, mirrorOpen, animation,
  starting, lettersActive, pointer, interactive, followingPointer, resting, artworkOnly = false,
}: {
  artworkOnly?: boolean;
  index: number;
  current: boolean;
  top: number;
  showGuide: boolean;
  showDots: boolean;
  showChapters: boolean;
  mirrorOpen: boolean;
  animation: 'hidden' | 'shown';
  starting: boolean;
  lettersActive: boolean;
  pointer: MotionValue<Point | null>;
  interactive: boolean;
  followingPointer: boolean;
  resting: boolean;
}) {
  const offset = index * INTRO_UNIT_HEIGHT;
  const leaving = starting && !current;
  const imagesReady = animation === 'shown';
  return (
    <div
      className={styles.introUnit}
      data-intro-unit={index}
      data-intro-current={current || undefined}
      style={{ top, height: INTRO_UNIT_HEIGHT }}
    >
      {showGuide && (
        <svg
          className={styles.introGuide}
          viewBox={`0 0 ${INTRO_DESIGN_VIEWPORT.width} ${INTRO_UNIT_HEIGHT}`}
          aria-hidden="true"
        >
          <polygon points={INTRO_PENTAGON.vertices.map(({ x, y }) => `${INTRO_RABBIT_HOLE.x + x},${INTRO_RABBIT_HOLE.y + y}`).join(' ')} />
        </svg>
      )}

      {showDots && (
        <>
          <motion.img
            className={styles.introRabbitMirror}
            data-intro-rabbit-mirror={mirrorOpen ? 'open' : 'closed'}
            src={assetPath('/Mirror.png')}
            alt=""
            draggable={false}
            style={{ left: INTRO_RABBIT_HOLE.x, top: INTRO_RABBIT_HOLE.y, width: INTRO_MIRROR_WIDTH }}
            initial={false}
            animate={{ opacity: mirrorOpen && !starting ? 1 : 0 }}
            transition={{ duration: 0.36, ease: 'easeOut' }}
          />
          <motion.button
            type="button"
            className={styles.introOrigin}
            data-intro-rabbit-hole
            aria-label="Rabbit hole mirror"
            aria-pressed={mirrorOpen}
            tabIndex={current ? 0 : -1}
            disabled={starting}
            style={{ left: INTRO_RABBIT_HOLE.x, top: INTRO_RABBIT_HOLE.y }}
            initial={imagesReady ? false : { opacity: 0 }}
            animate={{ opacity: leaving ? 0 : 1 }}
            transition={{ duration: TITLE_FADE, ease: 'easeOut' }}
          />
        </>
      )}

      {showChapters && INTRO_TITLES.map(({ edge, center, width, height, paintSize }, order) => {
        return (
          <motion.div
            key={edge.chapter.id}
            className={styles.introChapterMotion}
            style={{ left: center.x, top: center.y, width: paintSize, height: paintSize }}
            data-intro-chapter={edge.chapter.id}
            initial={imagesReady ? false : 'hidden'}
            animate={leaving ? { opacity: 0, transition: { duration: TITLE_FADE } } : animation}
            variants={introVariants}
            custom={TITLE_START + order * TITLE_STAGGER}
          >
            <IntroChapterTitle
              artworkOnly={artworkOnly}
              chapter={edge.chapter}
              center={{ x: center.x, y: center.y + offset }}
              width={width}
              height={height}
              paintSize={paintSize}
              lettersActive={lettersActive}
              pointer={pointer}
              interactive={interactive}
              focusable={current}
              followingPointer={followingPointer}
              resting={resting}
            />
          </motion.div>
        );
      })}
    </div>
  );
});

function IntroChapterDescription({ chapter, center, ready, settings }: {
  chapter: ChapterId;
  center: Point;
  ready: boolean;
  settings: PrototypeSettings;
}) {
  const column = INTRO_READING_COLUMNS[chapter];
  const descriptionStyle = {
    '--intro-description-width': `min(${settings[`${chapter}ManifestoWidthMM`]}mm, ${INTRO_READING_COLUMN_WIDTH}px)`,
    '--intro-description-left': `${column.left + settings.chapterManifestoOffsetX + settings[`${chapter}ManifestoOffsetX`]}px`,
    '--intro-description-top': `${column.top + settings.chapterManifestoOffsetY + settings[`${chapter}ManifestoOffsetY`]}px`,
  } as CSSProperties;

  return (
    <div
      className={styles.introDescriptionFrame}
      style={{ left: center.x - STAGE_CENTER.x, top: center.y - STAGE_CENTER.y }}
    >
      <motion.div
        className={styles.introDescription}
        data-intro-description={chapter}
        data-intro-description-side={column.side}
        data-intro-description-ready={ready || undefined}
        inert={!ready}
        initial={{ opacity: 0 }}
        animate={{ opacity: ready ? 1 : 0 }}
        transition={{ duration: 0.24, ease: 'easeOut' }}
        style={descriptionStyle}
      >
        <span className={styles.manifestoChinese} data-typo-scope={`intro.manifesto.${chapter}.zh`}>
          {settings[`${chapter}ManifestoZh`]}
        </span>
        <span className={styles.manifestoEnglish} data-typo-scope={`intro.manifesto.${chapter}.en`}>
          {settings[`${chapter}ManifestoEn`]}
        </span>
      </motion.div>
    </div>
  );
}

function IntroChapterTitle({
  artworkOnly,
  chapter,
  center,
  width,
  height,
  paintSize,
  lettersActive,
  pointer,
  interactive,
  focusable,
  followingPointer,
  resting,
}: {
  artworkOnly: boolean;
  chapter: ChapterConfig;
  center: Point;
  width: number;
  height: number;
  paintSize: number;
  lettersActive: boolean;
  pointer: MotionValue<Point | null>;
  interactive: boolean;
  focusable: boolean;
  followingPointer: boolean;
  resting: boolean;
}) {
  const targetAngle = useMotionValue(0);
  const rotation = useSpring(targetAngle, TITLE_TURN_SPRING);
  const reducedMotion = useReducedMotion();
  const wasActive = useRef(false);

  useLayoutEffect(() => {
    if (!lettersActive && wasActive.current) {
      targetAngle.jump(0);
      rotation.jump(0);
    } else if (!lettersActive && resting) {
      targetAngle.set(360 * Math.round(rotation.get() / 360));
    } else if (lettersActive || !followingPointer) {
      const current = rotation.get();
      targetAngle.jump(current);
      rotation.jump(current);
    }
    wasActive.current = lettersActive;
  }, [followingPointer, lettersActive, resting, rotation, targetAngle]);

  useMotionValueEvent(pointer, 'change', (position) => {
    if (!position || !interactive || !followingPointer || reducedMotion || lettersActive) return;

    const dx = position.x - center.x;
    const dy = position.y - center.y;
    if (Math.hypot(dx, dy) < POINTER_DEAD_ZONE) return;

    const desired = Math.atan2(dx, -dy) * 180 / Math.PI;
    const current = rotation.get();
    const nearestTurn = desired + 360 * Math.round((current - desired) / 360);
    if (Math.abs(nearestTurn - targetAngle.get()) < 0.22) return;
    targetAngle.set(nearestTurn);
  });

  return (
    <>
      <div className={styles.introChapterVisual} aria-hidden="true">
        <motion.span className={styles.introChapterArtwork} data-intro-artwork style={{ width, height, rotate: rotation }}>
          <ChapterImage src={chapter.src} label={chapter.label} />
        </motion.span>
        {!artworkOnly && <IntroTitleLetters chapter={chapter.id} width={width} height={height} paintSize={paintSize} />}
      </div>
      {!artworkOnly && <button
        type="button"
        className={styles.introChapterHotspot}
        data-intro-hotspot={chapter.id}
        style={{ width: width * INTRO_CHAPTER_HOTSPOT_SCALE, height: height * INTRO_CHAPTER_HOTSPOT_SCALE }}
        disabled={!interactive}
        tabIndex={focusable ? 0 : -1}
        aria-label={chapter.label}
      />}
    </>
  );
}

const IntroChrome = memo(function IntroChrome({
  settings,
  animation,
  interactive,
  canExplain,
  panel,
  leaving,
  onReveal,
}: {
  settings: PrototypeSettings;
  animation: 'hidden' | 'shown';
  interactive: boolean;
  canExplain: boolean;
  panel: IntroChromePanel | undefined;
  leaving: boolean;
  onReveal: () => void;
}) {
  const fade = {
    initial: 'hidden',
    animate: leaving ? 'leaving' : animation,
    variants: chromeVariants,
    custom: COPY_START,
  };
  return (
    <div className={styles.introChrome} inert={!interactive} data-intro-copy>
      <motion.div {...fade} className={styles.introInfo} tabIndex={0} inert={!canExplain} data-intro-panel="info"
        data-intro-panel-open={(canExplain && panel === 'info') || undefined}>
        <span className={`${styles.chromeEnglish} ${styles.infoLabel}`} data-typo-scope="intro.infoLabel">info</span>
        <div className={styles.introInfoText} inert={!canExplain || panel !== 'info'}>
          <p className={styles.infoChinese} data-typo-scope="intro.preface.zh">{settings.prefaceZh}</p>
          <p className={styles.infoEnglish} data-typo-scope="intro.preface.en">{settings.prefaceEn}</p>
        </div>
      </motion.div>

      <motion.header {...fade} className={styles.introTitle} tabIndex={0} inert={!canExplain} data-intro-panel="manifesto"
        onAnimationComplete={(definition) => {
          if (definition === 'shown') onReveal();
        }}
        data-intro-panel-open={(canExplain && panel === 'manifesto') || undefined}>
        <span className={styles.chromeChinese} data-typo-scope="intro.title.zh">镜中宣言</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.title.en">Looking-Glass Manifesto</span>
        <span className={styles.introTitleDetail} inert={!canExplain || panel !== 'manifesto'}>
          <span className={`${styles.chromeChinese} ${styles.introTitleDetailChinese}`} data-typo-scope="intro.titleText.zh">拟像从来都不是隐藏真理之物——隐藏了没有真理这回事的正是真理。拟像是真的。</span>
          <span className={`${styles.chromeEnglish} ${styles.introTitleDetailEnglish}`} data-typo-scope="intro.titleText.en">The simulacrum is never what hides the truth - it is truth that hides the fact that there is none. The simulacrum is true.</span>
        </span>
      </motion.header>

      <motion.footer {...fade} className={styles.introCopyright}>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Meta-Data 2026</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Central Academy of Fine Arts</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Work by Nixuan Yang</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">© 2026 Nixuan Yang. All rights reserved.</span>
      </motion.footer>

      <motion.div {...fade} className={styles.modeHint}>
        <div className={styles.introBreathingHint}>
          <span className={styles.chromeChinese} data-typo-scope="intro.hint.zh">按空格开始游戏</span>
          <span className={styles.chromeEnglish} data-typo-scope="intro.hint.en">Press Space to Begin</span>
        </div>
      </motion.div>
    </div>
  );
});

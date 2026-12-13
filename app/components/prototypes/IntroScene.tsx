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
import { getIntroChapterPaintSize, IntroTitleLetters, useIntroTitleLetters } from './IntroTitleLetters';
import { useIntroPan } from './useIntroPan';
import { useIntroTilt } from './useIntroTilt';
import {
  CHAPTER_VISUAL_WIDTH,
  createPentagonUnit,
  getImageAspect,
  NODE_DIRECTIONS,
  NODE_LAYOUT,
  type ChapterConfig,
  type ChapterId,
} from './infiniteNodeMapModel';
import type { PrototypeSettings } from './infiniteNodeMapSettings';
import styles from './InfiniteNodeMapPrototype.module.css';

export const INTRO_DESIGN_VIEWPORT = { width: 1920, height: 1080 };
const INTRO_CHAPTER_TITLE_SCALE = 1.2;
const INTRO_PENTAGON_SCALE = 2.033;
// Center the artwork by its visible ink, including the uneven side titles.
const INTRO_ARTWORK_X_OFFSET = -76;
const INTRO_TOP_INSET = 72;
const INTRO_BOTTOM_INSET = 26;
const INTRO_ARTWORK_SCALE = 0.78 * INTRO_PENTAGON_SCALE;
const INTRO_RABBIT_HOLE_RISE = 300;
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
const REFERENCE_TITLE_SCALE = NODE_LAYOUT.titleScale * 1.75 * 1.58;
const FRAME = createPentagonUnit({
  radius: 570 * INTRO_ARTWORK_SCALE,
  chapterEdgeOffset: 0,
  rotation: 0,
});
const TITLE_START = 0.42;
const TITLE_STAGGER = 0.19;
const TITLE_FADE = 0.32;
const COPY_START = TITLE_START + (NODE_DIRECTIONS.length - 1) * TITLE_STAGGER + TITLE_FADE;
const EXIT_DURATION = 0.78;
const TITLE_IMAGES = NODE_DIRECTIONS.map((direction) => assetPath(FRAME.edges[direction].chapter.src));
const STAGE_CENTER = { x: INTRO_DESIGN_VIEWPORT.width / 2, y: INTRO_DESIGN_VIEWPORT.height / 2 };
const NO_PAN = { x: 0, y: 0 };

type Point = { x: number; y: number };
type Viewport = { width: number; height: number };
type StageBounds = { left: number; top: number; scale: number };
type ChapterDwell = { chapter: ChapterId; point: Point | null; timer: number };
type ReadingSide = 'above' | 'left' | 'right';
type IntroChromePanel = 'info' | 'manifesto';
type IntroReading = { kind: 'chapter'; chapter: ChapterId; center: Point; origin: Point | null; ready: boolean };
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
  return target?.closest<HTMLButtonElement>('[data-intro-hotspot]:enabled')?.dataset.introHotspot as ChapterId | undefined;
}

export default function IntroScene({
  viewport,
  playReferenceScale,
  settings,
  showDots,
  showChapters,
  starting,
  onEnterPlay,
}: {
  viewport: Viewport;
  playReferenceScale: number;
  settings: PrototypeSettings;
  showDots: boolean;
  showChapters: boolean;
  starting: boolean;
  onEnterPlay: () => void;
}) {
  const isPresent = !starting;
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
  const { x: panX, y: panY, backdropX, backdropY, move: panTo } = useIntroPan();
  const [imagesReady, setImagesReady] = useState(false);
  const [copyVisible, setCopyVisible] = useState(false);
  const [explanation, setExplanation] = useState<IntroExplanation | null>(null);
  const [returning, setReturning] = useState(false);
  const [resting, setResting] = useState(false);
  const [mirrorOpen, setMirrorOpen] = useState(false);
  const interactive = isPresent && copyVisible;
  const reading = explanation?.kind === 'chapter' ? explanation : null;
  const scale = Math.min(
    viewport.width / INTRO_DESIGN_VIEWPORT.width,
    viewport.height / INTRO_DESIGN_VIEWPORT.height,
  );

  const titleScale = REFERENCE_TITLE_SCALE * playReferenceScale *
    INTRO_CHAPTER_TITLE_SCALE * INTRO_ARTWORK_SCALE;
  const titleSizes = NODE_DIRECTIONS.map((direction) => {
    const edge = FRAME.edges[direction];
    const width = CHAPTER_VISUAL_WIDTH[edge.chapter.id] * titleScale;

    return { direction, edge, width, height: width * getImageAspect(edge.chapter.id) };
  });
  const artworkOrigin = {
    x: STAGE_CENTER.x + INTRO_ARTWORK_X_OFFSET,
    y: INTRO_TOP_INSET + titleSizes[0].height / 2 - FRAME.edges.up.midpoint.y,
  };
  const rabbitHoleY = artworkOrigin.y - INTRO_RABBIT_HOLE_RISE;
  const titles = titleSizes.map((title) => ({
    ...title,
    center: {
      x: title.direction === 'up' ? STAGE_CENTER.x : artworkOrigin.x + title.edge.midpoint.x,
      y: artworkOrigin.y + title.edge.midpoint.y,
    },
  }));
  // Leave room for each title's rotation without changing the scroll limit as it turns.
  const artworkBottom = showChapters
    ? Math.max(...titles.map(({ center, width, height }) => center.y + Math.hypot(width, height) / 2))
    : settings.showPentagonGuide
      ? artworkOrigin.y + FRAME.radius
      : 0;
  const artworkHeight = Math.max(INTRO_DESIGN_VIEWPORT.height, Math.ceil(artworkBottom + INTRO_BOTTOM_INSET));

  const updatePointerOnArtwork = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller || restingRef.current) return;

    const tilt = tiltRef.current;
    if (tilt) {
      pointerOnArtwork.set({
        x: INTRO_DESIGN_VIEWPORT.width * (0.5 + tilt.x * 0.46) - panX.get(),
        y: scroller.scrollTop + INTRO_DESIGN_VIEWPORT.height * (0.5 + tilt.y * 0.46) - panY.get(),
      });
      return;
    }

    const cursor = cursorRef.current;
    const bounds = stageBounds.current;
    if (!cursor || !bounds?.scale) return;

    pointerOnArtwork.set({
      x: (cursor.x - bounds.left) / bounds.scale - panX.get(),
      y: (cursor.y - bounds.top) / bounds.scale + scroller.scrollTop - panY.get(),
    });
  }, [panX, panY, pointerOnArtwork]);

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
    const bounds = scrollerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    stageBounds.current = { left: bounds.left, top: bounds.top, scale: bounds.width / INTRO_DESIGN_VIEWPORT.width };
    updatePointerOnArtwork();
  }, [viewport, updatePointerOnArtwork]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (starting || !reading || reading.ready || !scroller) return;
    const scrollTop = readingScroll.current ?? scroller.scrollTop;
    readingScroll.current = scrollTop;
    scroller.scrollTo({ top: scrollTop, behavior: 'instant' });
    panTo({ x: STAGE_CENTER.x - reading.center.x, y: STAGE_CENTER.y + scrollTop - reading.center.y },
      INTRO_READING_PAN_SECONDS, () => {
        setExplanation((current) => current === reading ? { ...current, ready: true } : current);
      });
  }, [panTo, reading, starting]);

  useLayoutEffect(() => {
    if (!starting) return;
    clearDwell();
    clearExplanationLeave();
    wheelTargetRef.current = null;
    const scrollTop = scrollerRef.current?.scrollTop ?? 0;
    let frame = 0;
    panTo({ x: 0, y: STAGE_CENTER.y + scrollTop - rabbitHoleY }, EXIT_DURATION, () => {
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(onEnterPlay);
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [clearDwell, clearExplanationLeave, onEnterPlay, panTo, rabbitHoleY, starting]);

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

  const letterMotion = useIntroTitleLetters({
    sceneRef,
    layouts: titles.map(({ edge, center, width, height }) => ({ chapter: edge.chapter.id, center, width, height })),
    pointer: pointerOnArtwork,
    isPresent,
  });
  const { phase } = letterMotion;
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

  useEffect(() => {
    if (!isPresent) resetTilt();
  }, [isPresent, resetTilt]);

  const cancelPointerRead = useCallback(() => {
    if (pointerFrame.current !== null) window.cancelAnimationFrame(pointerFrame.current);
    pointerFrame.current = null;
  }, []);

  const pointAt = (chapter: ChapterId, point: Point | null) => {
    if (!canExplain || !showChapters || returningRef.current || restingRef.current) return;
    if (reading && (!reading.ready || reading.chapter === chapter)) return;
    const pending = dwellRef.current;
    if (pending?.chapter === chapter && (!point || !pending.point ||
      Math.hypot(point.x - pending.point.x, point.y - pending.point.y) < INTRO_DWELL_DRIFT)) return;

    clearDwell();
    const title = titles.find(({ edge }) => edge.chapter.id === chapter);
    if (!title) return;
    const timer = window.setTimeout(() => {
      dwellRef.current = null;
      const cursor = cursorRef.current;
      if (point && (!cursor || getChapterHotspot(document.elementFromPoint(cursor.x, cursor.y)) !== chapter)) return;

      clearExplanationLeave();
      reachedReading.current = false;
      wheelTargetRef.current = null;
      const bounds = stageBounds.current;
      const origin = point && bounds?.scale
        ? { x: (point.x - bounds.left) / bounds.scale, y: (point.y - bounds.top) / bounds.scale }
        : null;
      setExplanation({ kind: 'chapter', chapter, center: title.center, origin, ready: false });
    }, INTRO_CHAPTER_DWELL_MS);
    dwellRef.current = { chapter, point, timer };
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
    if (chapter && chapter !== reading?.chapter) pointAt(chapter, cursor);
    else clearDwell();
    if (!explanation) return;

    let keepExplanation = Boolean(chapter);
    if (reading) {
      const inReading = chapter === reading.chapter || Boolean(target?.closest('[data-intro-description-ready]'));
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
    letterMotion.reassemble();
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
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = 0;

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
    if (pending?.point === null && getChapterHotspot(event.target) === pending.chapter) clearDwell();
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
      setMirrorOpen((open) => !open);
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
      y: (scrollerRef.current?.scrollTop ?? 0) + STAGE_CENTER.y - panY.get(),
    };
    if (letterMotion.toggle(target) && fromTouch) startTilt();
  };

  const scrollArtwork = () => {
    clearDwell();
    const scroller = scrollerRef.current;
    if (scroller && readingScroll.current !== null && scroller.scrollTop !== readingScroll.current) {
      scroller.scrollTo({ top: readingScroll.current, behavior: 'instant' });
    }
    updatePointerOnArtwork();
  };

  const animation = imagesReady ? 'shown' : 'hidden';
  const followingPointer = isPresent && !explanation && !returning && !resting;
  const stageStyle = {
    width: INTRO_DESIGN_VIEWPORT.width,
    height: INTRO_DESIGN_VIEWPORT.height,
    transform: `translate(-50%, -50%) scale(${scale})`,
    '--intro-stage-width': `${INTRO_DESIGN_VIEWPORT.width}px`,
    '--intro-stage-height': `${INTRO_DESIGN_VIEWPORT.height}px`,
    '--intro-reading-inset': `${INTRO_READING_INSET}px`,
    '--intro-dot-size': `calc(var(--dot-size) * ${playReferenceScale})`,
  } as CSSProperties;

  return (
    <MotionConfig reducedMotion="user">
      <section
        ref={sceneRef}
        className={styles.introScene}
        style={stageStyle}
        aria-label="Looking-Glass World introduction"
        data-intro-scene
        data-intro-leaving={starting || undefined}
        data-intro-explanation={explanation?.kind}
        data-intro-reading={reading?.chapter}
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
          <div className={styles.introArtworkField} style={{ height: artworkHeight }}>
            <motion.div className={styles.introCanvas} style={{ x: panX, y: panY }} data-intro-canvas>
              <motion.div className={styles.introBackdrop} style={{ x: backdropX, y: backdropY }} aria-hidden="true" />
              {settings.showPentagonGuide && (
                <svg
                  className={styles.introGuide}
                  viewBox={`0 0 ${INTRO_DESIGN_VIEWPORT.width} ${artworkHeight}`}
                  aria-hidden="true"
                >
                  <polygon points={FRAME.vertices.map(({ x, y }) => `${artworkOrigin.x + x},${artworkOrigin.y + y}`).join(' ')} />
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
                    style={{ left: STAGE_CENTER.x, top: rabbitHoleY, width: INTRO_MIRROR_WIDTH }}
                    initial={false}
                    animate={{ opacity: mirrorOpen ? 1 : 0 }}
                    transition={{ duration: 0.36, ease: 'easeOut' }}
                  />
                  <motion.button
                    type="button"
                    className={styles.introOrigin}
                    data-intro-rabbit-hole
                    aria-label="Rabbit hole mirror"
                    aria-pressed={mirrorOpen}
                    disabled={starting}
                    style={{ left: STAGE_CENTER.x, top: rabbitHoleY }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: TITLE_FADE, ease: 'easeOut' }}
                  />
                </>
              )}

              {showChapters && titles.map(({ edge, center, width, height }, index) => {
                const paintSize = getIntroChapterPaintSize(width, height);
                return (
                  <motion.div
                    key={edge.chapter.id}
                    className={styles.introChapterMotion}
                    style={{ left: center.x, top: center.y, width: paintSize, height: paintSize }}
                    data-intro-chapter={edge.chapter.id}
                    initial="hidden"
                    animate={animation}
                    variants={introVariants}
                    custom={TITLE_START + index * TITLE_STAGGER}
                  >
                    <IntroChapterTitle
                      chapter={edge.chapter}
                      center={center}
                      width={width}
                      height={height}
                      paintSize={paintSize}
                      lettersActive={lettersActive}
                      pointer={pointerOnArtwork}
                      interactive={canExplain}
                      followingPointer={followingPointer}
                      resting={resting}
                    />
                  </motion.div>
                );
              })}

              {showChapters && titles.map(({ edge, center }) => (
                <IntroChapterDescription
                  key={edge.chapter.id}
                  chapter={edge.chapter.id}
                  center={center}
                  ready={Boolean(canExplain && reading?.ready && reading.chapter === edge.chapter.id)}
                  settings={settings}
                />
              ))}

              <IntroChrome
                settings={settings}
                animation={animation}
                interactive={interactive}
                canExplain={canExplain}
                panel={explanation?.kind === 'chapter' ? undefined : explanation?.kind}
                onReveal={() => setCopyVisible(true)}
              />
            </motion.div>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}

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
  chapter,
  center,
  width,
  height,
  paintSize,
  lettersActive,
  pointer,
  interactive,
  followingPointer,
  resting,
}: {
  chapter: ChapterConfig;
  center: Point;
  width: number;
  height: number;
  paintSize: number;
  lettersActive: boolean;
  pointer: MotionValue<Point | null>;
  interactive: boolean;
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
        <IntroTitleLetters chapter={chapter.id} width={width} height={height} paintSize={paintSize} />
      </div>
      <button
        type="button"
        className={styles.introChapterHotspot}
        data-intro-hotspot={chapter.id}
        style={{ width: width * INTRO_CHAPTER_HOTSPOT_SCALE, height: height * INTRO_CHAPTER_HOTSPOT_SCALE }}
        disabled={!interactive}
        aria-label={chapter.label}
      />
    </>
  );
}

function IntroChrome({
  settings,
  animation,
  interactive,
  canExplain,
  panel,
  onReveal,
}: {
  settings: PrototypeSettings;
  animation: 'hidden' | 'shown';
  interactive: boolean;
  canExplain: boolean;
  panel: IntroChromePanel | undefined;
  onReveal: () => void;
}) {
  return (
    <motion.div
      className={styles.introChrome}
      initial="hidden"
      animate={animation}
      variants={introVariants}
      custom={COPY_START}
      inert={!interactive}
      data-intro-copy
      onAnimationComplete={(definition) => {
        if (definition === 'shown') onReveal();
      }}
    >
      <div className={styles.introInfo} tabIndex={0} inert={!canExplain} data-intro-panel="info"
        data-intro-panel-open={(canExplain && panel === 'info') || undefined}>
        <span className={`${styles.chromeEnglish} ${styles.infoLabel}`} data-typo-scope="intro.infoLabel">info</span>
        <div className={styles.introInfoText} inert={!canExplain || panel !== 'info'}>
          <p className={styles.infoChinese} data-typo-scope="intro.preface.zh">{settings.prefaceZh}</p>
          <p className={styles.infoEnglish} data-typo-scope="intro.preface.en">{settings.prefaceEn}</p>
        </div>
      </div>

      <header className={styles.introTitle} tabIndex={0} inert={!canExplain} data-intro-panel="manifesto"
        data-intro-panel-open={(canExplain && panel === 'manifesto') || undefined}>
        <span className={styles.chromeChinese} data-typo-scope="intro.title.zh">镜中宣言</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.title.en">Looking-Glass Manifesto</span>
        <span className={styles.introTitleDetail} inert={!canExplain || panel !== 'manifesto'}>
          <span className={`${styles.chromeChinese} ${styles.introTitleDetailChinese}`} data-typo-scope="intro.titleText.zh">拟像从来都不是隐藏真理之物——隐藏了没有真理这回事的正是真理。拟像是真的。</span>
          <span className={`${styles.chromeEnglish} ${styles.introTitleDetailEnglish}`} data-typo-scope="intro.titleText.en">The simulacrum is never what hides the truth - it is truth that hides the fact that there is none. The simulacrum is true.</span>
        </span>
      </header>

      <footer className={styles.introCopyright}>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Meta-Data 2026</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Central Academy of Fine Arts</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Work by Nixuan Yang</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.footer">© 2026 Nixuan Yang. All rights reserved.</span>
      </footer>

      <div className={`${styles.modeHint} ${styles.introBreathingHint}`}>
        <span className={styles.chromeChinese} data-typo-scope="intro.hint.zh">按空格开始游戏</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.hint.en">Press Space to Begin</span>
      </div>
    </motion.div>
  );
}

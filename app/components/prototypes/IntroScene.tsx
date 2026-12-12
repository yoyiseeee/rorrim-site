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
const INTRO_READING_LEAVE_MS = 180;
const INTRO_READING_APPROACH_RADIUS = 62;
const INTRO_READING_PAN_SECONDS = 0.62;
const INTRO_RETURN_PAN_SECONDS = 0.48;
const INTRO_WHEEL_PAN_SECONDS = 0.18;
const INTRO_READING_GAP = 28;
const INTRO_READING_INSET = 20;
// Leave the opening manifesto header in the center of the upper margin.
const INTRO_ALPHABET_COPY_X_OFFSET = -330;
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
type ReadingPlacement = { anchor: Point; side: ReadingSide };
type IntroReading = { chapter: ChapterId; origin: Point | null; ready: boolean };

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

function getReadingAnchor(center: Point, size: Point, pose: DOMMatrixReadOnly, copy: Point, side: ReadingSide): Point {
  const above = side === 'above';
  const outward = side === 'left' ? -1 : 1;
  const halfWidth = size.x / 2;
  const halfHeight = size.y / 2;
  const corners = [
    { x: -halfWidth, y: -halfHeight }, { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight }, { x: -halfWidth, y: halfHeight },
  ].map(({ x, y }) => {
    const rotatedX = x * pose.a + y * pose.c;
    const rotatedY = x * pose.b + y * pose.d;
    return above ? { outward: -rotatedY, across: rotatedX } : { outward: rotatedX * outward, across: rotatedY };
  });
  const preferredAcross = above ? INTRO_ALPHABET_COPY_X_OFFSET : 0;
  const maxOutward = (above ? STAGE_CENTER.y - copy.y : STAGE_CENTER.x - copy.x) - INTRO_READING_INSET;
  let edge = Math.max(...corners.map((corner) => corner.outward)) + INTRO_READING_GAP;
  let across = preferredAcross;

  if (edge > maxOutward && maxOutward > 0) {
    // For a diagonal title, only the corner that reaches the copy's column needs clearance.
    const columnStart = maxOutward - INTRO_READING_GAP;
    const occupied = corners.flatMap((corner, index) => {
      const next = corners[(index + 1) % corners.length];
      const points = corner.outward >= columnStart ? [corner.across] : [];
      if ((corner.outward >= columnStart) !== (next.outward >= columnStart)) {
        const progress = (columnStart - corner.outward) / (next.outward - corner.outward);
        points.push(corner.across + (next.across - corner.across) * progress);
      }
      return points;
    });
    const halfCopy = (above ? copy.x : copy.y) / 2;
    const maxAcross = (above ? STAGE_CENTER.x : STAGE_CENTER.y) - INTRO_READING_INSET - halfCopy;
    const clearBefore = Math.min(preferredAcross, Math.min(...occupied) - INTRO_READING_GAP - halfCopy);
    const clearAfter = Math.max(preferredAcross, Math.max(...occupied) + INTRO_READING_GAP + halfCopy);
    const closest = [clearBefore, clearAfter]
      .filter((point) => Math.abs(point) <= maxAcross)
      .sort((a, b) => Math.abs(a - preferredAcross) - Math.abs(b - preferredAcross))[0];
    if (closest !== undefined) {
      edge = maxOutward;
      across = closest;
    }
  }

  return above ? { x: center.x + across, y: center.y - edge } : { x: center.x + outward * edge, y: center.y + across };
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
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stageBounds = useRef<StageBounds | null>(null);
  const cursorRef = useRef<Point | null>(null);
  const dwellRef = useRef<ChapterDwell | null>(null);
  const leaveTimer = useRef<number | null>(null);
  const reachedReading = useRef(false);
  const returningRef = useRef(false);
  const recheckHoverAfterReturn = useRef(false);
  const wheelTargetRef = useRef<Point | null>(null);
  const pointerOnArtwork = useMotionValue<Point | null>(null);
  const { x: panX, y: panY, backdropX, backdropY, move: panTo } = useIntroPan();
  const [imagesReady, setImagesReady] = useState(false);
  const [copyVisible, setCopyVisible] = useState(false);
  const [reading, setReading] = useState<IntroReading | null>(null);
  const [readingPlacements, setReadingPlacements] = useState<Partial<Record<ChapterId, ReadingPlacement>>>({});
  const [returning, setReturning] = useState(false);
  const [mirrorOpen, setMirrorOpen] = useState(false);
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
    if (!scroller) return;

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

  const clearReadingLeave = useCallback(() => {
    if (leaveTimer.current !== null) window.clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
  }, []);

  const dismissReading = useCallback(() => {
    if (returningRef.current || (!reading && !panX.get() && !panY.get())) return;
    returningRef.current = true;
    recheckHoverAfterReturn.current = false;
    clearDwell();
    clearReadingLeave();
    wheelTargetRef.current = null;
    setReading(null);
    setReturning(true);
    panTo(NO_PAN, INTRO_RETURN_PAN_SECONDS, () => {
      returningRef.current = false;
      setReturning(false);
      updatePointerOnArtwork();
    });
  }, [clearDwell, clearReadingLeave, panTo, panX, panY, reading, updatePointerOnArtwork]);

  useEffect(() => () => {
    clearDwell();
    clearReadingLeave();
  }, [clearDwell, clearReadingLeave]);

  useLayoutEffect(() => {
    const bounds = scrollerRef.current?.getBoundingClientRect();
    if (!bounds) return;
    stageBounds.current = { left: bounds.left, top: bounds.top, scale: bounds.width / INTRO_DESIGN_VIEWPORT.width };
    updatePointerOnArtwork();
  }, [viewport, updatePointerOnArtwork]);

  useLayoutEffect(() => {
    if (!starting) return;
    clearDwell();
    clearReadingLeave();
    wheelTargetRef.current = null;
    const scrollTop = scrollerRef.current?.scrollTop ?? 0;
    let frame = 0;
    panTo({ x: 0, y: STAGE_CENTER.y + scrollTop - rabbitHoleY }, EXIT_DURATION, () => {
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(onEnterPlay);
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [clearDwell, clearReadingLeave, onEnterPlay, panTo, rabbitHoleY, starting]);

  const readingChapter = reading?.chapter;

  useEffect(() => {
    if (!isPresent) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target instanceof HTMLElement &&
        event.target.closest('input, textarea, select, [contenteditable="true"]'))) dismissReading();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissReading, isPresent]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!isPresent || !scroller) return;

    const browseCanvas = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      clearDwell();
      if (!reading && !returningRef.current) return;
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
  const handleTilt = useCallback((tilt: Point) => {
    tiltRef.current = tilt;
    updatePointerOnArtwork();
  }, [updatePointerOnArtwork]);
  const { start: startTilt, stop: stopTilt } = useIntroTilt(handleTilt);

  useEffect(() => {
    if (!isPresent) stopTilt();
  }, [isPresent, stopTilt]);

  useEffect(() => {
    if (!isPresent || !copyVisible) return;

    const scroller = scrollerRef.current;
    let frame: number | null = null;
    let pointerTarget: Element | null = null;

    const readPointer = () => {
      frame = null;
      if (!reading && !returningRef.current) updatePointerOnArtwork();
      const cursor = cursorRef.current;
      const bounds = stageBounds.current;
      if (!reading || !cursor || !bounds?.scale) return;

      const hotspot = pointerTarget?.closest<HTMLButtonElement>('[data-intro-hotspot]');
      const inReading = hotspot?.dataset.introHotspot === reading.chapter ||
        pointerTarget?.closest('[data-intro-description-ready]')?.getAttribute('data-intro-description') === reading.chapter;
      if (reading.ready && inReading) reachedReading.current = true;
      const viewPoint = { x: (cursor.x - bounds.left) / bounds.scale, y: (cursor.y - bounds.top) / bounds.scale };
      const crossingToReading = reading.origin && !reachedReading.current &&
        isAlongReadingApproach(viewPoint, reading.origin, STAGE_CENTER);
      const switchingChapter = reading.ready && hotspot && !hotspot.disabled;
      if (inReading || crossingToReading || switchingChapter) {
        clearReadingLeave();
      } else if (leaveTimer.current === null) {
        leaveTimer.current = window.setTimeout(dismissReading, INTRO_READING_LEAVE_MS);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && (phase !== 'scattered' || tiltRef.current)) return;
      cursorRef.current = { x: event.clientX, y: event.clientY };
      if (returningRef.current && event.pointerType === 'mouse') recheckHoverAfterReturn.current = true;
      pointerTarget = event.target instanceof Element ? event.target : null;
      if (frame === null) frame = window.requestAnimationFrame(readPointer);
    };

    const leaveCanvas = () => {
      cursorRef.current = null;
      recheckHoverAfterReturn.current = false;
      clearDwell();
      if (reading) dismissReading();
    };
    const onPointerLeave = (event: PointerEvent) => {
      if (event.pointerType === 'mouse') leaveCanvas();
    };
    const onWindowOut = (event: PointerEvent) => {
      if (!event.relatedTarget) onPointerLeave(event);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerout', onWindowOut, { passive: true });
    window.addEventListener('blur', leaveCanvas);
    scroller?.addEventListener('pointerleave', onPointerLeave, { passive: true });
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerout', onWindowOut);
      window.removeEventListener('blur', leaveCanvas);
      scroller?.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [clearDwell, clearReadingLeave, copyVisible, dismissReading, isPresent, phase, reading, updatePointerOnArtwork]);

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

  const pointAt = (chapter: ChapterId, point: Point | null) => {
    if (!isPresent || !copyVisible || !showChapters || lettersActive || returningRef.current) return;
    if (reading && (!reading.ready || reading.chapter === chapter)) return;
    const pending = dwellRef.current;
    if (pending?.chapter === chapter && (!point || !pending.point ||
      Math.hypot(point.x - pending.point.x, point.y - pending.point.y) < INTRO_DWELL_DRIFT)) return;

    clearDwell();
    const title = titles.find(({ edge }) => edge.chapter.id === chapter);
    if (!title) return;
    const timer = window.setTimeout(() => {
      dwellRef.current = null;
      clearReadingLeave();
      reachedReading.current = false;
      wheelTargetRef.current = null;
      const artwork = sceneRef.current?.querySelector(`[data-intro-chapter="${chapter}"] [data-intro-artwork]`);
      const copy = sceneRef.current?.querySelector<HTMLElement>(`[data-intro-description="${chapter}"]`);
      if (!artwork || !copy) return;
      const transform = getComputedStyle(artwork).transform;
      const pose = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
      const side = title.direction === 'up' ? 'above' : title.edge.normal.x > 0 ? 'right' : 'left';
      const anchor = getReadingAnchor(title.center, { x: title.width, y: title.height }, pose,
        { x: copy.offsetWidth, y: copy.offsetHeight }, side);
      const bounds = stageBounds.current;
      const origin = point && bounds?.scale
        ? { x: (point.x - bounds.left) / bounds.scale, y: (point.y - bounds.top) / bounds.scale }
        : null;
      const session = { chapter, origin, ready: false };
      setReadingPlacements((previous) => ({ ...previous, [chapter]: { anchor, side } }));
      setReading(session);
      const scrollTop = scrollerRef.current?.scrollTop ?? 0;
      panTo({ x: STAGE_CENTER.x - title.center.x, y: STAGE_CENTER.y + scrollTop - title.center.y },
        INTRO_READING_PAN_SECONDS, () => setReading({ ...session, ready: true }));
    }, INTRO_CHAPTER_DWELL_MS);
    dwellRef.current = { chapter, point, timer };
  };

  const resumeHover = useEffectEvent(() => {
    const cursor = cursorRef.current;
    if (!cursor) return;
    const hotspot = document.elementFromPoint(cursor.x, cursor.y)?.closest<HTMLButtonElement>('[data-intro-hotspot]');
    const chapter = hotspot?.dataset.introHotspot as ChapterId | undefined;
    if (chapter && !hotspot?.disabled) pointAt(chapter, cursor);
  });

  useEffect(() => {
    if (returning || !recheckHoverAfterReturn.current) return;
    recheckHoverAfterReturn.current = false;
    const frame = window.requestAnimationFrame(() => resumeHover());
    return () => window.cancelAnimationFrame(frame);
  }, [returning]);

  const pointAway = (chapter: ChapterId) => {
    if (dwellRef.current?.chapter === chapter) clearDwell();
  };

  const toggleMirror = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    clearDwell();
    setMirrorOpen((open) => !open);
  };

  const toggleLetters = (event: MouseEvent<HTMLElement>) => {
    if (!isPresent || !copyVisible || !showChapters || returningRef.current || event.button !== 0) return;
    if (reading && !reading.ready) return;

    const nativeEvent = event.nativeEvent as PointerEvent;
    const fromTouch = nativeEvent.pointerType === 'touch' ||
      (!nativeEvent.pointerType && window.matchMedia('(pointer: coarse)').matches);

    stopTilt();
    tiltRef.current = null;
    if (event.detail > 0) {
      cursorRef.current = { x: event.clientX, y: event.clientY };
      updatePointerOnArtwork();
    }
    clearDwell();
    clearReadingLeave();
    wheelTargetRef.current = null;
    setReading(null);
    const target = pointerOnArtwork.get() ?? {
      x: STAGE_CENTER.x - panX.get(),
      y: (scrollerRef.current?.scrollTop ?? 0) + STAGE_CENTER.y - panY.get(),
    };
    if (letterMotion.toggle(target) && fromTouch) startTilt();
  };

  const scrollArtwork = () => {
    clearDwell();
    updatePointerOnArtwork();
  };

  const animation = imagesReady ? 'shown' : 'hidden';
  const followingPointer = isPresent && !reading && !returning;
  const stageStyle = {
    width: INTRO_DESIGN_VIEWPORT.width,
    height: INTRO_DESIGN_VIEWPORT.height,
    transform: `translate(-50%, -50%) scale(${scale})`,
    '--intro-stage-width': `${INTRO_DESIGN_VIEWPORT.width}px`,
    '--intro-stage-height': `${INTRO_DESIGN_VIEWPORT.height}px`,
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
        data-intro-reading={readingChapter}
        data-intro-letter-phase={phase}
        onClick={toggleLetters}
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
                    onClick={toggleMirror}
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
                      interactive={copyVisible && isPresent}
                      followingPointer={followingPointer}
                      onPointAt={pointAt}
                      onPointAway={pointAway}
                    />
                  </motion.div>
                );
              })}

              {showChapters && titles.map(({ edge }) => (
                <IntroChapterDescription
                  key={edge.chapter.id}
                  chapter={edge.chapter.id}
                  placement={readingPlacements[edge.chapter.id]}
                  ready={Boolean(!lettersActive && reading?.ready && readingChapter === edge.chapter.id)}
                  settings={settings}
                />
              ))}

              <IntroChrome
                settings={settings}
                animation={animation}
                interactive={copyVisible && isPresent}
                onReveal={() => setCopyVisible(true)}
              />
            </motion.div>
          </div>
        </div>
      </section>
    </MotionConfig>
  );
}

function IntroChapterDescription({ chapter, placement, ready, settings }: {
  chapter: ChapterId;
  placement?: ReadingPlacement;
  ready: boolean;
  settings: PrototypeSettings;
}) {
  const anchor = placement?.anchor ?? NO_PAN;

  return (
    <motion.div
      className={styles.introDescription}
      data-intro-description={chapter}
      data-intro-description-side={placement?.side}
      data-intro-description-ready={ready || undefined}
      inert={!ready}
      initial={{ opacity: 0 }}
      animate={{ opacity: ready ? 1 : 0 }}
      transition={{ duration: 0.24, ease: 'easeOut' }}
      style={{
        width: `${settings[`${chapter}ManifestoWidthMM`]}mm`,
        left: anchor.x + settings.chapterManifestoOffsetX + settings[`${chapter}ManifestoOffsetX`],
        top: anchor.y + settings.chapterManifestoOffsetY + settings[`${chapter}ManifestoOffsetY`],
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <span className={styles.manifestoChinese} data-typo-scope={`intro.manifesto.${chapter}.zh`}>
        {settings[`${chapter}ManifestoZh`]}
      </span>
      <span className={styles.manifestoEnglish} data-typo-scope={`intro.manifesto.${chapter}.en`}>
        {settings[`${chapter}ManifestoEn`]}
      </span>
    </motion.div>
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
  onPointAt,
  onPointAway,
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
  onPointAt: (chapter: ChapterId, point: Point | null) => void;
  onPointAway: (chapter: ChapterId) => void;
}) {
  const targetAngle = useMotionValue(0);
  const rotation = useSpring(targetAngle, TITLE_TURN_SPRING);
  const reducedMotion = useReducedMotion();
  const wasActive = useRef(false);

  useLayoutEffect(() => {
    if (lettersActive || !followingPointer) {
      const current = rotation.get();
      targetAngle.jump(current);
      rotation.jump(current);
    } else if (wasActive.current) {
      targetAngle.jump(0);
      rotation.jump(0);
    }
    wasActive.current = lettersActive;
  }, [followingPointer, lettersActive, rotation, targetAngle]);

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
        disabled={!interactive || lettersActive}
        onPointerMove={(event) => {
          if (event.pointerType === 'mouse') onPointAt(chapter.id, { x: event.clientX, y: event.clientY });
        }}
        onPointerLeave={() => onPointAway(chapter.id)}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible')) onPointAt(chapter.id, null);
        }}
        onBlur={() => onPointAway(chapter.id)}
        aria-label={chapter.label}
      />
    </>
  );
}

function IntroChrome({
  settings,
  animation,
  interactive,
  onReveal,
}: {
  settings: PrototypeSettings;
  animation: 'hidden' | 'shown';
  interactive: boolean;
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
      <div className={styles.introInfo} tabIndex={0}>
        <span className={`${styles.chromeEnglish} ${styles.infoLabel}`} data-typo-scope="intro.infoLabel">info</span>
        <div className={styles.introInfoText} aria-hidden="true">
          <p className={styles.infoChinese} data-typo-scope="intro.preface.zh">{settings.prefaceZh}</p>
          <p className={styles.infoEnglish} data-typo-scope="intro.preface.en">{settings.prefaceEn}</p>
        </div>
      </div>

      <header className={styles.introTitle} tabIndex={0}>
        <span className={styles.chromeChinese} data-typo-scope="intro.title.zh">镜中宣言</span>
        <span className={styles.chromeEnglish} data-typo-scope="intro.title.en">Looking-Glass Manifesto</span>
        <span className={styles.introTitleDetail} aria-hidden="true">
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

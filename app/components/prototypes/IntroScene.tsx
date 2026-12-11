'use client';

import {
  MotionConfig,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  type MotionStyle,
  type MotionValue,
  type Variants,
} from 'framer-motion';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type WheelEvent,
} from 'react';
import { assetPath } from '../../utils/assetPath';
import { ChapterImage, preloadChapterImage } from './ChapterImage';
import { IntroTitleLetters, useIntroTitleLetters } from './IntroTitleLetters';
import { useIntroPan } from './useIntroPan';
import { useIntroTilt } from './useIntroTilt';
import {
  CHAPTER_VISUAL_WIDTH,
  createPentagonUnit,
  getImageAspect,
  NODE_DIRECTIONS,
  NODE_LAYOUT,
  PX_PER_MM,
  type ChapterConfig,
  type ChapterId,
  type NodeDirection,
} from './infiniteNodeMapModel';
import { DEFAULT_PROTOTYPE_SETTINGS, type PrototypeSettings } from './infiniteNodeMapSettings';
import styles from './InfiniteNodeMapPrototype.module.css';

export const INTRO_DESIGN_VIEWPORT = { width: 1920, height: 1080 };
const INTRO_CHAPTER_TITLE_SCALE = 1.2;
const INTRO_PENTAGON_SCALE = 2.033;
// Center the artwork by its visible ink, including the uneven side titles.
const INTRO_ARTWORK_X_OFFSET = -76;
const INTRO_SIDE_GUTTER = 10;
const INTRO_TOP_INSET = 72;
const INTRO_BOTTOM_INSET = 26;
const INTRO_ARTWORK_SCALE = 0.78 * INTRO_PENTAGON_SCALE;
const INTRO_RABBIT_HOLE_RISE = 300;
const INTRO_MIRROR_WIDTH = 810;
const INTRO_CHAPTER_DWELL_MS = 460;
const INTRO_DWELL_DRIFT = 16;
const INTRO_READING_PAN_SECONDS = 0.68;
const INTRO_RETURN_PAN_SECONDS = 0.52;
const INTRO_READING_GAP = 28;
const INTRO_READING_TOP_INSET = 32;
const INTRO_MIN_READING_WIDTH = 520;
const INTRO_MAX_READING_WIDTH = 1160;
const POINTER_DEAD_ZONE = 16;
const TITLE_TURN_SPRING = { stiffness: 210, damping: 23, mass: 0.72 };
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
type IntroTransition = { delay: number; exit: Point };
type ChapterDwell = { chapter: ChapterId; point: Point | null; timer: number };
type IntroReading = { chapter: ChapterId; ready: boolean };

const introVariants: Variants = {
  hidden: { x: 0, y: 0, opacity: 0 },
  shown: ({ delay }: IntroTransition) => ({
    x: 0,
    y: 0,
    opacity: 1,
    transition: { delay, duration: TITLE_FADE, ease: 'easeOut' },
  }),
  away: ({ exit }: IntroTransition) => ({
    x: exit.x,
    y: exit.y,
    opacity: 0,
    transition: {
      duration: EXIT_DURATION,
      ease: [0.45, 0.08, 0.66, 0.93],
      opacity: { duration: 0.18, delay: EXIT_DURATION - 0.18 },
    },
  }),
};

function getExitTranslation(direction: NodeDirection, viewport: Viewport, scale: number): Point {
  const { x, y } = FRAME.edges[direction].normal;
  const distance = Math.min(
    (viewport.width / scale + INTRO_DESIGN_VIEWPORT.width) / (2 * Math.abs(x)),
    (viewport.height / scale + INTRO_DESIGN_VIEWPORT.height) / (2 * Math.abs(y)),
  );
  return { x: x * distance, y: y * distance };
}

function getReadingWidth(chapter: ChapterId, artworkWidth: number, settings: PrototypeSettings) {
  const widthKey = `${chapter}ManifestoWidthMM` as const;
  const widthAdjustment = (settings[widthKey] - DEFAULT_PROTOTYPE_SETTINGS[widthKey]) * PX_PER_MM;
  const textLength = Math.max(settings[`${chapter}ManifestoZh`].length * 2, settings[`${chapter}ManifestoEn`].length);
  const textWidth = INTRO_MIN_READING_WIDTH + Math.max(0, textLength - 270) * 1.2;
  return Math.min(INTRO_MAX_READING_WIDTH, Math.max(INTRO_MIN_READING_WIDTH,
    Math.max(artworkWidth * 0.94, textWidth) + widthAdjustment));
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
  const cursorRef = useRef<Point | null>(null);
  const dwellRef = useRef<ChapterDwell | null>(null);
  const readingCopyRef = useRef<HTMLDivElement>(null);
  const readingAreaEntered = useRef(false);
  const returningRef = useRef(false);
  const pointerOnArtwork = useMotionValue<Point | null>(null);
  const { x: panX, y: panY, xPx, yPx, move: panTo } = useIntroPan();
  const [imagesReady, setImagesReady] = useState(false);
  const [copyVisible, setCopyVisible] = useState(false);
  const [reading, setReading] = useState<IntroReading | null>(null);
  const [readingCopyHeight, setReadingCopyHeight] = useState(0);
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
  const readingTitle = titles.find(({ edge }) => edge.chapter.id === reading?.chapter);
  const readingWidth = readingTitle && getReadingWidth(readingTitle.edge.chapter.id, readingTitle.width, settings);
  const readingGap = readingTitle ? Math.min(104, Math.max(22, INTRO_READING_GAP -
    settings.chapterManifestoOffsetY - settings[`${readingTitle.edge.chapter.id}ManifestoOffsetY`])) : INTRO_READING_GAP;
  const titleRoom = STAGE_CENTER.y - INTRO_READING_TOP_INSET - readingGap - readingCopyHeight;
  const readingScale = readingTitle ? Math.min(1, titleRoom * 2 / readingTitle.height) : 1;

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
    if (!cursor) return;
    const bounds = scroller.getBoundingClientRect();
    const artworkScale = bounds.width / INTRO_DESIGN_VIEWPORT.width;
    if (artworkScale <= 0) return;

    pointerOnArtwork.set({
      x: (cursor.x - bounds.left) / artworkScale - panX.get(),
      y: (cursor.y - bounds.top) / artworkScale + scroller.scrollTop - panY.get(),
    });
  }, [panX, panY, pointerOnArtwork]);

  const clearDwell = useCallback(() => {
    if (dwellRef.current) window.clearTimeout(dwellRef.current.timer);
    dwellRef.current = null;
  }, []);

  const dismissReading = useCallback((afterReturn?: () => void) => {
    if (!reading || returningRef.current) return;
    returningRef.current = true;
    setReading(null);
    panTo(NO_PAN, INTRO_RETURN_PAN_SECONDS, () => {
      returningRef.current = false;
      updatePointerOnArtwork();
      afterReturn?.();
    });
  }, [panTo, reading, updatePointerOnArtwork]);

  useEffect(() => clearDwell, [clearDwell]);

  useLayoutEffect(() => {
    if (!starting) return;
    clearDwell();
    const scrollTop = scrollerRef.current?.scrollTop ?? 0;
    panTo({ x: 0, y: STAGE_CENTER.y + scrollTop - rabbitHoleY }, EXIT_DURATION, onEnterPlay);
  }, [clearDwell, onEnterPlay, panTo, rabbitHoleY, starting]);

  const readingChapter = reading?.chapter;
  useLayoutEffect(() => {
    const copy = readingCopyRef.current;
    if (!readingChapter || !copy || starting) return;
    const observer = new ResizeObserver(([entry]) => setReadingCopyHeight(entry.contentRect.height));
    observer.observe(copy);
    return () => observer.disconnect();
  }, [readingChapter, starting]);

  useEffect(() => {
    if (!reading || !isPresent) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissReading();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissReading, isPresent, reading]);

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

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && (phase !== 'scattered' || tiltRef.current)) return;
      const previous = cursorRef.current;
      const cursor = { x: event.clientX, y: event.clientY };
      cursorRef.current = cursor;
      if (reading?.ready) {
        const title = sceneRef.current?.querySelector(`[data-intro-chapter="${reading.chapter}"] [data-intro-artwork]`);
        const titleBounds = title?.getBoundingClientRect();
        const copyBounds = readingCopyRef.current?.getBoundingClientRect();
        if (titleBounds && copyBounds) {
          const margin = INTRO_READING_GAP * scale;
          const inReadingArea = ({ x, y }: Point) => x >= Math.min(titleBounds.left, copyBounds.left) - margin &&
            x <= Math.max(titleBounds.right, copyBounds.right) + margin &&
            y >= copyBounds.top - margin && y <= titleBounds.bottom + margin;
          if (inReadingArea(cursor)) readingAreaEntered.current = true;
          else if (readingAreaEntered.current || (previous && inReadingArea(previous))) dismissReading();
        }
      }
      updatePointerOnArtwork();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, [copyVisible, dismissReading, isPresent, phase, reading, scale, updatePointerOnArtwork]);

  useEffect(() => {
    updatePointerOnArtwork();
  }, [viewport, updatePointerOnArtwork]);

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
    if (!isPresent || !copyVisible || !showChapters || lettersActive || reading || returningRef.current) return;
    const pending = dwellRef.current;
    if (pending?.chapter === chapter && (!point || !pending.point ||
      Math.hypot(point.x - pending.point.x, point.y - pending.point.y) < INTRO_DWELL_DRIFT)) return;

    clearDwell();
    const title = titles.find(({ edge }) => edge.chapter.id === chapter);
    if (!title) return;
    const timer = window.setTimeout(() => {
      dwellRef.current = null;
      readingAreaEntered.current = false;
      setMirrorOpen(false);
      setReadingCopyHeight(0);
      setReading({ chapter, ready: false });
      const scrollTop = scrollerRef.current?.scrollTop ?? 0;
      panTo({ x: STAGE_CENTER.x - title.center.x, y: STAGE_CENTER.y + scrollTop - title.center.y },
        INTRO_READING_PAN_SECONDS, () => setReading({ chapter, ready: true }));
    }, INTRO_CHAPTER_DWELL_MS);
    dwellRef.current = { chapter, point, timer };
  };

  const pointAway = (chapter: ChapterId) => {
    if (dwellRef.current?.chapter === chapter) clearDwell();
  };

  const toggleMirror = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    clearDwell();
    dismissReading();
    setMirrorOpen((open) => !open);
  };

  const toggleLetters = (event: MouseEvent<HTMLElement>) => {
    if (!isPresent || !copyVisible || !showChapters || returningRef.current || event.button !== 0) return;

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
    if (reading) {
      if (fromTouch) startTilt();
      dismissReading(() => {
        letterMotion.toggle(pointerOnArtwork.get() ?? STAGE_CENTER);
      });
      return;
    }
    const target = pointerOnArtwork.get() ?? {
      x: STAGE_CENTER.x,
      y: (scrollerRef.current?.scrollTop ?? 0) + STAGE_CENTER.y,
    };
    if (letterMotion.toggle(target) && fromTouch) startTilt();
  };

  const scrollArtwork = () => {
    clearDwell();
    dismissReading();
    updatePointerOnArtwork();
  };

  const scrollThroughChrome = (event: WheelEvent<HTMLElement>) => {
    const scroller = scrollerRef.current;
    if (!isPresent || !scroller || event.ctrlKey || !event.deltaY) return;
    const copy = readingCopyRef.current;
    if (copy?.contains(event.target as Node) && copy.scrollHeight > copy.clientHeight) return;
    clearDwell();
    dismissReading();
    if (scroller.contains(event.target as Node)) return;

    const delta = event.deltaMode === 1 ? event.deltaY * 16
      : event.deltaMode === 2 ? event.deltaY * scroller.clientHeight
      : event.deltaY / scale;
    scroller.scrollTop += delta;
  };

  const animation = starting ? 'away' : imagesReady ? 'shown' : 'hidden';
  const stageStyle = {
    width: INTRO_DESIGN_VIEWPORT.width,
    height: INTRO_DESIGN_VIEWPORT.height,
    transform: `translate(-50%, -50%) scale(${scale})`,
    '--intro-stage-width': `${INTRO_DESIGN_VIEWPORT.width}px`,
    '--intro-side-gutter': `${INTRO_SIDE_GUTTER}px`,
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
        onWheel={scrollThroughChrome}
      >
        <div
          ref={scrollerRef}
          className={styles.introScroller}
          data-intro-scroller
          onScroll={isPresent ? scrollArtwork : undefined}
          role="region"
          aria-label="Five chapter titles"
          tabIndex={isPresent ? 0 : -1}
        >
          <motion.div
            className={styles.introArtworkField}
            style={{ height: artworkHeight, '--intro-pan-x': xPx, '--intro-pan-y': yPx } as MotionStyle}
          >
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
                  data-intro-rabbit-mirror={mirrorOpen && isPresent ? 'open' : 'closed'}
                  src={assetPath('/Mirror.png')}
                  alt=""
                  draggable={false}
                  style={{ left: STAGE_CENTER.x, top: rabbitHoleY, width: INTRO_MIRROR_WIDTH }}
                  initial={false}
                  animate={{ opacity: mirrorOpen && isPresent ? 1 : 0 }}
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

            {showChapters && titles.map(({ direction, edge, center, width, height }, index) => (
              <motion.div
                key={edge.chapter.id}
                className={styles.introChapterMotion}
                style={{ left: center.x, top: center.y, width, height }}
                data-intro-chapter={edge.chapter.id}
                data-intro-active={edge.chapter.id === readingChapter || undefined}
                initial="hidden"
                animate={animation}
                variants={introVariants}
                custom={{
                  delay: TITLE_START + index * TITLE_STAGGER,
                  exit: getExitTranslation(direction, viewport, scale),
                }}
              >
                <IntroChapterTitle
                  chapter={edge.chapter}
                  center={center}
                  width={width}
                  height={height}
                  lettersActive={lettersActive}
                  pointer={pointerOnArtwork}
                  interactive={copyVisible && isPresent && (!readingChapter || readingChapter === edge.chapter.id)}
                  followingPointer={!reading}
                  focusScale={edge.chapter.id === readingChapter ? readingScale : undefined}
                  onPointAt={pointAt}
                  onPointAway={pointAway}
                />
              </motion.div>
            ))}
          </motion.div>
        </div>

        <div className={styles.introCopyLayer}>
          {showChapters && readingTitle && readingWidth && readingChapter && (
            <motion.div
              className={styles.introDescription}
              ref={readingCopyRef}
              data-intro-description={readingChapter}
              data-intro-description-ready={reading?.ready && isPresent || undefined}
              inert={!reading?.ready || starting}
              initial={{ opacity: 0 }}
              animate={{ opacity: reading?.ready && isPresent ? 1 : 0 }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
              style={{
                width: readingWidth,
                bottom: STAGE_CENTER.y + readingTitle.height * readingScale / 2 + readingGap,
                left: STAGE_CENTER.x + settings.chapterManifestoOffsetX + settings[`${readingChapter}ManifestoOffsetX`],
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <span className={styles.manifestoChinese} data-typo-scope={`intro.manifesto.${readingChapter}.zh`}>
                {settings[`${readingChapter}ManifestoZh`]}
              </span>
              <span className={styles.manifestoEnglish} data-typo-scope={`intro.manifesto.${readingChapter}.en`}>
                {settings[`${readingChapter}ManifestoEn`]}
              </span>
            </motion.div>
          )}

          <IntroChrome
            settings={settings}
            animation={animation}
            interactive={copyVisible && isPresent && !reading}
            exitFor={(direction) => getExitTranslation(direction, viewport, scale)}
            onReveal={() => setCopyVisible(true)}
          />
        </div>
      </section>
    </MotionConfig>
  );
}

function IntroChapterTitle({
  chapter,
  center,
  width,
  height,
  lettersActive,
  pointer,
  interactive,
  followingPointer,
  focusScale,
  onPointAt,
  onPointAway,
}: {
  chapter: ChapterConfig;
  center: Point;
  width: number;
  height: number;
  lettersActive: boolean;
  pointer: MotionValue<Point | null>;
  interactive: boolean;
  followingPointer: boolean;
  focusScale?: number;
  onPointAt: (chapter: ChapterId, point: Point | null) => void;
  onPointAway: (chapter: ChapterId) => void;
}) {
  const targetAngle = useMotionValue(0);
  const rotation = useSpring(targetAngle, TITLE_TURN_SPRING);
  const reducedMotion = useReducedMotion();
  const wasActive = useRef(false);
  const focused = focusScale !== undefined;

  useLayoutEffect(() => {
    if (lettersActive) {
      const current = rotation.get();
      targetAngle.jump(current);
      rotation.jump(current);
    } else if (wasActive.current) {
      targetAngle.jump(0);
      rotation.jump(0);
    }
    wasActive.current = lettersActive;
  }, [lettersActive, rotation, targetAngle]);

  useLayoutEffect(() => {
    if (focused) targetAngle.set(360 * Math.round(rotation.get() / 360));
  }, [focused, rotation, targetAngle]);

  useMotionValueEvent(pointer, 'change', (position) => {
    if (!position || !interactive || !followingPointer || reducedMotion || lettersActive) return;

    const dx = position.x - center.x;
    const dy = position.y - center.y;
    if (Math.hypot(dx, dy) < POINTER_DEAD_ZONE) return;

    const desired = Math.atan2(dx, -dy) * 180 / Math.PI;
    const current = rotation.get();
    const nearestTurn = desired + 360 * Math.round((current - desired) / 360);
    targetAngle.set(nearestTurn);
  });

  return (
    <button
      type="button"
      className={styles.introChapterTitle}
      disabled={!interactive}
      onPointerMove={(event) => {
        if (event.pointerType === 'mouse') onPointAt(chapter.id, { x: event.clientX, y: event.clientY });
      }}
      onPointerLeave={() => onPointAway(chapter.id)}
      onFocus={(event) => {
        if (event.currentTarget.matches(':focus-visible')) onPointAt(chapter.id, null);
      }}
      onBlur={() => onPointAway(chapter.id)}
      aria-label={chapter.label}
    >
      <motion.span
        className={styles.introChapterArtwork}
        data-intro-artwork
        style={{ rotate: rotation }}
        animate={{ scale: focusScale ?? 1 }}
        transition={{ duration: 0.38, ease: 'easeInOut' }}
      >
        <ChapterImage src={chapter.src} label={chapter.label} />
      </motion.span>
      <IntroTitleLetters chapter={chapter.id} width={width} height={height} />
    </button>
  );
}

function IntroChrome({
  settings,
  animation,
  interactive,
  exitFor,
  onReveal,
}: {
  settings: PrototypeSettings;
  animation: 'hidden' | 'shown' | 'away';
  interactive: boolean;
  exitFor: (direction: NodeDirection) => Point;
  onReveal: () => void;
}) {
  const props = {
    className: styles.introChromeMotion,
    initial: 'hidden',
    animate: animation,
    variants: introVariants,
    inert: !interactive,
    'data-intro-copy': '',
  };

  return (
    <>
      <motion.div {...props} custom={{ delay: COPY_START, exit: exitFor('topLeft') }}>
        <div className={styles.introInfo} tabIndex={0}>
          <span className={`${styles.chromeEnglish} ${styles.infoLabel}`} data-typo-scope="intro.infoLabel">info</span>
          <div className={styles.introInfoText} aria-hidden="true">
            <p className={styles.infoChinese} data-typo-scope="intro.preface.zh">{settings.prefaceZh}</p>
            <p className={styles.infoEnglish} data-typo-scope="intro.preface.en">{settings.prefaceEn}</p>
          </div>
        </div>
      </motion.div>

      <motion.div {...props} custom={{ delay: COPY_START, exit: exitFor('up') }}>
        <header className={styles.introTitle} tabIndex={0}>
          <span className={styles.chromeChinese} data-typo-scope="intro.title.zh">镜中宣言</span>
          <span className={styles.chromeEnglish} data-typo-scope="intro.title.en">Looking-Glass Manifesto</span>
          <span className={styles.introTitleDetail} aria-hidden="true">
            <span className={`${styles.chromeChinese} ${styles.introTitleDetailChinese}`} data-typo-scope="intro.titleText.zh">拟像从来都不是隐藏真理之物——隐藏了没有真理这回事的正是真理。拟像是真的。</span>
            <span className={`${styles.chromeEnglish} ${styles.introTitleDetailEnglish}`} data-typo-scope="intro.titleText.en">The simulacrum is never what hides the truth - it is truth that hides the fact that there is none. The simulacrum is true.</span>
          </span>
        </header>
      </motion.div>

      <motion.div {...props} custom={{ delay: COPY_START, exit: exitFor('bottomLeft') }}>
        <footer className={styles.introCopyright}>
          <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Meta-Data 2026</span>
          <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Central Academy of Fine Arts</span>
          <span className={styles.chromeEnglish} data-typo-scope="intro.footer">Work by Nixuan Yang</span>
          <span className={styles.chromeEnglish} data-typo-scope="intro.footer">© 2026 Nixuan Yang. All rights reserved.</span>
        </footer>
      </motion.div>

      <motion.div
        {...props}
        data-intro-hint
        custom={{ delay: COPY_START, exit: exitFor('bottomRight') }}
        onAnimationComplete={(definition) => {
          if (definition === 'shown') onReveal();
        }}
      >
        <div className={`${styles.modeHint} ${styles.introBreathingHint}`}>
          <span className={styles.chromeChinese} data-typo-scope="intro.hint.zh">按空格开始游戏</span>
          <span className={styles.chromeEnglish} data-typo-scope="intro.hint.en">Press Space to Begin</span>
        </div>
      </motion.div>
    </>
  );
}

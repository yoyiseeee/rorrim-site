import { useMotionValueEvent, type MotionValue } from 'framer-motion';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { INTRO_UNIT_HEIGHT, INTRO_UNIT_REACH, nearestIntroUnit } from './introArtworkLayout';

// Native scrolling preserves trackpad momentum, touch and keyboard navigation.
// Recenter the track well before either end without changing the logical unit.
const TRACK_HALF = 32 * INTRO_UNIT_HEIGHT;
export const INTRO_SCROLL_RANGE = TRACK_HALF * 2;

export function useIntroLoop(
  scrollerRef: RefObject<HTMLDivElement | null>,
  viewportHeight: number,
  panY: MotionValue<number>,
  starting: boolean,
  playActive: boolean,
) {
  const [anchor, setAnchor] = useState(0);
  const [unit, setUnit] = useState(0);
  const [trackBase, setTrackBase] = useState(0);
  const base = useRef(0);

  const getScrollY = useCallback(() => {
    return (scrollerRef.current?.scrollTop ?? TRACK_HALF) - TRACK_HALF + base.current;
  }, [scrollerRef]);

  const updateWindow = useCallback(() => {
    if (starting) return;
    const scrollY = getScrollY();
    const nextAnchor = nearestIntroUnit(scrollY) * INTRO_UNIT_HEIGHT;
    const nextUnit = nearestIntroUnit(scrollY - panY.get());
    if (Math.abs(nextAnchor - base.current) >= TRACK_HALF / 2) setTrackBase(nextAnchor);
    if (nextAnchor !== anchor) setAnchor(nextAnchor);
    if (nextUnit !== unit) setUnit(nextUnit);
  }, [anchor, getScrollY, panY, starting, unit]);

  useMotionValueEvent(panY, 'change', updateWindow);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = TRACK_HALF;
  }, [scrollerRef]);

  // Only the anchor crosses a native scroll boundary. Its children keep their
  // keys and local poses, including a mirror or letters already in motion.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || trackBase === base.current) return;
    scroller.scrollTop += base.current - trackBase;
    base.current = trackBase;
  }, [scrollerRef, trackBase]);

  // The nearest center may itself be half a period away from the view center.
  const reach = Math.max(1, Math.floor((viewportHeight / 2 + INTRO_UNIT_REACH) / INTRO_UNIT_HEIGHT + 0.5));
  const units = useMemo(() => {
    if (playActive) return [unit];
    return Array.from({ length: 2 * reach + 1 }, (_, i) => unit + i - reach);
  }, [playActive, reach, unit]);

  return { anchor, trackOffset: anchor - trackBase, unit, units, getScrollY, updateWindow };
}

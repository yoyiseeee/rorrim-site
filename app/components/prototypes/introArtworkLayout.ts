import {
  CHAPTER_VISUAL_WIDTH, createPentagonUnit, getImageAspect, NODE_DIRECTIONS, NODE_LAYOUT,
  RABBIT_HOLE_LAYOUT_SCALE, RABBIT_HOLE_PENTAGON_RADIUS,
} from './infiniteNodeMapModel';
import { CHAPTER_OVERLAP_ROOM } from './introLetterPhysics';

export const INTRO_DESIGN_VIEWPORT = { width: 1920, height: 1080 };
export const INTRO_STAGE_CENTER = { x: INTRO_DESIGN_VIEWPORT.width / 2, y: INTRO_DESIGN_VIEWPORT.height / 2 };
export const MAP_REFERENCE_SCALE = 0.75;
export const RABBIT_HOLE_DIAMETER_SCALE = MAP_REFERENCE_SCALE * 0.875;
const CHAPTER_TITLE_SCALE = 1.2;
const TOP_INSET = 72;
const REFERENCE_TITLE_SCALE = NODE_LAYOUT.titleScale * 1.75 * 1.58;
export const INTRO_CHAPTER_FRAME_MARGIN = 24;
const LETTER_BLEED = INTRO_CHAPTER_FRAME_MARGIN + CHAPTER_OVERLAP_ROOM;

export const INTRO_PENTAGON = createPentagonUnit({ radius: RABBIT_HOLE_PENTAGON_RADIUS, chapterEdgeOffset: 0, rotation: 0 });
const titleScale = REFERENCE_TITLE_SCALE * MAP_REFERENCE_SCALE * CHAPTER_TITLE_SCALE * RABBIT_HOLE_LAYOUT_SCALE;
const titleSizes = NODE_DIRECTIONS.map((direction) => {
  const edge = INTRO_PENTAGON.edges[direction];
  const width = CHAPTER_VISUAL_WIDTH[edge.chapter.id] * titleScale;
  return { direction, edge, width, height: width * getImageAspect(edge.chapter.id) };
});

export const INTRO_RABBIT_HOLE = {
  x: INTRO_STAGE_CENTER.x,
  y: TOP_INSET + titleSizes[0].height / 2 - INTRO_PENTAGON.edges.up.midpoint.y,
};
export const INTRO_TITLES = titleSizes.map((title) => ({
  ...title,
  paintSize: 2 * Math.ceil(Math.hypot(title.width / 2 + LETTER_BLEED, title.height / 2 + LETTER_BLEED)),
  center: {
    x: INTRO_RABBIT_HOLE.x + title.edge.midpoint.x,
    y: INTRO_RABBIT_HOLE.y + title.edge.midpoint.y,
  },
}));

// Keep the original canvas depth, including the full sweep of a rotating title.
const INTRO_UNIT_BOTTOM_INSET = 26;
export const INTRO_UNIT_HEIGHT = Math.ceil(Math.max(
  ...INTRO_TITLES.map(({ center, width, height }) => center.y + Math.hypot(width, height) / 2),
) + INTRO_UNIT_BOTTOM_INSET);

// Allow letters to cross the seam. Only retire a unit when its entire ink
// envelope is outside the viewport, including the space for scattered letters.
export const INTRO_UNIT_REACH = Math.max(
  ...INTRO_TITLES.map(({ center, paintSize }) => Math.abs(center.y - INTRO_RABBIT_HOLE.y) + paintSize / 2),
);

export function nearestIntroUnit(scrollY: number) {
  return Math.round((scrollY + INTRO_STAGE_CENTER.y - INTRO_RABBIT_HOLE.y) / INTRO_UNIT_HEIGHT);
}

export function getIntroViewportScale({ width, height }: { width: number; height: number }) {
  return Math.min(width / INTRO_DESIGN_VIEWPORT.width, height / INTRO_DESIGN_VIEWPORT.height);
}

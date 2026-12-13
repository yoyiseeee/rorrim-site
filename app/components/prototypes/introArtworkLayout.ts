import { CHAPTER_VISUAL_WIDTH, createPentagonUnit, getImageAspect, NODE_DIRECTIONS, NODE_LAYOUT } from './infiniteNodeMapModel';

export const INTRO_DESIGN_VIEWPORT = { width: 1920, height: 1080 };
export const INTRO_STAGE_CENTER = { x: INTRO_DESIGN_VIEWPORT.width / 2, y: INTRO_DESIGN_VIEWPORT.height / 2 };
// At 1920 × 1080, one map unit takes up 0.75 design pixels.
export const MAP_REFERENCE_SCALE = 0.75;
const CHAPTER_TITLE_SCALE = 1.2;
const ARTWORK_SCALE = 0.78 * 2.033;
const ARTWORK_X_OFFSET = -76;
const TOP_INSET = 72;
const RABBIT_HOLE_RISE = 300;
const REFERENCE_TITLE_SCALE = NODE_LAYOUT.titleScale * 1.75 * 1.58;

export const INTRO_PENTAGON = createPentagonUnit({ radius: 570 * ARTWORK_SCALE, chapterEdgeOffset: 0, rotation: 0 });
const titleScale = REFERENCE_TITLE_SCALE * MAP_REFERENCE_SCALE * CHAPTER_TITLE_SCALE * ARTWORK_SCALE;
const titleSizes = NODE_DIRECTIONS.map((direction) => {
  const edge = INTRO_PENTAGON.edges[direction];
  const width = CHAPTER_VISUAL_WIDTH[edge.chapter.id] * titleScale;
  return { direction, edge, width, height: width * getImageAspect(edge.chapter.id) };
});

// The horizontal correction centers the visible ink, including the uneven side titles.
export const INTRO_ARTWORK_ORIGIN = {
  x: INTRO_STAGE_CENTER.x + ARTWORK_X_OFFSET,
  y: TOP_INSET + titleSizes[0].height / 2 - INTRO_PENTAGON.edges.up.midpoint.y,
};
export const INTRO_RABBIT_HOLE = { x: INTRO_STAGE_CENTER.x, y: INTRO_ARTWORK_ORIGIN.y - RABBIT_HOLE_RISE };
export const INTRO_TITLES = titleSizes.map((title) => ({
  ...title,
  center: {
    x: title.direction === 'up' ? INTRO_STAGE_CENTER.x : INTRO_ARTWORK_ORIGIN.x + title.edge.midpoint.x,
    y: INTRO_ARTWORK_ORIGIN.y + title.edge.midpoint.y,
  },
}));

export function getIntroViewportScale({ width, height }: { width: number; height: number }) {
  return Math.min(width / INTRO_DESIGN_VIEWPORT.width, height / INTRO_DESIGN_VIEWPORT.height);
}

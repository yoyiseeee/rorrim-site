import { BOOK, LEAVES, SIDES, TURNS, countTurned, folio, position, type Side } from './binding';

export type Block = { side: Side; turned: boolean; from: number; to: number };
export type Turning = { side: Side; index: number; t: number };
export type Surface = ReturnType<typeof position> & {
  z: number; down: boolean; page: ReturnType<typeof folio>;
};
const clamp = (t: number) => Math.max(0, Math.min(1, t));

// Both paper blocks meet at the binding even if one has only a single
// leaf. Change the support below the shorter block, never the trim or UVs.
export const hingeRise = (leaves: number) => Math.max(0, LEAVES - 2 * leaves) * BOOK.caliper;

// A single turn uses one leaf. During a seek the following leaves lift
// in order, before the preceding leaf has settled.
export function stacks(at: number, gap: number, band = 1) {
  let lo = Math.max(0, Math.floor(at - (band - 1) / 2 + 1e-8));
  let hi = Math.min(TURNS, Math.ceil(at + (band - 1) / 2 - 1e-8));
  const turning: Turning[] = [];
  const blocks: Block[] = [];
  const surfaces: Surface[] = [];
  if (band > 1) {
    // Group the high-speed middle of a long seek into small fans. Otherwise
    // advancing four turns in one refresh can make a repeating 100/300
    // pattern appear to hang still or even run backwards.
    const packet = BOOK.sheetCount * 2;
    const bunch = clamp((band - 1) / 23) * 0.84;
    lo = hi = 0;
    for (let i = 0; i < TURNS; i++) {
      const centre = i + 0.5 + bunch * (packet / 2 - 0.5 - i % packet);
      const t = clamp((at - centre) / band + 0.5);
      if (t <= 0) break;
      hi++;
      if (t >= 1) lo++;
      else turning.push({ side: SIDES[i % 2], index: Math.floor(i / 2), t });
    }
  } else if (hi > lo) {
    turning.push({ side: SIDES[lo % 2], index: Math.floor(lo / 2), t: at - lo });
  }
  for (const side of SIDES) {
    for (const turned of [false, true]) {
      const from = turned ? 0 : countTurned(side, hi);
      const to = turned ? countTurned(side, lo) : LEAVES;
      if (from >= to) continue;
      blocks.push({ side, turned, from, to });
      for (const down of [false, true]) {
        for (let n = 0; n < Math.min(2, to - from); n++) {
          const index = turned === down ? from + n : to - n - 1;
          const height = turned ? index + 1 : LEAVES - index;
          const page = folio(side, index * 2 + (turned === down ? 1 : 2));
          const z = (height - Number(down)) * BOOK.caliper;
          surfaces.push({ ...position(side, index, turned, gap), z, down, page });
          if (page.width === BOOK.long) break;
        }
      }
    }
  }
  return { blocks, surfaces, turning };
}

export const COLUMNS = 60;
export const ROWS = 14;
const curl = Float64Array.from({ length: COLUMNS }, (_, col) => {
  const u = (col + .5) / COLUMNS;
  return .68 * (1 - 2 * u) - .16 * Math.sin(u * Math.PI);
});

// Integrate unit tangents from spine to fore-edge. Every horizontal strip
// retains its exact paper length as it arches, including the short leaves.
export function bend(leaf: Turning, gap: number, vertices: Float32Array) {
  const { side, index, t } = leaf;
  const { spine, edge } = position(side, index, false, gap);
  const step = (edge - spine) / COLUMNS;
  const lag = .19 * Math.sin(Math.PI * t);
  const baseZ = BOOK.caliper * ((LEAVES - index) * (1 - t) + (index + 1) * t);
  for (let row = 0, k = 0; row <= ROWS; row++) {
    const v = row / ROWS;
    // Preserve the original hinge direction. A small phase lag lets the
    // corner lead the sheet as its outer edge curls and settles.
    const phase = t + (v - 0.5) * lag;
    const lift = Math.sin(Math.PI * phase);
    let x = spine, z = baseZ;
    for (let col = 0; col <= COLUMNS; col++) {
      vertices[k++] = x;
      vertices[k++] = BOOK.height * (0.5 - v);
      vertices[k++] = z;
      if (col === COLUMNS) break;
      const theta = phase * Math.PI + lift * curl[col];
      x += step * Math.cos(theta);
      z += Math.abs(step) * Math.sin(theta);
    }
  }
}

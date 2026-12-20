// All dimensions here and in the composition engine are millimetres.
// A sheet has two leaves. Each leaf has a recto and a verso.
export const BOOK = {
  short: 100, long: 300, height: 300, bleed: 3, dpi: 300,
  sheetCount: 8, signatures: 12, caliper: 0.145, maxGap: 200,
} as const;
export const SPAN = BOOK.short + BOOK.long;
export const PER_SIGNATURE = 4 * BOOK.sheetCount;
export const PAGES = PER_SIGNATURE * BOOK.signatures;
export const LEAVES = PAGES / 2;
export const TURNS = 2 * LEAVES;
export const EDITION_STEPS = 12;
export const SIDES = ['L', 'R'] as const;
export type Side = typeof SIDES[number];
export const pad = (v: number, digits = 2) => String(v).padStart(digits, '0');

export function leafWidth(side: Side, index: number) {
  return (index % 2 === 0) === (side === 'L') ? BOOK.short : BOOK.long;
}

export function folio(side: Side, page: number) {
  if (!Number.isInteger(page) || page < 1 || page > PAGES) throw new RangeError(`Invalid folio ${side}${page}`);
  const leaf = Math.floor((page - 1) / 2);
  const width = leafWidth(side, leaf);
  const signature = Math.floor((page - 1) / PER_SIGNATURE) + 1;
  const local = (page - 1) % PER_SIGNATURE + 1;
  const sheet = Math.ceil(Math.min(local, PER_SIGNATURE + 1 - local) / 2);
  const recto = page % 2 === 1;
  return {
    id: side + pad(page, 3), side, page, leaf, signature, local, sheet, recto, width, height: BOOK.height,
    kind: width === BOOK.short ? 'short' : 'long',
    spineAtLeft: recto === (side === 'L'),
    // Right P001 is the former last verso, now read from its own right-hand spine.
    master: side === 'L' ? page : PAGES + 1 - page,
    step: 1 + Math.floor((side === 'L' ? signature - 1 : BOOK.signatures - signature) * EDITION_STEPS / BOOK.signatures),
  };
}
export type Folio = ReturnType<typeof folio>;

export function* allPages() {
  for (const side of SIDES) for (let i = 1; i <= PAGES; i++) yield folio(side, i);
}

// Look directly at each printed side with the head at the top. Flip the
// landscape sheet around its vertical axis, so fold B = 400 - fold A.
export function* printerSpreads() {
  for (const side of SIDES) for (let q = 1; q <= BOOK.signatures; q++) {
    const base = (q - 1) * PER_SIGNATURE;
    for (let s = 0; s < BOOK.sheetCount; s++) {
      const lo = base + 2 * s + 1, hi = base + PER_SIGNATURE - 2 * s;
      for (const face of ['A', 'B'] as const) {
        const pair = face === 'A' ? [hi, lo] : [lo + 1, hi - 1];
        if (side === 'R') pair.reverse();
        const [left, right] = pair.map(p => folio(side, p));
        yield { side, signature: q, sheet: s + 1, face, left, right, fold: left.width };
      }
    }
  }
}

export function position(side: Side, index: number, turned: boolean, gap: number) {
  const dir = side === 'L' ? 1 : -1;
  const spine = -dir * (SPAN + gap) / 2;
  const edge = spine + (turned ? -dir : dir) * leafWidth(side, index);
  return { spine, edge, start: Math.min(spine, edge), end: Math.max(spine, edge) };
}
export const countTurned = (side: Side, turns: number) => side === 'L' ? Math.ceil(turns / 2) : Math.floor(turns / 2);

// Resolve visible intervals in the same order as the physical stack.
// A short leaf can reveal the next long leaf. No deeper leaf can project
// beyond that one. This is also the print designer's occlusion proof.
export function exposed(turns: number, gap: number) {
  const surfaces = [];
  for (const side of SIDES) {
    const n = countTurned(side, turns);
    for (const outer of [false, true]) {
      for (let below = 0; below < 2; below++) {
        const index = outer ? n - 1 - below : n + below;
        if (index < 0 || index >= LEAVES) continue;
        surfaces.push({ ...position(side, index, outer, gap), page: folio(side, 2 * index + (outer ? 2 : 1)),
          depth: outer ? index + 1 : LEAVES - index });
      }
    }
  }
  const ends = [...new Set(surfaces.flatMap(s => [s.start, s.end]))].sort((a,b) => a - b);
  surfaces.sort((a,b) => b.depth - a.depth);
  const visible: { id: string; start: number; end: number }[] = [];
  for (let i = 1; i < ends.length; i++) {
    const start = ends[i-1], end = ends[i];
    const top = surfaces.find(s => s.start <= start && s.end >= end);
    if (!top) continue;
    const last = visible.at(-1);
    if (last && last.id === top.page.id && last.end === start) last.end = end;
    else visible.push({ id: top.page.id, start, end });
  }
  return visible;
}

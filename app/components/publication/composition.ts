import { BOOK, pad, type Folio } from './binding';
import type { Journey } from './journey';

// Top-left trim origin. Text Y always denotes a baseline, including captions.
// The short and long masters use the same baseline and spine margins.
export const GRID = {
  head: 12, foot: 12, inside: 12, outside: 12,
  gutter: 4, baseline: 4, shortColumns: 2, longColumns: 6,
  labelSize: 3.4, folioSize: 5.2,
};
export type Proof = 'white' | 'path' | 'blank';
export type Box = { x: number; y: number; width: number; height: number };
// Full-resolution data stays separate from the small browser preview.
export type PrintImage = {
  id: string; format: 'jpg' | 'png'; bytes: Uint8Array;
  width: number; height: number; preview?: CanvasImageSource;
};
type Text = { op: 'text'; value: string; x: number; y: number; size: number; align: 'left' | 'center' | 'right'; k: number };
export type Mark = Text |
  { op: 'line'; x: number; y: number; x2: number; y2: number; weight: number; k: number } |
  { op: 'dot'; x: number; y: number; r: number; k: number } |
  ({ op: 'image'; source: PrintImage } & Box);

export function master(page: Folio, g = GRID) {
  const count = page.width === BOOK.short ? g.shortColumns : g.longColumns;
  const left = page.spineAtLeft ? g.inside : g.outside;
  const right = page.width - (page.spineAtLeft ? g.outside : g.inside);
  const pitch = (right - left + g.gutter) / count;
  const baseline = (index: number) => g.head + g.baseline * index;
  const rows = Math.floor((page.height - g.foot - g.head) / g.baseline);
  function frame(column: number, span: number, row: number, lines: number): Box {
    if (column < 0 || column + span > count || span <= 0 || row < 0 || row + lines > rows || lines <= 0) {
      throw new RangeError('Frame exceeds master');
    }
    return { x: left + pitch * column, y: baseline(row), width: pitch * span - g.gutter, height: lines * g.baseline };
  }
  return { count, left, right, pitch, baseline, rows, frame };
}

export const label = (value: string, x: number, y: number, size: number, align: Text['align'] = 'left', k = 1): Text =>
  ({ op: 'text', value, x, y, size, align, k });
export const rule = (x: number, y: number, x2: number, y2: number, weight = 0.15, k = 0.5): Mark =>
  ({ op: 'line', x, y, x2, y2, weight, k });

// Chain across columns, then leaves, by passing the returned overflow into
// the next frame. supply a width metric in mm for the selected typeface.
export function typeset(copy: string, box: Box, size: number, leading: number,
  measure: (line: string, size: number) => number, align: Text['align'] = 'left') {
  if (leading <= 0 || size <= 0) throw new RangeError('Invalid type size');
  const lines: Text[] = [];
  const x = box.x + box.width * (align === 'left' ? 0 : align === 'center' ? 0.5 : 1);
  let remainder = copy.replace(/\r\n?/g, '\n');
  for (let i = 1; remainder && i * leading <= box.height + 1e-6; i++) {
    let text = '';
    // Iterate only to the end of this line, even when a frame receives
    // an entire chapter as its overflow.
    for (const [token] of remainder.matchAll(/[a-zA-Z0-9'’-]+|[^\S\n]+|\n|./gu)) {
      if (token === '\n' || measure(text + token, size) > box.width) break;
      text += token;
    }
    if (text === '' && !remainder.startsWith('\n')) {
      for (const c of remainder) {
        if (measure(text + c, size) > box.width) break;
        text += c;
      }
      if (!text) break;
    }
    lines.push(label(text.trimEnd(), x, box.y + i * leading, size, align));
    remainder = remainder.slice(text.length).replace(/^(?:\n|[ \t]+)/, '');
  }
  return { lines, overflow: remainder };
}

export function checkResolution(source: string, pixels: { width: number; height: number }, box: Box) {
  const ppi = Math.min(pixels.width / box.width, pixels.height / box.height) * 25.4;
  if (!Number.isFinite(ppi) || ppi + 1e-6 < BOOK.dpi) throw new Error(`${source}: ${ppi.toFixed(1)} ppi at placed size`);
  return ppi;
}

export function imageFrame(source: PrintImage, box: Box): Extract<Mark, { op: 'image' }> {
  checkResolution(source.id, source, box);
  return { op: 'image', source, ...box };
}

export function guides(page: Folio) {
  const { count, rows, frame, left, right, baseline } = master(page);
  const lines: Mark[] = [];
  for (let i = 0; i <= rows; i++) lines.push(rule(left, baseline(i), right, baseline(i), 0.13, i % 5 ? 0.14 : 0.3));
  for (let i = 0; i < count; i++) {
    const col = frame(i, 1, 0, rows);
    for (const x of [col.x, col.x + col.width]) lines.push(rule(x, col.y, x, col.y + col.height, 0.2, 0.42));
  }
  return lines;
}

// A small route index in the white dummy. The optional path proof replaces
// the miniature with a full-page plot. Only settled stops contribute points.
function trace(run: Journey, page: Folio, box: Box, large: boolean): Mark[] {
  const points = run.path.map(stop => stop.hole);
  const here = run.throws[page.step - 1].hole.address;
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const scale = Math.min(box.width / (w || 1), box.height / (h || 1));
  const xy = points.map(p => ({
    x: box.x + box.width / 2 + (p.x - x0 - w / 2) * scale * (page.side === 'L' ? 1 : -1),
    y: box.y + box.height / 2 + (p.y - y0 - h / 2) * scale,
  }));
  const marks: Mark[] = [];
  for (let i = 1; i < xy.length; i++) {
    const p = xy[i-1], q = xy[i];
    marks.push(rule(p.x, p.y, q.x, q.y, large ? 0.28 : 0.13, large ? 0.86 : 0.42));
  }
  xy.forEach(({ x, y }, i) => {
    const selected = points[i].address === here && run.path[i].kind === 'throw';
    marks.push({ op: 'dot', x, y, r: selected ? (large ? 3.5 : 0.85) : (large ? 0.88 : 0.25), k: selected ? 1 : 0.72 });
  });
  return marks;
}

export function compose(page: Folio, run: Journey, proof: Proof = 'white'): Mark[] {
  if (proof === 'blank') return [];
  const { left, right, baseline, rows, frame, count } = master(page);
  const outside = page.spineAtLeft ? right : left;
  const inside = page.spineAtLeft ? left : right;
  const start = page.spineAtLeft ? 'left' : 'right';
  const end = page.spineAtLeft ? 'right' : 'left';
  const top = baseline(1), bottom = baseline(rows - 1);
  const roll = run.throws[page.step - 1];
  const marks: Mark[] = [
    label(page.side + '  ' + pad(page.page, 3), outside, top, GRID.folioSize, end, 0.9),
    label(`${pad(page.signature)} / ${pad(page.sheet)}`, inside, top, GRID.labelSize, start, 0.64),
    label(`${pad(page.step)}    ${roll.hole.chapter.toUpperCase()}    ${pad(roll.occurrence)}`,
      inside, bottom, GRID.labelSize, start, 0.78),
  ];
  if (proof === 'path') {
    const body = frame(0, count, 7, rows - 14);
    marks.push(...trace(run, page, body, true),
      label(`${roll.hole.address}`, outside, bottom, GRID.labelSize, end));
  } else {
    marks.push(...trace(run, page, { x: outside - (page.spineAtLeft ? 16 : 0), y: bottom - 6, width: 16, height: 9 }, false));
  }
  return marks;
}

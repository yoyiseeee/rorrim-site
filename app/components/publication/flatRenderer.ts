import { BOOK, SPAN, exposed, folio } from './binding';
import { arrayLayout, sheetParts } from './explosion';
import type { View } from './bookRenderer';
import type { Journey } from './journey';
import { pageTexture } from './paperTexture';

// Preserve paper widths, layering and keyboard reading on a device with
// WebGL disabled. The 2D proof uses the very same visible intervals.
export function flatRenderer(canvas: HTMLCanvasElement, run: Journey) {
  const ctx = canvas.getContext('2d')!;
  const cache = new Map<string, HTMLCanvasElement>();
  const leaves = sheetParts();
  function unfold(view: View) {
    const { width, height, zoom, scale, explosion: t, gap } = view;
    const grid = arrayLayout(width, height);
    const base = (SPAN + gap) / 2;
    for (const part of leaves) {
      const dir = part.side === 'L' ? 1 : -1;
      const level = part.sheet / (BOOK.sheetCount - 1) - .5;
      const col = part.slot % BOOK.signatures - (BOOK.signatures - 1) / 2;
      const offset = dir * (1 - 2 * (part.sheet % 2));
      const x = dir * (t * (level * 87 + offset * 9.4) - (1 - t) * base)
        + col * grid.pitch * zoom / scale * t;
      const y = (grid.y - (dir * grid.row / 2 + view.lifts[part.slot] * grid.lift) * zoom) * t / scale
        - (20 * level - 13 * offset) * t;
      const turned = part.leaf * 2 + (dir === 1 ? 0 : 1) < view.at;
      const extent = dir * part.width * ((1 - t) * (turned ? -1 : 1) + t * (part.mate ? -.1 : .1));
      const drop = extent * dir * t * 2.1;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = `rgba(0,0,0,${.28 + .19 * view.shade})`;
      ctx.lineWidth = .8 / scale;
      ctx.beginPath();
      ctx.moveTo(x, y-150);
      ctx.lineTo(x+extent,y-150+drop);
      ctx.lineTo(x+extent,y+150+drop);
      ctx.lineTo(x,y+150);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  return {
    render(view: View) {
      const { width, height, scale, panX, panY, gap, at } = view;
      const ratio = Math.min(2, devicePixelRatio);
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      ctx.scale(ratio, ratio);
      ctx.translate(width / 2 + panX, height / 2 + panY);
      ctx.scale(scale, scale);
      if (view.explosion > 0) return unfold(view);
      for (const s of exposed(Math.round(at), gap)) {
        const page = folio(s.id[0] === 'L' ? 'L' : 'R', Number(s.id.slice(1)));
        const key = s.id + view.proof + view.grid;
        if (!cache.has(key)) {
          if (cache.size > 10) cache.clear();
          cache.set(key, pageTexture(page, run, view, 2));
        }
        const spine = (page.side === 'L' ? -1 : 1) * (400 + gap) / 2;
        const start = spine - (page.spineAtLeft ? 0 : page.width);
        ctx.save();
        ctx.beginPath();
        ctx.rect(s.start, -BOOK.height / 2, s.end - s.start, BOOK.height);
        ctx.clip();
        ctx.drawImage(cache.get(key)!, start, -BOOK.height / 2, page.width, BOOK.height);
        ctx.lineWidth = 0.7;
        ctx.strokeStyle = `rgba(0,0,0,${.35 * view.shade})`;
        ctx.stroke();
        ctx.restore();
      }
    },
    invalidate: () => cache.clear(),
    dispose: () => cache.clear(),
  };
}

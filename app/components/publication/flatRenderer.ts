import { BOOK, exposed, folio } from './binding';
import type { View } from './bookRenderer';
import type { Journey } from './journey';
import { pageTexture } from './paperTexture';

// Preserve paper widths, layering and keyboard reading on a device with
// WebGL disabled. The 2D proof uses the very same visible intervals.
export function flatRenderer(canvas: HTMLCanvasElement, run: Journey) {
  const ctx = canvas.getContext('2d')!;
  const cache = new Map<string, HTMLCanvasElement>();
  return {
    render(view: View) {
      const { width, height, scale, panX, panY, gap, at } = view;
      const ratio = Math.min(2, devicePixelRatio);
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      ctx.scale(ratio, ratio);
      ctx.translate(width / 2 + panX, height / 2 + panY);
      ctx.scale(scale, scale);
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
        ctx.strokeStyle = '#aaa';
        ctx.stroke();
        ctx.restore();
      }
    },
    invalidate: () => cache.clear(),
    dispose: () => cache.clear(),
  };
}

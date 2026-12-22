import { BOOK, SPAN, exposed, folio, position } from './binding';
import { PARTS, DRAW_ORDER } from './foldLayout';
import { ease } from './readingMotion';
import type { View } from './bookRenderer';
import type { Journey } from './journey';
import { pageTexture } from './paperTexture';

// Preserve paper widths, layering and keyboard reading on a device with
// WebGL disabled. The 2D proof uses the very same visible intervals.
export function flatRenderer(canvas: HTMLCanvasElement, run: Journey) {
  const ctx = canvas.getContext('2d')!;
  const cache = new Map<string, HTMLCanvasElement>();
  function release(key: string) {
    const image = cache.get(key)!;
    image.width = image.height = 1;
    cache.delete(key);
  }
  function reset() {
    for (const key of cache.keys()) release(key);
  }
  function unfold(view: View) {
    const { width, height, scale, explosion: t, gap } = view;
    for (const i of DRAW_ORDER) {
      const part = PARTS[i];
      const p = view.folds.wings[i];
      const turned = part.leaf*2 + Number(part.side === 'R') < view.at;
      const { start } = position(part.side,part.leaf,turned,gap);
      const x = (start*scale + width/2 + view.panX)*(1-t) + t*Math.min(p.x,p.x+p.dx);
      const y = height/2*(1-t) + t*(p.y + (p.dx<0 ? p.dy : 0));
      const w = part.width*scale*(1-t) + t*Math.abs(p.dx);
      const h = BOOK.height*scale*(1-t) + t*p.height;
      const dy = Math.sign(p.dx)*t*p.dy;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x,y-h/2);
      ctx.lineTo(x+w,y-h/2+dy);
      ctx.lineTo(x+w,y+h/2+dy);
      ctx.lineTo(x,y+h/2);
      ctx.closePath();
      ctx.fill();
      const amount = ease(view.folds.ink[i]);
      if (amount>0) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = '#000';
        ctx.fillRect(x+(p.dx<0 ? w*(1-amount) : 0),0,w*amount,height);
        ctx.restore();
      }
      ctx.stroke();
    }
  }
  return {
    render(view: View) {
      const { width, height, scale, panX, panY, gap, at } = view;
      const ratio = Math.min(2, devicePixelRatio);
      if (canvas.width !== Math.floor(width * ratio)) canvas.width = Math.floor(width * ratio);
      if (canvas.height !== Math.floor(height * ratio)) canvas.height = Math.floor(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (view.explosion > 0) return unfold(view);
      ctx.translate(width / 2 + panX, height / 2 + panY);
      ctx.scale(scale, scale);
      for (const s of exposed(Math.round(at), gap)) {
        const page = folio(s.id[0] === 'L' ? 'L' : 'R', Number(s.id.slice(1)));
        const key = s.id + view.proof + view.grid;
        if (!cache.has(key)) {
          if (cache.size >= 12) release(cache.keys().next().value!);
          cache.set(key, pageTexture(page, run, view, 2));
        }
        const spine = (page.side === 'L' ? -1 : 1) * (SPAN + gap) / 2;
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
    invalidate: reset,
    dispose: reset,
  };
}

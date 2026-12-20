import * as THREE from 'three';
import type { Folio } from './binding';
import { compose, guides, type Proof } from './composition';
import type { Journey } from './journey';

export const FACE = 'RorrimBook';
export type PaperStyle = { proof: Proof; grid: boolean };

export function pageTexture(page: Folio, run: Journey, style: PaperStyle, pixels = 4) {
  const canvas = document.createElement('canvas');
  canvas.width = page.width * pixels;
  canvas.height = page.height * pixels;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(pixels, pixels);
  const marks = compose(page, run, style.proof);
  if (style.grid) marks.unshift(...guides(page));
  for (const mark of marks) {
    if (mark.op === 'image') {
      const image = mark.source.preview;
      if (!image) throw new Error('Missing preview for ' + mark.source.id);
      ctx.drawImage(image, mark.x, mark.y, mark.width, mark.height);
      continue;
    }
    const tone = Math.round(255 * (1 - mark.k));
    ctx.fillStyle = ctx.strokeStyle = `rgb(${tone},${tone},${tone})`;
    if (mark.op === 'text') {
      ctx.font = `${mark.size}px ${FACE}, Arial, sans-serif`;
      ctx.textAlign = mark.align;
      ctx.fillText(mark.value, mark.x, mark.y);
    } else if (mark.op === 'line') {
      ctx.lineWidth = mark.weight;
      ctx.beginPath();
      ctx.moveTo(mark.x, mark.y);
      ctx.lineTo(mark.x2, mark.y2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(mark.x, mark.y, mark.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return canvas;
}

// Request surfaces that are actually visible; never allocate a 768-image atlas.
export function textureCache(run: Journey) {
  const cache = new Map<string, THREE.Texture>();
  const empty = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  empty.needsUpdate = true;
  return {
    get(page: Folio, settings: PaperStyle, flying: boolean) {
      if (flying || (!settings.grid && settings.proof === 'blank')) return empty;
      const key = page.id + settings.proof + settings.grid;
      let map = cache.get(key);
      if (!map) {
        map = new THREE.CanvasTexture(pageTexture(page, run, settings));
        map.anisotropy = 4;
      }
      cache.delete(key);
      cache.set(key, map);
      return map;
    },
    trim(limit = 16) {
      while (cache.size > limit) {
        const key = cache.keys().next().value!;
        cache.get(key)!.dispose();
        cache.delete(key);
      }
    },
    dispose() { this.trim(0); empty.dispose(); },
  };
}

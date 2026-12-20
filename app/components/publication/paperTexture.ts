import * as THREE from 'three';
import { BOOK, PER_SIGNATURE, allPages, type Folio } from './binding';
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
  paint(ctx, page, run, style);
  return canvas;
}

function paint(ctx: CanvasRenderingContext2D, page: Folio, run: Journey, style: PaperStyle) {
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
}

// Each row holds one signature in reading order. This single small atlas
// serves the 768 faces of both the exploded view and high-speed seeks.
function sheetAtlas(run: Journey, style: PaperStyle) {
  const canvas = document.createElement('canvas');
  const cell = 64;
  canvas.width = PER_SIGNATURE * cell;
  canvas.height = 2 * BOOK.signatures * cell;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const page of allPages()) {
    const row = (page.side === 'R' ? BOOK.signatures : 0) + page.signature - 1;
    ctx.setTransform(cell / page.width, 0, 0, cell / page.height, (page.local - 1) * cell, row * cell);
    paint(ctx, page, run, style);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  return map;
}

// Keep detailed maps only for exposed leaves. Small maps follow the real
// page content during a fast seek instead of replacing it with white.
export function textureCache(run: Journey) {
  const cache = new Map<string, THREE.Texture>();
  let atlas: THREE.CanvasTexture | undefined, style = '';
  const empty = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  empty.needsUpdate = true;
  return {
    atlas(settings: PaperStyle) {
      const key = settings.proof + settings.grid;
      if (!atlas || style !== key) {
        atlas?.dispose();
        atlas = sheetAtlas(run, settings);
        style = key;
      }
      return atlas;
    },
    get(page: Folio, settings: PaperStyle) {
      if (!settings.grid && settings.proof === 'blank') return empty;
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
    invalidate() { this.trim(0); atlas?.dispose(); atlas = undefined; },
    dispose() { this.invalidate(); empty.dispose(); },
  };
}

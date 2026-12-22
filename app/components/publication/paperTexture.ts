import * as THREE from 'three';
import { folio, type Folio } from './binding';
import { compose, guides, type Proof } from './composition';
import type { Journey } from './journey';

const FACE = 'RorrimBook';
export function preloadFace() {
  const name = `16px ${FACE}`;
  return document.fonts.check(name) ? undefined : document.fonts.load(name);
}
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

// One group always contains whole recto/verso pairs. At speed, create only
// the groups crossed by the reading head. A strip costs 128 KiB at 64px.
export const STRIP_WIDTH = 8;
const DETAIL_PIXELS = 14 * 1024 * 1024;
const STRIP_LIMIT = 16;
export function stripStart(page: Folio) {
  return page.page - (page.page - 1) % STRIP_WIDTH;
}

function strip(pages: Folio[], run: Journey, style: PaperStyle) {
  const cell = 64;
  const canvas = document.createElement('canvas');
  canvas.width = cell * STRIP_WIDTH;
  canvas.height = cell;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  pages.forEach((page, i) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(i * cell, 0, cell, cell);
    ctx.clip();
    ctx.setTransform(cell / page.width, 0, 0, cell / page.height, i * cell, 0);
    paint(ctx, page, run, style);
    ctx.restore();
  });
  const map = new THREE.CanvasTexture(canvas);
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  return map;
}

function release(map: THREE.CanvasTexture) {
  map.dispose();
  // Safari may retain the backing store while an invisible mesh still
  // references the texture. Release the CPU copy along with the GL copy.
  map.image.width = map.image.height = 1;
}

export function textureCache(run: Journey) {
  const detail = new Map<string, THREE.CanvasTexture>();
  const strips = new Map<string, THREE.CanvasTexture>();
  let pixels = 0;
  const empty = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  empty.needsUpdate = true;
  function lookup(cache: typeof detail, key: string, create: () => THREE.CanvasTexture) {
    const map = cache.get(key) ?? create();
    cache.delete(key);
    cache.set(key, map);
    return map;
  }
  function evict(cache: typeof detail) {
    const key = cache.keys().next().value!;
    const map = cache.get(key)!;
    const area = map.image.width * map.image.height;
    cache.delete(key);
    release(map);
    return area;
  }
  function invalidate() {
    detail.forEach(release);
    strips.forEach(release);
    detail.clear();
    strips.clear();
    pixels = 0;
  }
  return {
    empty,
    spread(pages: Folio[], style: PaperStyle) {
      if (!style.grid && style.proof === 'blank') return empty;
      const key = 'spread/' + pages.map(p => p.id).join(',') + style.proof + style.grid;
      return lookup(strips, key, () => strip(pages, run, style));
    },
    get(page: Folio, style: PaperStyle, fast = false) {
      if (!style.grid && style.proof === 'blank') return empty;
      const suffix = style.proof + style.grid;
      if (fast) {
        const first = stripStart(page);
        return lookup(strips, page.side + first + suffix, () =>
          strip(Array.from({length: STRIP_WIDTH}, (_, i) => folio(page.side, first + i)), run, style));
      }
      return lookup(detail, page.id + suffix, () => {
        const canvas = pageTexture(page, run, style);
        pixels += canvas.width * canvas.height;
        const map = new THREE.CanvasTexture(canvas);
        map.anisotropy = 2;
        return map;
      });
    },
    // A moving sheet can need both sides in addition to the resting
    // spread. Never evict a texture that is still bound to a visible mesh.
    trim(visible = 0) {
      while (pixels > DETAIL_PIXELS && detail.size > visible) pixels -= evict(detail);
      while (strips.size > STRIP_LIMIT) evict(strips);
    },
    invalidate,
    dispose() { invalidate(); empty.dispose(); },
  };
}

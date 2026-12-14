import { eachMapHole } from './dodecahedronMapModel';
import { getIntroViewportScale, INTRO_TITLES } from './introArtworkLayout';
import { getChapterLetters } from './introLetterArtwork';
import type { MapExploration } from './mapExploration';
import type { PentagonPoint } from './pentagonPatchTopology';

const MAX_TILT = 69; // degrees from the flat view
const FOCAL_LENGTH = 1.04; // multiples of the viewport's shorter side
const CAMERA_RETREAT = 0.26; // reduction in centre scale at full tilt
const FAR_DISTANCE = 15_000; // in design pixels, relative to the current hole
const PIXEL_BUDGET = 6_000_000;

type Viewport = { width: number; height: number };
type Contour = Float64Array;
type TitleInk = { flat: Path2D; contours: Contour[]; reach: number };

// Subdivide the original Rorrim outlines once. Straight segments stay straight
// under projection, while a cubic's control points cannot be projected directly.
function prepareInk() {
  return new Map(INTRO_TITLES.map(({ edge, width }) => {
    const contours: Contour[] = [];
    const flat = new Path2D();
    let reach = 0;
    for (const letter of getChapterLetters(edge.chapter.id, width)) {
      const { homeX: originX, homeY: originY } = letter;
      // Preserve the original Béziers in the flat view at all zoom levels.
      flat.addPath(new Path2D(letter.path), new DOMMatrix()
        .translate(originX, originY).scale(letter.inkScale));
      const points: number[] = [];
      let x = 0, y = 0;
      const add = (u: number, v: number) => {
        x = u;
        y = v;
        const px = originX + x * letter.inkScale, py = originY + y * letter.inkScale;
        points.push(px, py);
        reach = Math.max(reach, Math.hypot(px, py));
      };
      // These are the six absolute commands in introLetterArtwork.
      for (const [, op, data] of letter.path.matchAll(/([A-Z])([^A-Z]*)/g)) {
        const a = data.match(/-?[\d.]+/g)?.map(Number) ?? [];
        if (op === 'M' || op === 'L') {
          for (let i = 0; i < a.length; i += 2) add(a[i], a[i + 1]);
        } else if (op === 'H') add(a[0], y);
        else if (op === 'V') add(x, a[0]);
        else if (op === 'C') {
          const x0 = x, y0 = y;
          for (let step = 1; step <= 12; step++) {
            const t = step / 12, s = 1 - t;
            add(s ** 3 * x0 + 3 * s * s * t * a[0] + 3 * s * t * t * a[2] + t ** 3 * a[4],
              s ** 3 * y0 + 3 * s * s * t * a[1] + 3 * s * t * t * a[3] + t ** 3 * a[5]);
          }
        } else if (op === 'Z') {
          contours.push(new Float64Array(points));
          points.length = 0;
        }
      }
    }
    return [edge.chapter.id, { contours, flat, reach }] as const;
  }));
}

let artwork: ReturnType<typeof prepareInk> | undefined;

export function createMapProjection(
  canvas: HTMLCanvasElement, viewport: Viewport, dotDiameter: number, titleOpacity: number,
  exploration: MapExploration,
) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  const { width, height } = viewport;
  const density = Math.min(Math.max(1.4, window.devicePixelRatio), Math.sqrt(PIXEL_BUDGET / (width * height)));
  const w = Math.max(1, Math.round(width * density)), h = Math.max(1, Math.round(height * density));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const fit = getIntroViewportScale(viewport);
  const ink = artwork ??= prepareInk();
  const groupReach = Math.max(...INTRO_TITLES.map(t => Math.hypot(t.edge.midpoint.x, t.edge.midpoint.y))) +
    Math.max(...Array.from(ink.values(), t => t.reach));

  // A chapter always carries its own Intro outline and size into its new slot.
  function titles(center: PentagonPoint, halfW: number, halfH: number,
    draw: (x: number, y: number, art: TitleInk, alpha: number) => void) {
    if (!titleOpacity) return;
    for (const unit of exploration.units.values()) {
      const dx = unit.cell.x - center.x, dy = unit.cell.y - center.y;
      if (Math.abs(dx) > halfW + groupReach || Math.abs(dy) > halfH + groupReach) continue;
      for (let slot = 0; slot < unit.titles.length; slot++) {
        const chapter = unit.titles[slot];
        if (!chapter) continue;
        const alpha = exploration.opacity(unit, slot);
        if (!alpha) continue;
        const { x, y } = INTRO_TITLES[slot].edge.midpoint;
        draw(dx + x, dy + y, ink.get(chapter)!, titleOpacity * alpha);
      }
    }
  }
  const r = dotDiameter / 2;

  return (center: PentagonPoint, magnification: number, pullX = 0, pullY = 0) => {
    const scale = fit * magnification;
    const halfW = width / (2 * scale), halfH = height / (2 * scale);
    const sx = (w / width) * scale, sy = (h / height) * scale;
    ctx.resetTransform();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#000';
    if (pullX === 0 && pullY === 0) {
      titles(center, halfW, halfH, (x, y, art, alpha) => {
        if (Math.abs(x) > halfW + art.reach || Math.abs(y) > halfH + art.reach) return;
        ctx.setTransform(sx, 0, 0, sy, w / 2 + x * sx, h / 2 + y * sy);
        ctx.globalAlpha = alpha;
        ctx.fill(art.flat);
      });
      ctx.globalAlpha = 1;
      ctx.setTransform(sx, 0, 0, sy, w / 2, h / 2);
      ctx.beginPath();
      eachMapHole(center, halfW + r, halfH + r, (x, y) => {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, 2 * Math.PI);
      });
      ctx.fill();
      return;
    }

    const focal = FOCAL_LENGTH * Math.min(width, height) / scale;
    const far = Math.max(FAR_DISTANCE, Math.min(60_000, 3 * Math.hypot(halfW, halfH)));
    const minShortRadius = Math.min(0.8 / scale, dotDiameter / 5);
    const minLongRadius = Math.min(1.3 / scale, dotDiameter / 4);
    const length = Math.hypot(pullX, pullY);
    const amount = Math.min(length, 1);
    const ux = length ? pullX / length : 1, uy = length ? pullY / length : 0;
    const angle = amount * MAX_TILT * Math.PI / 180;
    const zoom = 1 - CAMERA_RETREAT * amount ** 2;
    const cosine = Math.cos(angle), depth = zoom * Math.sin(angle) / focal;
    const near = Math.min(0.12, focal * cosine / (2 * Math.hypot(halfW, halfH)));
    // The local X axis points at the near edge. Both letters and holes share
    // this vanishing point and the current hole stays at the optical centre.
    ctx.setTransform(sx * ux, sy * uy, -sx * uy, sy * ux, w / 2, h / 2);
    titles(center, far, far, (dx, dy, art, alpha) => {
      const distance = Math.hypot(dx, dy);
      const along = dx * ux + dy * uy, across = dy * ux - dx * uy;
      const maxDepth = 1 - depth * (along - art.reach);
      if (distance >= far || maxDepth <= near) return;
      // Reject a whole title outside the perspective frustum before tracing it.
      const u = along * cosine * zoom, v = across * zoom;
      if (Math.abs(u * ux - v * uy) > halfW * maxDepth + art.reach ||
          Math.abs(u * uy + v * ux) > halfH * maxDepth + art.reach) return;
      ctx.beginPath();
      for (const path of art.contours) {
        for (let i = 0; i < path.length; i += 2) {
          const x = path[i] + dx, y = path[i + 1] + dy;
          const t = x * ux + y * uy;
          const k = zoom / Math.max(near, 1 - depth * t);
          const px = t * cosine * k, py = (y * ux - x * uy) * k;
          if (!i) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
      ctx.globalAlpha = alpha * Math.min(1, (1 - distance / far) * 3);
      ctx.fill();
    });

    ctx.globalAlpha = 1;
    // Local derivative of the same projection maps a circle to an ellipse.
    // Keep far silhouettes above a hairline, fading out towards the horizon.
    ctx.beginPath();
    eachMapHole(center, far, far, (x, y) => {
      const along = x * ux + y * uy;
      const divisor = 1 - depth * along;
      if (divisor <= near) return;
      const k = zoom / divisor;
      const u = along * cosine * k, v = (y * ux - x * uy) * k;
      if (Math.abs(u * ux - v * uy) > halfW + 64 || Math.abs(u * uy + v * ux) > halfH + 64) return;
      const fade = Math.min(1, (1 - Math.hypot(x, y) / far) * 3);
      if (fade <= 0) return;
      const radius = r * k;
      const a = Math.max(radius * cosine / divisor, minShortRadius);
      const b = Math.max(radius, minLongRadius);
      ctx.save();
      ctx.transform(a * fade, radius * depth * v / zoom * fade, 0, b * fade, u, v);
      ctx.moveTo(1, 0);
      ctx.arc(0, 0, 1, 0, 2 * Math.PI);
      ctx.restore();
    });
    ctx.fill();
  };
}

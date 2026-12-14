import { DODECAHEDRON_MAP_TILE, DODECAHEDRON_NET, type DodecahedronMapCell } from './dodecahedronMapModel';
import { getIntroViewportScale, INTRO_TITLES } from './introArtworkLayout';
import { getChapterLetters } from './introLetterArtwork';

const MAX_TILT = 69; // degrees from the flat view
const FOCAL_LENGTH = 1.04; // multiples of the viewport's shorter side
const CAMERA_RETREAT = 0.26; // reduction in centre scale at full tilt
const FAR_DISTANCE = 15_000; // in design pixels, relative to the current hole
const PIXEL_BUDGET = 6_000_000;

type Viewport = { width: number; height: number };
type Contour = Float64Array;

// Subdivide the original Rorrim outlines once. Straight segments stay straight
// under projection, while a cubic's control points cannot be projected directly.
function traceTitles() {
  const contours: Contour[] = [];
  for (const { edge, width } of INTRO_TITLES) {
    for (const letter of getChapterLetters(edge.chapter.id, width)) {
      const originX = edge.midpoint.x + letter.homeX;
      const originY = edge.midpoint.y + letter.homeY;
      const points: number[] = [];
      let x = 0, y = 0;
      const add = (u: number, v: number) => {
        x = u;
        y = v;
        points.push(originX + x * letter.inkScale, originY + y * letter.inkScale);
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
  }
  return contours;
}

let outlines: Contour[] | undefined;

function surroundingHoles(center: DodecahedronMapCell, radius: number) {
  const tile = DODECAHEDRON_MAP_TILE;
  const { centerPoint: origin } = DODECAHEDRON_NET.faces[center.faceIndex];
  const columns = Math.ceil(radius / tile.width);
  const rows = Math.ceil(radius / tile.height);
  const points = [];
  for (let row = -rows; row <= rows; row++) {
    for (let col = -columns; col <= columns; col++) {
      for (const { centerPoint } of DODECAHEDRON_NET.faces) {
        const x = centerPoint.x - origin.x + col * tile.width;
        const y = centerPoint.y - origin.y + row * tile.height;
        const distance = Math.hypot(x, y);
        if (distance < radius) points.push({ x, y, fade: Math.min(1, (1 - distance / radius) * 3) });
      }
    }
  }
  return points;
}

export function createMapProjection(
  canvas: HTMLCanvasElement, viewport: Viewport, center: DodecahedronMapCell, dotDiameter: number, titleOpacity: number,
) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  const { width, height } = viewport;
  const density = Math.min(Math.max(1.4, window.devicePixelRatio), Math.sqrt(PIXEL_BUDGET / (width * height)));
  const w = Math.round(width * density), h = Math.round(height * density);
  const scale = getIntroViewportScale(viewport);
  const focal = FOCAL_LENGTH * Math.min(width, height) / scale;
  const far = FAR_DISTANCE;
  const holes = surroundingHoles(center, far);
  const minShortRadius = Math.min(0.8 / scale, dotDiameter / 5);
  const minLongRadius = Math.min(1.3 / scale, dotDiameter / 4);
  const ink = titleOpacity && Math.hypot(center.x, center.y) < far ? (outlines ??= traceTitles()) : [];
  const halfW = width / (2 * scale), halfH = height / (2 * scale);

  return (pullX: number, pullY: number) => {
    const length = Math.hypot(pullX, pullY);
    const amount = Math.min(length, 1);
    const ux = length ? pullX / length : 1, uy = length ? pullY / length : 0;
    const angle = amount * MAX_TILT * Math.PI / 180;
    const zoom = 1 - CAMERA_RETREAT * amount ** 2;
    const cosine = Math.cos(angle), depth = zoom * Math.sin(angle) / focal;
    const near = Math.min(0.12, focal * cosine / (2 * Math.hypot(halfW, halfH)));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.resetTransform();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#000';
    // The local X axis points at the near edge. Both letters and holes share
    // this vanishing point and the current hole stays at the optical centre.
    const sx = (w / width) * scale, sy = (h / height) * scale;
    ctx.setTransform(sx * ux, sy * uy, -sx * uy, sy * ux, w / 2, h / 2);
    ctx.beginPath();
    for (const path of ink) {
      for (let i = 0; i < path.length; i += 2) {
        const x = path[i] - center.x, y = path[i + 1] - center.y;
        const along = x * ux + y * uy;
        const k = zoom / Math.max(near, 1 - depth * along);
        const u = along * cosine * k, v = (y * ux - x * uy) * k;
        if (!i) ctx.moveTo(u, v);
        else ctx.lineTo(u, v);
      }
      ctx.closePath();
    }
    ctx.globalAlpha = titleOpacity;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Local derivative of the same projection maps a circle to an ellipse.
    // Keep far silhouettes above a hairline, fading out towards the horizon.
    ctx.beginPath();
    for (const { x, y, fade } of holes) {
      const along = x * ux + y * uy;
      const divisor = 1 - depth * along;
      if (divisor <= near) continue;
      const k = zoom / divisor;
      const u = along * cosine * k, v = (y * ux - x * uy) * k;
      if (Math.abs(u * ux - v * uy) > halfW + 64 || Math.abs(u * uy + v * ux) > halfH + 64) continue;
      const radius = dotDiameter * k / 2;
      const a = Math.max(radius * cosine / divisor, minShortRadius);
      const b = Math.max(radius, minLongRadius);
      ctx.save();
      ctx.transform(a * fade, radius * depth * v / zoom * fade, 0, b * fade, u, v);
      ctx.moveTo(1, 0);
      ctx.arc(0, 0, 1, 0, 2 * Math.PI);
      ctx.restore();
    }
    ctx.fill();
  };
}

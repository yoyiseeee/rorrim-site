import { MathUtils, Matrix4 } from 'three';
import { CAMERA_DISTANCE } from './d12ThrowMotion';
import type { MapCamera } from './mapCamera';

type Point = { x: number; y: number };

// Coordinates are relative to the viewport centre, in CSS pixels. The throw
// camera measures the radius at the centre of the solid, not at its base.
export function projectRestingDie(
  view: NonNullable<MapCamera>, anchor: Point, original: Point,
  radius: number, height: number, magnification: number, crop: number,
) {
  const { ux, uy, cosine, sine, zoom, focal, depth } = view;
  const size = magnification * radius;
  const ratio = CAMERA_DISTANCE / (CAMERA_DISTANCE + height);
  const baseRadius = size * ratio;
  const baseX = anchor.x - original.x * magnification * (1 - ratio);
  const baseY = anchor.y - original.y * magnification * (1 - ratio);

  // Project the actual contact polygon with the map's homography. Only the
  // height column needs a lens transition from the original top-down shot.
  const blend = MathUtils.smoothstep(view.amount, 0, 0.24);
  const flat = (1 - blend) / (CAMERA_DISTANCE * size);
  const a = zoom * (cosine - 1);
  const b = a * ux * uy;
  const rise = blend * zoom * sine;
  const screen = new Matrix4().set(
    zoom + a * ux * ux, b, -ux * rise - (anchor.x - original.x * magnification) * flat, 0,
    b, zoom + a * uy * uy, -uy * rise - (anchor.y - original.y * magnification) * flat, 0,
    0, 0, 1, 0,
    -depth * ux, -depth * uy, -blend * zoom * cosine / focal - flat, 1,
  );

  // Three uses Y up. Place the centre exactly one support height above Z=0.
  const solid = screen.clone().multiply(new Matrix4()
    .makeScale(baseRadius, -baseRadius, baseRadius).setPosition(baseX, baseY, height * baseRadius));
  const e = solid.elements;
  const w = e[15];
  if (w <= 0.01) return null;
  const x = e[12] / w, y = e[13] / w;
  const scale = magnification * ratio * zoom / w;

  // Reuse the small WebGL buffer. Map the camera window around the projected
  // centre to clip space, leaving depth testing and face visibility to Three.
  const k = 2 / (crop * scale);
  const clip = new Matrix4().set(
    k, 0, 0, -x * k,
    0, -k, 0, y * k,
    0, 0, 0, 1,
    0, 0, 0, 1,
  ).multiply(solid);
  clip.elements[14] -= 0.02; // NDC depth = 1 - 0.02 / w
  // The caption lies flat on the map, in the moving host's local coordinates.
  const caption = new Matrix4().makeScale(1 / scale, 1 / scale, 1)
    .setPosition(-x / scale, -y / scale, 0)
    .multiply(screen)
    .multiply(new Matrix4().makeScale(magnification, magnification, 1).setPosition(anchor.x, anchor.y, 0));
  return { x, y, scale, clip, caption };
}

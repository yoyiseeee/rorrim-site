const MAX_TILT = 69; // degrees from the flat view
const FOCAL_LENGTH = 1.04; // multiples of the viewport's shorter side
const CAMERA_RETREAT = 0.26;

// All positions are in CSS pixels relative to the central rabbit hole.
// The along-drag axis comes towards the viewer, and the other axis stays level.
export function mapCamera(width: number, height: number, pullX: number, pullY: number) {
  const length = Math.hypot(pullX, pullY);
  if (!length) return null;
  const amount = Math.min(length, 1);
  const angle = amount * MAX_TILT * Math.PI / 180;
  const ux = pullX / length, uy = pullY / length;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const zoom = 1 - CAMERA_RETREAT * amount ** 2;
  const focal = FOCAL_LENGTH * Math.min(width, height);
  const depth = zoom * sine / focal;
  return { ux, uy, amount, zoom, cosine, sine, focal, depth };
}

export type MapCamera = ReturnType<typeof mapCamera>;

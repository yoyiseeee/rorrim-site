import { Quaternion, Vector3 } from 'three';
import { D12_FACE_CHAPTERS, DODECAHEDRON_FACES } from './dodecahedronTopology';
import track from './d12Throw.json';

// Unit sphere radius in the old 190 px wide orthographic view, at 1920 × 1080.
export const REST_RADIUS = 190 * 1.14 / 3.44;
export const CAMERA_DISTANCE = 34; // in die radii above the settled centre
export const THROW_SECONDS = (track.frames.length - 1) / track.hz;
const normal = new Vector3(0, 0, 1);
export const FACE_NORMALS = DODECAHEDRON_FACES.map(face => new Vector3(...face.normal).normalize());

// A face and one of its adjacent faces define an unambiguous upright pose.
export const FACE_UP = FACE_NORMALS.map((outward, i) => {
  const front = new Quaternion().setFromUnitVectors(outward, normal);
  const neighbor = DODECAHEDRON_FACES[i].neighbors[D12_FACE_CHAPTERS[i]];
  const north = FACE_NORMALS[neighbor].clone().applyQuaternion(front);
  return new Quaternion().setFromAxisAngle(normal, Math.atan2(north.x, north.y)).multiply(front);
});

export function readUpperFace(rotation: Quaternion) {
  const up = normal.clone().applyQuaternion(rotation.clone().invert());
  return FACE_NORMALS.reduce((best, n, i) => n.dot(up) > FACE_NORMALS[best].dot(up) ? i : best, 0);
}

const sides = ['left', 'right', 'top', 'bottom'] as const;
type Side = typeof sides[number];
export type ThrowSeed = { side: Side; along: number; across: number };

export function chooseThrow(previous?: Side): ThrowSeed {
  // The direction is independent of the sampled face. A result may repeat.
  const available = sides.filter(side => side !== previous);
  return {
    side: available[Math.floor(Math.random() * available.length)],
    along: Math.random(),
    across: Math.random(),
  };
}

export function makeThrow(seed: ThrowSeed, width: number, height: number, radius: number) {
  const { side } = seed;
  const horizontal = side === 'left' || side === 'right';
  const sign = side === 'left' || side === 'bottom' ? -1 : 1;
  const mirror = side === 'right' ? -1 : 1;
  const turn = horizontal ? 0 : -sign * 2 * Math.PI / 5;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const halfX = width / (2 * radius);
  const halfY = height / (2 * radius);
  const first = track.frames[0];
  const startX = mirror * first[0] * c - first[1] * s;
  const startY = mirror * first[0] * s + first[1] * c;
  const depth = (CAMERA_DISTANCE - first[2] + 1) / CAMERA_DISTANCE;
  const launchLimit = (horizontal ? halfX : halfY) * depth + 1.1 - sign * (horizontal ? startX : startY);

  // Intersect the feasible landing intervals for every bounce, including the
  // near side of the bounding sphere. No per-frame clamps or invisible walls.
  const insetX = Math.max(1.55, 52 / radius);
  let minX = -halfX + insetX, maxX = halfX - insetX;
  let minY = -halfY + Math.max(1.95, 1 + 32 / radius), maxY = halfY - 1.35;
  let entry = 0;
  for (let i = 0; i < track.frames.length; i++) {
    const [x, y, z] = track.frames[i];
    const dx = mirror * x * c - y * s;
    const dy = mirror * x * s + y * c;
    const near = (CAMERA_DISTANCE - z - 1) / CAMERA_DISTANCE;
    if (!horizontal || i >= track.impact) {
      minX = Math.max(minX, -halfX * near + 1.1 - dx);
      maxX = Math.min(maxX, halfX * near - 1.1 - dx);
    }
    if (horizontal || i >= track.impact) {
      minY = Math.max(minY, -halfY * near + 1.1 - dy);
      maxY = Math.min(maxY, halfY * near - 1.1 - dy);
    }
  }

  function along(low: number, high: number) {
    const lower = Math.max(sign > 0 ? low : -high, launchLimit);
    const upper = Math.min(sign > 0 ? high : -low, lower + 1.85);
    return sign * (lower + (upper - lower) * seed.along);
  }
  function across(low: number, high: number, parallel: number) {
    // Keep the middle rabbit hole accessible after landing.
    const clearance = Math.max(2.15, (Math.hypot(48, radius + 28) + 24) / radius);
    const gap = Math.sqrt(Math.max(0, clearance ** 2 - parallel ** 2));
    const a = Math.max(0, Math.min(high, -gap) - low);
    const b = Math.max(0, high - Math.max(low, gap));
    if (a + b === 0) return Math.abs(low) > Math.abs(high) ? low : high;
    const distance = (a + b) * seed.across;
    return distance < a ? low + distance : high - (a + b - distance);
  }
  const parallel = horizontal ? along(minX, maxX) : along(minY, maxY);
  const endX = horizontal ? parallel : across(minX, maxX, parallel);
  const endY = horizontal ? across(minY, maxY, parallel) : parallel;

  // Trim only fully offscreen lead-in. The animation never changes speed.
  for (let i = 0; i < track.impact; i++) {
    const [x, y, z] = track.frames[i];
    const axis = horizontal ? endX + mirror * x * c - y * s : endY + mirror * x * s + y * c;
    if (axis * sign <= (horizontal ? halfX : halfY) * (CAMERA_DISTANCE - z + 1) / CAMERA_DISTANCE + 1) break;
    entry = i;
  }

  const next = new Quaternion();
  function pose(seconds: number, face: number, position: Vector3, rotation: Quaternion) {
    const step = Math.max(0, Math.min(seconds * track.hz, track.frames.length - 1));
    const index = Math.floor(step);
    const a = track.frames[index];
    const b = track.frames[Math.min(index + 1, track.frames.length - 1)];
    const t = step - index;
    const x = (a[0] + (b[0] - a[0]) * t) * mirror;
    const y = a[1] + (b[1] - a[1]) * t;
    position.set(endX + x * c - y * s, endY + x * s + y * c, a[2] + (b[2] - a[2]) * t);

    // Rotate the physical trajectory by pentagon symmetries. The vector part
    // of a quaternion is an axial vector under reflection (det(M) * M).
    rotation.fromArray(a, 3).slerp(next.fromArray(b, 3), t).normalize();
    const qx = rotation.x, qy = rotation.y * mirror;
    rotation.set(qx * c - qy * s, qx * s + qy * c, rotation.z * mirror, rotation.w);
    rotation.multiply(FACE_UP[face]);
  }

  // Project the recorded bounces once. Reserve this travel around the landing
  // point when fitting a magnified die, rather than clipping individual frames.
  let left = 0, right = 0, top = 0, bottom = 0;
  for (let i = track.impact; i < track.frames.length; i++) {
    const [x, y, z] = track.frames[i];
    const k = CAMERA_DISTANCE / (CAMERA_DISTANCE - z);
    const dx = ((endX + mirror * x * c - y * s) * k - endX) * radius;
    const dy = (endY - (endY + mirror * x * s + y * c) * k) * radius;
    left = Math.max(left, -dx);
    right = Math.max(right, dx);
    top = Math.max(top, -dy);
    bottom = Math.max(bottom, dy);
  }

  return { pose, endX, endY, entry: entry / track.hz, impact: track.impact / track.hz, left, right, top, bottom };
}

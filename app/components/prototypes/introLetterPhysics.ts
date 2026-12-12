export type LetterPoint = { x: number; y: number };

export type LetterFrame = {
  center: LetterPoint;
  angle: number;
  halfWidth: number;
  halfHeight: number;
};

export type IntroLetterBody = {
  frame: LetterFrame;
  homeX: number;
  homeY: number;
  width: number;
  height: number;
  radius: number;
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
};

const FULL_TURN = 2 * Math.PI;
const LETTER_GAP = 5;
const COLLISION_BOUNCE = 0.14;
export const CHAPTER_OVERLAP_ROOM = 104;
const CHAPTER_EDGE_STIFFNESS = 18;
const CONSTRAINT_PASSES = 20;

export function shortestLetterTurn(from: number, to: number) {
  return to - from - FULL_TURN * Math.round((to - from) / FULL_TURN);
}

export function rotateLetterPoint(x: number, y: number, angle: number): LetterPoint {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return { x: x * cosine - y * sine, y: x * sine + y * cosine };
}

const clampTo = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));

export function createIntroLetterBody(
  frame: LetterFrame,
  homeX: number,
  homeY: number,
  width: number,
  height: number,
): IntroLetterBody {
  const initial = rotateLetterPoint(homeX, homeY, frame.angle);
  const distance = Math.hypot(initial.x, initial.y) || 1;
  return {
    frame,
    homeX,
    homeY,
    width,
    height,
    radius: Math.hypot(width, height) / 2,
    x: frame.center.x + initial.x,
    y: frame.center.y + initial.y,
    angle: frame.angle,
    vx: 90 * initial.x / distance,
    vy: 90 * initial.y / distance,
  };
}

type LetterAxes = { cosine: number; sine: number };

function extent(body: IntroLetterBody, axes: LetterAxes, x: number, y: number) {
  return (
    Math.abs(x * axes.cosine + y * axes.sine) * body.width +
    Math.abs(y * axes.cosine - x * axes.sine) * body.height
  ) / 2;
}

function constrainToChapter(body: IntroLetterBody) {
  const { frame } = body;
  const position = rotateLetterPoint(body.x - frame.center.x, body.y - frame.center.y, -frame.angle);
  const localVelocity = rotateLetterPoint(body.vx, body.vy, -frame.angle);
  const rotation = body.angle - frame.angle;
  const axes = { cosine: Math.cos(rotation), sine: Math.sin(rotation) };
  const x = clampTo(position.x, Math.max(0, frame.halfWidth + CHAPTER_OVERLAP_ROOM - extent(body, axes, 1, 0)));
  const y = clampTo(position.y, Math.max(0, frame.halfHeight + CHAPTER_OVERLAP_ROOM - extent(body, axes, 0, 1)));
  if (x === position.x && y === position.y) return false;

  const constrained = rotateLetterPoint(x, y, frame.angle);
  const velocity = rotateLetterPoint(
    x !== position.x && (position.x - x) * localVelocity.x > 0 ? 0 : localVelocity.x,
    y !== position.y && (position.y - y) * localVelocity.y > 0 ? 0 : localVelocity.y,
    frame.angle,
  );
  body.x = frame.center.x + constrained.x;
  body.y = frame.center.y + constrained.y;
  body.vx = velocity.x;
  body.vy = velocity.y;
  return true;
}

function getLetterContact(
  first: IntroLetterBody,
  second: IntroLetterBody,
  firstAxes: LetterAxes,
  secondAxes: LetterAxes,
  gap: number,
) {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const reach = first.radius + second.radius + gap;
  if (dx * dx + dy * dy >= reach * reach) return null;

  let depth = Infinity;
  let normalX = 0;
  let normalY = 0;
  // The four face normals of the two rotated ink boxes form the separating axes.
  for (let axis = 0; axis < 4; axis += 1) {
    const { cosine, sine } = axis < 2 ? firstAxes : secondAxes;
    const x = axis % 2 === 0 ? cosine : -sine;
    const y = axis % 2 === 0 ? sine : cosine;
    const centerDistance = dx * x + dy * y;
    const overlap = extent(first, firstAxes, x, y) + extent(second, secondAxes, x, y) +
      gap - Math.abs(centerDistance);
    if (overlap <= 0) return null;
    if (overlap < depth) {
      depth = overlap;
      const side = centerDistance >= 0 ? 1 : -1;
      normalX = x * side;
      normalY = y * side;
    }
  }

  return { depth, normalX, normalY };
}

function separateLetters(
  first: IntroLetterBody,
  second: IntroLetterBody,
  firstAxes: LetterAxes,
  secondAxes: LetterAxes,
) {
  const contact = getLetterContact(first, second, firstAxes, secondAxes, LETTER_GAP);
  if (!contact || contact.depth < 0.04) return false;

  const { depth, normalX, normalY } = contact;
  const correction = depth / 2 + 0.03;
  first.x -= normalX * correction;
  first.y -= normalY * correction;
  second.x += normalX * correction;
  second.y += normalY * correction;

  const speed = (second.vx - first.vx) * normalX + (second.vy - first.vy) * normalY;
  if (speed < 0) {
    const impulse = speed * (1 + COLLISION_BOUNCE) / 2;
    first.vx += normalX * impulse;
    first.vy += normalY * impulse;
    second.vx -= normalX * impulse;
    second.vy -= normalY * impulse;
  }
  return true;
}

const axesOf = (body: IntroLetterBody): LetterAxes => ({
  cosine: Math.cos(body.angle),
  sine: Math.sin(body.angle),
});

export function lettersOverlap(bodies: IntroLetterBody[]) {
  const axes = bodies.map(axesOf);
  for (let i = 0; i < bodies.length - 1; i += 1) {
    for (let j = i + 1; j < bodies.length; j += 1) {
      const contact = getLetterContact(bodies[i], bodies[j], axes[i], axes[j], 0);
      if (contact && contact.depth > 0.25) return true;
    }
  }
  return false;
}

export function stepIntroLetters(
  bodies: IntroLetterBody[],
  pointer: LetterPoint,
  seconds: number,
  attraction = 1,
) {
  const drag = Math.exp(-(7.8 + 5 * (1 - attraction)) * seconds);
  const turning = 1 - Math.exp(-9.5 * seconds);
  const axes: LetterAxes[] = [];

  for (const body of bodies) {
    const { frame } = body;
    const aim = rotateLetterPoint(pointer.x - frame.center.x, pointer.y - frame.center.y, -frame.angle);
    const local = rotateLetterPoint(body.x - frame.center.x, body.y - frame.center.y, -frame.angle);
    const target = rotateLetterPoint(
      clampTo(aim.x, frame.halfWidth) * 0.75 + body.homeX * 0.35,
      clampTo(aim.y, frame.halfHeight) * 0.75 + body.homeY * 0.35,
      frame.angle,
    );
    const edgeForce = rotateLetterPoint(
      (clampTo(local.x, frame.halfWidth) - local.x) * CHAPTER_EDGE_STIFFNESS,
      (clampTo(local.y, frame.halfHeight) - local.y) * CHAPTER_EDGE_STIFFNESS,
      frame.angle,
    );
    body.vx = (body.vx + (14 * attraction * (frame.center.x + target.x - body.x) + edgeForce.x) * seconds) * drag;
    body.vy = (body.vy + (14 * attraction * (frame.center.y + target.y - body.y) + edgeForce.y) * seconds) * drag;
    body.x += body.vx * seconds;
    body.y += body.vy * seconds;

    const dx = pointer.x - body.x;
    const dy = pointer.y - body.y;
    if (dx * dx + dy * dy > 14 * 14) {
      body.angle += shortestLetterTurn(body.angle, Math.atan2(dx, -dy)) * turning;
    }
    axes.push(axesOf(body));
  }

  for (let pass = 0; pass < CONSTRAINT_PASSES; pass += 1) {
    let changed = false;
    for (const body of bodies) {
      if (constrainToChapter(body)) changed = true;
    }
    for (let i = 0; i < bodies.length - 1; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        if (separateLetters(bodies[i], bodies[j], axes[i], axes[j])) changed = true;
      }
    }
    if (!changed) break;
  }
  for (const body of bodies) constrainToChapter(body);
}

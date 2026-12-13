import { CHAPTERS } from './infiniteNodeMapModel';

export type MapPoint = { x: number; y: number };
type Axis = readonly [number, number, number];
type FaceFrame = { right: Axis; down: Axis; normal: Axis };

// Four side faces in a strip, with one lid attached on each side of it.
const CUBE_NET = [
  { number: 1, x: 1, y: 0 },
  { number: 2, x: 2, y: 1 },
  { number: 3, x: 2, y: 0 },
  { number: 4, x: 0, y: 0 },
  { number: 5, x: 1, y: -1 },
  { number: 6, x: 3, y: 0 },
];
const opposite = ([x, y, z]: Axis): Axis => [-x, -y, -z];
const FOLDS = [
  { x: 1, y: 0, frame: ({ right, down, normal }: FaceFrame) => ({ right: opposite(normal), down, normal: right }) },
  { x: -1, y: 0, frame: ({ right, down, normal }: FaceFrame) => ({ right: normal, down, normal: opposite(right) }) },
  { x: 0, y: 1, frame: ({ right, down, normal }: FaceFrame) => ({ right, down: opposite(normal), normal: down }) },
  { x: 0, y: -1, frame: ({ right, down, normal }: FaceFrame) => ({ right, down: normal, normal: opposite(down) }) },
];

function foldCubeNet() {
  const frames = new Map<number, FaceFrame>([[1, { right: [1, 0, 0], down: [0, -1, 0], normal: [0, 0, 1] }]]);
  const queue = [CUBE_NET[0]];
  for (const cell of queue) {
    const frame = frames.get(cell.number)!;
    for (const fold of FOLDS) {
      const neighbor = CUBE_NET.find(({ x, y }) => x === cell.x + fold.x && y === cell.y + fold.y);
      if (!neighbor || frames.has(neighbor.number)) continue;
      frames.set(neighbor.number, fold.frame(frame));
      queue.push(neighbor);
    }
  }
  if (new Set([...frames.values()].map(({ normal }) => normal.join(','))).size !== CUBE_NET.length) {
    throw new Error('The net must fold to six distinct cube faces.');
  }
  return frames;
}

const wrap = (value: number, period: number) => ((value % period) + period) % period;
const FACE_STEP = 360 / CUBE_NET.length;
const CHAPTER_STEP = 360 / CHAPTERS.length;
// Half the 12° difference centers this orientation between two chapter-assignment seams.
export const CUBE_TO_PENTAGON_ROTATION = (CHAPTER_STEP - FACE_STEP) / 2;

function getProjectedBearing([x, y, z]: Axis) {
  // Screen axes perpendicular to the cube's (1, 1, 1) body diagonal.
  const right = (x - y) / Math.sqrt(2);
  const up = (2 * z - x - y) / Math.sqrt(6);
  return Math.round(wrap(Math.atan2(right, up) * 180 / Math.PI, 360));
}

const frames = foldCubeNet();
export const CUBE_MAP_FACES = CUBE_NET.map((cell) => {
  const { normal } = frames.get(cell.number)!;
  const bearing = wrap(getProjectedBearing(normal) + CUBE_TO_PENTAGON_ROTATION, 360);
  const chapter = CHAPTERS[Math.floor(wrap(bearing + CHAPTER_STEP / 2, 360) / CHAPTER_STEP)];
  return { ...cell, normal, bearing, chapter };
});

export type CubeMapFace = (typeof CUBE_MAP_FACES)[number];
export const CUBE_MAP_ORIGIN = CUBE_MAP_FACES[0];
export const CUBE_MAP_PERIOD = { x: 6, y: 3 };
const residue = (x: number, y: number) => wrap(x + 2 * y, CUBE_MAP_FACES.length);
const facesByResidue = new Map(CUBE_MAP_FACES.map((face) => [residue(face.x, face.y), face]));
if (facesByResidue.size !== CUBE_MAP_FACES.length) throw new Error('The net must cover all six lattice residues.');

export function getCubeMapCell(position: MapPoint) {
  const x = Math.floor(position.x + 0.5);
  const y = Math.floor(position.y + 0.5);
  const face = facesByResidue.get(residue(x, y))!;
  return { x, y, face, net: { x: x - face.x, y: y - face.y } };
}

export function getCubeMapDestination(net: MapPoint, face: CubeMapFace): MapPoint {
  return { x: net.x + face.x, y: net.y + face.y };
}

export function rollCubeMapFace(): CubeMapFace {
  return CUBE_MAP_FACES[Math.floor(Math.random() * CUBE_MAP_FACES.length)];
}

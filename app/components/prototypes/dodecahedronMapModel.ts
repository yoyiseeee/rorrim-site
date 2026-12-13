import { DODECAHEDRON_EDGE_CHAPTERS, DODECAHEDRON_FACES } from './dodecahedronTopology';
import { RABBIT_HOLE_PENTAGON_RADIUS, type ChapterId } from './infiniteNodeMapModel';
import { getEdge, getPentagonVertices, placeNeighborPentagon, type PentagonPoint } from './pentagonPatchTopology';

type Vector = readonly [number, number, number];
type MapFace = {
  faceIndex: number;
  centerPoint: PentagonPoint;
  radius: number;
  vertices: PentagonPoint[];
  chapters: ChapterId[];
};

export const DODECAHEDRON_MAP_RADIUS = RABBIT_HOLE_PENTAGON_RADIUS;
const NET_GUTTER = DODECAHEDRON_MAP_RADIUS * 0.4;
const ROOT_FACE = 0;
const OPPOSITE_FACE = 3;
const FIRST_BRIDGE_FACE = 10;
const SECOND_BRIDGE_FACE = 11;
const CHAPTERS_PER_FACE = DODECAHEDRON_EDGE_CHAPTERS.length;
const ORIENTED_FACES = DODECAHEDRON_FACES.length * CHAPTERS_PER_FACE;
const wrapChapter = (index: number) => ((index % CHAPTERS_PER_FACE) + CHAPTERS_PER_FACE) % CHAPTERS_PER_FACE;

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (v: Vector): Vector => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};

// Use the physical clockwise order of the five printed chapter edges on each 3D face.
const faceChapters = DODECAHEDRON_FACES.map(({ normal, neighbors }) => {
  const [x, y, z] = normalize(normal);
  const up = normalize([-x * y, 1 - y * y, -z * y]);
  const right: Vector = [up[1] * z - up[2] * y, up[2] * x - up[0] * z, up[0] * y - up[1] * x];
  const angles = DODECAHEDRON_EDGE_CHAPTERS.map((chapter) => {
    const adjacentNormal = DODECAHEDRON_FACES[neighbors[chapter]].normal;
    return { chapter, angle: Math.atan2(dot(adjacentNormal, right), dot(adjacentNormal, up)) };
  }).sort((a, b) => a.angle - b.angle);
  const first = angles.findIndex(({ chapter }) => chapter === 'alphabet');
  return [...angles.slice(first), ...angles.slice(0, first)].map(({ chapter }) => chapter);
});

function unfoldDodecahedron() {
  const radius = DODECAHEDRON_MAP_RADIUS;
  const centerPoint = { x: 0, y: 0 };
  const root = { faceIndex: ROOT_FACE, centerPoint, radius, vertices: getPentagonVertices(centerPoint, radius, 0), chapters: faceChapters[ROOT_FACE] };
  const placements = new Map<number, MapFace>([[ROOT_FACE, root]]);
  const foldLines: ReturnType<typeof getEdge>[] = [];

  const attach = (from: number, to: number) => {
    const parent = placements.get(from)!;
    const chapters = faceChapters[to];
    const parentEdge = parent.chapters.findIndex((chapter) => DODECAHEDRON_FACES[from].neighbors[chapter] === to);
    const childEdge = chapters.findIndex((chapter) => DODECAHEDRON_FACES[to].neighbors[chapter] === from);
    const placement = placeNeighborPentagon(parent, parentEdge, to, childEdge);
    placements.set(to, { faceIndex: to, centerPoint: placement.center, radius, vertices: placement.vertices, chapters });
    foldLines.push(getEdge(parent.vertices, parentEdge));
  };

  // Unfold the two opposite faces with their five neighbors, joined by one physical crease.
  for (const neighbor of Object.values(DODECAHEDRON_FACES[ROOT_FACE].neighbors)) attach(ROOT_FACE, neighbor);
  attach(FIRST_BRIDGE_FACE, SECOND_BRIDGE_FACE);
  attach(SECOND_BRIDGE_FACE, OPPOSITE_FACE);
  for (const neighbor of Object.values(DODECAHEDRON_FACES[OPPOSITE_FACE].neighbors)) {
    if (neighbor !== SECOND_BRIDGE_FACE) attach(OPPOSITE_FACE, neighbor);
  }
  return { faces: DODECAHEDRON_FACES.map(({ faceIndex }) => placements.get(faceIndex)!), foldLines };
}

export const DODECAHEDRON_NET = unfoldDodecahedron();
const vertices = DODECAHEDRON_NET.faces.flatMap((face) => face.vertices);
const minX = Math.min(...vertices.map(({ x }) => x));
const maxX = Math.max(...vertices.map(({ x }) => x));
const minY = Math.min(...vertices.map(({ y }) => y));
const maxY = Math.max(...vertices.map(({ y }) => y));
export const DODECAHEDRON_MAP_TILE = {
  left: minX - NET_GUTTER / 2,
  top: minY - NET_GUTTER / 2,
  width: maxX - minX + NET_GUTTER,
  height: maxY - minY + NET_GUTTER,
};

export type DodecahedronMapCell = {
  address: string;
  chapter: ChapterId;
  faceIndex: number;
  column: number;
  row: number;
  x: number;
  y: number;
};

export const FIRST_PERSON_PATH = '/prototypes/first-person/';
// Reserve coordinate precision below one map unit even for distant shared addresses.
const MAX_ADDRESS_TILE = Math.floor(Number.MAX_SAFE_INTEGER / (16 * Math.max(DODECAHEDRON_MAP_TILE.width, DODECAHEDRON_MAP_TILE.height)));

export function getDodecahedronMapCell(faceIndex: number, column = 0, row = 0): DodecahedronMapCell {
  const { centerPoint } = DODECAHEDRON_NET.faces[faceIndex];
  return {
    address: `${column},${row},${faceIndex + 1}`,
    chapter: DODECAHEDRON_EDGE_CHAPTERS[wrapChapter(faceIndex + column + 2 * row)],
    faceIndex, column, row,
    x: column * DODECAHEDRON_MAP_TILE.width + centerPoint.x,
    y: row * DODECAHEDRON_MAP_TILE.height + centerPoint.y,
  };
}

export function parseRabbitHoleAddress(address: string | null) {
  if (!address || !/^-?\d+,-?\d+,\d+$/.test(address)) return null;
  const [column, row, faceNumber] = address.split(',').map(Number);
  if (![column, row, faceNumber].every(Number.isSafeInteger) || faceNumber < 1 || faceNumber > DODECAHEDRON_NET.faces.length ||
      Math.abs(column) > MAX_ADDRESS_TILE || Math.abs(row) > MAX_ADDRESS_TILE) return null;
  return getDodecahedronMapCell(faceNumber - 1, column, row);
}

const distanceSquared = (cell: PentagonPoint, point: PentagonPoint) => (cell.x - point.x) ** 2 + (cell.y - point.y) ** 2;

export function findNearestDodecahedronCell(point: PentagonPoint) {
  let nearest = getDodecahedronMapCell(ROOT_FACE);
  let bestDistance = Infinity;
  for (const { faceIndex, centerPoint } of DODECAHEDRON_NET.faces) {
    const column = Math.round((point.x - centerPoint.x) / DODECAHEDRON_MAP_TILE.width);
    const row = Math.round((point.y - centerPoint.y) / DODECAHEDRON_MAP_TILE.height);
    const candidate = getDodecahedronMapCell(faceIndex, column, row);
    const distance = distanceSquared(candidate, point);
    if (distance < bestDistance) {
      bestDistance = distance;
      nearest = candidate;
    }
  }
  return nearest;
}

export function findDodecahedronRollDestination(point: PentagonPoint, faceIndex: number, chapter: ChapterId) {
  const center = DODECAHEDRON_NET.faces[faceIndex].centerPoint;
  const targetColumn = (point.x - center.x) / DODECAHEDRON_MAP_TILE.width;
  const targetRow = (point.y - center.y) / DODECAHEDRON_MAP_TILE.height;
  const chapterIndex = DODECAHEDRON_EDGE_CHAPTERS.indexOf(chapter);
  let nearest = getDodecahedronMapCell(faceIndex, wrapChapter(chapterIndex - faceIndex));
  let bestDistance = Infinity;

  // For each possible row phase there is one column phase with the requested chapter.
  for (let phase = 0; phase < CHAPTERS_PER_FACE; phase++) {
    const row = phase + CHAPTERS_PER_FACE * Math.round((targetRow - phase) / CHAPTERS_PER_FACE);
    const columnPhase = wrapChapter(chapterIndex - faceIndex - 2 * phase);
    const column = columnPhase + CHAPTERS_PER_FACE * Math.round((targetColumn - columnPhase) / CHAPTERS_PER_FACE);
    const candidate = getDodecahedronMapCell(faceIndex, column, row);
    const distance = distanceSquared(candidate, point);
    if (distance < bestDistance) {
      nearest = candidate;
      bestDistance = distance;
    }
  }
  return nearest;
}

export function decodeDodecahedronRoll(outcome: number) {
  return {
    faceIndex: Math.floor(outcome / CHAPTERS_PER_FACE),
    chapter: DODECAHEDRON_EDGE_CHAPTERS[outcome % CHAPTERS_PER_FACE],
  };
}

export function rollDodecahedron() {
  // Drop the incomplete remainder of the 32-bit range to keep all 60 outcomes equiprobable.
  const limit = Math.floor(2 ** 32 / ORIENTED_FACES) * ORIENTED_FACES;
  const sample = new Uint32Array(1);
  do crypto.getRandomValues(sample);
  while (sample[0] >= limit);
  return decodeDodecahedronRoll(sample[0] % ORIENTED_FACES);
}

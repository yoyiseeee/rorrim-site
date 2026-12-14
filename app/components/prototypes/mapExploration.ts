import {
  DODECAHEDRON_MAP_RADIUS, DODECAHEDRON_NET, eachMapHole, getDodecahedronMapCell,
  type DodecahedronMapCell,
} from './dodecahedronMapModel';
import { DODECAHEDRON_EDGE_CHAPTERS as CHAPTERS } from './dodecahedronTopology';
import type { ChapterId } from './infiniteNodeMapModel';

const PITCH = 2 * DODECAHEDRON_MAP_RADIUS * Math.cos(Math.PI / 5);
const EXPAND_AFTER = 0.5;
const COVERAGE = 12;
const MAX_REPEATS = Math.ceil(COVERAGE / CHAPTERS.length);
const NEAR_BAND = PITCH;
const TITLE_INTERVAL_MS = 115;
const TITLE_FADE_MS = 340;
const REVEAL_MS = TITLE_INTERVAL_MS * (CHAPTERS.length - 1) + TITLE_FADE_MS;

type Unit = {
  cell: DodecahedronMapCell;
  step: number;
  titles: (ChapterId | null)[];
};

// The folded net alternates two orientations, but every printed pentagon
// starts upright. Break a half-slot tie clockwise so each fold owns one slot.
function facingSlot(from: number, to: number) {
  const a = DODECAHEDRON_NET.faces[from].centerPoint;
  const b = DODECAHEDRON_NET.faces[to].centerPoint;
  const angle = Math.atan2(b.x - a.x, a.y - b.y);
  return (Math.round(angle * 5 / (2 * Math.PI) + 1e-8) + 5) % 5;
}

function circle(origin: DodecahedronMapCell, radius: number) {
  const cells: DodecahedronMapCell[] = [];
  const edge = radius + 1e-6;
  // Test circle membership in tile-local coordinates even for distant URLs.
  eachMapHole(DODECAHEDRON_NET.faces[origin.faceIndex].centerPoint, edge, edge, (x, y, face, column, row) => {
    if (x * x + y * y <= edge * edge) cells.push(getDodecahedronMapCell(face, origin.column + column, origin.row + row));
  });
  return cells;
}

function sample() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
}

function ease(value: number) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

export function createMapExploration(origin: DodecahedronMapCell, showOrigin = true) {
  const units = new Map<string, Unit>();
  const found = new Set<ChapterId>();
  const recent: ChapterId[] = [];
  const retiring = new Map<Unit, { slot: number; start: number }>();
  // A URL may start on an outer face. Its one-step neighbourhood can contain
  // just two points. Start those maps with enough alternatives for a free pan.
  const neighbors = DODECAHEDRON_NET.foldLines.filter(f => f.from === origin.faceIndex || f.to === origin.faceIndex);
  let radius = neighbors.length === 5 ? PITCH : 3 * PITCH;
  let cells = circle(origin, radius);
  let revealing: Unit | undefined;
  let started = 0, elapsed = 0, delay = 0;

  function add(cell: DodecahedronMapCell, visible: boolean) {
    const top = CHAPTERS.indexOf(cell.chapter);
    const titles = visible ? CHAPTERS.map((_, i) => CHAPTERS[(top + i) % CHAPTERS.length]) : [];
    const unit = { cell, step: units.size, titles };
    units.set(cell.address, unit);

    // A crease joins two specific faces in the same copy of the net.
    for (const { from, to } of DODECAHEDRON_NET.foldLines) {
      const other = cell.faceIndex === from ? to : cell.faceIndex === to ? from : null;
      if (other === null) continue;
      const neighbor = getDodecahedronMapCell(other, cell.column, cell.row);
      const older = units.get(neighbor.address);
      if (older?.titles.length) {
        retiring.set(older, {
          slot: facingSlot(other, cell.faceIndex),
          start: facingSlot(cell.faceIndex, other) * TITLE_INTERVAL_MS,
        });
      }
    }

    while (units.size > cells.length * EXPAND_AFTER) {
      radius += PITCH;
      cells = circle(origin, radius);
    }
    return unit;
  }

  add(origin, showOrigin);

  function choose(current: DodecahedronMapCell, random = sample) {
    const last = recent.at(-1) ?? origin.chapter;
    const counts = new Map<ChapterId, number>();
    for (const chapter of recent) counts.set(chapter, (counts.get(chapter) ?? 0) + 1);
    // Reserve the remaining draws for missing chapters when necessary.
    // With eleven past rolls this also protects every sliding twelve-roll window.
    const mustCover = CHAPTERS.length - counts.size >= COVERAGE - recent.length;
    const available = cells.filter(c => !units.has(c.address) && c.address !== current.address &&
      c.chapter !== last && (!mustCover || !counts.has(c.chapter)));
    const balanced = available.filter(c => (counts.get(c.chapter) ?? 0) < MAX_REPEATS);
    const candidates = balanced.length ? balanced : available;
    const distance = (c: DodecahedronMapCell) => Math.hypot(c.x - current.x, c.y - current.y);
    if (!candidates.length) return null;
    const nearest = candidates.reduce((d, c) => Math.min(d, distance(c)), Infinity);
    const nearby = candidates.filter(c => distance(c) <= nearest + NEAR_BAND);
    const weights = nearby.map(c => {
      const frequency = (counts.get(c.chapter) ?? 0) + 1;
      const proximity = 1 + (distance(c) - nearest) / PITCH;
      const alternating = c.chapter === recent.at(-2) ? 0.25 : 1;
      return alternating / (frequency * proximity) ** 2;
    });
    let pick = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < nearby.length; i++) {
      pick -= weights[i];
      if (pick <= 0) return nearby[i];
    }
    return nearby[nearby.length - 1];
  }

  return {
    units,
    choose,
    get radius() { return radius; },
    get rolls() { return units.size - 1; },
    get chaptersFound() { return found.size; },
    arrive(cell: DodecahedronMapCell, now: number) {
      if (units.has(cell.address)) return;
      found.add(cell.chapter);
      recent.push(cell.chapter);
      if (recent.length >= COVERAGE) recent.shift();
      revealing = add(cell, true);
      delay = retiring.size ? TITLE_INTERVAL_MS : 0;
      started = now;
      elapsed = 0;
    },
    advance(now: number, reduced: boolean) {
      if (!revealing) return false;
      elapsed = now - started;
      if (!reduced && elapsed < delay + REVEAL_MS) return true;
      for (const [unit, { slot }] of retiring) unit.titles[slot] = null;
      retiring.clear();
      revealing = undefined;
      return false;
    },
    opacity(unit: Unit, slot: number) {
      if (!revealing) return 1;
      if (unit === revealing) return ease((elapsed - delay - slot * TITLE_INTERVAL_MS) / TITLE_FADE_MS);
      const old = retiring.get(unit);
      // The old title reaches zero on the exact frame its replacement starts.
      return old?.slot === slot ? 1 - ease((elapsed - old.start) / TITLE_INTERVAL_MS) : 1;
    },
  };
}

export type MapExploration = ReturnType<typeof createMapExploration>;

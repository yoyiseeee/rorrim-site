import { parseRabbitHoleAddress, type DodecahedronMapCell as Hole } from '../prototypes/dodecahedronMapModel';
import { DODECAHEDRON_EDGE_CHAPTERS } from '../prototypes/dodecahedronTopology';
import type { ChapterId } from '../prototypes/infiniteNodeMapModel';
import { BOOK, EDITION_STEPS } from './binding';

export const CURRENT = 'rorrim.edition.active.v1';
export const COMPLETE = 'rorrim.edition.complete.v1';
export const LAST_THROW = EDITION_STEPS;
type Stop = { kind: 'start' | 'visit' | 'throw'; at: string; hole: Hole; zoom: number };
type Outcome = Stop & {
  kind: 'throw'; step: number; from: string; face: number; occurrence: number;
  clockwise: ChapterId[]; captures: string[];
};
export type Journey = {
  version: 1; id: string; path: Stop[]; throws: Outcome[];
  counts: Record<ChapterId, number>;
};

function editionId() {
  return crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
}

export function newJourney(origin: Hole, at = new Date().toISOString(), id = editionId()) {
  const journey: Journey = {
    version: 1, id, throws: [], counts: { alphabet: 0, noclipping: 0, dimension: 0, paradox: 0, noise: 0 },
    path: [{ kind: 'start', at, hole: origin, zoom: 1 }],
  };
  return journey;
}

// One event per settled landing. Never record animation frames, transient
// centres or a resumed reveal as a second throw.
export function recordStop(run: Journey, hole: Hole, zoom: number, rolled: boolean, at = new Date().toISOString()) {
  const last = run.path.at(-1)!;
  if (run.throws.length === LAST_THROW || last.hole.address === hole.address) return false;
  if (rolled) {
    if (run.throws.some(item => item.hole.address === hole.address)) return false;
    const index = DODECAHEDRON_EDGE_CHAPTERS.indexOf(hole.chapter);
    const outcome: Outcome = {
      kind: 'throw', hole, from: last.hole.address, at, zoom, step: run.throws.length + 1, face: hole.faceIndex + 1,
      occurrence: ++run.counts[hole.chapter], captures: [],
      clockwise: DODECAHEDRON_EDGE_CHAPTERS.map((_, i, all) => all[(index + i) % all.length]),
    };
    run.throws.push(outcome);
    run.path.push(outcome);
  } else {
    run.path.push({ kind: 'visit', at, hole, zoom });
  }
  return true;
}

export function saveJourney(run: Journey) {
  // Storage is an optional local checkpoint. Private windows can still read
  // and export the live in-memory edition with storage disabled.
  try {
    const json = JSON.stringify(run);
    localStorage.setItem(CURRENT, json);
    if (run.throws.length === LAST_THROW) localStorage.setItem(COMPLETE, json);
  } catch { /* Local quota or blocked storage */ }
}

export function checkJourney(run: Journey) {
  if (run.version !== 1 || !/^[a-zA-Z0-9-]+$/.test(run.id) || run.throws.length !== LAST_THROW ||
      BOOK.signatures < run.throws.length || run.path[0].kind !== 'start') throw new Error('Incomplete edition');
  const decode = (s: Stop) => {
    const cell = parseRabbitHoleAddress(s.hole.address);
    if (!cell || cell.chapter !== s.hole.chapter || !Number.isFinite(Date.parse(s.at)) || !(s.zoom > 0) ||
        !Number.isFinite(s.hole.x) || !Number.isFinite(s.hole.y) || !Number.isFinite(s.zoom) ||
        s.hole.column !== cell.column || s.hole.row !== cell.row ||
        Math.abs(s.hole.x - cell.x) > 1e-6 || Math.abs(s.hole.y - cell.y) > 1e-6 ||
        s.hole.faceIndex !== cell.faceIndex) throw new Error('Invalid hole');
    return cell;
  };
  const copy = newJourney(decode(run.path[0]), run.path[0].at, run.id);
  for (const stop of run.path.slice(1)) {
    if (!recordStop(copy, decode(stop), stop.zoom, stop.kind === 'throw', stop.at)) throw new Error('Duplicate stop');
  }
  if (copy.throws.length !== run.throws.length || copy.throws.some((t, i) => {
    const saved = run.throws[i];
    return t.step !== saved.step || t.hole.address !== decode(saved).address || t.face !== saved.face ||
      t.hole.chapter !== saved.hole.chapter || t.occurrence !== saved.occurrence || t.from !== saved.from || t.at !== saved.at ||
      t.clockwise.join() !== saved.clockwise.join() || t.zoom !== saved.zoom;
  }) || DODECAHEDRON_EDGE_CHAPTERS.some(k => !copy.counts[k] || run.counts[k] !== copy.counts[k])) {
    throw new Error('Inconsistent edition');
  }
  return run;
}

export function lastEdition() {
  try {
    const saved = localStorage.getItem(COMPLETE);
    return saved ? checkJourney(JSON.parse(saved)) : null;
  } catch { return null; }
}

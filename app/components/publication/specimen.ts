import { getDodecahedronMapCell } from '../prototypes/dodecahedronMapModel';
import { createMapExploration } from '../prototypes/mapExploration';
import { checkJourney, LAST_THROW, newJourney, recordStop } from './journey';

// Use the same discovery rules as a game. Never persist a studio specimen
// into the player's last edition.
export function specimen() {
  let seed = 20261220;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const time = (step: number) => new Date(Date.UTC(2026, 11, 20, 0, step)).toISOString();
  let previous = getDodecahedronMapCell(0);
  const run = newJourney(previous, time(0), 'study-01');
  const exploration = createMapExploration(previous);
  for (let i = 1; i <= LAST_THROW; i++) {
    const next = exploration.choose(previous, random);
    if (!next) throw new Error('No specimen roll');
    exploration.arrive(next, i);
    exploration.advance(i, true);
    recordStop(run, next, 1, true, time(i));
    previous = next;
  }
  return checkJourney(run);
}

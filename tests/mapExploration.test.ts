import assert from 'node:assert/strict';
import test from 'node:test';
import { getDodecahedronMapCell as cell } from '../app/components/prototypes/dodecahedronMapModel';
import { D12_FACE_CHAPTERS, DODECAHEDRON_EDGE_CHAPTERS as chapters } from '../app/components/prototypes/dodecahedronTopology';
import { createMapExploration } from '../app/components/prototypes/mapExploration';

test('the origin is step zero, only throws count and each hole keeps its original step', () => {
  const home = cell(0), first = cell(1), second = cell(2), repeat = cell(6);
  const map = createMapExploration(home);
  const step = (hole: typeof home) => map.units.get(hole.address)?.step;
  assert.equal(step(home), 0);
  assert.equal(step(first), undefined);
  assert.equal(map.chaptersFound, 0);
  map.arrive(first, 0);
  assert.equal(step(first), 1);
  assert.equal(map.chaptersFound, 1);
  map.arrive(second, 1000);
  map.arrive(repeat, 2000);
  map.arrive(first, 3000);
  assert.equal(step(first), 1);
  assert.equal(step(repeat), 3);
  assert.equal(map.rolls, 3);
  assert.equal(map.chaptersFound, 2);
});

test('the first six holes include the origin and expand only above half', () => {
  const map = createMapExploration(cell(0));
  const radius = map.radius;
  for (const face of [1, 8]) {
    map.arrive(cell(face), 0);
    map.advance(0, true);
    assert.equal(map.radius, radius);
  }
  map.arrive(cell(4), 0);
  assert.ok(map.radius > radius);
  assert.equal(map.rolls, 3);
});

test('Noclipping leads clockwise and replaces only the shared edge of the older unit', () => {
  const home = cell(0), next = cell(1);
  const map = createMapExploration(home);
  const first = map.units.get(home.address)!;
  map.arrive(next, 0);
  const unit = map.units.get(next.address)!;
  assert.deepEqual(unit.titles, ['noclipping', 'dimension', 'paradox', 'noise', 'alphabet']);
  const starts: number[] = [];
  for (let t = 0; t <= 1000; t += 10) {
    map.advance(t, false);
    const alpha = unit.titles.map((_, slot) => map.opacity(unit, slot));
    for (let s = 0; s < 5; s++) {
      if (alpha[s] > 0 && starts[s] === undefined) starts[s] = t;
      if (s) assert.ok(alpha[s] <= alpha[s - 1]);
    }
  }
  assert.equal(starts.length, 5);
  for (let slot = 1; slot < 5; slot++) assert.ok(starts[slot] > starts[slot - 1]);
  assert.deepEqual(first.titles, [null, ...chapters.slice(1)]);
  map.arrive(next, 1000);
  assert.equal(map.rolls, 1);
});

test('all twelve origins, manual detours, distinct addresses and sliding twelve-throw coverage', () => {
  for (let trial = 0; trial < 240; trial++) {
    let seed = trial + 1;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const origin = cell(trial % 12, -4, 18);
    const map = createMapExploration(origin);
    let last = origin;
    const history: (typeof chapters)[number][] = [];
    for (let i = 0; i < 48; i++) {
      const current = i % 3 === 0 ? cell((i + trial) % 12, -4, 18) : last;
      const next = map.choose(current, random);
      assert.ok(next);
      assert.notEqual(next.address, current.address);
      assert.equal(map.units.has(next.address), false);
      assert.notEqual(next.chapter, last.chapter);
      assert.equal(next.chapter, D12_FACE_CHAPTERS[next.faceIndex]);
      assert.ok(Math.hypot(next.x - origin.x, next.y - origin.y) <= map.radius + 1e-6);
      map.arrive(next, i);
      map.advance(i, true);
      assert.equal(map.units.get(next.address)?.titles[0], next.chapter);
      history.push(next.chapter);
      assert.equal(map.units.get(next.address)?.step, i + 1);
      assert.equal(map.chaptersFound, new Set(history).size);
      if (history.length >= 12) {
        const recent = history.slice(-12);
        assert.equal(new Set(recent).size, 5);
        for (const chapter of chapters) assert.ok(recent.filter(c => c === chapter).length <= 3);
      }
      last = next;
    }
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, LEAVES, PAGES, SIDES, TURNS, allPages, exposed, folio, leafWidth, printerSpreads } from '../app/components/publication/binding';
import { COLUMNS, ROWS, bend, stacks } from '../app/components/publication/paper';
import { compose, imageFrame, master, typeset } from '../app/components/publication/composition';
import { checkJourney, newJourney, recordStop } from '../app/components/publication/journey';
import { specimen } from '../app/components/publication/specimen';
import { getDodecahedronMapCell as hole } from '../app/components/prototypes/dodecahedronMapModel';

test('two opposite bindings have complementary leaves and reversed masters', () => {
  assert.equal(PAGES, 384);
  assert.equal(TURNS, 384);
  for (let i = 1; i <= PAGES; i++) {
    const l = folio('L', i), r = folio('R', i);
    assert.equal(l.width, i % 4 === 1 || i % 4 === 2 ? 100 : 300);
    assert.equal(l.width + r.width, 400);
    assert.equal(r.master, PAGES + 1 - i);
    assert.equal(folio('L', r.master).width, r.width);
    assert.notEqual(l.spineAtLeft, r.spineAtLeft);
    assert.equal(l.step + r.step, 13);
  }
});

test('fold 192 two-sided sheets back into two independent sequences of twelve nested signatures', () => {
  const spreads = [...printerSpreads()];
  assert.equal(spreads.length, 384);
  const seen: string[] = [];
  for (let i = 0; i < spreads.length; i += 2) {
    const a = spreads[i], b = spreads[i+1];
    assert.equal(a.face, 'A');
    assert.equal(b.face, 'B');
    assert.equal(a.fold, i % 4 === 0 ? 300 : 100);
    assert.equal(a.fold + b.fold, 400);
    assert.equal(a.left.leaf, b.right.leaf);
    assert.equal(a.right.leaf, b.left.leaf);
    assert.equal(a.left.spineAtLeft, false);
    assert.equal(b.right.spineAtLeft, true);
    for (const s of [a,b]) {
      assert.equal(s.left.width + s.right.width, 400);
      assert.equal(s.left.local + s.right.local, 33);
      for (const p of [s.left, s.right]) {
        assert.equal(p.signature, 1 + Math.floor(i / 16) % 12);
        assert.equal(p.sheet, 1 + (i / 2) % 8);
        seen.push(p.id);
      }
    }
  }
  assert.deepEqual(seen.sort(), Array.from(allPages(), f => f.id));
  for (const side of SIDES) {
    const ordered = [];
    for (let q = 1; q <= BOOK.signatures; q++) {
      const front: number[] = [], back: number[] = [];
      for (const s of spreads.filter(s => s.side === side && s.signature === q)) {
        const clockwise = (side === 'L') === (s.face === 'A');
        front.push((clockwise ? s.right : s.left).page);
        back.unshift((clockwise ? s.left : s.right).page);
      }
      ordered.push(...front, ...back);
    }
    assert.deepEqual(ordered, Array.from({length: PAGES}, (_, i) => i+1));
  }
});

test('seam and outer wing exposure are real paper, including the underlying 200 mm', () => {
  const areas = (n: number, gap: number) => exposed(n, gap).map(s => [s.id, s.end - s.start]);
  assert.deepEqual(areas(0,0), [['L001',100],['R001',300]]);
  assert.deepEqual(areas(0,3), [['L001',100],['L003',3],['R001',300]]);
  assert.deepEqual(areas(1,0), [['L002',100],['L003',100],['R001',300]]);
  assert.deepEqual(areas(2,0), [['L002',100],['L003',300],['R003',100],['R002',300]]);
  assert.deepEqual(areas(4,0), [['L004',300],['L005',100],['R005',300],['R004',100],['R002',200]]);
  assert.deepEqual(areas(0,200), [['L001',100],['L003',200],['R001',300]]);
  assert.equal(exposed(4,0).at(-1)!.end - exposed(4,0)[0].start, 1000);
});

test('all 385 reading positions agree with the rendered surfaces at three separations', () => {
  for (let i = 0; i <= TURNS; i++) for (const gap of [0,3,200]) {
    const state = stacks(i, gap);
    assert.equal(state.turning.length, 0);
    assert.equal(state.blocks.reduce((sum,b) => sum + b.to - b.from, 0), 2 * LEAVES);
    for (const range of exposed(i, gap)) {
      const visible = state.surfaces.filter(s => !s.down && s.start <= range.start && s.end >= range.end)
        .sort((a,b) => b.z - a.z);
      assert.equal(visible[0].page.id, range.id);
    }
    if (i === TURNS) continue;
    const [moving] = stacks(i + 0.5, gap).turning;
    assert.equal(moving.side, SIDES[i%2]);
    assert.equal(moving.index, Math.floor(i / 2));
  }
});

test('the curved leaf is inextensible across every horizontal strip', () => {
  const points = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 3);
  for (const side of SIDES) for (const index of [0,1,80,191]) for (const t of [0,0.2,0.5,0.7,1]) {
    bend({ side, index, t }, 3, points);
    for (let j = 0; j <= ROWS; j++) {
      let length = 0;
      for (let i = 1; i <= COLUMNS; i++) {
        const k = 3 * (j * (COLUMNS + 1) + i);
        length += Math.hypot(points[k] - points[k-3],points[k+2] - points[k-1]);
      }
      assert.ok(Math.abs(length - leafWidth(side,index)) < 0.001);
    }
  }
});

test('only successful throws count, and the result can be revalidated after JSON roundtrip', () => {
  const run = newJourney(hole(0));
  assert.equal(recordStop(run, hole(1), 1, false), true);
  assert.equal(recordStop(run, hole(2), 1, true), true);
  assert.equal(recordStop(run, hole(2), 1, true), false);
  assert.equal(run.throws[0].from, hole(1).address);
  assert.equal(run.throws[0].face, 3);
  assert.equal(run.throws.length, 1);
  const edition = checkJourney(JSON.parse(JSON.stringify(specimen())));
  assert.equal(edition.throws.length, 12);
  assert.equal(Object.values(edition.counts).reduce((sum, n) => sum + n, 0), 12);
  assert.equal(recordStop(edition, hole(0,7), 1, true), false);
  edition.throws[0].face = 0;
  assert.throws(() => checkJourney(edition));
});

test('white proof, blank proof, column, baseline and effective image resolution', () => {
  const run = specimen();
  for (const p of allPages()) {
    assert.equal(compose(p, run, 'blank').length, 0);
    const g = master(p);
    assert.equal(g.count, p.width === 100 ? 2 : 6);
    const box = g.frame(0,g.count,0,g.rows);
    assert.equal(box.width, p.width - 24);
    assert.equal(g.baseline(2) - g.baseline(1), 4);
    for (const m of compose(p, run)) assert.ok(m.x >= 0 && m.x <= p.width && m.y >= 0 && m.y <= 300);
  }
  const box = { x: 12, y: 12, width: 25.4, height: 25.4 };
  const asset = { id: 'test', format: 'png' as const, width: 300, height: 300, bytes: new Uint8Array() };
  assert.throws(() => imageFrame({...asset, width: 299}, box));
  assert.equal(imageFrame(asset, box).width, 25.4);
  const { lines, overflow } = typeset('A B C\nD E F\nG', {...box, height: 8}, 3, 4, s => s.length * 3);
  assert.deepEqual(lines.map(l=>l.y), [16,20]);
  assert.equal(overflow, 'G');
});

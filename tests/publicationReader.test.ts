import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, LEAVES, PER_SIGNATURE, SPAN, TURNS, exposed, folio, position } from '../app/components/publication/binding';
import { arrayLayout, pickWing, PARTS, SHEETS, wave, wingPose, wingCenter } from '../app/components/publication/explosion';
import { boundFrame, createTransport, createViews, followLeaf, modelScale, focusScale, readingFrame, SIGNATURE_STARTS } from '../app/components/publication/readingMotion';
import { sectionCuts, STATIONS } from '../app/components/publication/bindingMesh';
import { stacks } from '../app/components/publication/paper';

test('fixed framing, four alternating actions, short pages only move a clipped edge', () => {
  assert.equal(modelScale(1920,1080),1920/1070);
  assert.equal(focusScale(1920,1080),1080/300);
  assert.equal(readingFrame(0,0).kind,'cover');
  assert.equal(readingFrame(TURNS,0).kind,'last');
  assert.deepEqual([5,6,7,8].map(n => readingFrame(n,0).kind),['L-short','R-long','L-long','R-short']);
  assert.equal(followLeaf(5,0,0,310),0);
  assert.equal(followLeaf(6,0,0,310),300);
  assert.equal(followLeaf(7,300,0,310),-300);
  assert.equal(followLeaf(8,-300,0,310),-10);
  assert.equal(followLeaf(9,-10,0,310),-10);
  for (const gap of [0,3,200]) for (const reverse of [false,true]) {
    let x = 0;
    for (let n = 1; n <= TURNS; n++) {
      const i = reverse ? TURNS - n : n - 1;
      const t = reverse ? i : i + 1;
      const span = position(i % 2 ? 'R' : 'L', Math.floor(i / 2), !reverse, gap);
      const previous = x;
      x = followLeaf(t,x,gap,310,reverse);
      if (!t) { assert.equal(x,0); continue; }
      assert.ok(span.start >= x - 310 && span.end <= x + 310, `turn ${t}, reverse ${reverse}`);
      if (span.end-span.start === 100 && span.start >= previous-310 && span.end <= previous+310) {
        assert.equal(x,previous);
      }
    }
  }
});


test('a direct transition between locked reading and folded papers has no model detour', () => {
  const modes = createViews();
  modes.go('focus');
  modes.advance(600,false,true);
  for (const mode of ['exploded','focus'] as const) {
    modes.go(mode,mode === 'focus');
    for (let i=0; i<50; i++) {
      modes.advance(16,false,true);
      assert.ok(Math.abs(modes.focus+modes.explosion-1)<1e-8);
      if (i === 18) assert.ok(modes.focus>0 && modes.explosion>0);
    }
    assert.equal(modes.active,false);
    assert.equal(mode === 'exploded' ? modes.explosion : modes.focus,1);
  }
  modes.go('exploded');
  modes.advance(160,false,true);
  const halfway = modes.explosion;
  modes.go('focus');
  modes.advance(20,false,true);
  assert.ok(modes.explosion < halfway && modes.explosion > 0);
  modes.go('model');
  modes.advance(1,true,true);
  assert.equal(modes.explosion + modes.focus,0);
});

test('reading uses the whole paper height, centres narrow covers and stops at both trimmed edges', () => {
  for (const [w,h] of [[1920,1080],[1440,900],[2560,960],[390,844]]) {
    const scale = focusScale(w,h), half = w/(2*scale);
    assert.equal(h,scale*300);
    for (const gap of [0,3,200]) for (let turn=0;turn<=TURNS;turn++) {
      const spans = exposed(turn,gap);
      const a = spans[0].start, b = spans[spans.length - 1].end;
      for (const side of [-1,1]) {
        const x = boundFrame(turn,side*900,gap,half);
        if (b-a >= 2*half) {
          assert.ok(x-half >= a-1e-6 && x+half <= b+1e-6);
        } else assert.equal(x,(a+b)/2);
      }
    }
  }
});

test('the projected hit and physical landing agree on both wings of all 192 folded sheets', () => {
  const lifts = new Float32Array(SHEETS);
  const pages = createTransport();
  const grid = arrayLayout(1920,1080);
  assert.equal(PARTS.length,TURNS);
  assert.equal(pickWing(0,0,grid,lifts),-1);
  for (const [i,part] of PARTS.entries()) {
    const p=wingPose(part,grid,0);
    const x=p.x+p.dx*.07, y=p.y+p.dy*.07+(part.mate?0:-p.height*.493);
    assert.equal(pickWing(x,y,grid,lifts),i);
    assert.equal(wave(part.index,i),1);
    assert.ok(wave(part.index+1,i)<1);
    assert.equal(wave((part.index+96)%192,i),0);
    assert.equal(PARTS[i^1].width+part.width,SPAN);
    assert.equal(PARTS[i^1].index,part.index);
    assert.equal(PARTS[i^1].leaf+part.leaf-SIGNATURE_STARTS[part.slot%BOOK.signatures],PER_SIGNATURE/2-1);
    assert.equal(folio(part.side,part.page.page).sheet,part.sheet+1);
    pages.seek(i);
    pages.advance(150,false);
    pages.land(part.turn);
    assert.equal(pages.at,part.turn);
    assert.equal(pages.active,false);
    assert.equal(pages.band,1);
    for (const gap of [0,3,200]) {
      const found=exposed(part.turn,gap).find(s=>s.id===part.page.id)!;
      assert.equal(found.end-found.start,part.width);
      const half=1920/7.2;
      const center=boundFrame(part.turn,wingCenter(part,gap),gap,half);
      assert.ok(found.start>=center-half-1e-6 && found.end<=center+half+1e-6);
    }
  }
});

test('each paper block has continuous cut edges covering both short and projecting portions', () => {
  assert.ok(STATIONS.every(y=>Math.abs(y)<BOOK.height/2));
  for (let i=0; i<=TURNS; i++) {
    const { blocks,surfaces }=stacks(i,3);
    for (const b of blocks) {
      const cuts = sectionCuts(b);
      assert.ok(cuts.length===1 || cuts.length===2);
      for (const cut of cuts) {
        assert.ok(cut.low >= 0 && cut.high <= LEAVES*BOOK.caliper && cut.high>cut.low);
        const area = surfaces.filter(s => s.page.side===b.side && s.page.leaf>=b.from &&
          s.page.leaf<b.to && s.page.width>cut.start);
        assert.equal(Math.min(...area.map(s=>s.z)),cut.low);
        assert.equal(Math.max(...area.map(s=>s.z)),cut.high);
      }
    }
  }
});

test('hold, settle and reverse a moving seek without dropping or duplicating leaves', () => {
  const nav=createTransport();
  nav.step(1,true);
  nav.advance(16,false);
  assert.ok(nav.at>0 && nav.at<1);
  nav.release();
  for (let k=0;k<40;k++) nav.advance(16,false);
  assert.equal(nav.at,1);
  nav.step(1,true);
  for (let k=0;k<100;k++) nav.advance(16,false);
  assert.ok(nav.at>12 && nav.at<25);
  const released=nav.at;
  nav.release();
  for (let k=0;k<20;k++) nav.advance(16,false);
  assert.ok(Number.isInteger(nav.at) && Math.abs(nav.at-released)<1.5);
  nav.seek(352);
  for (let k=0;k<62;k++) {
    const prev=nav.at;
    nav.advance(16,false);
    assert.ok(nav.at>prev && nav.at<352);
    const { blocks, turning } = stacks(nav.at,0,nav.band);
    assert.equal(blocks.reduce((sum,b)=>sum+b.to-b.from,0)+turning.length,TURNS);
    assert.ok(turning.every((leaf,i)=>!i || turning[i-1].t>=leaf.t));
  }
  const cut=nav.at;
  nav.seek(0);
  assert.equal(nav.at,cut);
  for (let k=0;k<180;k++) {
    const prev=nav.at;
    nav.advance(16,false);
    assert.ok(nav.at<=prev && nav.at>=0);
  }
  assert.equal(nav.at,0);
  assert.equal(nav.active,false);
  nav.seek(500);
  nav.advance(1,true);
  assert.equal(nav.at,TURNS);
  nav.step(1,true);
  for(let k=0;k<50;k++)nav.advance(16,false);
  assert.equal(nav.at,TURNS);
  assert.equal(nav.active,false);
});

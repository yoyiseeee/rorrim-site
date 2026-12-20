import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, PER_SIGNATURE, SPAN, TURNS, folio, position } from '../app/components/publication/binding';
import { arrayLayout, pickSignature, sheetParts } from '../app/components/publication/explosion';
import { createTransport, createViews, followLeaf, modelScale, focusScale, readingFrame, SIGNATURE_STARTS } from '../app/components/publication/readingMotion';
import { stacks } from '../app/components/publication/paper';

test('fixed framing, four alternating actions, short pages only move a clipped edge', () => {
  assert.equal(modelScale(1920,1080),1920/1070);
  assert.equal(focusScale(1920,1080),1080*.874/300);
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

test('a signature click always passes through the intact model and never scales a page independently', () => {
  const modes = createViews();
  modes.cycle();
  for(let i=0; i<45; i++) modes.advance(16,false,true);
  assert.equal(modes.focus,1);
  for (const mode of ['exploded','focus'] as const) {
    modes.go(mode);
    let upright = 0;
    for(let i=0; i<130; i++) {
      modes.advance(16,false,true);
      assert.equal(modes.explosion * modes.focus,0);
      if (!modes.explosion && !modes.focus) upright++;
    }
    assert.ok(upright >= 3);
    assert.equal(modes.active,false);
    assert.equal(mode === 'exploded' ? modes.explosion : modes.focus,1);
  }
  modes.go('exploded');
  for (let i=0;i<100;i++) modes.advance(16,false,false);
  assert.equal(modes.focus,0);
  assert.equal(modes.explosion,0);
  modes.go('model');
  assert.equal(modes.active,false);
  modes.go('exploded');
  modes.advance(16,true,true);
  modes.go('model');
  modes.advance(160,false,false);
  modes.cycle();
  modes.cycle();
  for(let i=0;i<80;i++) modes.advance(16,false,false);
  assert.equal(modes.explosion,0);
  assert.equal(modes.active,true);
  for(let i=0;i<80;i++) modes.advance(16,false,true);
  assert.equal(modes.explosion,1);
});

test('all 24 signature picks agree with the two rows and all 192 asymmetric folds close at their own spine', () => {
  const parts = sheetParts();
  assert.equal(parts.length,TURNS);
  for (const zoom of [.75,1,1.25]) {
    const { pitch, row, y, lift } = arrayLayout(1920,1080);
    for (let slot=0; slot<2*BOOK.signatures; slot++) {
      const col=slot%BOOK.signatures;
      const cx=960+(col-5.5)*pitch*zoom, cy=540+y+(slot<12?-.5:.5)*row*zoom;
      assert.equal(pickSignature(cx,cy,1920,1080,zoom,-1),slot);
      assert.equal(pickSignature(cx,cy-lift*zoom,1920,1080,zoom,slot),slot);
    }
  }
  assert.equal(pickSignature(0,0,1920,1080,1,-1),-1);
  for (let slot=0; slot<24; slot++) for (let sheet=0;sheet<BOOK.sheetCount;sheet++) {
    const pair = parts.filter(part => part.slot===slot && part.sheet===sheet);
    assert.equal(pair.length,2);
    const [a,b]=pair;
    assert.equal(a.side,slot<12?'L':'R');
    assert.equal(a.side,b.side);
    assert.equal(a.width+b.width,SPAN);
    assert.notEqual(a.mate,b.mate);
    const start = SIGNATURE_STARTS[slot%BOOK.signatures];
    assert.equal((a.leaf+b.leaf) - start,PER_SIGNATURE/2 - 1);
    assert.equal(folio(a.side,start+1).signature,slot%BOOK.signatures+1);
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

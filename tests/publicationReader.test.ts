import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, LEAVES, PER_SIGNATURE, SPAN, TURNS, exposed, folio, position } from '../app/components/publication/binding';
import { advanceFolds, advanceInk, createFoldField, DRAW_ORDER, foldArea, isUnfolded, pickWing, PARTS, RANK, WAVE, wave, wingCenter } from '../app/components/publication/foldLayout';
import { boundFrame, createTransport, createViews, followLeaf, modelScale, focusScale, readingFrame, SIGNATURE_STARTS } from '../app/components/publication/readingMotion';
import { sectionCuts, STATIONS } from '../app/components/publication/bindingMesh';
import { stacks } from '../app/components/publication/paper';
import { stripStart, STRIP_WIDTH } from '../app/components/publication/paperTexture';

test('fast turns keep both sides together and every exposed wing fits one spread texture', () => {
  for (const side of ['L','R'] as const) {
    for (let leaf = 0; leaf < LEAVES; leaf++) {
      const front = folio(side, leaf * 2 + 1);
      const back = folio(side, front.page + 1);
      const first = stripStart(front);
      assert.equal(first, stripStart(back));
      assert.ok(front.page >= first && back.page < first + STRIP_WIDTH);
      assert.equal(folio(side, first + STRIP_WIDTH - 1).signature, front.signature);
    }
  }
  for (let at = 0; at <= TURNS; at++) {
    const spread = stacks(at, 3).surfaces.filter(s => !s.down);
    assert.ok(spread.length <= STRIP_WIDTH);
    for (const interval of exposed(at, 3)) {
      assert.ok(spread.some(s => s.page.id === interval.id));
    }
  }
});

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

test('the mirror row starts on the right and opens to the left, preserving nesting',()=>{
  const field = createFoldField(1920,1080);
  assert.equal(new Set(DRAW_ORDER).size,TURNS);
  const n=BOOK.signatures;
  for (let q=1;q<n;q++) {
    assert.ok(field.regions[q-1].right<=field.regions[q].left);
    assert.ok(field.regions[n+q].right<=field.regions[n+q-1].left);
  }
  for (const [i,part] of PARTS.entries()) {
    const p = field.wings[i];
    const direction = part.side==='L' ? 1 : -1;
    assert.ok(direction*p.dx>0);
    assert.equal(DRAW_ORDER[RANK[i]],i);
    assert.equal(part.front,!part.page.spineAtLeft);
    assert.equal(field.wings[i^1].x,p.x);
    assert.equal(field.wings[i^1].y,p.y);
    if (part.front) continue;
    assert.ok(RANK[i]<RANK[i+1]);
    if (part.sheet<BOOK.sheetCount-1) {
      assert.ok(direction*(field.wings[i+2].x-p.x)>0 && field.wings[i+2].y>p.y);
      assert.ok(RANK[i]<RANK[i+2] && RANK[i+3]<RANK[i+1]);
    }
  }
  // Probe actual overlap pixels, not just the ranking table.
  for (let x=60; x<190;x+=2) for (let y=275;y<395;y+=2) {
    const hits = [];
    for (let i=0;i<16;i++) {
      const p=field.wings[i];
      const t=(x-p.x)/p.dx;
      if(t>=0 && t<=1 && Math.abs(y-p.y-p.dy*t)<=p.height/2) hits.push(i);
    }
    const firstFront = hits.find(i=>PARTS[i].front);
    const top=firstFront??hits.at(-1)??-1;
    assert.equal(pickWing(x,y,field),top);
    assert.equal(pickWing(field.grid.width-x,y+field.grid.row,field),top<0 ? -1 : top+PARTS.length/2);
  }
});

test('a staggered wave keeps both rows on-screen, then recovers the exact resting pose',()=>{
  assert.ok(wave(0,.27)>wave(1,.27));
  assert.equal(wave(7,.27),0);
  for (const [w,h] of [[1920,1080],[1664,934],[1440,900],[390,844]]) {
    const field=createFoldField(w,h);
    const initial=structuredClone(field.wings);
    for (const slot of [0,5,11,23,12,15]) {
      for (let f=0;f<10;f++) {
        advanceFolds(field,slot,WAVE.open/25,false);
        for(const [i,p] of field.wings.entries()) {
          const r = field.regions[PARTS[i].slot];
          assert.ok(r.left>=0 && r.right<=w && r.top>=0 && r.bottom<=h);
          assert.ok(Math.min(p.x,p.x+p.dx)>=r.left && Math.max(p.x,p.x+p.dx)<=r.right);
          if (PARTS[i].sheet>0) {
            const direction=PARTS[i].side==='L' ? 1 : -1;
            assert.ok(direction*(p.x-field.wings[i-2].x)>0 && p.y>field.wings[i-2].y);
          }
        }
      }
    }
    for (let f=0;f<40;f++) advanceFolds(field,-1,16,false);
    assert.deepEqual(field.wings,initial);
    assert.equal(advanceFolds(field,-1,16,false),false);
    advanceInk(field,2,70,false);
    assert.ok(field.ink[2]>0 && field.ink[2]<1);
    advanceInk(field,3,200,false);
    assert.equal(field.ink[2],0);
    assert.equal(field.ink[3],1);
    advanceInk(field,-1,0,true);
    assert.ok(field.ink.every(x=>!x));
  }
});

test('the two rows move together from either side and crossing does not restart the wave',()=>{
  const field = createFoldField(1920,1080);
  const n = BOOK.signatures;
  for (const slot of [0,n+3,n-1,2*n-1,n]) {
    const q=slot%n;
    advanceFolds(field,-1,0,true);
    for (let t=0;t<16;t++) {
      advanceFolds(field,t<8 ? slot : (slot+n)%(2*n),WAVE.open/16,false);
      assert.equal(field.opening[q],(t+1)/16);
      assert.equal(field.opening.filter(Boolean).length,1);
      for(let i=0;i<PARTS.length/2;i++) {
        const j=i+PARTS.length/2;
        const a=field.wings[i], b=field.wings[j];
        assert.equal(PARTS[i].width,PARTS[j].width);
        assert.deepEqual(b,{...a,x:field.grid.width-a.x,dx:-a.dx,y:a.y+field.grid.row});
      }
    }
    assert.ok(isUnfolded(field,q) && isUnfolded(field,q+n));
    assert.equal(advanceFolds(field,q+n,16,false),false);
    const upper=field.regions[q], lower=field.regions[q+n];
    const x=(upper.left+upper.right)/2, mirroredX=field.grid.width-x, y=(upper.bottom+lower.top)/2;
    assert.equal(lower.left,field.grid.width-upper.right);
    assert.equal(lower.right,field.grid.width-upper.left);
    for (const from of [q,q+n]) {
      for (const across of [upper.left,upper.right,field.grid.width/2,lower.left,lower.right]) {
        assert.equal(foldArea(across,y,field,from),'between');
        assert.equal(pickWing(across,y,field),-1);
      }
      assert.equal(foldArea(mirroredX,lower.top,field,from),'row');
      assert.equal(foldArea(x,upper.bottom,field,from),'row');
      assert.equal(foldArea(upper.left-1,upper.bottom,field,from),'outside');
      assert.equal(foldArea(lower.right+1,lower.top,field,from),'outside');
      assert.equal(foldArea(Math.min(upper.left,lower.left)-1,y,field,from),'outside');
    }
  }
});

test('only the same numbered wings fill together, even when their widths differ',()=>{
  const field = createFoldField(1920,1080);
  for (const [i,part] of PARTS.entries()) {
    const other=PARTS.findIndex(p=>p.side!==part.side && p.page.page===part.page.page);
    assert.ok(other>=0);
    assert.equal(PARTS[other].sheet,part.sheet);
    assert.notEqual(PARTS[other].front,part.front);
    assert.notEqual(PARTS[other].width,part.width);
    advanceInk(field,i,72,false);
    assert.ok(field.ink[i]>0 && field.ink[i]<1);
    assert.equal(field.ink[i],field.ink[other]);
    advanceInk(field,other,0,true);
    assert.equal(field.ink[i],1);
    assert.equal(field.ink[other],1);
    assert.equal(field.ink.filter(Boolean).length,2);
    advanceInk(field,-1,66,false);
    assert.equal(field.ink[i],field.ink[other]);
    advanceInk(field,-1,0,true);
    assert.ok(field.ink.every(v=>!v));
  }
});

test('the projected hit and physical landing agree on both wings of all 192 folded sheets', () => {
  const pages = createTransport();
  const field = createFoldField(1920,1080);
  assert.equal(PARTS.length,TURNS);
  assert.equal(pickWing(0,0,field),-1);
  for (const [i,part] of PARTS.entries()) {
    advanceFolds(field,part.slot,0,true);
    const p=field.wings[i];
    assert.ok(Math.abs(p.dx)>30);
    for (const u of [.05,.5,.95]) for (const v of [-.45,0,.45]) {
      assert.equal(pickWing(p.x+p.dx*u,p.y+p.dy*u+p.height*v,field),i);
    }
    if (!part.front && part.sheet<BOOK.sheetCount-1) {
      const next=field.wings[i+3];
      const a=p.x+p.dx,b=next.x+next.dx;
      assert.ok((part.side==='L' ? b-a : a-b)>10);
      assert.equal(pickWing((a+b)/2,p.y,field),-1);
      assert.equal(foldArea((a+b)/2,p.y,field,part.slot),'row');
    }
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

import { BOOK, PER_SIGNATURE, SIDES, SPAN, TURNS, folio, position } from './binding';
import { clamp, ease } from './readingMotion';

const N = BOOK.signatures, S = BOOK.sheetCount;
const WINGS_PER_ROW = N*S*2;
const SLOPE = .53, REAR = .62, FRONT = 1.27;
const HINGE_STEP = 42, ROW_STEP = 17;
const OPEN_ANGLE = .59;
export const WAVE = { open: 640, close: 485, delay: .062, lift: 18, space: 15, width: .64 };

// Each pair is an actual bifolium from the A side of the imposition.
// Store pairs together for folding and selection. Drawing order is a
// separate property: both halves of sheet one enclose sheets two to eight.
export function sheetParts() {
  const result = [];
  for (const side of SIDES) for (let q = 0; q < N; q++) {
    const slot = q + (side === 'L' ? 0 : N);
    for (let sheet = 0; sheet < S; sheet++) for (const front of [false,true]) {
      const mate = (side === 'L') === front;
      const leaf = q * PER_SIGNATURE/2 + (mate ? 2*S - 1 - sheet : sheet);
      const page = folio(side,2*leaf + (mate ? 2 : 1));
      const turn = 2*leaf + Number(side === 'R') + Number(mate);
      result.push({ page, turn, side, leaf, width:page.width, mate, front,
        slot, sheet, index:slot*S + sheet });
    }
  }
  return result;
}

export const PARTS = sheetParts();
// Painter's order through the nested section, independent of L/R folios.
export const DRAW_ORDER = PARTS.map((_,rank)=>{
  const k = rank%(2*S);
  return rank-k + (k<S ? 2*k : 2*(2*S-1-k)+1);
});
export const RANK = new Uint16Array(TURNS);
DRAW_ORDER.forEach((i,rank)=>{ RANK[i] = rank; });
export type Part = typeof PARTS[number];
export type Wing = { x:number; y:number; dx:number; dy:number; height:number };
type Region = { left:number; right:number; top:number; bottom:number };

export function wingCenter(part: Part, gap: number) {
  const p = position(part.side,part.leaf,part.mate,gap);
  return (p.start + p.end)/2;
}

export function arrayLayout(width: number, height: number) {
  const pitch = width * .95/N;
  const row = Math.min(height*.34,pitch*2.32);
  const scale = Math.min(pitch/600, row/656);
  const gap = Math.min(width * .008, WAVE.space);
  const expanded = Math.min((width * WAVE.width/S - gap) / (SPAN * Math.cos(OPEN_ANGLE)),row / 558);
  return { width,height,pitch,row,scale,expanded:Math.max(scale,expanded),gap };
}

export type FoldField = ReturnType<typeof createFoldField>;
export function createFoldField(width:number,height:number) {
  const field = {
    grid: arrayLayout(width,height),
    regions: Array.from({length:2*N},()=>({left:0,right:0,top:0,bottom:0} as Region)),
    wings: Array.from({length:TURNS},()=>({x:0,y:0,dx:0,dy:0,height:0} as Wing)),
    // Both volumes share the same opening progress for each signature.
    opening: new Float64Array(N), widths: new Float64Array(N),
    ink: new Float64Array(TURNS),
  };
  projectFolds(field);
  return field;
}

export function wave(sheet:number, amount:number) {
  const delay = WAVE.delay;
  return ease((amount - delay*sheet) / (1 - delay*(S-1)));
}

// Build all hinges in order. Interpolate the gaps between successive
// hinges, never independent page centres which could overtake each other.
// At full extension the gap is measured from cut edge to cut edge.
function projectSlot(field: FoldField, slot:number) {
  const { grid, wings, opening, regions } = field;
  const region = regions[slot];
  region.left = region.top = Infinity;
  region.right = region.bottom = -Infinity;
  const start = slot*S*2;
  const unfolded = grid.expanded * Math.cos(OPEN_ANGLE);
  let x = 0, last = 0;
  for (let j=0;j<S;j++) {
    const i = start + 2*j;
    const u = wave(j,opening[slot]);
    const s = grid.scale + (grid.expanded-grid.scale)*u;
    if (j) {
      const a = (u+last)*.5;
      x += HINGE_STEP * grid.scale * (1-a) + grid.gap*a
        + unfolded * (PARTS[i-2].width*last + PARTS[i+1].width*u);
    }
    const y = (j-(S-1)*.5) * ROW_STEP * grid.scale - grid.scale * WAVE.lift*Math.sin(u*Math.PI);
    last = u;
    for (let k=i; k<i+2; k++) {
      const p = PARTS[k], wing = wings[k];
      const angle = p.front ? FRONT + (Math.PI-OPEN_ANGLE-FRONT)*u : -REAR + (OPEN_ANGLE+REAR)*u;
      wing.x = x;
      wing.y = y;
      wing.dx = Math.cos(angle)*p.width*s;
      wing.dy = Math.sin(angle)*Math.sin(SLOPE)*p.width*s;
      wing.height = BOOK.height*Math.cos(SLOPE)*s;
      region.left = Math.min(region.left,x,x+wing.dx);
      region.right = Math.max(region.right,x,x+wing.dx);
      region.top = Math.min(region.top, y+Math.min(0,wing.dy)-wing.height/2);
      region.bottom = Math.max(region.bottom, y+Math.max(0,wing.dy)+wing.height/2);
    }
  }
  return Math.max(grid.pitch,region.right - region.left + grid.gap);
}

// Reflect the entire second row after packing. Folios, nesting order and
// shared wave timing stay in binding order even as the hinges run right to left.
export function projectFolds(field: FoldField) {
  const { grid:g, wings, regions, widths } = field;
  let extra = 0;
  for (let q=0;q<N;q++) {
    widths[q] = projectSlot(field,q);
    extra += widths[q]-g.pitch;
  }
  const reserve = Math.min(extra,g.pitch*N*.74);
  const unit = g.pitch - reserve/N;
  let cursor = (g.width - g.pitch*N)/2;
  for (let q=0;q<N;q++) {
    const r = regions[q], below = regions[q+N];
    const width = unit + (widths[q]-g.pitch) * (extra>0 ? reserve/extra : 0);
    const scale = Math.min(1, width / widths[q]);
    const x = cursor + width*.5 - scale*(r.right + r.left)*.5;
    const y = g.height*.472 - g.row*.5 - scale*(r.bottom + r.top)*.5;
    for(let i=q*S*2;i<(q+1)*S*2;i++) {
      const p = wings[i], mirror = wings[i+WINGS_PER_ROW];
      p.x = x + p.x*scale;
      p.y = y + p.y*scale;
      p.dx *= scale;
      mirror.x = g.width-p.x;
      mirror.y = p.y+g.row;
      mirror.dx = -p.dx;
      mirror.dy = p.dy *= scale;
      mirror.height = p.height *= scale;
    }
    r.top = y + r.top*scale;
    r.bottom = y + r.bottom*scale;
    below.top = r.top+g.row;
    below.bottom = r.bottom+g.row;
    r.left = cursor;
    cursor += width;
    r.right = cursor;
    below.left = g.width-r.right;
    below.right = g.width-r.left;
  }
}

export function pickWing(x: number,y: number,field: FoldField) {
  for (let rank=DRAW_ORDER.length-1; rank>=0; rank--) {
    const i = DRAW_ORDER[rank];
    const p = field.wings[i];
    if (Math.abs(p.dx)<.05) continue;
    const u = (x-p.x)/p.dx;
    if (u<0 || u>1) continue;
    if (Math.abs(y-p.y-u*p.dy)<=p.height/2) return i;
  }
  return -1;
}

// The region keeps a pair open during a crossing. Only pickWing can select a page.
export function foldArea(x:number,y:number,field: FoldField,slot:number) {
  if (slot<0) return 'outside';
  const q = slot%N, upper = field.regions[q], lower = field.regions[q+N];
  if (y<upper.top-9 || y>lower.bottom+9) return 'outside';
  if (y>upper.bottom+9 && y<lower.top-9) {
    // The paired signatures can now be at opposite ends of the screen.
    return x>=Math.min(upper.left,lower.left) && x<=Math.max(upper.right,lower.right) ? 'between' : 'outside';
  }
  const row = y<=upper.bottom+9 ? upper : lower;
  return x>=row.left && x<=row.right ? 'row' : 'outside';
}

export function isUnfolded(field:FoldField, slot:number) {
  return slot>=0 && field.opening[slot%N]===1;
}

export function advanceFolds(field: FoldField, slot:number, dt:number, reduced:boolean) {
  const signature = slot % N;
  let changed = false;
  for (let i=0;i<field.opening.length;i++) {
    const target = Number(i===signature), current = field.opening[i];
    if (target===current) continue;
    changed = true;
    const step = target ? dt/WAVE.open : -dt/WAVE.close;
    field.opening[i] = reduced ? target : clamp(current + step);
  }
  if (changed) projectFolds(field);
  return changed;
}

export function advanceInk(field:FoldField, hover:number, dt:number, reduced:boolean) {
  // A matching folio sits on the opposite wing of the mirrored sheet.
  const page = PARTS[hover]?.page.page;
  let changed = false;
  for (let i=0;i<field.ink.length;i++) {
    const target = Number(PARTS[i].page.page===page), current = field.ink[i];
    if (target===current) continue;
    changed = true;
    field.ink[i] = reduced ? target : clamp(current + dt/(target ? 162 : -132));
  }
  return changed;
}

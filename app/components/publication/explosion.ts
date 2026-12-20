import * as THREE from 'three';
import { BOOK, LEAVES, PER_SIGNATURE, SIDES, SPAN, TURNS, folio, position } from './binding';
import type { View } from './bookRenderer';

const N = BOOK.signatures, S = BOOK.sheetCount;
const SLOPE = .53, REAR = .62, FRONT = 1.08;
export const SHEETS = N * S * 2;

// Each paper is folded along a vertical hinge. The two directions are
// rotations about that hinge, seen from above at a common elevation.
export function sheetParts() {
  const result = [];
  for (const side of SIDES) for (let q = 0; q < N; q++) {
    const slot = q + (side === 'L' ? 0 : N);
    for (let sheet = 0; sheet < S; sheet++) for (const mate of [false,true]) {
      const leaf = q * S * 2 + (mate ? 2*S - 1 - sheet : sheet);
      const page = folio(side, 2*leaf + (mate ? 2 : 1));
      const turn = 2*leaf + Number(side === 'R') + Number(mate);
      const yaw = mate ? FRONT : REAR;
      result.push({
        page, turn, side, leaf, width: page.width, mate, slot, sheet, index: slot*S + sheet,
        dx: Math.cos(yaw) * page.width,
        dy: (mate ? 1 : -1) * Math.sin(yaw) * Math.sin(SLOPE) * page.width,
      });
    }
  }
  return result;
}
export const PARTS = sheetParts();
export type Part = typeof PARTS[number];

export function arrayLayout(width: number, height: number) {
  const pitch = width * .95 / N;
  const row = Math.min(height * .31,pitch * 2.24);
  const scale = Math.min(pitch / 490, row / 682);
  return { pitch, row, scale, lift: Math.min(58, row * .19), width, height, paperHeight: BOOK.height * Math.cos(SLOPE) * scale };
}
type Layout = ReturnType<typeof arrayLayout>;
export function wingPose(part: Part, grid: Layout, lift: number) {
  const sign = part.side === 'L' ? 1 : -1;
  const { scale, pitch, row, width, height, paperHeight } = grid;
  const x = width/2 + (part.slot % N - (N-1)/2)*pitch + sign*(part.sheet*27-217)*scale;
  const y = height*.47 - sign*row/2 + ((part.sheet-3.5)*17-21)*scale - lift*grid.lift;
  return { x, y, dx: sign*part.dx*scale, dy: part.dy*scale, height: paperHeight };
}

export function pickWing(x: number, y: number, grid: Layout, lifts: Float32Array) {
  // Same projected parallelograms and draw order as the mesh. No oversized
  // rectangular hit areas bridging gaps or picking an occluded page.
  for (let i = PARTS.length - 1; i >= 0; i--) {
    const part = PARTS[i];
    const p = wingPose(part,grid,lifts[part.index]);
    const u = (x-p.x)/p.dx;
    if (u < 0 || u > 1) continue;
    if (Math.abs(y - p.y - u*p.dy) <= p.height/2) return i;
  }
  return -1;
}

export function wave(index: number, hover: number) {
  if (hover === -1) return 0;
  const current = PARTS[hover].index;
  if (Math.floor(index/(N*S)) !== Math.floor(current/(N*S))) return 0;
  const d = Math.abs(index - current);
  return Math.exp(-.098*d*d);
}

export function wingCenter(part: Part, gap: number) {
  const p = position(part.side,part.leaf,part.mate,gap);
  return (p.start + p.end)/2;
}

// All 384 printed wings share a single draw. Their projection and depth
// ordering are explicit, so a pointer can resolve even the small rear wing.
export function createExplosion() {
  const geo = new THREE.PlaneGeometry(1,1);
  const desc = new THREE.InstancedBufferAttribute(new Float32Array(TURNS*4),4);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(TURNS*4),4);
  pose.setUsage(THREE.DynamicDrawUsage);
  // Front to back lets the depth buffer reject covered sheets before
  // sampling their artwork during the first frames of separation.
  PARTS.forEach((p,i) => desc.setXYZW(TURNS-1-i,p.leaf,p.width,p.slot,p.page.local-1));
  geo.setAttribute('leaf',desc);
  geo.setAttribute('wing',pose);
  const u = {
    amount: { value: 0 }, at: { value: 0 }, span: { value: Number(SPAN) }, shade: { value: 1 },
    viewport: { value: new THREE.Vector3() }, chosen: { value: -1 }, highlighted: { value: -1 },
    atlas: { value: null as THREE.Texture | null }, page: { value: null as THREE.Texture | null },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide,
    vertexShader: `
      uniform float at, amount, span, chosen, highlighted;
      uniform vec3 viewport;
      attribute vec4 leaf, wing;
      varying vec2 st, cell;
      varying float pick, mate, sizeMM, hot;
      void main() {
        float i = ${TURNS-1}.-float(gl_InstanceID);
        hot = 1.-step(.5,abs(i-highlighted));
        pick = 1.-step(.5,abs(i-chosen));
        float row = step(${N}.,leaf.z);
        mate = mod(i,2.);
        float signX = 1. - 2.*row;
        float turned = step(2.*leaf.x+row+.5,at);
        float edge = signX*(1.-2.*turned);
        float ux = edge>0. ? uv.x : 1.-uv.x;
        float z = mix(${LEAVES}.-leaf.x,leaf.x+1.,turned) * ${BOOK.caliper};
        vec3 p = vec3(-signX*span*.5+edge*ux*leaf.y, (uv.y-.5)*${BOOK.height}., z);
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(p,1.);
        float along = row>.5 ? 1.-uv.x : uv.x;
        vec2 xy = wing.xy + along*wing.zw + vec2(0.,(.5-uv.y)*viewport.z);
        vec3 slot = vec3(xy.x*2./viewport.x-1.,1.-xy.y*2./viewport.y,.72-1.5*i/${TURNS}.);
        vec3 ndc = mix(clip.xyz / clip.w,slot,amount);
        if (chosen >= 0.) {
          float t = 1.-amount;
          if (pick > .5) {
            float rise = smoothstep(0.,.23,t)*(1.-smoothstep(.23,1.,t));
            slot.y += .31*rise;
            ndc = mix(slot,clip.xyz/clip.w,smoothstep(.12,1.,t));
            ndc.z = -.97;
          } else ndc = t>=.34 ? vec3(2.) : slot;
        }
        gl_Position = vec4(ndc,1.);
        sizeMM = leaf.y;
        cell = vec2(leaf.w,leaf.z);
        st = uv;
      }`,
    fragmentShader: `
      uniform float shade, amount, chosen;
      uniform sampler2D atlas, page;
      varying vec2 st, cell;
      varying float pick, mate, sizeMM, hot;
      void main(){
        float t = 1.-amount;
        vec2 p = (cell+vec2(st.x,1.-st.y))/vec2(${PER_SIGNATURE}.,${2*N}.);
        vec3 ink = pick>.5 ? texture2D(page,st).rgb : texture2D(atlas,vec2(p.x,1.-p.y)).rgb;
        vec2 d = min(st,1.-st)/max(fwidth(st),vec2(.000001));
        float border = 1.-smoothstep(.18,1.18,min(d.x,d.y));
        float crease = exp(-min(st.x,1.-st.x)*sizeMM/18.);
        float depth = (.125-.084*mate) + .12*crease;
        float edge = max((.5+.44*hot)*border,depth*shade*(1.-hot));
        float strength = pick>.5 ? 1.-smoothstep(.22,.92,t) : amount;
        vec3 color = ink*(1.-edge*strength);
        if (chosen>=0. && pick<.5) color = mix(color,vec3(1.),smoothstep(.01,.34,t));
        gl_FragColor = vec4(color,1.);
      }`,
  });
  const mesh = new THREE.InstancedMesh(geo,material,TURNS);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  function update(view: View, atlas: THREE.Texture, chosen: THREE.Texture) {
    const grid = arrayLayout(view.width,view.height);
    for (let i=0;i<PARTS.length;i++) {
      const part = PARTS[i];
      const p = wingPose(part,grid,view.lifts[part.index]);
      pose.setXYZW(TURNS-1-i,p.x,p.y,p.dx,p.dy);
    }
    pose.needsUpdate = true;
    u.atlas.value = atlas;
    u.page.value = chosen;
    u.viewport.value.set(view.width,view.height,grid.paperHeight);
    u.at.value = Math.round(view.at);
    u.span.value = SPAN + view.gap;
    u.shade.value = view.shade;
    u.amount.value = view.explosion;
    u.chosen.value = view.selected;
    u.highlighted.value = view.highlight;
  }
  return { mesh, update, dispose() { geo.dispose(); material.dispose(); mesh.dispose(); } };
}

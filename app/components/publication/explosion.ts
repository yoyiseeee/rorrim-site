import * as THREE from 'three';
import { BOOK, LEAVES, PER_SIGNATURE, SIDES, SPAN, TURNS, folio } from './binding';
import type { View } from './bookRenderer';

const N = BOOK.signatures;
const ROWS = SIDES.length;
const DEPTH = LEAVES * BOOK.caliper;

// A column is a signature, a row is a volume. All offsets are screen-space
// distances at 1×. Pointer picking uses this same layout at the user's zoom.
export function arrayLayout(width: number, height: number) {
  const pitch = width * 0.967 / N;
  const row = height * 0.438;
  const scale = Math.min(pitch / 144, row / 458);
  return { pitch, row, scale, lift: Math.min(42, row * 0.083), y: -height * 0.028 };
}

export function pickSignature(x: number, y: number, w: number, h: number, zoom: number, current: number) {
  const grid = arrayLayout(w, h);
  const wx = (x - w / 2) / zoom, wy = (y - h / 2 - grid.y) / zoom;
  const col = Math.floor(wx / grid.pitch + N / 2);
  if (col < 0 || col >= N || Math.abs(wx - (col - (N - 1) / 2) * grid.pitch) > grid.scale * 72) return -1;
  for (let r = 0; r < ROWS; r++) {
    const slot = r * N + col;
    const d = wy - (r - 0.5) * grid.row;
    if (d >= -204 * grid.scale - (current === slot ? grid.lift : 0) && d <= 204 * grid.scale) return slot;
  }
  return -1;
}

// Keep an explicit half-sheet for each physical leaf. The two halves on
// one folded sheet have a common pivot and the same sheet displacement.
export function sheetParts() {
  const parts = [];
  for (const side of SIDES) {
    for (let i = 0; i < LEAVES; i++) {
      const page = folio(side, 2 * i + 1);
      parts.push({
        side, leaf: i, width: page.width, mate: page.local > PER_SIGNATURE / 2,
        slot: (side === 'R' ? N : 0) + page.signature - 1, sheet: page.sheet - 1,
      });
    }
  }
  return parts;
}

export function createExplosion() {
  const geo = new THREE.PlaneGeometry(1, 1, 22, 1);
  const leaves = new THREE.InstancedBufferAttribute(new Float32Array(TURNS * 4), 4);
  for (const [i, p] of sheetParts().entries()) {
    leaves.setXYZW(i, p.leaf, p.width, p.slot, p.sheet);
  }
  geo.setAttribute('leaf', leaves);
  const u = {
    travel: { value: 0 }, at: { value: 0 }, span: { value: SPAN }, shade: { value: 1 },
    arrayPitch: { value: new THREE.Vector4() }, lift: { value: new Float32Array(ROWS * N) },
    atlas: { value: null as THREE.CanvasTexture | null },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide,
    vertexShader: `
      uniform float at, travel, span;
      uniform vec4 arrayPitch;
      uniform float lift[${N * ROWS}];
      attribute vec4 leaf;
      varying vec2 st, cell;
      varying float dir, fold, sizeMM, level;
      const float pi = 3.141592654;
      void main(){
        float idx = leaf.x, slot = leaf.z, sheet = leaf.w;
        float col = mod(slot,${N}.), row = floor(slot/${N}.);
        float local = mod(idx, ${PER_SIGNATURE / 2}.);
        dir = 1. - 2.*row;
        float turned = step(2.*idx+row+.5, at);
        float mate = step(${BOOK.sheetCount}.,local);
        float delay = col * .009 + sheet * .006;
        float t = smoothstep(delay, .86 + delay, travel);
        float open = smoothstep(.1,1.,t);
        float theta = pi * mix(turned, mate, open);
        float depth = mix(${LEAVES}. - idx, idx + 1., turned) * ${BOOK.caliper};
        float n = mix(${LEAVES}. - floor((at + 1.-row)*.5),floor((at + 1.-row)*.5),turned);
        float amount = uv.x * leaf.y;
        depth += max(0., ${DEPTH} - 2.*n*${BOOK.caliper}) * (1.-smoothstep(0.,88.,amount));
        level = sheet / ${BOOK.sheetCount - 1}.;
        float layer = (level-.5)*87.;
        vec3 p = vec3(dir*amount*cos(theta), (uv.y-.5)*${BOOK.height}.,
          mix(depth,layer + ${DEPTH / 2}, t) + amount*sin(theta));
        // Rotate each unfolded signature locally about its spine. A small
        // pitch reveals the alternating fore-edges of all eight sheets.
        // Once the binding is free, gently fan the offset sheets towards
        // their centres so one long fore-edge doesn't hide the next short one.
        float offset = dir * (1. - 2.*mod(sheet,2.));
        p.x += dir * offset * 94. * open;
        float turn = dir * mix(0., 1.47, t);
        float tilt = -.212 * t;
        float z = p.z-${DEPTH / 2};
        p.xz = vec2(p.x*cos(turn) + z*sin(turn), -p.x*sin(turn) + z*cos(turn));
        p.yz = vec2(p.y*cos(tilt)-p.z*sin(tilt),p.y*sin(tilt)+p.z*cos(tilt));
        p.y += t*((level-.5)*20. + offset*7.);
        p.x -= dir * span*.5 * (1.-t);
        p.z += ${DEPTH / 2};
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(p,1.);
        clip.xy += t * clip.w * vec2((col-${(N - 1) / 2})*arrayPitch.x,
          (.5-row)*arrayPitch.y + arrayPitch.z + lift[int(slot)]*arrayPitch.w);
        gl_Position = clip;
        st = uv;
        cell = vec2(local*2.,slot);
        sizeMM = leaf.y;
        fold = t;
      }`,
    fragmentShader: `
      uniform float shade;
      uniform sampler2D atlas;
      varying vec2 st, cell;
      varying float dir, fold, sizeMM, level;
      void main() {
        bool verso = gl_FrontFacing != (dir>0.);
        vec2 uv = vec2(gl_FrontFacing ? st.x : 1.-st.x,st.y);
        vec2 sampleAt = (cell + vec2(verso ? 1. : 0., 0.) + vec2(uv.x,1.-uv.y))
                      / vec2(${PER_SIGNATURE}.,${N * ROWS}.);
        vec3 ink = texture2D(atlas,vec2(sampleAt.x,1.-sampleAt.y)).rgb;
        float gutter = st.x * sizeMM;
        float d = min((1.-st.x)*sizeMM, min(st.y,1.-st.y)*${BOOK.height}.);
        float ruled = .48*(1.-smoothstep(.08,.97,d / max(fwidth(d),.01)));
        float tone = .994 - .14*exp(-gutter/4.4) - .08*exp(-gutter/.8);
        tone -= fold * (.022 + .075*(1.-level) + .12 * exp(-d/6.));
        tone -= mix(.12*exp(-d/.4),ruled,fold);
        gl_FragColor = vec4(ink * mix(1.-.38*ruled*fold,tone,shade),1.);
      }`,
  });
  const mesh = new THREE.InstancedMesh(geo, material, TURNS);
  mesh.frustumCulled = false;
  mesh.visible = false;
  function update(view: View, atlas: THREE.CanvasTexture) {
    u.atlas.value = atlas;
    const { width, height, zoom } = view;
    const grid = arrayLayout(width, height);
    u.arrayPitch.value.set(2 * grid.pitch * zoom / width, 2 * grid.row * zoom / height,
      -2 * grid.y / height, 2 * grid.lift * zoom / height);
    u.at.value = Math.round(view.at);
    u.span.value = SPAN + view.gap;
    u.shade.value = view.shade;
    u.travel.value = view.explosion;
    u.lift.value.set(view.lifts);
  }
  return { mesh, update, dispose() { geo.dispose(); material.dispose(); mesh.dispose(); } };
}

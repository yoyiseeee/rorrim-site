import * as THREE from 'three';
import { BOOK } from './binding';

// The first 88 mm can drape at the gutter. The final 12 mm of even the
// shortest leaf remain flat, preserving the precise fore-edge reveals.
const gutter = `
  float profile(float distanceMM) {
    return 1. - smoothstep(0.,88.,distanceMM);
  }
`;

// Neutral greys only. Edge occlusion follows the actual outlines and heights
// of adjacent pages. No light rig, ambient map or frame-by-frame shadow pass.
export function cutEdges() {
  return new THREE.ShaderMaterial({
    vertexShader: `
      ${gutter}
      attribute vec2 binding;
      varying vec3 edge;
      varying vec2 paper;
      void main(){
        edge = normal;
        paper = vec2(position.z,instanceMatrix[3].z);
        vec4 p = instanceMatrix * vec4(position,1.);
        p.z += binding.y * profile(abs(p.x-binding.x));
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 edge;
      varying vec2 paper;
      void main(){
        float idx = floor(paper.y / ${BOOK.caliper});
        float quire = 1. - step(.5,mod(idx,16.));
        float fibre = fract(sin(idx*43.253)*345.29);
        float value = .88 - .046 * abs(edge.y) - fibre * .105;
        value -= (.105 + quire * .15) * smoothstep(.06,.49,abs(paper.x));
        value -= quire * .12;
        gl_FragColor = vec4(vec3(value),1.);
      }`,
  });
}

export function paperMaterial(layers: THREE.Vector3[], moving: THREE.Vector4) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      front: { value: null }, back: { value: null }, layers: { value: layers }, moving: { value: moving },
      sizeMM: { value: 300 }, direction: { value: 1 }, turn: { value: -1 }, underside: { value: 0 }, rise: { value: 0 },
    },
    vertexShader: `
      ${gutter}
      uniform float sizeMM, rise;
      varying vec2 st;
      varying vec3 pt;
      void main() {
        st = uv;
        pt = position;
        vec3 surface = position;
        surface.z += rise * profile(uv.x * sizeMM);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(surface,1.);
      }`,
    fragmentShader: `
      uniform sampler2D front, back;
      uniform vec3 layers[8];
      uniform vec4 moving;
      uniform float sizeMM, direction, turn, underside, rise;
      varying vec2 st;
      varying vec3 pt;
      void main() {
        float u = direction > 0. ? st.x : 1.-st.x;
        bool flip = turn >= 0. && (gl_FrontFacing != (direction > 0.));
        float ink = flip ? texture2D(back, vec2(1.-u, st.y)).r : texture2D(front, vec2(u, st.y)).r;
        float x = st.x * sizeMM;
        float d = min(min(x,sizeMM-x),150.-abs(pt.y));
        float ao = 0.;
        if (turn < 0.) {
          for (int i=0; i<8; i++) {
            vec3 s = layers[i];
            float above = s.z - pt.z;
            if (above < .055 || underside > .5) continue;
            float edge = max(s.x-pt.x,pt.x-s.y);
            if (edge < 0.) continue;
            float strength = .17 + .095 * exp(-above * 1.7);
            ao = max(ao, strength * exp(-edge / (1.6 + min(4., above*.22))));
          }
          if (moving.w > 0. && underside < .5) {
            float dx = max(max(moving.x-pt.x,pt.x-moving.y),0.);
            ao += moving.w * exp(-dx/(2. + moving.z*.12));
          }
        } else {
          float amount = sin(turn * 3.141593);
          ao = amount*(.026 + .088*pow(st.x,2.) + .034*cos(st.x * 5.5 + turn*3.));
        }
        float spine = .12*exp(-x/4.4) + .11*exp(-x/.7);
        spine += .048 * (rise / 28.) * exp(-pow(abs(x-36.)/19.,2.));
        float edge = .122 * exp(-max(d,0.)/.38);
        float grain = fract(sin(dot(floor(pt.xy * 4.), vec2(73.12, 92.31))) * 1453.23);
        float paper = .994 - .009*grain - ao - spine - edge;
        gl_FragColor = vec4(vec3(paper * ink),1.);
      }`,
  });
}

export function contactShadow() {
  return new THREE.ShaderMaterial({
    depthWrite: false, transparent: true, side: THREE.DoubleSide,
    uniforms: { dimensions: { value: new THREE.Vector2() } },
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform vec2 dimensions;
      void main(){
        vec2 span = vec2(dimensions.x,300.);
        vec2 xy = abs((st-.5)*(span+80.) + vec2(0.,1.8)) - span*.5;
        float d = length(max(xy,0.));
        float a = .21*exp(-d/2.5) + (.07 + dimensions.y * .09)*exp(-d/10.);
        gl_FragColor=vec4(vec3(0.),a);
      }`,
  });
}

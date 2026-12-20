import * as THREE from 'three';
import { BOOK, PER_SIGNATURE } from './binding';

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
    uniforms: { shade: { value: 1 } },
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
      uniform float shade;
      varying vec3 edge;
      varying vec2 paper;
      void main(){
        float idx = floor(paper.y / ${BOOK.caliper});
        float quire = 1. - step(.5,mod(idx,16.));
        float fibre = fract(sin(idx*43.253)*345.29);
        float value = .88 - .046 * abs(edge.y) - fibre * .105;
        value -= (.105 + quire * .15) * smoothstep(.06,.49,abs(paper.x));
        value -= quire * .12;
        gl_FragColor = vec4(vec3(mix(.98,value,shade)),1.);
      }`,
  });
}

export function paperMaterial(layers: THREE.Vector3[], moving: THREE.Vector4, contact: THREE.Vector4) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      front: { value: null }, back: { value: null }, layers: { value: layers }, moving: { value: moving },
      shade: { value: 1 },
      contact: { value: contact },
      cell: { value: new THREE.Vector2(-1, -1) },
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
      uniform vec2 cell;
      uniform vec3 layers[8];
      uniform vec4 moving, contact;
      uniform float sizeMM, direction, turn, underside, rise, shade;
      varying vec2 st;
      varying vec3 pt;
      float occlusion(vec3 s) {
        float above = s.z - pt.z;
        float edge = max(s.x-pt.x,pt.x-s.y);
        if (above < .055 || edge < 0.) return 0.;
        float strength = .17 + .095 * exp(-above * 1.7);
        return strength * exp(-edge / (1.6 + min(4., above*.22)));
      }
      void main() {
        float u = direction > 0. ? st.x : 1.-st.x;
        bool flip = turn >= 0. && (gl_FrontFacing != (direction > 0.));
        vec2 tex = vec2(flip ? 1.-u : u, st.y);
        if (cell.x >= 0.) {
          vec2 sampleAt = (cell + vec2(flip ? 1. : 0., 0.) + vec2(tex.x,1.-tex.y))
                        / vec2(${PER_SIGNATURE}.,${BOOK.signatures * 2}.);
          tex = vec2(sampleAt.x, 1.-sampleAt.y);
        }
        vec3 ink = flip ? texture2D(back,tex).rgb : texture2D(front,tex).rgb;
        float x = st.x * sizeMM;
        float d = min(min(x,sizeMM-x),150.-abs(pt.y));
        float ao = 0.;
        float amount = turn < 0. ? 0. : sin(turn * 3.141593);
        if (underside < .5 && shade > 0. && amount < .2) {
          for (int i=0; i<8; i++) ao = max(ao,occlusion(layers[i]));
          if (turn < 0. && contact.w > 0.) ao = max(ao, contact.w * occlusion(contact.xyz));
          ao *= 1. - smoothstep(0.,.2,amount);
          if (moving.w > 0. && turn < 0.) {
            float dx = max(max(moving.x-pt.x,pt.x-moving.y),0.);
            ao += moving.w * exp(-dx/(2. + moving.z*.12));
          }
        }
        ao += amount*(.026 + .088*pow(st.x,2.) + .034*cos(st.x * 5.5 + turn*3.));
        float spine = .12*exp(-x/4.4) + .11*exp(-x/.7);
        spine += .048 * (rise / 28.) * exp(-pow(abs(x-36.)/19.,2.));
        float edge = .122 * exp(-max(d,0.)/.38);
        float grain = fract(sin(dot(floor(pt.xy * 4.), vec2(73.12, 92.31))) * 1453.23);
        float paper = .994 - .009*grain - ao - spine - edge;
        gl_FragColor = vec4(mix(1.,paper,shade) * ink,1.);
      }`,
  });
}

export function contactShadow(projection: THREE.Vector4) {
  return new THREE.ShaderMaterial({
    depthWrite: false, transparent: true, side: THREE.DoubleSide,
    uniforms: {
      spans: { value: [new THREE.Vector2(),new THREE.Vector2()] },
      airborne: { value: projection }, shade: { value: 1 },
    },
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform vec2 spans[2];
      uniform vec4 airborne;
      uniform float shade;
      float contact(vec2 pos, float start, float end, float height) {
        if (start >= end) return 0.;
        vec2 xy = abs(pos - vec2((start+end)*.5,-1.4)) - vec2((end-start)*.5,150.);
        float d = length(max(xy,0.));
        float falloff = .18*exp(-d/(2.8+height*.12)) + .105*exp(-d/(10.+height*.17));
        return falloff * exp(-height/45.);
      }
      void main(){
        vec2 pos = (st-.5)*vec2(1300.,380.);
        float a = 0.;
        for (int i=0; i<2; i++) a = max(a,contact(pos,spans[i].x,spans[i].y,0.));
        float edge = mix(airborne.y,airborne.z,clamp(.5-pos.y/300.,0.,1.));
        a = max(a,contact(pos,min(airborne.x,edge),max(airborne.x,edge),airborne.w));
        gl_FragColor=vec4(vec3(0.),a*shade);
      }`,
  });
}

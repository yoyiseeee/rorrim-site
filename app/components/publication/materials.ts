import * as THREE from 'three';
import { BOOK, PER_SIGNATURE } from './binding';
import { STRIP_WIDTH } from './paperTexture';

// Evaluate cover, underside and cut edges on the same 5 mm stations.
// Beyond the 100 mm fore-edge only the long leaves support the outer wing.
const gutter = `
  float foldHeight(float z, float x, float rise, float wing) {
    float shoulder = mix(88., 146. + rise*2.1, wing);
    float support = 1. - smoothstep(0., shoulder, x);
    float taper = 1. - .5*wing*smoothstep(100., 281., x);
    return z*taper + rise*support;
  }
  float drape(float z, float x, float rise, float wing) {
    float a = floor(x*.2)*5.;
    return mix(foldHeight(z,a,rise,wing),foldHeight(z,a+5.,rise,wing),(x-a)*.2);
  }
`;

export function cutEdges() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { shade: { value: 1 }, detail: { value: 0 } },
    vertexShader: `
      ${gutter}
      attribute vec3 binding;
      varying float indexMM, head;
      void main(){
        vec4 p = instanceMatrix * vec4(position,1.);
        indexMM = p.z;
        head = abs(normal.y);
        p.z = drape(p.z,abs(p.x-binding.x),binding.y,binding.z);
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: `
      uniform float shade, detail;
      varying float indexMM, head;
      float stroke(float coord) {
        float width = max(.001,fwidth(coord));
        float dist = abs(fract(coord+.5)-.5);
        return (1.-smoothstep(.02,.07+width*.66,dist))*(1.-smoothstep(.65,1.35,width));
      }
      void main(){
        float leaf = indexMM / ${BOOK.caliper};
        float block = leaf / ${PER_SIGNATURE / 2}.;
        float value = .92 - .046*head - .035*fract(block);
        value -= .31*stroke(block) + .15*detail*stroke(leaf);
        gl_FragColor = vec4(vec3(mix(.99,value,shade)),1.);
      }`,
  });
}

export function paperMaterial(layers: THREE.Vector3[], moving: THREE.Vector4, contact: THREE.Vector4) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      front: { value: null }, back: { value: null }, layers: { value: layers }, moving: { value: moving },
      shade: { value: 1 }, reveal: { value: 1 },
      contact: { value: contact },
      cell: { value: -1 },
      sizeMM: { value: 300 }, direction: { value: 1 }, turn: { value: -1 }, underside: { value: 0 }, rise: { value: 0 }, wing: { value: 0 },
    },
    vertexShader: `
      ${gutter}
      uniform float sizeMM, rise, wing;
      varying vec2 st;
      varying vec3 pt;
      void main() {
        st = uv;
        pt = position;
        vec3 surface = position;
        surface.z = drape(surface.z, uv.x * sizeMM, rise, wing);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(surface,1.);
      }`,
    fragmentShader: `
      uniform sampler2D front, back;
      uniform float cell;
      uniform vec3 layers[8];
      uniform vec4 moving, contact;
      uniform float sizeMM, direction, turn, underside, rise, shade, reveal;
      varying vec2 st;
      varying vec3 pt;
      float occlusion(vec3 s) {
        float above = s.z - pt.z;
        float edge = max(s.x-pt.x,pt.x-s.y);
        if (above < .055 || edge < 0. || edge > 32.) return 0.;
        float strength = .17 + .095 * exp(-above * 1.7);
        return strength * exp(-edge / (1.6 + min(4., above*.22)));
      }
      void main() {
        float u = direction > 0. ? st.x : 1.-st.x;
        bool flip = turn >= 0. && (gl_FrontFacing != (direction > 0.));
        vec2 tex = vec2(flip ? 1.-u : u, st.y);
        if (cell >= 0.) {
          tex.x = (cell + (flip ? 1. : 0.) + clamp(tex.x,.0078125,.9921875)) / ${STRIP_WIDTH}.;
        }
        vec3 ink = flip ? texture2D(back,tex).rgb : texture2D(front,tex).rgb;
        if (shade <= 0.) {
          gl_FragColor = vec4(mix(vec3(1.),ink,reveal),1.);
          return;
        }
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
        gl_FragColor = vec4(mix(vec3(1.),mix(1.,paper,shade) * ink,reveal),1.);
      }`,
  });
}

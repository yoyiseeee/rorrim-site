import * as THREE from 'three';
import { BOOK, LEAVES, SPAN, TURNS, type Folio } from './binding';
import { STRIP_WIDTH } from './paperTexture';
import { PARTS, RANK } from './foldLayout';
import { ease } from './readingMotion';
import type { View } from './bookRenderer';

// A single draw, submitted front to back. Geometry, hit testing and depth
// all use exactly the same projected wing positions and nesting order.
export function createExplosion() {
  const geo = new THREE.PlaneGeometry(1,1);
  const desc = new THREE.InstancedBufferAttribute(new Float32Array(TURNS*4),4);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(TURNS*4),4);
  const state = new THREE.InstancedBufferAttribute(new Float32Array(TURNS*3),3);
  pose.setUsage(THREE.DynamicDrawUsage);
  state.setUsage(THREE.DynamicDrawUsage);
  PARTS.forEach((p,i) => desc.setXYZW(TURNS-1-RANK[i],p.leaf,p.width,p.slot,-1));
  geo.setAttribute('leaf',desc);
  geo.setAttribute('wing',pose);
  geo.setAttribute('sheet',state);
  const u = {
    amount: { value: 0 }, at: { value: 0 }, span: { value: Number(SPAN) },
    viewport: { value: new THREE.Vector3() }, chosen: { value: -1 },
    atlas: { value: null as THREE.Texture | null }, page: { value: null as THREE.Texture | null },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide,
    vertexShader: `
      uniform float at, amount, span, chosen;
      uniform vec3 viewport;
      attribute vec4 leaf, wing;
      attribute vec3 sheet;
      varying vec2 st;
      varying float cell;
      varying float pick, along, fill, crease;
      void main() {
        float i = ${TURNS-1}.-float(gl_InstanceID);
        pick = 1.-step(.5,abs(i-chosen));
        float row = step(${BOOK.signatures}.,leaf.z);
        float signX = 1. - 2.*row;
        float turned = step(2.*leaf.x+row+.5,at);
        float edge = signX*(1.-2.*turned);
        float ux = edge>0. ? uv.x : 1.-uv.x;
        float z = mix(${LEAVES}.-leaf.x,leaf.x+1.,turned) * ${BOOK.caliper};
        vec3 p = vec3(-signX*span*.5+edge*ux*leaf.y, (uv.y-.5)*${BOOK.height}., z);
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(p,1.);
        along = wing.z<0. ? 1.-uv.x : uv.x;
        vec2 xy = wing.xy + along*wing.zw + vec2(0.,(.5-uv.y)*sheet.x);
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
        fill = sheet.y;
        crease = sheet.z;
        cell = leaf.w;
        st = uv;
      }`,
    fragmentShader: `
      uniform float amount, chosen;
      uniform vec3 viewport;
      uniform sampler2D atlas, page;
      varying vec2 st;
      varying float cell;
      varying float pick, along, fill, crease;
      void main(){
        float t = 1.-amount;
        // Use the screen-normal distance to a sloping cut. A shared crease
        // receives half a stroke on either side once both wings are open.
        float px = max(.000001,length(vec2(dFdx(along),dFdy(along))));
        float py = max(.000001,length(vec2(dFdx(st.y),dFdy(st.y))));
        float d = min(min(st.y,1.-st.y)/py, (1.-along)/px) - viewport.z;
        d = min(d,along/px - crease*viewport.z);
        float white = smoothstep(-.55,.55,d);
        float wipe = mix(-px,1.+px,fill);
        if (pick>.5) wipe -= 1.05*smoothstep(.08,.52,t);
        white *= smoothstep(wipe-.5*px,wipe+.5*px,along);
        float reveal = pick>.5 ? smoothstep(.16,.88,t) : smoothstep(.43,1.,t);
        vec3 color = vec3(white);
        if (reveal>0.) {
          vec2 p = vec2((cell + clamp(st.x,.0078125,.9921875)) / ${STRIP_WIDTH}., st.y);
          vec3 ink = pick>.5 ? texture2D(page,st).rgb : cell<0. ? vec3(1.) : texture2D(atlas,p).rgb;
          color = mix(color,ink,reveal);
        }
        if (chosen>=0. && pick<.5) color = mix(color,vec3(1.),smoothstep(.01,.34,t));
        gl_FragColor = vec4(color,1.);
      }`,
  });
  const mesh = new THREE.InstancedMesh(geo,material,TURNS);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  let previous: Folio[] | undefined;
  function update(view: View, atlas: THREE.Texture, spread: Folio[], chosen: THREE.Texture, pixelRatio: number) {
    if (spread !== previous) {
      previous = spread;
      PARTS.forEach((part,i) => desc.setW(TURNS-1-RANK[i],
        spread.findIndex(p => p.side === part.side && p.leaf === part.leaf)));
      desc.needsUpdate = true;
    }
    const { wings, ink } = view.folds;
    for (let i=0;i<PARTS.length;i++) {
      const p = wings[i];
      const shared = p.dx*wings[i^1].dx<0;
      pose.setXYZW(TURNS-1-RANK[i],p.x,p.y,p.dx,p.dy);
      state.setXYZ(TURNS-1-RANK[i],p.height,ease(ink[i]),shared ? .5 : 1);
    }
    pose.needsUpdate = state.needsUpdate = true;
    u.atlas.value = atlas;
    u.page.value = chosen;
    u.viewport.value.set(view.width,view.height,pixelRatio);
    u.at.value = Math.round(view.at);
    u.span.value = SPAN + view.gap;
    u.amount.value = view.explosion;
    u.chosen.value = view.selected>=0 ? RANK[view.selected] : -1;
  }
  return { mesh, update, dispose() { geo.dispose(); material.dispose(); mesh.dispose(); } };
}

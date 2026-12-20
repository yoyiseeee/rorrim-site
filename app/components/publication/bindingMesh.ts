import * as THREE from 'three';
import { BOOK, LEAVES, PER_SIGNATURE, SPAN, leafWidth, position } from './binding';
import { cutEdges } from './materials';
import { hingeRise, type Block } from './paper';

const THICKNESS = BOOK.caliper;
const PITCH = PER_SIGNATURE / 2 * THICKNESS;
export const STATIONS = [-131, -81, -27, 27, 81, 131];

// Close the tall and the projecting part of a stack independently. The
// projection is bounded by the first and last *long* leaf in that block.
export function sectionCuts(block: Block) {
  const { from, to, turned, side } = block;
  const bottom = (i: number) => turned ? i : LEAVES - 1 - i;
  const slab = (a: number, b: number, start: number, width: number) => ({
    low: Math.min(bottom(a),bottom(b)) * THICKNESS,
    high: (Math.max(bottom(a),bottom(b)) + 1) * THICKNESS,
    start, width,
  });
  const cuts = [slab(from, to - 1, 0, BOOK.short)];
  const first = from + Number(leafWidth(side, from) === BOOK.short);
  const last = to - 1 - Number(leafWidth(side, to - 1) === BOOK.short);
  if (first <= last) cuts.push(slab(first,last,BOOK.short,BOOK.long-BOOK.short));
  return cuts;
}

function sewing() {
  // One chain link comes out of a hole, hooks under the previous loop,
  // and passes back into its signature. Positive X is outside the fold.
  const path = [
    [-.22,0,0],[.69,-.3,-.12],[1.35,-.61,-.62],[1.49,-.48,-1.44],
    [1.11,.01,-2.16],[1.05,.49,-1.58],[1.53,.55,-.78],[1.19,.20,-.29],[-.22,0,0],
  ].map(([x,y,z]) => new THREE.Vector3(x,y,z * PITCH / 2.12));
  const thread = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),22,.215,6,false);
  const cord = new THREE.InstancedMesh(thread,new THREE.MeshBasicMaterial({ color: 0x45423e }),
    2 * STATIONS.length * BOOK.signatures);
  const fold = new THREE.CylinderGeometry(1,1,BOOK.height,16);
  const rolls = new THREE.InstancedMesh(fold,new THREE.ShaderMaterial({
    vertexShader: `
      varying float curvature;
      void main() {
        curvature = abs(normal.z);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying float curvature;
      void main() { gl_FragColor = vec4(vec3(.975-.36*curvature*curvature),1.); }`,
  }),2 * BOOK.signatures);
  const matrix = new THREE.Matrix4();
  const meshes = [rolls,cord];
  for (const mesh of meshes) mesh.frustumCulled = false;
  function update(blocks: Block[], gap: number) {
    cord.count = rolls.count = 0;
    for (const b of blocks) {
      const length = b.to - b.from;
      if (length <= LEAVES / 2) continue;
      const dir = (b.side === 'L' ? -1 : 1) * (b.turned ? -1 : 1);
      const x = (b.side === 'L' ? -1 : 1) * (SPAN+gap)/2;
      const visible = (length * 2 - LEAVES) * THICKNESS;
      for (let i = 0; i < BOOK.signatures && i * PITCH < visible - .001; i++) {
        const h = Math.min(PITCH,visible-i*PITCH);
        const z = i*PITCH+h/2;
        matrix.makeScale(.81,1,h/2).setPosition(x,0,z);
        rolls.setMatrixAt(rolls.count++,matrix);
        if (!i || h < .56) continue;
        for (const y of STATIONS) {
          matrix.makeRotationZ(dir > 0 ? 0 : Math.PI);
          matrix.setPosition(x,y,z);
          cord.setMatrixAt(cord.count++,matrix);
        }
      }
    }
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  }
  return { meshes, update };
}

export function createBinding(model: THREE.Group) {
  // Head, tail, spine and fore-edge form a continuous shell. The printed
  // surfaces close its top and bottom using the same height function.
  const geometry = new THREE.BoxGeometry(1,1,1,40);
  geometry.setDrawRange(0,geometry.groups[4].start);
  const bindings = new THREE.InstancedBufferAttribute(new Float32Array(8 * 3),3);
  geometry.setAttribute('binding',bindings);
  const edges = new THREE.InstancedMesh(geometry,cutEdges(),8);
  const matrix = new THREE.Matrix4();
  edges.frustumCulled = false;
  const sewn = sewing();
  const meshes = [edges,...sewn.meshes];
  model.add(...meshes);
  let last = '';
  return {
    update(blocks: Block[], gap: number, shade: number, scale: number, focus: number) {
      for (const mesh of meshes) mesh.visible = focus < 1;
      if (focus === 1) return;
      edges.material.uniforms.shade.value = shade;
      edges.material.uniforms.detail.value = THREE.MathUtils.smoothstep(scale,3.8,7.2);
      const key = gap + '/' + blocks.map(b => [b.side,Number(b.turned),b.from,b.to].join('')).join('/');
      if (last === key) return;
      last = key;
      edges.count = 0;
      for (const b of blocks) {
        const { spine, edge } = position(b.side,b.from,b.turned,gap);
        const sign = Math.sign(edge-spine);
        for (const cut of sectionCuts(b)) {
          matrix.makeScale(cut.width,BOOK.height,cut.high-cut.low);
          matrix.setPosition(spine+sign*(cut.start+cut.width/2),0,(cut.high+cut.low)/2);
          bindings.setXYZ(edges.count,spine,hingeRise(b.to-b.from),Number(b.turned));
          edges.setMatrixAt(edges.count++,matrix);
        }
      }
      bindings.needsUpdate = true;
      edges.instanceMatrix.needsUpdate = true;
      sewn.update(blocks,gap);
    },
    dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
    },
  };
}

import * as THREE from 'three';
import { BOOK, LEAVES, TURNS, folio, position } from './binding';
import type { Journey } from './journey';
import { bend, COLUMNS, ROWS, stacks, hingeRise } from './paper';
import { textureCache, type PaperStyle } from './paperTexture';
import { contactShadow, cutEdges, paperMaterial } from './materials';

export type View = PaperStyle & {
  width: number; height: number; at: number; band: number; gap: number;
  pitch: number; yaw: number; scale: number; panX: number; panY: number;
};

export function createBookRenderer(canvas: HTMLCanvasElement, run: Journey, context: WebGL2RenderingContext) {
  // A dev remount can reuse the context after a canvas texture upload.
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 100, 1900);
  camera.position.z = 1000;
  const scene = new THREE.Scene();
  const model = new THREE.Group();
  scene.add(model);
  const cuts = new THREE.BoxGeometry(1, 1, 1, COLUMNS);
  // Only submit the four cut edges. Rasterizing all hidden front and back
  // faces of 384 leaves would swamp slower GPUs even if later discarded.
  cuts.setDrawRange(0, cuts.groups[4].start);
  const bindings = new THREE.InstancedBufferAttribute(new Float32Array(TURNS * 2), 2);
  cuts.setAttribute('binding', bindings);
  const edges = new THREE.InstancedMesh(cuts, cutEdges(), TURNS);
  edges.frustumCulled = false;
  model.add(edges);
  const textures = textureCache(run);
  const layers = Array.from({ length: 8 }, () => new THREE.Vector3());
  const moving = new THREE.Vector4();
  const matrix = new THREE.Matrix4();
  const shadowMaterial = contactShadow();
  const shadows = Array.from({ length: 4 }, () => {
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(), shadowMaterial.clone());
    model.add(shadow);
    return shadow;
  });
  shadowMaterial.dispose();

  const papers: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  function surface(i: number) {
    if (!papers[i]) {
      const geo = new THREE.PlaneGeometry(1, 1, COLUMNS, ROWS);
      (geo.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      const paper = new THREE.Mesh(geo, paperMaterial(layers, moving));
      paper.frustumCulled = false;
      papers.push(paper);
      model.add(paper);
    }
    papers[i].visible = true;
    return papers[i];
  }

  let oldW = 0, oldH = 0;
  function render(view: View) {
    const { width, height, at, gap, band, scale } = view;
    if (width !== oldW || height !== oldH) {
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(7200000 / (width * height))));
      renderer.setSize(width, height, false);
      oldW = width;
      oldH = height;
    }
    camera.left = -width / (2 * scale);
    camera.right = -camera.left;
    camera.top = height / (2 * scale);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    model.rotation.set(view.pitch, view.yaw, 0, 'XYZ');
    model.position.set(view.panX / scale, -view.panY / scale, 0);
    const { blocks, surfaces, turning } = stacks(at, gap, band);
    const fast = band > 1.1;
    edges.count = 0;
    shadows.forEach(s => { s.visible = false; });
    const footprints: { left: number; right: number; depth: number }[] = [];
    blocks.forEach(({ side, turned, from, to }) => {
      let left = Infinity, right = -Infinity;
      for (let i = from; i < to; i++) {
        const { start, end, spine } = position(side, i, turned, gap);
        const z = (turned ? i + 0.5 : LEAVES - 0.5 - i) * BOOK.caliper;
        matrix.makeScale(end - start, BOOK.height, BOOK.caliper);
        matrix.setPosition((start + end) / 2, 0, z);
        bindings.setXY(edges.count, spine, hingeRise(to - from));
        edges.setMatrixAt(edges.count++, matrix);
        left = Math.min(left, start);
        right = Math.max(right, end);
      }
      footprints.push({ left, right, depth: to - from });
    });
    // One contact per continuous footprint. Interleaving should not produce
    // a dark block where the two stack shadows were previously doubled.
    const merged: typeof footprints = [];
    for (const rect of footprints.sort((a,b) => a.left - b.left)) {
      const last = merged.at(-1);
      if (!last || last.right < rect.left) merged.push(rect);
      else {
        last.right = Math.max(last.right, rect.right);
        last.depth = Math.max(last.depth, rect.depth);
      }
    }
    merged.forEach(({ left, right, depth }, j) => {
      const shadow = shadows[j];
      shadow.visible = Math.cos(view.pitch) * Math.cos(view.yaw) > 0.01;
      shadow.position.set((left + right) / 2, 0, -0.08);
      shadow.scale.set(right - left + 80, BOOK.height + 80, 1);
      shadow.material.uniforms.dimensions.value.set(right - left, depth / LEAVES);
    });
    bindings.needsUpdate = true;
    edges.instanceMatrix.needsUpdate = true;
    for (const layer of layers) layer.set(0, 0, -100);
    moving.set(0, 0, 0, 0);
    let n = 0, top = 0;
    for (const s of surfaces) {
      const mesh = surface(n++);
      const u = mesh.material.uniforms;
      const p = mesh.geometry.attributes.position;
      const dir = Math.sign(s.edge - s.spine);
      if (!s.down) layers[top++].set(s.start, s.end, s.z);
      for (let row = 0, i = 0; row <= ROWS; row++) {
        for (let col = 0; col <= COLUMNS; col++) {
          p.setXYZ(i++, s.spine + (s.edge - s.spine) * col / COLUMNS,
            BOOK.height * (0.5 - row / ROWS), s.z);
        }
      }
      p.needsUpdate = true;
      u.sizeMM.value = s.page.width;
      const block = blocks.find(b => b.side === s.page.side && b.from <= s.page.leaf && s.page.leaf < b.to)!;
      u.rise.value = hingeRise(block.to - block.from);
      u.underside.value = Number(s.down);
      u.turn.value = -1;
      u.direction.value = s.down ? -dir : dir;
      u.front.value = u.back.value = textures.get(s.page, view, fast);
    }
    for (const leaf of turning) {
      const mesh = surface(n++);
      const u = mesh.material.uniforms;
      const p = mesh.geometry.attributes.position;
      const page = folio(leaf.side, leaf.index * 2 + 1);
      bend(leaf, gap, p.array as Float32Array);
      p.needsUpdate = true;
      u.sizeMM.value = page.width;
      u.rise.value = (1 - leaf.t) * hingeRise(LEAVES - leaf.index) + leaf.t * hingeRise(leaf.index + 1);
      u.direction.value = leaf.side === 'L' ? 1 : -1;
      u.underside.value = 0;
      u.turn.value = leaf.t;
      u.front.value = textures.get(page, view, fast);
      u.back.value = textures.get(folio(leaf.side, page.page + 1), view, fast);
      if (!fast) {
        const start = p.getX(0), end = p.getX(COLUMNS);
        const high = Math.sin(Math.PI * leaf.t);
        moving.set(Math.min(start, end), Math.max(start, end), page.width * high, 0.2 * (1 - high * 0.85));
      }
    }
    for (let i = n; i < papers.length; i++) papers[i].visible = false;
    renderer.render(scene, camera);
    textures.trim(20);
  }
  return {
    render,
    invalidate: () => textures.trim(0),
    dispose() {
      for (const mesh of [...papers, ...shadows, edges]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      edges.dispose();
      textures.dispose();
      renderer.dispose();
    },
  };
}

import * as THREE from 'three';
import { BOOK, LEAVES, folio, position, type Folio } from './binding';
import { createExplosion } from './explosion';
import { PARTS, type FoldField } from './foldLayout';
import { ease } from './readingMotion';
import type { Journey } from './journey';
import { bend, COLUMNS, ROWS, stacks, hingeRise } from './paper';
import { textureCache, type PaperStyle } from './paperTexture';
import { paperMaterial } from './materials';
import { createBinding } from './bindingMesh';

export type View = PaperStyle & {
  width: number; height: number; at: number; band: number; gap: number;
  attitude: THREE.Quaternion; focus: number; explosion: number; folds: FoldField; selected: number;
  scale: number; panX: number; panY: number; shade: number; zoom: number;
};

export const CAMERA_DISTANCE = 1450;
const PIVOT = LEAVES * BOOK.caliper / 2;

export function createBookRenderer(canvas: HTMLCanvasElement, run: Journey, context: WebGL2RenderingContext) {
  // A dev remount can reuse the context after a canvas texture upload.
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  const camera = new THREE.PerspectiveCamera(30, 1, 100, CAMERA_DISTANCE + 1000);
  const flat = new THREE.Matrix4();
  camera.position.z = CAMERA_DISTANCE;
  const scene = new THREE.Scene();
  const model = new THREE.Group();
  const book = new THREE.Group();
  const exploded = createExplosion();
  book.add(model, exploded.mesh);
  scene.add(book);
  const binding = createBinding(model);
  const textures = textureCache(run);
  const layers = Array.from({ length: 8 }, () => new THREE.Vector3());
  const moving = new THREE.Vector4();
  const restingEdge = new THREE.Vector4();
  const papers: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  function surface(i: number) {
    if (!papers[i]) {
      const geo = new THREE.PlaneGeometry(1, 1, COLUMNS, ROWS);
      (geo.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      const paper = new THREE.Mesh(geo, paperMaterial(layers, moving, restingEdge));
      paper.frustumCulled = false;
      papers.push(paper);
      model.add(paper);
    }
    papers[i].visible = true;
    return papers[i];
  }

  // Upload one final-resolution surface per frame during a long jump.
  // Waiting until landing uploads an entire spread on the last frame.
  let landing: Folio[] = [];
  function prepareLanding(at: number, target: number) {
    landing = [];
    if (Math.abs(at - target) < 12) return;
    const { surfaces, turning } = stacks(target - .5 * Math.sign(target - at), 0);
    for (const surface of surfaces) landing.push(surface.page);
    for (const leaf of turning) {
      landing.push(folio(leaf.side, 2 * leaf.index + 1), folio(leaf.side, 2 * leaf.index + 2));
    }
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
    // The central 400 × 300 rectangle is the reference plane at every
    // rotation. No projected extents or page counts enter the lens equation.
    const d = CAMERA_DISTANCE - PIVOT;
    camera.aspect = width / height;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(height / (2 * d * scale)));
    camera.updateProjectionMatrix();
    const parallel = view.focus + view.explosion;
    if (parallel > 0) {
      const x = width / (2 * scale), y = height / (2 * scale);
      flat.makeOrthographic(-x, x, y, -y, camera.near, camera.far);
      const proj = camera.projectionMatrix.multiplyScalar(1 / d).elements;
      for (let i = 0; i < 16; i++) proj[i] += parallel * (flat.elements[i] - proj[i]);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    book.quaternion.copy(view.attitude);
    book.position.set(0, 0, -PIVOT).applyQuaternion(view.attitude);
    book.position.x += view.panX / scale;
    book.position.y -= view.panY / scale;
    exploded.mesh.visible = view.explosion > 0;
    const picking = view.selected >= 0;
    const reveal = picking ? ease((.66-view.explosion)/.34) : 1;
    model.visible = !exploded.mesh.visible || (picking && view.explosion <= .66);
    if (exploded.mesh.visible) {
      const atlas = textures.atlas(view);
      exploded.update(view, atlas, picking ? textures.get(PARTS[view.selected].page,view) : atlas, renderer.getPixelRatio());
    }
    if (!model.visible) {
      renderer.render(scene, camera);
      return;
    }
    const { blocks, surfaces, turning } = stacks(at, gap, band);
    const fast = band > 1.1;
    const atlas = fast ? textures.atlas(view) : undefined;
    if (fast && landing.length) renderer.initTexture(textures.get(landing.pop()!, view));
    binding.update(blocks,gap,view.shade,scale,view.focus);
    for (const layer of layers) layer.set(0, 0, -100);
    moving.set(0, 0, 0, 0);
    restingEdge.set(0, 0, 0, 0);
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
      u.shade.value = view.shade;
      u.reveal.value = reveal;
      const block = blocks.find(b => b.side === s.page.side && b.from <= s.page.leaf && s.page.leaf < b.to)!;
      u.rise.value = hingeRise(block.to - block.from);
      u.wing.value = Number(block.turned);
      u.underside.value = Number(s.down);
      u.turn.value = -1;
      u.direction.value = s.down ? -dir : dir;
      u.cell.value.set(atlas ? s.page.local - 1 : -1, s.page.signature - 1 + (s.page.side === 'R' ? BOOK.signatures : 0));
      u.front.value = u.back.value = atlas ?? textures.get(s.page, view);
    }
    for (const leaf of turning) {
      const mesh = surface(n++);
      const u = mesh.material.uniforms;
      const p = mesh.geometry.attributes.position;
      const page = folio(leaf.side, leaf.index * 2 + 1);
      bend(leaf, gap, p.array as Float32Array);
      p.needsUpdate = true;
      u.sizeMM.value = page.width;
      u.shade.value = view.shade;
      u.reveal.value = reveal;
      u.rise.value = (1 - leaf.t) * hingeRise(LEAVES - leaf.index) + leaf.t * hingeRise(leaf.index + 1);
      u.direction.value = leaf.side === 'L' ? 1 : -1;
      u.wing.value = ease(leaf.t);
      u.underside.value = 0;
      u.turn.value = leaf.t;
      u.cell.value.set(atlas ? page.local - 1 : -1, page.signature - 1 + (page.side === 'R' ? BOOK.signatures : 0));
      u.front.value = atlas ?? textures.get(page, view);
      u.back.value = atlas ?? textures.get(folio(leaf.side, page.page + 1), view);
      if (!fast || turning.length === 1) {
        const start = p.getX(0), top = p.getX(COLUMNS), bottom = p.getX(p.count - 1);
        const end = (top + bottom) * .5;
        const high = Math.sin(Math.PI * leaf.t);
        // Gradually release the thin contact line of the former top
        // sheet, and reintroduce it just before the page lies flat.
        const landed = leaf.t >= .5;
        const span = position(leaf.side, leaf.index, landed, gap);
        const z = (landed ? leaf.index + 1 : LEAVES - leaf.index) * BOOK.caliper;
        restingEdge.set(span.start, span.end, z, 1 - ease(high / .25));
        moving.set(Math.min(start, end), Math.max(start, end), page.width * high, .14 * Math.sin(2 * Math.PI * leaf.t) ** 2);
      }
    }
    for (let i = n; i < papers.length; i++) papers[i].visible = false;
    renderer.render(scene, camera);
    textures.trim(20);
  }
  return {
    render,
    prepareLanding,
    invalidate() { textures.invalidate(); },
    prepare(view: View) { renderer.initTexture(textures.atlas(view)); },
    dispose() {
      exploded.dispose();
      for (const mesh of papers) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      binding.dispose();
      textures.dispose();
      renderer.dispose();
    },
  };
}

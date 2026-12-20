import * as THREE from 'three';
import { BOOK, LEAVES, TURNS, folio, position, type Folio } from './binding';
import { createExplosion } from './explosion';
import { ease } from './readingMotion';
import type { Journey } from './journey';
import { bend, COLUMNS, ROWS, stacks, hingeRise } from './paper';
import { textureCache, type PaperStyle } from './paperTexture';
import { contactShadow, cutEdges, paperMaterial } from './materials';

export type View = PaperStyle & {
  width: number; height: number; at: number; band: number; gap: number;
  attitude: THREE.Quaternion; focus: number; explosion: number; lifts: Float32Array;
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
  const restingEdge = new THREE.Vector4();
  const matrix = new THREE.Matrix4();
  const projection = new THREE.Vector4();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1300, 380), contactShadow(projection));
  shadow.position.z = -.08;
  model.add(shadow);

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
    const parallel = Math.max(view.focus, view.explosion);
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
    model.visible = !exploded.mesh.visible;
    if (exploded.mesh.visible) {
      exploded.update(view, textures.atlas(view));
      renderer.render(scene, camera);
      return;
    }
    const { blocks, surfaces, turning } = stacks(at, gap, band);
    const fast = band > 1.1;
    const atlas = fast ? textures.atlas(view) : undefined;
    if (fast && landing.length) renderer.initTexture(textures.get(landing.pop()!, view));
    edges.material.uniforms.shade.value = view.shade;
    edges.count = 0;
    blocks.forEach(({ side, turned, from, to }) => {
      for (let i = from; i < to; i++) {
        const { start, end, spine } = position(side, i, turned, gap);
        const z = (turned ? i + 0.5 : LEAVES - 0.5 - i) * BOOK.caliper;
        matrix.makeScale(end - start, BOOK.height, BOOK.caliper);
        matrix.setPosition((start + end) / 2, 0, z);
        bindings.setXY(edges.count, spine, hingeRise(to - from));
        edges.setMatrixAt(edges.count++, matrix);
      }
    });
    // The outer and inner stacks of each volume meet at their spine. Use
    // their union, excluding any airborne sheet until it actually lands.
    const contact = shadow.material.uniforms;
    for (const footprint of contact.spans.value) footprint.set(Infinity,-Infinity);
    for (const s of surfaces) {
      const span = contact.spans.value[s.page.side === 'L' ? 0 : 1];
      span.set(Math.min(s.start,span.x),Math.max(s.end,span.y));
    }
    const { x, y } = view.attitude;
    const face = ease((1 - 2 * (x*x + y*y)) * 5);
    shadow.visible = Boolean(view.shade && face);
    contact.shade.value = view.shade * face;
    projection.set(0, 0, 0, 0);
    bindings.needsUpdate = true;
    edges.instanceMatrix.needsUpdate = true;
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
      const block = blocks.find(b => b.side === s.page.side && b.from <= s.page.leaf && s.page.leaf < b.to)!;
      u.rise.value = hingeRise(block.to - block.from);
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
      u.rise.value = (1 - leaf.t) * hingeRise(LEAVES - leaf.index) + leaf.t * hingeRise(leaf.index + 1);
      u.direction.value = leaf.side === 'L' ? 1 : -1;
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
        projection.set(start, top, bottom, page.width * high);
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
      for (const mesh of [...papers, shadow, edges]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      edges.dispose();
      textures.dispose();
      renderer.dispose();
    },
  };
}

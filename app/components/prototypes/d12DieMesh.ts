import * as THREE from 'three';
import { assetPath } from '../../utils/assetPath';
import { d12ChapterNumberAssets } from './d12ChapterNumberAssets';
import { createDodecahedronVertices } from './d12Hull';
import { FACE_NORMALS, FACE_UP } from './d12ThrowMotion';
import { D12_FACE_CHAPTERS } from './dodecahedronTopology';

const TILE = 384;
const COLUMNS = 3;

// One opaque, unlit mesh. All 12 pentagons share an atlas of the five original
// Rorrim numerals. The UVs are fixed on the solid before any throw starts.
export async function createDieMesh() {
  const atlas = document.createElement('canvas');
  atlas.width = COLUMNS * TILE;
  atlas.height = 2 * TILE;
  const ctx = atlas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, atlas.width, atlas.height);
  await Promise.all(Object.values(d12ChapterNumberAssets).map(async ({ src, number }) => {
    const image = new Image();
    image.src = assetPath(src);
    const x = ((number - 1) % COLUMNS + 0.5) * TILE;
    const y = (Math.floor((number - 1) / COLUMNS) + 0.5) * TILE;
    try {
      await image.decode();
      // Fit the bottom of the widest glyph inside the two sloping edges.
      const size = TILE * 0.62;
      ctx.drawImage(image, x - size / 2, y - size / 2, size, size);
    } catch {
      ctx.fillStyle = '#000';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '240px Rorrim, sans-serif';
      ctx.fillText(String(number), x, y);
    }
  }));

  const vertices = createDodecahedronVertices(FACE_NORMALS, 1);
  const positions: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  FACE_UP.forEach((rotation, face) => {
    const tile = d12ChapterNumberAssets[D12_FACE_CHAPTERS[face]].number - 1;
    const points = vertices.filter(v => v.faceIndices.includes(face)).map(({ point }) => {
      const vertex = point.clone().normalize();
      const { x, y } = vertex.clone().applyQuaternion(rotation);
      return { vertex, x, y, angle: Math.atan2(y, x) };
    }).sort((a, b) => a.angle - b.angle);
    const start = positions.length / 3;
    for (const { vertex, x, y } of points) {
      positions.push(vertex.x, vertex.y, vertex.z);
      uv.push((tile % COLUMNS + 0.5 + x / 1.28) / COLUMNS, 1 - (Math.floor(tile / COLUMNS) + 0.5 - y / 1.28) / 2);
    }
    for (let i = 1; i < 4; i++) indices.push(start, start + i, start + i + 1);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const map = new THREE.CanvasTexture(atlas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map });
  const mesh = new THREE.Mesh(geometry, material);
  const down = new THREE.Vector3();
  const inverse = new THREE.Quaternion();
  const normalization = 1 / vertices[0].point.length();
  return {
    mesh,
    // The lowest vertex also gives the correct support during a face change.
    supportHeight() {
      down.set(0, 0, -1).applyQuaternion(inverse.copy(mesh.quaternion).invert());
      let lowest = 0;
      for (const vertex of vertices) lowest = Math.max(lowest, vertex.point.dot(down));
      return lowest * normalization;
    },
    dispose() {
      geometry.dispose();
      map.dispose();
      material.dispose();
    },
  };
}

import * as THREE from 'three';

export type RawDodecahedronVertex = {
  point: THREE.Vector3;
  faceIndices: number[];
};

// The renderer and the offline collision hull use the same face planes.
export function createDodecahedronVertices(normals: THREE.Vector3[], planeOffset: number): RawDodecahedronVertex[] {
  const vertices: RawDodecahedronVertex[] = [];
  const epsilon = 1e-5;

  for (let a = 0; a < normals.length - 2; a += 1) {
    for (let b = a + 1; b < normals.length - 1; b += 1) {
      for (let c = b + 1; c < normals.length; c += 1) {
        const point = intersectPlanes(normals[a], normals[b], normals[c], planeOffset);
        if (!point) continue;
        const inside = normals.every((normal) => normal.dot(point) <= planeOffset + epsilon);
        if (!inside) continue;
        const faceIndices = normals
          .map((normal, index) => (Math.abs(normal.dot(point) - planeOffset) < 1e-4 ? index : -1))
          .filter((index) => index >= 0);
        if (faceIndices.length !== 3) continue;
        const key = point.toArray().map((value) => value.toFixed(5)).join(',');
        const exists = vertices.some((vertex) => (
          vertex.point.toArray().map((value) => value.toFixed(5)).join(',') === key
        ));
        if (!exists) {
          vertices.push({ point, faceIndices });
        }
      }
    }
  }

  return vertices;
}

function intersectPlanes(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, offset: number) {
  const denominator = a.dot(new THREE.Vector3().crossVectors(b, c));
  if (Math.abs(denominator) < 1e-8) return null;

  return new THREE.Vector3()
    .add(new THREE.Vector3().crossVectors(b, c).multiplyScalar(offset))
    .add(new THREE.Vector3().crossVectors(c, a).multiplyScalar(offset))
    .add(new THREE.Vector3().crossVectors(a, b).multiplyScalar(offset))
    .multiplyScalar(1 / denominator);
}

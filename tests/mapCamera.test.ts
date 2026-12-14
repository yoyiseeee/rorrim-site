import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createDodecahedronVertices } from '../app/components/prototypes/d12Hull';
import { CAMERA_DISTANCE, FACE_NORMALS, FACE_UP, REST_RADIUS } from '../app/components/prototypes/d12ThrowMotion';
import { projectRestingDie } from '../app/components/prototypes/d12ViewProjection';
import { mapCamera } from '../app/components/prototypes/mapCamera';

const vertices = createDodecahedronVertices(FACE_NORMALS, 1);
const height = 1 / vertices[0].point.length();
const original = { x: 542, y: -277 };
const crop = 384;

test('the contact face and result stay on the same plane through tilt, zoom and release', () => {
  assert.equal(mapCamera(1920, 1080, 0, 0), null);
  for (const [dx, dy] of [[1, 0], [-0.6, 0.8], [0, -0.45], [0.06, 0.08], [0, 0.000001]]) {
    const camera = mapCamera(1920, 1080, dx, dy)!;
    const { ux, uy, cosine, zoom, depth } = camera;
    const ground = (x: number, y: number) => {
      const along = x * ux + y * uy, across = y * ux - x * uy;
      const k = zoom / (1 - depth * along);
      return [k * (along * cosine * ux - across * uy), k * (along * cosine * uy + across * ux)];
    };
    for (const size of [0.1, 1, 3]) {
      const anchor = size > 1 ? { x: 410, y: -224 } : original;
      const pose = projectRestingDie(camera, anchor, original, REST_RADIUS, height, size, crop)!;
      for (const rotation of FACE_UP) {
        let contacts = 0;
        for (const { point } of vertices) {
          const v = point.clone().normalize().applyQuaternion(rotation);
          if (Math.abs(v.z + height) > 1e-6) continue;
          contacts++;
          // Independently project the flat throw onto the board, then tilt it.
          const k = CAMERA_DISTANCE / (CAMERA_DISTANCE - v.z);
          const [x, y] = ground(
            anchor.x + size * ((original.x + v.x * REST_RADIUS) * k - original.x),
            anchor.y + size * ((original.y - v.y * REST_RADIUS) * k - original.y),
          );
          const ndc = v.applyMatrix4(pose.clip);
          const half = crop * pose.scale / 2;
          assert.ok(Math.hypot(pose.x + ndc.x * half - x, pose.y - ndc.y * half - y) < 1e-6);
        }
        assert.equal(contacts, 5);
      }
      const text = new Vector3(35, REST_RADIUS + 12, 0);
      const [x, y] = ground(anchor.x + size * text.x, anchor.y + size * text.y);
      text.applyMatrix4(pose.caption);
      assert.ok(Math.hypot(pose.x + text.x * pose.scale - x, pose.y + text.y * pose.scale - y) < 1e-6);
    }
  }
});

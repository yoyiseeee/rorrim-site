// Run with Node 24. Rapier is only needed to author the trajectory.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import RAPIER from '@dimforge/rapier3d-compat';
import { Euler, Quaternion, Vector3 } from 'three';
import { createDodecahedronVertices } from '../app/components/prototypes/d12Hull.ts';
import { DODECAHEDRON_FACES } from '../app/components/prototypes/dodecahedronTopology.ts';

const radius = 0.069; // metres
const releaseHeight = 1.34;
const velocity = [1.34, 0.24, -0.14]; // m/s
const spin = { x: -7, y: 12, z: 3.5 }; // rad/s
const friction = 0.38;
const restitution = 0.48;
const hz = 240;
const stepsPerSample = 2;

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: 0, z: -9.81 });
world.timestep = 1 / (hz * stepsPerSample);
world.numSolverIterations = 10;
world.integrationParameters.allowedLinearError = 0.00001;
world.integrationParameters.predictionDistance = 0.00015;
world.integrationParameters.maxCcdSubsteps = 4;
const normals = DODECAHEDRON_FACES.map(({ normal }) => new Vector3(...normal).normalize());
const hull = createDodecahedronVertices(normals, 1);
assert.equal(hull.length, 20);
const inradius = radius / hull[0].point.length();
const vertices = hull.map(({ point }) => point.multiplyScalar(inradius));
const shape = RAPIER.ColliderDesc.convexHull(Float32Array.from(vertices.flatMap(p => p.toArray())));
const ground = RAPIER.ColliderDesc.cuboid(10, 10, 0.1).setTranslation(0, 0, -0.1);
const die = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
  .setTranslation(0, 0, releaseHeight)
  .setRotation(new Quaternion().setFromEuler(new Euler(0.3, -0.6, 0.23)))
  .setLinvel(...velocity).setAngvel(spin).setCcdEnabled(true));
world.createCollider(ground.setRestitution(restitution).setFriction(friction));
world.createCollider(shape.setRestitution(restitution).setFriction(friction).setMass(0.16), die);

const samples = [];
let still = 0;
let impact = 0;
for (let i = 0; i < 5 * hz; i++) {
  const p = new Vector3().copy(die.translation());
  const q = new Quaternion().copy(die.rotation()).normalize();
  const v = new Vector3().copy(die.linvel());
  const w = new Vector3().copy(die.angvel());
  if (i && v.z > samples[i - 1].v.z + 0.4) {
    if (!impact) impact = i;
    console.log('Impact at', (i / hz).toFixed(3), 's. Outgoing m/s', v.toArray().map(x => x.toFixed(3)));
  }
  samples.push({ p, q, v });
  still = v.length() < 0.002 && w.length() < 0.025 ? still + 1 : 0;
  if (still > hz * 0.1) break;
  for (let sub = 0; sub < stepsPerSample; sub++) world.step();
}
world.free();
assert.ok(impact && still > 0, 'Die did not come to rest');
samples.splice(samples.length - still + 1);
const rest = samples.at(-1);
const up = normals.map(n => n.clone().applyQuaternion(rest.q));
const top = up.findIndex(n => n.z > 0.999999);
assert.ok(top >= 0 && Math.abs(rest.p.z - inradius) < 0.00015, 'Die must rest on a complete pentagon');

// Rotate the entire physical trajectory so the nearest edge of the final face
// is at twelve o'clock. The 60 face/edge alignments are rigid symmetries of a D12.
const angles = Object.values(DODECAHEDRON_FACES[top].neighbors).map(i => Math.atan2(up[i].x, up[i].y));
const bearing = angles.sort((a, b) => Math.abs(a) - Math.abs(b))[0];
const north = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), bearing);
const inverseEnd = north.clone().multiply(rest.q).invert();
const frames = samples.map(({ p, q }) => {
  const position = p.clone().sub(rest.p).applyQuaternion(north).divideScalar(radius);
  // Remove the solver's sub-step contact tolerance using the supporting vertex.
  // Only the height is corrected. Tangential motion and spin stay untouched.
  const support = Math.max(...vertices.map(point => -point.clone().applyQuaternion(q).z));
  position.z = (Math.max(p.z, support) - inradius) / radius;
  const rotation = north.clone().multiply(q).multiply(inverseEnd);
  return [...position.toArray(), ...rotation.toArray()].map(value => +value.toFixed(6));
});
assert.ok(frames.at(-1)[2] < 0.001);
frames[frames.length - 1] = [0, 0, 0, 0, 0, 0, 1];
const data = { hz, impact, frames };
console.log('Time', (frames.length - 1) / hz, 's. Start and contact in radii', frames[0].slice(0, 3), frames[impact].slice(0, 3));
await writeFile(new URL('../app/components/prototypes/d12Throw.json', import.meta.url), JSON.stringify(data) + '\n');

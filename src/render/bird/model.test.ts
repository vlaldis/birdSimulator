import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createBird } from './model';
import { createPose, poseBird } from './pose';
import { NANDAY } from './species';

const boundsOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object, true);

function meshesOf(object: THREE.Object3D): THREE.Mesh<THREE.BufferGeometry>[] {
  const meshes: THREE.Mesh<THREE.BufferGeometry>[] = [];
  object.traverse((node) => {
    if (node instanceof THREE.Mesh) meshes.push(node as THREE.Mesh<THREE.BufferGeometry>);
  });
  return meshes;
}

/** World positions of all vertices in the current pose. */
function vertices(object: THREE.Object3D): THREE.Vector3[] {
  object.updateMatrixWorld(true);
  return meshesOf(object).flatMap((mesh) => {
    const position = mesh.geometry.getAttribute('position');
    return Array.from({ length: position.count }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld),
    );
  });
}

describe('createBird', () => {
  // A new bird has its wings spread flat.
  const box = boundsOf(createBird(NANDAY).object);

  it('has the real size of a nanday', () => {
    expect(box.max.z - box.min.z).toBeCloseTo(0.3, 3);
    expect(Math.abs(box.max.x - box.min.x - 0.4)).toBeLessThan(0.005);
  });

  it('is symmetric and faces -Z, with the long tail behind', () => {
    expect(box.max.x).toBeCloseTo(-box.min.x, 5);
    expect(box.max.z).toBeGreaterThan(-box.min.z * 1.3);
  });

  it('lowers the right wing and swings the tail right in a right turn', () => {
    const bird = createBird(NANDAY);
    bird.applyPose(poseBird(0, { pitch: -0.4, speed: 14, turnRate: 1.5 }, createPose()));
    const points = vertices(bird.object);
    const rightTip = points.reduce((a, b) => (b.x > a.x ? b : a));
    const leftTip = points.reduce((a, b) => (b.x < a.x ? b : a));
    const tailTip = points.reduce((a, b) => (b.z > a.z ? b : a));
    expect(rightTip.y).toBeLessThan(leftTip.y - 0.08);
    expect(tailTip.x).toBeGreaterThan(0.015);
  });

  it('flaps as time passes', () => {
    const bird = createBird(NANDAY);
    const level = { pitch: 0, speed: 14, turnRate: 0 };
    bird.update(level, 0);
    const up = boundsOf(bird.object).max.y;
    bird.update(level, 0.1);
    expect(boundsOf(bird.object).max.y).toBeLessThan(up - 0.03);
  });

  it('stays cheap to draw', () => {
    const { object } = createBird(NANDAY);
    expect(meshesOf(object).length).toBeLessThanOrEqual(10);
    expect(vertices(object).length / 3).toBeLessThan(1500);
  });
});

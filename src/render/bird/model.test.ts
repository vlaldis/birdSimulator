import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STAND_HEIGHT, type BirdMode } from '../../sim/flight';
import { createBird } from './model';
import { createClock, createPose, poseBird, type BirdMotion } from './pose';
import { NANDAY } from './species';

const LEVEL: BirdMotion = { mode: 'flying', pitch: 0, speed: 14, turnRate: 0 };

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
    bird.applyPose(poseBird(createClock(), { ...LEVEL, pitch: -0.4, turnRate: 1.5 }, createPose()));
    const points = vertices(bird.object);
    const rightTip = points.reduce((a, b) => (b.x > a.x ? b : a));
    const leftTip = points.reduce((a, b) => (b.x < a.x ? b : a));
    const tailTip = points.reduce((a, b) => (b.z > a.z ? b : a));
    expect(rightTip.y).toBeLessThan(leftTip.y - 0.08);
    expect(tailTip.x).toBeGreaterThan(0.015);
  });

  it('flaps as time passes', () => {
    const bird = createBird(NANDAY);
    bird.update(LEVEL, 0);
    const up = boundsOf(bird.object).max.y;
    bird.update(LEVEL, 0.1);
    expect(boundsOf(bird.object).max.y).toBeLessThan(up - 0.03);
  });

  it('stands and walks with its feet on the ground and everything else above it', () => {
    const bird = createBird(NANDAY);
    for (let i = 0; i < 50; i++) bird.update({ mode: 'falling', pitch: 0, speed: 0, turnRate: 0 }, 1 / 60);
    for (const [speed, turnRate] of [[0, 0], [1, 0], [-0.4, 0], [0, 2.5], [1, -2.5]] as const) {
      for (let i = 0; i < 240; i++) {
        bird.update({ mode: 'walking', pitch: 0, speed, turnRate }, 1 / 60);
        // Includes the landing: the squash and the wings that are still folding.
        const lowest = vertices(bird.object).reduce((least, { y }) => Math.min(least, y), Infinity);
        expect(lowest).toBeCloseTo(-STAND_HEIGHT, 4);
      }
      // Only the feet touch the ground.
      const low = vertices(bird.object).filter(({ y }) => y < -STAND_HEIGHT + 0.006);
      for (const { z } of low) expect(Math.abs(z)).toBeLessThan(0.07);
    }
  });

  it('changes its pose without a jump when the mode changes', () => {
    const modes: BirdMode[] = ['flying', 'falling', 'walking', 'takingOff', 'flying', 'falling'];
    const bird = createBird(NANDAY);
    let before: THREE.Vector3[] | undefined;
    for (const mode of modes) {
      let furthest = 0;
      for (let i = 0; i < 100; i++) {
        bird.update({ mode, pitch: 0, speed: mode === 'flying' ? 14 : 0, turnRate: 0 }, 1 / 240);
        const now = vertices(bird.object);
        // Only around the change; the flapping itself moves the wing tips quickly.
        if (before && i < 2) now.forEach((point, k) => (furthest = Math.max(furthest, point.distanceTo(before![k]!))));
        before = now;
      }
      // At the landing the feet come down at once.
      expect(furthest).toBeLessThan(mode === 'walking' ? 0.025 : 0.006);
    }
  });

  it('stays cheap to draw', () => {
    const { object } = createBird(NANDAY);
    expect(meshesOf(object).length).toBeLessThanOrEqual(13);
    expect(vertices(object).length / 3).toBeLessThan(1500);
  });
});

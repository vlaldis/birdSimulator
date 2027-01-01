import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { STAND_HEIGHT, START, type BirdState } from '../../sim/flight';
import { createLooseFeathers } from './feathers';
import { NANDAY } from './species';

const STEP = 1 / 60;

/** Lets a bird hit something and land after this many seconds; the landing is at the origin. */
function fall(seconds: number) {
  const feathers = createLooseFeathers(NANDAY);
  feathers.update(START, STEP);
  for (let left = seconds; left > 0; left -= STEP) {
    feathers.update({ ...START, mode: 'falling', x: 0, y: 10 * left, z: 0, landsIn: left }, STEP);
  }
  const falling = feathers.object.visible;
  const landed: BirdState = { ...START, mode: 'walking', x: 0, y: STAND_HEIGHT, z: 0 };
  const wait = (time: number) => {
    for (let t = 0; t < time; t += STEP) feathers.update(landed, STEP);
  };
  return { feathers, falling, wait };
}

function positions(object: THREE.Object3D) {
  const matrix = new THREE.Matrix4();
  return [0, 1, 2, 3].map((i) => {
    (object as THREE.InstancedMesh).getMatrixAt(i, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  });
}

describe('createLooseFeathers', () => {
  it('sheds feathers in a long fall, lets them sink to the ground near the bird and removes them', () => {
    const { feathers, falling, wait } = fall(1);
    expect(falling).toBe(true);
    wait(0.3);
    expect(positions(feathers.object)[2]!.y).toBeGreaterThan(0.2);
    wait(2);
    for (const { x, y, z } of positions(feathers.object).slice(2)) {
      expect(y).toBeCloseTo(0.005);
      expect(Math.hypot(x, z)).toBeLessThan(0.7);
    }
    expect(feathers.object.visible).toBe(true);
    wait(1.5);
    expect(feathers.object.visible).toBe(false);
  });

  it('sheds none when the bird only touches a roof', () => {
    const { feathers, falling, wait } = fall(0.1);
    wait(0.1);
    expect(falling).toBe(false);
    expect(feathers.object.visible).toBe(false);
  });
});

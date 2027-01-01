import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { stepBird } from '../../sim/bird';
import type { Building } from '../../sim/city';
import { blendBird, STAND_HEIGHT, START, type BirdState } from '../../sim/flight';
import { createLooseFeathers } from './feathers';
import { NANDAY } from './species';

const STEP = 1 / 60;

/** Lets a bird hit something and land after this many seconds; the landing is at the origin. */
function fall(seconds: number) {
  const feathers = createLooseFeathers(NANDAY, []);
  feathers.update(START, STEP);
  for (let left = seconds; left > 0; left -= STEP) {
    feathers.update({ ...START, mode: 'falling', x: 0, y: 10 * left, z: 0, landsIn: left }, STEP);
  }
  const falling = count(feathers.object);
  const landed: BirdState = { ...START, mode: 'walking', x: 0, y: STAND_HEIGHT, z: 0 };
  const wait = (time: number) => {
    for (let t = 0; t < time; t += STEP) feathers.update(landed, STEP);
  };
  return { feathers, falling, wait };
}

const matrix = new THREE.Matrix4();

/** Feathers that are not at size 0. */
const count = (object: THREE.Object3D) =>
  [0, 1, 2, 3].filter((i) => {
    (object as THREE.InstancedMesh).getMatrixAt(i, matrix);
    return matrix.getMaxScaleOnAxis() > 0;
  }).length;

function positions(object: THREE.Object3D) {
  return [0, 1, 2, 3].map((i) => {
    (object as THREE.InstancedMesh).getMatrixAt(i, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix);
  });
}

describe('createLooseFeathers', () => {
  it('sheds feathers in a long fall, lets them sink to the ground near the bird and removes them', () => {
    const { feathers, falling, wait } = fall(1);
    expect(falling).toBe(2);
    wait(0.3);
    expect(positions(feathers.object)[2]!.y).toBeGreaterThan(0.2);
    wait(2);
    for (const { x, y, z } of positions(feathers.object).slice(2)) {
      expect(y).toBeCloseTo(0.005);
      expect(Math.hypot(x, z)).toBeLessThan(0.7);
    }
    expect(count(feathers.object)).toBe(4);
    wait(1.5);
    expect(count(feathers.object)).toBe(0);
  });

  it('sheds none when the bird only touches a roof', () => {
    const { feathers, falling, wait } = fall(0.1);
    wait(0.1);
    expect(falling).toBe(0);
    expect(count(feathers.object)).toBe(0);
  });

  it.each([60, 144])('lets them lie on the ground after a landing drawn between two steps at %i Hz', (rate) => {
    const wall: Building = { x: 0, z: -15, width: 40, depth: 10, height: 30 };
    let highestLanding = 0;
    for (let y = 2; y < 29; y += 1.3) {
      const feathers = createLooseFeathers(NANDAY, [wall]);
      let previous: BirdState = { ...START, x: 0, y, z: -8 };
      let bird = previous;
      let pending = 0.4 * STEP;
      const drawn: BirdState = { ...bird };
      let landedFor = 0;
      while (landedFor < 2.5) {
        for (pending += 1 / rate; pending >= STEP; pending -= STEP) {
          previous = bird;
          bird = stepBird(bird, { turn: 0, climb: 0, takeOff: false }, STEP, [wall]);
        }
        blendBird(previous, bird, pending / STEP, drawn);
        feathers.update(drawn, 1 / rate);
        if (drawn.mode !== 'walking') continue;
        if (landedFor === 0) highestLanding = Math.max(highestLanding, drawn.y - STAND_HEIGHT);
        landedFor += 1 / rate;
      }
      expect(count(feathers.object)).toBeGreaterThanOrEqual(2);
      for (const feather of positions(feathers.object).slice(2)) expect(feather.y).toBeCloseTo(0.005, 6);
    }
    // Otherwise this test would not show anything.
    expect(highestLanding).toBeGreaterThan(0.1);
  });

  it('lets those from the hit and from the landing lie on a roof, and those beyond its edge sink on', () => {
    const roof: Building = { x: 0, z: 0, width: 10, depth: 10, height: 10 };
    const heights = (x: number) => {
      const feathers = createLooseFeathers(NANDAY, [roof]);
      const at = (mode: BirdState['mode'], y: number, landsIn = 0) =>
        feathers.update({ ...START, mode, x, y, z: 0, yaw: 0, landsIn }, STEP);
      at('flying', 10.8);
      at('falling', 10.8, 0.8);
      for (let t = 0; t < 2.9; t += STEP) at('walking', 10 + STAND_HEIGHT);
      return positions(feathers.object).map(({ y }) => y);
    };
    for (const y of heights(0)) expect(y).toBeCloseTo(10.005);
    // At the right edge the feathers thrown to the left stay and those thrown to the right leave the roof.
    const atEdge = heights(4.95);
    expect(atEdge.some((y) => Math.abs(y - 10.005) < 1e-6)).toBe(true);
    expect(atEdge.some((y) => y < 9.8)).toBe(true);
  });
});

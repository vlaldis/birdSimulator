import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Building } from '../../sim/city';
import { DIRTY_TIME, SPLAT_LIFETIME } from '../../sim/poop';
import { createScore } from '../../sim/score';
import type { Person, StreetLife } from '../../sim/street-life';
import { streakText } from '../hud';
import { BURST_TIME, createDrops } from './drops';
import { chooseAngle, SHOW_TIME, slideAt } from './splat-cam';
import { splatSize } from './splats';
import { layOnSurface } from './surface';

const axis = (x: number, y: number, z: number, turn: THREE.Quaternion) => new THREE.Vector3(x, y, z).applyQuaternion(turn);

describe('layOnSurface', () => {
  const walls = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]] as const;

  it.each(walls)('lies on the wall (%i, %i, %i) with the drip down', (nx, ny, nz) => {
    const turn = layOnSurface({ nx, ny, nz }, 1.3, new THREE.Quaternion());
    expect(axis(0, 1, 0, turn).distanceTo(new THREE.Vector3(nx, ny, nz))).toBeCloseTo(0);
    expect(axis(0, 0, 1, turn).y).toBeCloseTo(-1);
  });

  it('lies flat on a street in the given direction', () => {
    const turn = layOnSurface({ nx: 0, ny: 1, nz: 0 }, 0.7, new THREE.Quaternion());
    expect(axis(0, 1, 0, turn).y).toBeCloseTo(1);
    expect(axis(0, 0, 1, turn).x).toBeCloseTo(Math.sin(0.7));
    expect(axis(0, 0, 1, turn).z).toBeCloseTo(Math.cos(0.7));
  });
});

describe('drops', () => {
  const life = (changes: Partial<StreetLife>): StreetLife => ({
    random: { seed: 0 },
    people: [],
    drops: [],
    splats: [],
    score: createScore(),
    cooldown: 0,
    nextId: 0,
    ...changes,
  });
  const person = (dirtyFor: number) => ({ id: 0, x: 0, z: 0, height: 1.7, dirtyFor }) as Person;
  const drops = createDrops();
  const count = (changes: Partial<StreetLife>) => {
    drops.update(life(changes), 0);
    return (drops.object as THREE.InstancedMesh).count;
  };

  it('burst on a person and on a street just after the hit', () => {
    const splat = { id: 1, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0 };
    expect(count({ people: [person(0)] })).toBe(0);
    expect(count({ people: [person(DIRTY_TIME)] })).toBeGreaterThan(5);
    expect(count({ people: [person(DIRTY_TIME - BURST_TIME - 0.01)] })).toBe(0);
    expect(count({ splats: [{ ...splat, age: 0.1 }] })).toBeGreaterThan(5);
    expect(count({ splats: [{ ...splat, age: 1 }] })).toBe(0);
  });
});

describe('splatSize', () => {
  it('spreads at once, stays and dries up at the end', () => {
    expect(splatSize(0)).toBeLessThan(0.5);
    expect(splatSize(1)).toBeCloseTo(1);
    expect(splatSize(60)).toBeCloseTo(1);
    expect(splatSize(SPLAT_LIFETIME)).toBe(0);
  });
});

describe('splat cam', () => {
  const house: Building = { x: 0, z: 0, width: 16, depth: 16, height: 20 };

  it('looks from the side of the bird, but past the fist', () => {
    const angle = chooseAngle({ x: 30, z: 0 }, 2, [house]);
    expect(Math.abs(angle - 2)).toBeGreaterThan(0.2);
    expect(Math.abs(angle - 2)).toBeLessThan(0.8);
  });

  it('never has a wall between itself and the person, from any direction of the bird', () => {
    for (let toBird = -3; toBird < 3.2; toBird += 0.1) {
      // As close to the wall as people get.
      const angle = chooseAngle({ x: 8.45, z: 3 }, toBird, [house]);
      for (let share = 0; share <= 1; share += 0.05) {
        expect(8.45 + Math.sin(angle) * 2.3 * share).toBeGreaterThan(8.1);
      }
    }
  });

  it('slides in, stays and slides out', () => {
    expect(slideAt(0)).toBe(0);
    expect(slideAt(SHOW_TIME / 2)).toBe(1);
    expect(slideAt(SHOW_TIME)).toBe(0);
  });
});

describe('streakText', () => {
  it('appears from two hits in a row', () => {
    expect(streakText({ streak: 0 })).toBe('');
    expect(streakText({ streak: 1 })).toBe('');
    expect(streakText({ streak: 2 })).toBe('2 in a row!');
  });
});

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createAttack } from '../../sim/attack';
import { START, type BirdState } from '../../sim/flight';
import type { Attack, Person } from '../../sim/street-life';
import { createTargetMarker } from './target-marker';

const DT = 1 / 60;
const person = (id: number, x: number, z: number) => ({ id, x, z, previousX: x, previousZ: z, yaw: 0, height: 1.7, seat: -1, reaction: 'none' }) as Person;
const people = [person(0, 0, -8), person(1, 3, -9)];

/** A marker with a camera at 4 m, and a function that draws some frames. */
function setUp(bird: Partial<BirdState> = {}, crowd = people) {
  const marker = createTargetMarker();
  const camera = new THREE.PerspectiveCamera();
  camera.position.y = 4;
  const draw = (attack: Partial<Attack>, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      marker.update({ ...createAttack(), ...attack }, { ...START, x: 0, z: 0, ...bird }, crowd, camera, 1, DT);
    }
  };
  return { object: marker.object, draw };
}

describe('target marker', () => {
  it('floats over the head of somebody on a bench, which is lower and behind the feet', () => {
    const sitter = { ...person(0, 0, -8), seat: 0 };
    const { object, draw } = setUp({}, [sitter]);
    draw({ target: 0 }, 30);
    expect(object.position.y).toBeLessThan(1.6);
    expect(object.position.z).toBeCloseTo(-7.67);
  });

  it('floats over the head of the marked person, and lower beside one in front of a walking bird', () => {
    const flying = setUp();
    flying.draw({ target: 0 }, 30);
    expect(flying.object.visible).toBe(true);
    expect(flying.object.position.y).toBeGreaterThan(1.75);
    expect(flying.object.position.z).toBeCloseTo(-8);
    const walking = setUp({ mode: 'walking' });
    walking.draw({ target: 0 }, 30);
    expect(walking.object.position.y).toBeLessThan(0.6);
  });

  it('slides from one person to the next', () => {
    const { object, draw } = setUp();
    draw({ target: 0 }, 30);
    const before = object.position.clone();
    for (let i = 0; i < 40; i++) {
      draw({ target: 1 });
      expect(object.position.distanceTo(before)).toBeLessThan(0.9);
      before.copy(object.position);
    }
    expect(object.position.x).toBeCloseTo(3, 1);
  });

  it('stays in a swoop, and shrinks away in place with the peck', () => {
    const { object, draw } = setUp();
    draw({ target: 0 }, 30);
    draw({ target: 0, phase: 'swoop' }, 10);
    const size = object.scale.x;
    expect(size).toBeGreaterThan(0.1);
    draw({ target: 0, phase: 'peck' });
    expect(object.visible).toBe(true);
    expect(object.scale.x).toBeLessThan(size);
    draw({ target: -1 }, 30);
    expect(object.visible).toBe(false);
  });

  it('appears right at a new person instead of flying in from the last one', () => {
    const { object, draw } = setUp();
    draw({ target: 0 }, 30);
    draw({ target: -1 }, 30);
    draw({ target: 1 });
    expect(object.position.x).toBeCloseTo(3);
  });
});

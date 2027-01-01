import { describe, expect, it } from 'vitest';
import { createAttack, PECK_DURATION } from '../../sim/attack';
import { START, type BirdState } from '../../sim/flight';
import type { Person } from '../../sim/street-life';
import { createPose, type BirdPose } from './pose';
import { addPeck, addSwoop, createStrike, readStrike, turnOf, type Strike } from './strike';

const KEYS = Object.keys(createPose()) as (keyof BirdPose)[];
const peckAt = (age: number, isWalking: boolean): BirdPose => {
  const pose = createPose();
  addPeck({ phase: 'peck', age, angle: 0.5, reach: 0.3 }, isWalking, pose);
  return pose;
};

describe('the snap of the beak', () => {
  it.each([true, false])('begins and ends with the pose it is added to, walking: %s', (isWalking) => {
    for (const age of [0, PECK_DURATION]) {
      const pose = peckAt(age, isWalking);
      for (const key of KEYS) expect(pose[key], key).toBeCloseTo(createPose()[key], 6);
    }
  });

  it('opens the beak wide and shuts it again, twice', () => {
    let opened = 0;
    let isOpen = false;
    for (let age = 0; age <= PECK_DURATION; age += 0.002) {
      const { beakOpen } = peckAt(age, false);
      if (!isOpen && beakOpen > 0.5) opened++;
      isOpen = beakOpen > (isOpen ? 0.1 : 0.5);
    }
    expect(opened).toBe(2);
  });

  it('is a hop with feet off the ground only for a walking bird', () => {
    const walking = peckAt(0.1, true);
    expect(walking.lunge).toBeCloseTo(0.3, 2);
    expect(Math.min(walking.leftFootUp, walking.rightFootUp)).toBeGreaterThan(0.08);
    expect(peckAt(0.1, false)).toMatchObject({ lunge: 0, bodyLift: 0, leftFootUp: 0 });
  });
});

describe('readStrike', () => {
  const walking: BirdState = { ...START, mode: 'walking', x: 0, z: 0, yaw: 0 };
  const personAt = (x: number, z: number) => [{ id: 0, x, z }] as Person[];
  const read = (bird: BirdState, people: Person[], target = 0): Strike =>
    readStrike({ ...createAttack(), phase: 'peck', age: 0.1, target }, bird, people, 1, createStrike());

  it('turns a walking bird to the person and never lets it hop into the legs', () => {
    const { angle, reach } = read(walking, personAt(0.5, -0.5));
    expect(angle).toBeCloseTo(Math.PI / 4);
    expect(reach).toBeGreaterThan(0.2);
    expect(read(walking, personAt(0, -0.2)).reach).toBe(0);
    // The short way round.
    expect(read({ ...walking, yaw: 6 }, personAt(0, -0.6)).angle).toBeCloseTo(2 * Math.PI - 6);
  });

  it('snaps on the spot without a person and in the air', () => {
    expect(read(walking, personAt(0, -0.6), -1)).toMatchObject({ phase: 'peck', angle: 0, reach: 0 });
    const flying = read({ ...walking, mode: 'flying' }, personAt(0.5, -0.5));
    expect(flying.reach).toBe(0);
    expect(turnOf(flying)).toBe(0);
  });
});

describe('the swoop', () => {
  it('fades into any pose and stretches the beak forward', () => {
    const pose = { ...createPose(), bodyLift: 0.15, legExtend: 1 };
    const before = { ...pose };
    addSwoop(0, -0.3, 0, pose);
    expect(pose).toEqual(before);
    addSwoop(1, -0.3, 0, pose);
    expect(pose).toMatchObject({ bodyLift: 0, legExtend: 0 });
    expect(pose.headStretch).toBeGreaterThan(0.3);
  });
});

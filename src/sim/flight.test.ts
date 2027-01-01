import { describe, expect, it } from 'vitest';
import type { Building } from './city';
import { BIRD_RADIUS, blendBird, MAX_TURN_RATE, START, stepFlight, type BirdState, type FlightIntent } from './flight';

const STEP = 1 / 60;
const start: BirdState = { ...START, x: 0, y: 20, z: 0 };
const high: BirdState = { ...start, y: 100 };

const LEVEL: FlightIntent = { turn: 0, climb: 0 };
const RIGHT: FlightIntent = { turn: 1, climb: 0 };
const CLIMB: FlightIntent = { turn: 0, climb: 1 };
const DIVE: FlightIntent = { turn: 0, climb: -1 };

/** Every state after each step, so that a test can check the whole flight. */
function fly(
  from: BirdState,
  intent: FlightIntent,
  seconds: number,
  dt = STEP,
  buildings: readonly Building[] = [],
): BirdState[] {
  const states: BirdState[] = [];
  let bird = from;
  for (let i = 0; i < Math.round(seconds / dt); i++) states.push((bird = stepFlight(bird, intent, dt, buildings)));
  return states;
}
const flyTo = (...args: Parameters<typeof fly>) => fly(...args).at(-1)!;

describe('stepFlight', () => {
  it('flies forward without input', () => {
    const bird = stepFlight(start, LEVEL, 1, []);
    expect(bird.z).toBeLessThan(0);
    expect(bird.x).toBeCloseTo(0);
    expect(bird.y).toBe(20);
  });

  it('cruises level at 14 m/s without input', () => {
    const bird = flyTo(start, LEVEL, 10);
    expect(bird.z).toBeCloseTo(-140);
    expect(bird.y).toBe(20);
    expect(bird.speed).toBeCloseTo(14);
  });

  it('turns right towards +X and left towards -X', () => {
    expect(stepFlight(start, RIGHT, 0.5, []).x).toBeGreaterThan(0);
    expect(stepFlight(start, { turn: -1, climb: 0 }, 0.5, []).x).toBeLessThan(0);
  });

  it('eases into a turn within a few tenths of a second', () => {
    expect(stepFlight(start, RIGHT, STEP, []).turnRate).toBeLessThan(0.2 * MAX_TURN_RATE);
    expect(flyTo(start, RIGHT, 0.5).turnRate).toBeGreaterThan(0.9 * MAX_TURN_RATE);
    expect(flyTo(start, RIGHT, 5).turnRate).toBeLessThanOrEqual(MAX_TURN_RATE);
  });

  it('straightens and levels out after release', () => {
    const steered = flyTo(high, { turn: 1, climb: 1 }, 1);
    expect(steered.pitch).toBeGreaterThan(0.5);
    const released = flyTo(steered, LEVEL, 2);
    expect(released.turnRate).toBeCloseTo(0, 3);
    expect(released.pitch).toBeCloseTo(0, 3);
  });

  it('keeps yaw unwrapped over several turns', () => {
    expect(flyTo(start, RIGHT, 10).yaw).toBeGreaterThan(4 * Math.PI);
  });

  it('gains speed in a dive and loses it in a climb', () => {
    expect(flyTo(high, DIVE, 2).speed).toBeGreaterThan(18);
    expect(flyTo(high, CLIMB, 2).speed).toBeLessThan(12);
  });

  it('stays between 10 and 22 m/s', () => {
    const speeds = [
      ...fly({ ...start, y: 149 }, DIVE, 20),
      ...fly({ ...start, y: 1 }, CLIMB, 60),
    ].map((bird) => bird.speed);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(22);
    expect(Math.max(...speeds)).toBeGreaterThan(21);
    expect(Math.min(...speeds)).toBeGreaterThanOrEqual(10);
    expect(Math.min(...speeds)).toBeLessThan(11);
  });

  it('returns gradually to the cruise speed from below the usual minimum', () => {
    const slow = { ...start, speed: 5 };
    expect(stepFlight(slow, LEVEL, STEP, []).speed).toBeLessThan(6);
    expect(flyTo(slow, LEVEL, 8).speed).toBeCloseTo(14, 1);
  });

  it('never sinks below the ground', () => {
    expect(stepFlight(start, DIVE, 100, []).y).toBeGreaterThan(0);
  });

  it('flares out above the ground', () => {
    // Just too weak to land.
    const states = fly(high, { turn: 0, climb: -0.49 }, 40);
    const last = states.at(-1)!;
    // Reaching exactly 1 m would mean that the safety clamp stopped the bird, not the flare.
    expect(Math.min(...states.map((bird) => bird.y))).toBeGreaterThan(1);
    expect(last.y).toBeLessThan(1.1);
    expect(last.pitch).toBeCloseTo(0, 1);
  });

  it('levels out below the ceiling', () => {
    const states = fly(high, CLIMB, 60);
    const last = states.at(-1)!;
    expect(Math.max(...states.map((bird) => bird.y))).toBeLessThan(150);
    expect(last.y).toBeGreaterThan(149);
    expect(last.pitch).toBeCloseTo(0, 1);
  });

  it('can leave the ground and the ceiling', () => {
    expect(flyTo({ ...start, y: 1 }, CLIMB, 2).y).toBeGreaterThan(5);
    expect(flyTo({ ...start, y: 150 }, DIVE, 2).y).toBeLessThan(145);
  });

  it('limits out-of-range input', () => {
    expect(stepFlight(start, { turn: 0, climb: 9 }, 1, [])).toEqual(stepFlight(start, CLIMB, 1, []));
    expect(stepFlight(start, { turn: -9, climb: 0 }, 1, [])).toEqual(stepFlight(start, { turn: -1, climb: 0 }, 1, []));
  });

  it('flies nearly the same path with shorter steps', () => {
    const intent = { turn: 1, climb: 1 };
    const coarse = flyTo(start, intent, 1, 1 / 60);
    const fine = flyTo(start, intent, 1, 1 / 120);
    expect(Math.hypot(coarse.x - fine.x, coarse.y - fine.y, coarse.z - fine.z)).toBeLessThan(0.2);
    expect(Math.abs(coarse.yaw - fine.yaw)).toBeLessThan(0.02);
    expect(Math.abs(coarse.speed - fine.speed)).toBeLessThan(0.05);
  });

  it('does not change the state it is given', () => {
    const before = { ...start };
    stepFlight(start, { turn: 1, climb: 1 }, STEP, []);
    expect(start).toEqual(before);
  });
});

/** Distance from the centre of the bird to the surface; 0 inside. */
function distanceTo(building: Building, { x, y, z }: BirdState): number {
  return Math.hypot(
    Math.max(Math.abs(x - building.x) - building.width / 2, 0),
    Math.max(y - building.height, 0),
    Math.max(Math.abs(z - building.z) - building.depth / 2, 0),
  );
}

describe('stepFlight near buildings', () => {
  /** Faces the start: a wall at z = -10, 40 m wide and 30 m high. */
  const wall: Building = { x: 0, z: -15, width: 40, depth: 10, height: 30 };
  const roof: Building = { x: 0, z: -50, width: 40, depth: 100, height: 10 };
  /** The first state in which the bird no longer flies, or the last one of three seconds. */
  function flyUntilHit(buildings: readonly Building[], from: Partial<BirdState>, intent = LEVEL): BirdState {
    const states = fly({ ...start, ...from }, intent, 3, STEP, buildings);
    return states.find((bird) => bird.mode !== 'flying') ?? states.at(-1)!;
  }

  it('falls after a head-on hit, bouncing back a little', () => {
    const bird = flyUntilHit([wall], {});
    expect(bird).toMatchObject({ mode: 'falling', speed: 0, turnRate: 0, yaw: 0 });
    expect(bird.z).toBeCloseTo(-10 + BIRD_RADIUS);
    expect(bird.vx).toBeCloseTo(0);
    expect(bird.vy).toBeCloseTo(0);
    expect(bird.vz).toBeCloseTo(1);
  });

  it('falls after a graze and keeps a part of the speed along the wall', () => {
    const bird = flyUntilHit([wall], { x: -15, z: -9, yaw: Math.PI / 2 - 0.1 });
    expect(bird.mode).toBe('falling');
    expect(bird.vx).toBeCloseTo(14 * Math.cos(0.1) * 0.25);
    expect(bird.vz).toBeCloseTo(1);
  });

  it('falls after hitting a corner, away from both walls', () => {
    const bird = flyUntilHit([wall], { x: 20.1 });
    expect(bird.mode).toBe('falling');
    expect(distanceTo(wall, bird)).toBeCloseTo(BIRD_RADIUS);
    expect(bird.vx).toBeGreaterThan(0);
  });

  it('starts to land close to a roof only with a clear wish to go down', () => {
    expect(flyUntilHit([roof], { y: 14 }, DIVE)).toMatchObject({ mode: 'landing' });
    expect(flyUntilHit([roof], { y: 14 }, { turn: 0, climb: -0.49 }).mode).toBe('flying');
  });

  it('falls straight down after hitting a roof hard from above', () => {
    const bird = flyUntilHit([roof], { y: 10.3, pitch: -0.75, speed: 22 }, DIVE);
    expect(bird.mode).toBe('falling');
    expect(bird.y).toBeCloseTo(10 + BIRD_RADIUS);
    expect(bird.vy).toBeCloseTo(0);
    expect(bird.vz).toBeLessThan(0);
  });

  it.each([-0.19, -0.1, 0, 0.1, 0.15])('falls after hitting the edge of a roof at %f m from its level', (offset) => {
    const bird = flyUntilHit([{ ...wall, height: 20 - offset }], {});
    expect(bird.mode).toBe('falling');
    expect(bird.vy).toBeLessThanOrEqual(0);
  });

  it('is not affected by a near miss', () => {
    expect(flyUntilHit([wall], { x: 20.21 }).mode).toBe('flying');
    expect(flyUntilHit([{ ...wall, height: 19.79 }], {}).mode).toBe('flying');
    const turnedAway = flyUntilHit([wall], { x: -15, z: -9.5, yaw: Math.PI / 2 }, RIGHT);
    expect(turnedAway.mode).toBe('flying');
  });

  it('flies on when it touches a wall while already leaving it', () => {
    const bird = flyUntilHit([wall], { z: -10 + BIRD_RADIUS - 0.01, yaw: Math.PI });
    expect(bird.mode).toBe('flying');
    expect(bird.speed).toBeCloseTo(14);
  });

  it('notices a second building while leaving the first', () => {
    // The bird overlaps only the wall behind it, at z = 0. Pushed out of that one, it touches the one at z = -0.35.
    const behind: Building = { ...wall, z: 5 };
    const ahead: Building = { ...wall, z: -5.35 };
    const from = { ...start, z: -0.15 };
    for (const buildings of [[behind, ahead], [ahead, behind]]) {
      expect(stepFlight(from, LEVEL, 0.001, buildings).mode).toBe('falling');
    }
  });

  it('stops at the side it hits, however close to a corner or the edge of the roof', () => {
    // Every position within one step, at top speed: more than the radius of the bird per step.
    for (let ahead = 0; ahead < 0.4; ahead += 0.02) {
      const from = { z: -10 + BIRD_RADIUS + ahead, speed: 22 };
      const atCorner = flyUntilHit([wall], { ...from, x: 19.95 });
      expect(atCorner.z).toBeCloseTo(-10 + BIRD_RADIUS);
      expect(atCorner.x).toBeCloseTo(19.95);
      const underRoof = flyUntilHit([wall], { ...from, y: 29.95 });
      expect(underRoof.z).toBeCloseTo(-10 + BIRD_RADIUS);
      expect(underRoof.y).toBeCloseTo(29.95);
    }
  });
});

describe('blendBird', () => {
  const from: BirdState = {
    mode: 'falling', x: 0, y: 10, z: -4, yaw: 6, pitch: -0.5, speed: 10, turnRate: -2,
    vx: 1, vy: -6, vz: 3, landsIn: 0.4, launchYaw: 0, holdsDown: false,
  };
  const to: BirdState = {
    mode: 'walking', x: 2, y: 20, z: -8, yaw: 7, pitch: 0.5, speed: 20, turnRate: 2,
    vx: 3, vy: -8, vz: 1, landsIn: 0, launchYaw: 4, holdsDown: true,
  };

  it('returns the ends exactly', () => {
    expect(blendBird(from, to, 0, { ...START })).toEqual({ ...from, mode: 'walking', landsIn: 0, holdsDown: true });
    expect(blendBird(from, to, 1, { ...START })).toEqual(to);
  });

  it('mixes every number halfway into the given object and takes the later mode', () => {
    const out = { ...START };
    expect(blendBird(from, to, 0.5, out)).toBe(out);
    expect(out).toEqual({
      mode: 'walking', x: 1, y: 15, z: -6, yaw: 6.5, pitch: 0, speed: 15, turnRate: 0,
      vx: 2, vy: -7, vz: 2, landsIn: 0, launchYaw: 2, holdsDown: true,
    });
  });

  it('mixes the time to the landing only within a fall', () => {
    const later: BirdState = { ...from, landsIn: 0.2 };
    expect(blendBird(from, later, 0.5, { ...START }).landsIn).toBeCloseTo(0.3);
    expect(blendBird({ ...from, mode: 'flying', landsIn: 0 }, later, 0.5, { ...START }).landsIn).toBe(0.2);
  });
});

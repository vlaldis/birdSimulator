import { describe, expect, it } from 'vitest';
import { CITY, type Building } from './city';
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
    const states = fly(high, DIVE, 20);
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
  const flyAt = (building: Building, from: Partial<BirdState>, intent: FlightIntent, seconds: number) =>
    fly({ ...start, ...from }, intent, seconds, STEP, [building]);
  const touches = (building: Building, bird: BirdState) => distanceTo(building, bird) < BIRD_RADIUS + 1e-6;

  it('keeps most of the speed in a shallow hit and slides along the wall', () => {
    const states = flyAt(wall, { x: -15, z: -8, yaw: Math.PI / 2 - 0.3 }, LEVEL, 2);
    expect(states.some((bird) => touches(wall, bird))).toBe(true);
    expect(Math.min(...states.map((bird) => bird.speed))).toBeGreaterThan(12);
    expect(states.at(-1)!.yaw).toBeCloseTo(Math.PI / 2);
    expect(states.at(-1)!.x).toBeGreaterThan(10);
  });

  it('slows sharply head-on, turns right along the wall and flies clear without input', () => {
    const states = flyAt(wall, { z: 0.1 }, LEVEL, 6);
    const hit = states.find((bird) => touches(wall, bird))!;
    expect(hit.speed).toBeCloseTo(5);
    const last = states.at(-1)!;
    expect(last.yaw).toBeCloseTo(Math.PI / 2);
    expect(last.x).toBeGreaterThan(20 + BIRD_RADIUS);
    // The speed returns gradually, without jumping up to the usual minimum.
    const jumps = states.slice(1).map((bird, i) => bird.speed - states[i]!.speed);
    expect(Math.max(...jumps)).toBeLessThan(0.3);
    expect(last.speed).toBeGreaterThan(13);
  });

  it('turns to the side the player steers to when exactly head-on', () => {
    const touching = { ...start, z: -10 + BIRD_RADIUS };
    // Straight at the wall after this step in spite of the steering.
    const slightly = stepFlight(touching, { turn: -0.01, climb: 0 }, STEP, [wall]);
    expect(slightly.yaw).toBeLessThan(-0.05);
    expect(stepFlight(touching, LEVEL, STEP, [wall]).yaw).toBeGreaterThan(0.05);
  });

  it('works the same on every side of a building', () => {
    const block: Building = { x: 0, z: 0, width: 16, depth: 16, height: 30 };
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 5 * Math.PI]) {
      const from = { x: -Math.sin(yaw) * 15, z: Math.cos(yaw) * 15, yaw };
      const states = flyAt(block, from, LEVEL, 4);
      expect(states.some((bird) => touches(block, bird))).toBe(true);
      expect(Math.abs(states.at(-1)!.yaw - yaw)).toBeCloseTo(Math.PI / 2);
      expect(distanceTo(block, states.at(-1)!)).toBeGreaterThan(5);
    }
  });

  it('stops at the side it hits, however close to a corner or the edge of the roof', () => {
    // Every position within one step, at top speed: more than the radius of the bird per step.
    for (let ahead = 0; ahead < 0.4; ahead += 0.02) {
      const from = { ...start, z: -10 + BIRD_RADIUS + ahead, speed: 22 };
      const atCorner = flyAt(wall, { ...from, x: 19.95 }, LEVEL, 2 * STEP).at(-1)!;
      expect(atCorner.z).toBeCloseTo(-10 + BIRD_RADIUS);
      expect(atCorner.x).toBeLessThan(20.2);
      const underRoof = flyAt(wall, { ...from, y: 29.95 }, LEVEL, 2 * STEP).at(-1)!;
      expect(underRoof.z).toBeCloseTo(-10 + BIRD_RADIUS);
      expect(underRoof.y).toBeCloseTo(29.95);
    }
  });

  it('keeps sliding while the player steers into the wall', () => {
    const last = flyAt(wall, { x: -15, z: -10 + BIRD_RADIUS, yaw: Math.PI / 2 }, { turn: -1, climb: 0 }, 2).at(-1)!;
    expect(last.yaw).toBeCloseTo(Math.PI / 2);
    expect(last.speed).toBeGreaterThan(12);
  });

  it('can steer away from a wall', () => {
    const last = flyAt(wall, { x: -15, z: -10 + BIRD_RADIUS, yaw: Math.PI / 2 }, RIGHT, 0.5).at(-1)!;
    expect(last.z).toBeGreaterThan(-8);
  });

  it('skims along a roof while the player descends, then flies off the edge', () => {
    const states = flyAt(roof, { y: 14 }, DIVE, 10);
    const skimming = states.filter((bird) => touches(roof, bird));
    expect(skimming.length).toBeGreaterThan(60);
    expect(Math.min(...skimming.map((bird) => bird.pitch))).toBeGreaterThanOrEqual(0);
    expect(states.at(-1)!.z).toBeLessThan(-100);
    expect(states.at(-1)!.y).toBeLessThan(5);
  });

  it('can climb away from a roof', () => {
    const landed = flyAt(roof, { y: 14 }, DIVE, 2).at(-1)!;
    expect(touches(roof, landed)).toBe(true);
    expect(flyAt(roof, landed, CLIMB, 1).at(-1)!.y).toBeGreaterThan(landed.y + 3);
  });

  it.each([-0.19, -0.1, -0.001, 0, 0.001, 0.1, 0.19])('gets past the edge of a roof at %f m from its level', (offset) => {
    const last = flyAt({ ...wall, height: 20 - offset }, {}, LEVEL, 6).at(-1)!;
    expect(distanceTo(wall, last)).toBeGreaterThan(BIRD_RADIUS);
  });

  it('never overlaps a building in a long flight with random steering', () => {
    let contacts = 0;
    for (let seed = 1; seed <= 10; seed++) {
      let state = seed;
      const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
      let bird: BirdState = START;
      let intent = LEVEL;
      for (let step = 0; step < 60 * 60; step++) {
        if (step % 45 === 0) intent = { turn: random() * 2 - 1, climb: random() * 2 - 1.1 };
        bird = stepFlight(bird, intent, STEP, CITY);
        const nearest = CITY.reduce((least, building) => Math.min(least, distanceTo(building, bird)), Infinity);
        if (nearest < BIRD_RADIUS - 1e-9) expect.fail(`seed ${seed}, step ${step}: ${nearest} m from a building`);
        if (nearest < BIRD_RADIUS + 1e-6) contacts++;
      }
    }
    expect(contacts).toBeGreaterThan(1000);
  });
});

describe('blendBird', () => {
  const from: BirdState = {
    mode: 'falling', x: 0, y: 10, z: -4, yaw: 6, pitch: -0.5, speed: 10, turnRate: -2,
    vx: 1, vy: -6, vz: 3, launchYaw: 0,
  };
  const to: BirdState = {
    mode: 'walking', x: 2, y: 20, z: -8, yaw: 7, pitch: 0.5, speed: 20, turnRate: 2,
    vx: 3, vy: -8, vz: 1, launchYaw: 4,
  };

  it('returns the ends exactly', () => {
    expect(blendBird(from, to, 0, { ...START })).toEqual({ ...from, mode: 'walking' });
    expect(blendBird(from, to, 1, { ...START })).toEqual(to);
  });

  it('mixes every number halfway into the given object and takes the later mode', () => {
    const out = { ...START };
    expect(blendBird(from, to, 0.5, out)).toBe(out);
    expect(out).toEqual({
      mode: 'walking', x: 1, y: 15, z: -6, yaw: 6.5, pitch: 0, speed: 15, turnRate: 0,
      vx: 2, vy: -7, vz: 2, launchYaw: 2,
    });
  });
});

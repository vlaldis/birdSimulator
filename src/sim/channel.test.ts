import { describe, expect, it } from 'vitest';
import { stepBird } from './bird';
import { BRIDGE, CHANNEL, DECK, DECK_BASE, EAST, FLOATING, LEVEL, PIER, SHORE } from './channel.fixture';
import type { Building } from './city';
import { BIRD_RADIUS, isAirborne, STAND_HEIGHT, START, type BirdIntent, type BirdState } from './flight';
import { isOnWater } from './ground';

// How the bird flies, lands, floats and takes off in and around a river.

const STEP = 1 / 60;
const NOTHING: BirdIntent = { turn: 0, climb: 0, takeOff: false };
const DOWN: BirdIntent = { ...NOTHING, climb: -1 };
const UP: BirdIntent = { ...NOTHING, climb: 1 };
const AFLOAT = LEVEL + STAND_HEIGHT;

const flying = (from: Partial<BirdState>): BirdState => ({ ...START, x: 30, y: -2, z: 4, yaw: EAST, ...from });

/** The given state and the one after each step. */
function play(
  from: BirdState,
  seconds: number,
  intent: BirdIntent | ((time: number) => BirdIntent),
  solids: readonly Building[] = CHANNEL,
): BirdState[] {
  const states = [from];
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    states.push(stepBird(states.at(-1)!, typeof intent === 'function' ? intent(i * STEP) : intent, STEP, solids));
  }
  return states;
}

const press = (then: BirdIntent) => (time: number) => ({ ...then, takeOff: time === 0 });
const modes = (states: readonly BirdState[]) =>
  states.map(({ mode }) => mode).filter((mode, i, all) => mode !== all[i - 1]);
const largestChange = (values: readonly number[]) =>
  values.slice(1).reduce((most, value, i) => Math.max(most, Math.abs(value - values[i]!)), 0);

describe('flying over a river', () => {
  it.each([1, -1])('passes under a bridge at top speed, direction %i', (side) => {
    for (const y of [-2.4, -1.5, -0.75]) {
      const states = play(flying({ x: -12 * side, y, yaw: EAST * side, speed: 22 }), 1.5, NOTHING);
      expect(modes(states)).toEqual(['flying']);
      expect(states.at(-1)!.x * side).toBeGreaterThan(BRIDGE);
      expect(states.every(({ y }) => y < DECK_BASE)).toBe(true);
    }
  });

  it.each([0, Math.PI])('crosses the banks 1 m above the street without a jump, heading %f', (yaw) => {
    for (const climb of [0, -0.1]) {
      const states = play(flying({ y: 1, z: 20 * Math.cos(yaw), yaw }), 3, { ...NOTHING, climb });
      expect(modes(states)).toEqual(['flying']);
      expect(Math.abs(states.at(-1)!.z)).toBeGreaterThan(SHORE);
      expect(largestChange(states.map(({ y }) => y))).toBeLessThan(0.16);
      expect(largestChange(states.map(({ pitch }) => pitch))).toBeLessThan(0.07);
      expect(Math.min(...states.map(({ y }) => y))).toBeGreaterThan(BIRD_RADIUS);
    }
  });

  it('sinks into the channel also right towards a bank, which is a wall there', () => {
    const towardsBank = flying({ y: -0.5, z: 5, yaw: Math.PI, speed: 10 });
    const openWater = flying({ y: -0.5, z: 5, speed: 10 });
    for (const from of [towardsBank, openWater]) expect(play(from, 0.1, { ...NOTHING, climb: -0.4 }).at(-1)!.pitch).toBeLessThan(-0.05);
  });

  it('skims 1 m above the water', () => {
    const states = play(flying({ x: -50, y: 4 }), 3, { ...NOTHING, climb: -0.45 }, CHANNEL.filter((solid) => solid !== DECK && solid !== PIER));
    expect(modes(states)).toEqual(['flying']);
    const lowest = Math.min(...states.map(({ y }) => y));
    expect(lowest).toBeGreaterThan(LEVEL + 0.99);
    expect(lowest).toBeLessThan(LEVEL + 1.5);
  });

  it.each([1, 0.3])('falls from the underside of a bridge into the water, climbing by %f', (climb) => {
    const states = play(flying({ x: -6, y: climb === 1 ? -2 : -1 }), 3, { ...NOTHING, climb });
    expect(modes(states)).toEqual(['flying', 'falling', 'walking']);
    expect(Math.max(...states.map(({ y }) => y))).toBeLessThanOrEqual(DECK_BASE - BIRD_RADIUS + 1e-9);
    expect(isOnWater(states.at(-1)!, CHANNEL)).toBe(true);
  });

  it.each([
    ['a bank', { yaw: Math.PI }],
    ['a pier', { x: 0, yaw: 0 }],
    ['the side of a bridge', { x: 12, y: -0.25, yaw: -EAST }],
  ])('falls into the water after flying into %s', (_, from) => {
    const states = play(flying(from), 2, NOTHING);
    expect(modes(states)).toEqual(['flying', 'falling', 'walking']);
    expect(states.at(-1)!.y).toBe(AFLOAT);
  });
});

describe('landing on water', () => {
  it.each([
    ['in the middle', { z: 0, y: 2 }],
    ['from high up', { x: -50, z: 4, y: 12 }],
    ['beside a bank', { z: SHORE - 0.25 }],
    ['beside a pier', { x: -5, z: PIER.depth / 2 + 0.25, speed: 10 }],
    ['under a bridge', { x: -6 }],
  ])('ends afloat %s', (_, from) => {
    const states = play(flying(from), 5, DOWN);
    expect(modes(states)).toEqual(['flying', 'landing', 'walking']);
    expect(states.at(-1)).toMatchObject({ y: AFLOAT, mode: 'walking' });
    expect(states.at(-1)!.speed).toBeCloseTo(0);
    expect(isOnWater(states.at(-1)!, CHANNEL)).toBe(true);
  });

  it('ends on the bridge from above it', () => {
    const last = play(flying({ x: -5, y: 1, speed: 8 }), 4, DOWN).at(-1)!;
    expect(last).toMatchObject({ mode: 'walking', y: STAND_HEIGHT });
    expect(isOnWater(last, CHANNEL)).toBe(false);
  });

  it('does not clip a bridge that the landing just runs past', () => {
    for (let x = -6; x < BRIDGE; x += 0.05) {
      for (const y of [0.6, 1.4, 2.2, 3]) {
        expect(modes(play(flying({ x, y }), 2.5, DOWN)), `x ${x}, y ${y}`).not.toContain('falling');
      }
    }
  });

  it('does not clip a thin bridge when a landing is called off right beside its edge', () => {
    for (const y of [0.25, 0.35, 0.45]) {
      const beside = flying({ mode: 'landing', x: BRIDGE + 0.1, y, yaw: 0, pitch: -0.5, speed: 10 });
      expect(modes(play(beside, 0.8, NOTHING)), `from ${y} m`).not.toContain('falling');
    }
  });
});

describe('floating', () => {
  it.each([
    [1, 0.4],
    [-1, -0.4],
    [0.5, 0.2],
  ])('paddles slowly, input %f', (climb, speed) => {
    const last = play(FLOATING, 2, { ...NOTHING, climb }).at(-1)!;
    expect(last.speed).toBeCloseTo(speed);
    expect(last.y).toBe(AFLOAT);
  });

  it('is stopped by banks and piers, and passes under a bridge', () => {
    const atBank = play({ ...FLOATING, yaw: Math.PI }, 25, UP).at(-1)!;
    expect(atBank).toMatchObject({ mode: 'walking', y: AFLOAT });
    expect(atBank.z).toBeCloseTo(SHORE - BIRD_RADIUS);
    const atPier = play({ ...FLOATING, x: 9, yaw: -EAST }, 10, UP).at(-1)!;
    expect(atPier.x).toBeCloseTo(PIER.width / 2 + BIRD_RADIUS);
    const under = play({ ...FLOATING, x: 9, z: 4, yaw: -EAST }, 50, UP).at(-1)!;
    expect(under.x).toBeLessThan(-BRIDGE);
  });

  it('falls in from a bank and from a bridge', () => {
    const onBank: BirdState = { ...FLOATING, y: STAND_HEIGHT, z: SHORE + 0.5, yaw: 0 };
    const onDeck: BirdState = { ...FLOATING, y: STAND_HEIGHT, x: BRIDGE - 0.5, z: 4 };
    for (const from of [onBank, onDeck]) {
      const states = play(from, 3, (time) => (time < 1 ? UP : NOTHING));
      expect(modes(states)).toEqual(['walking', 'falling', 'walking']);
      expect(states.at(-1)!.y).toBe(AFLOAT);
    }
  });

  it('is told apart from standing on a bridge or a bank, and from flying', () => {
    expect(isOnWater(FLOATING, CHANNEL)).toBe(true);
    expect(isOnWater({ ...FLOATING, x: 0, z: 4 }, CHANNEL)).toBe(true);
    expect(isOnWater({ ...FLOATING, x: 0, z: 4, y: STAND_HEIGHT }, CHANNEL)).toBe(false);
    expect(isOnWater({ ...FLOATING, z: SHORE + 0.5, y: STAND_HEIGHT }, CHANNEL)).toBe(false);
    expect(isOnWater({ ...FLOATING, mode: 'flying' }, CHANNEL)).toBe(false);
    expect(isOnWater({ ...FLOATING, y: STAND_HEIGHT }, [])).toBe(false);
  });
});

describe('taking off from water', () => {
  it.each([
    ['in the middle', {}],
    ['facing a bank', { z: SHORE - BIRD_RADIUS, yaw: Math.PI }],
    ['in a corner', { x: 60 - BIRD_RADIUS, z: SHORE - BIRD_RADIUS, yaw: 2.5 }],
    ['facing a pier', { x: 0, z: PIER.depth / 2 + BIRD_RADIUS, yaw: 0 }],
    ['under a bridge', { x: 0, z: 4 }],
    ['towards a bridge', { x: BRIDGE + 3, z: 4, yaw: -EAST }],
  ])('flies off %s without a crash', (_, from) => {
    const states = play({ ...FLOATING, ...from }, 1.7, press(NOTHING));
    expect(modes(states)).toEqual(['walking', 'takingOff', 'flying']);
  });

  it('climbs out of the channel', () => {
    const states = play(FLOATING, 2, press(UP));
    expect(modes(states)).toEqual(['walking', 'takingOff', 'flying']);
    expect(states.at(-1)!.y).toBeGreaterThan(2);
  });
});

describe('random play in the channel', () => {
  /** From the centre of the bird to the box; 0 inside. */
  const gapTo = ({ x, y, z }: BirdState, box: Building) =>
    Math.hypot(
      Math.max(Math.abs(x - box.x) - box.width / 2, 0),
      Math.max(y - box.height, (box.base ?? -Infinity) - y, 0),
      Math.max(Math.abs(z - box.z) - box.depth / 2, 0),
    );

  it('never ends in something solid or below the ground, and never jumps', () => {
    const walls = CHANNEL.filter(({ water }) => !water);
    const problems: string[] = [];
    const seen = new Set<string>();
    for (let seed = 1; seed <= 150; seed++) {
      let state = seed * 7919;
      const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
      random();
      let bird = flying({ x: random() * 40 - 20, y: random() < 0.5 ? -2.2 + random() : 1 + random() * 4, z: random() * 10 - 5, yaw: random() * 7 });
      if (walls.some((box) => gapTo(bird, box) < BIRD_RADIUS)) continue;
      let intent = NOTHING;
      for (let step = 0; step < 60 * 30; step++) {
        if (step % 30 === 0) intent = { ...NOTHING, turn: random() * 2 - 1, climb: random() < 0.4 ? -1 : random() * 2 - 1 };
        const before = bird;
        bird = stepBird(before, { ...intent, takeOff: random() < 0.02 }, STEP, CHANNEL);
        if (before.mode !== bird.mode) seen.add(`${before.mode} > ${bird.mode}`);
        if (isOnWater(bird, CHANNEL)) seen.add('afloat');
        const gap = Math.min(...walls.map((box) => gapTo(bird, box)));
        const overWater = Math.abs(bird.z) <= SHORE && Math.abs(bird.x) <= 60;
        const moved = Math.hypot(bird.x - before.x, bird.y - before.y, bird.z - before.z);
        const fastest = Math.max(before.speed, bird.speed, Math.hypot(before.vx, before.vy, before.vz)) + 2.5;
        const isBad =
          gap < (bird.mode === 'flying' ? BIRD_RADIUS - 1e-9 : 1e-9) ||
          bird.y < (overWater ? AFLOAT : STAND_HEIGHT) - 1e-9 ||
          (isAirborne(bird.mode) && moved > fastest * STEP);
        if (isBad) problems.push(`seed ${seed}, step ${step}, ${before.mode} > ${bird.mode}: gap ${gap}, moved ${moved}, y ${bird.y}`);
        if (isBad) break;
      }
    }
    expect(problems).toEqual([]);
    expect([...seen]).toEqual(
      expect.arrayContaining(['afloat', 'flying > landing', 'landing > walking', 'flying > falling', 'falling > walking', 'takingOff > flying']),
    );
  });
});

import { describe, expect, it } from 'vitest';
import { SOLIDS } from './city-design';
import { STAND_HEIGHT, START, type BirdState, type PlayerIntent } from './flight';
import { COOLDOWN } from './poop';
import { nextRandom } from './random';
import type { Landing } from './street-life';
import { createWorld, predictDrop, stepWorld, type World } from './world';

const STEP = 1 / 60;
const NOTHING: PlayerIntent = { turn: 0, climb: 0, takeOff: false, drop: false };
const DROP: PlayerIntent = { ...NOTHING, drop: true };
const COOLDOWN_STEPS = Math.round(COOLDOWN / STEP);

function worldWith(bird: Partial<BirdState>, seed = 1): World {
  const world = createWorld(seed);
  world.bird = { ...world.bird, ...bird };
  return world;
}

/** On the flat part of a roof, and on the road in the middle of a crossing. */
const house = SOLIDS[90]!;
const ON_ROOF: Partial<BirdState> = { mode: 'walking', x: house.x, y: house.height + STAND_HEIGHT, z: house.z, speed: 0 };
const ON_STREET: Partial<BirdState> = { mode: 'walking', x: 0, y: STAND_HEIGHT, z: 0, speed: 0 };

const emptyLanding = (): Landing => ({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, seconds: 0, willHit: false });

/** Flies, drops and takes off at random, the same way for the same seed. */
function play(world: World, steps: number, seed: number): void {
  const random = { seed };
  let intent = NOTHING;
  for (let i = 0; i < steps; i++) {
    if (i % 30 === 0) intent = { ...NOTHING, turn: nextRandom(random) * 2 - 1, climb: nextRandom(random) * 2 - 1.2 };
    stepWorld(world, { ...intent, drop: nextRandom(random) < 0.05, takeOff: nextRandom(random) < 0.02 }, STEP);
  }
}

describe('createWorld', () => {
  it('starts with a flying bird, 1,200 people and nothing dropped', () => {
    const { bird, life } = createWorld(1);
    expect(bird).toEqual(START);
    expect(life.people).toHaveLength(1200);
    expect(life).toMatchObject({ drops: [], splats: [], cooldown: 0, score: { hits: 0, streak: 0, lastHitPerson: -1 } });
  });
});

describe('stepWorld', () => {
  it('moves the bird and the people', () => {
    const world = createWorld(1);
    const before = { bird: world.bird, person: { ...world.life.people[0]! } };
    stepWorld(world, NOTHING, STEP);
    expect(before.bird).toEqual(START);
    expect(world.bird.z).toBeLessThan(START.z);
    const [person] = world.life.people;
    expect([person!.x, person!.z]).not.toEqual([before.person.x, before.person.z]);
    expect(world.life.drops).toHaveLength(0);
  });

  it.each([
    ['flying', {}],
    ['walking on a roof', ON_ROOF],
    ['walking on the street', ON_STREET],
  ])('drops while %s', (_, bird) => {
    const world = worldWith(bird);
    stepWorld(world, DROP, STEP);
    expect(world.life.drops).toHaveLength(1);
  });

  it.each(['falling', 'takingOff'] as const)('loses a press while %s', (mode) => {
    const world = worldWith({ mode, y: 30, launchYaw: 3 });
    stepWorld(world, DROP, STEP);
    expect(world.life).toMatchObject({ drops: [], cooldown: 0, nextId: 0 });
  });

  it('drops once more when the press comes in the same step as the take-off', () => {
    const world = worldWith(ON_ROOF);
    stepWorld(world, { ...DROP, takeOff: true }, STEP);
    expect(world.bird.mode).toBe('takingOff');
    expect(world.life.drops).toHaveLength(1);
  });

  it('loses a press during the cooldown instead of saving it for later', () => {
    const world = worldWith({ y: 100 });
    stepWorld(world, DROP, STEP);
    for (let i = 1; i < COOLDOWN_STEPS; i++) stepWorld(world, DROP, STEP);
    expect(world.life.nextId).toBe(1);
    for (let i = 0; i < 5; i++) stepWorld(world, NOTHING, STEP);
    expect(world.life.nextId).toBe(1);
    stepWorld(world, DROP, STEP);
    expect(world.life.nextId).toBe(2);
  });

  it('lands where it was predicted in the moment of the press', () => {
    const world = worldWith({ pitch: 0.2 });
    const landing = emptyLanding();
    // Nobody in the way.
    world.life.people = [];
    expect(predictDrop(world, landing)).toBe(true);
    stepWorld(world, DROP, STEP);
    while (world.life.drops.length > 0) stepWorld(world, NOTHING, STEP);
    const [splat] = world.life.splats;
    for (const key of ['x', 'y', 'z', 'nx', 'ny', 'nz'] as const) expect(splat![key]).toBeCloseTo(landing[key], 6);
  });

  it('counts a person who was predicted to be hit', () => {
    const world = createWorld(1);
    const landing = emptyLanding();
    const victim = world.life.people[0]!;
    world.life.people = [victim];
    // Right above them, while they stand still.
    world.bird = { ...world.bird, x: victim.x, y: 6, z: victim.z, speed: 0 };
    Object.assign(victim, { speed: 0, reaction: 'outraged', reactionAge: 0 });
    predictDrop(world, landing);
    expect(landing.willHit).toBe(true);
    stepWorld(world, DROP, STEP);
    while (world.life.drops.length > 0) stepWorld(world, NOTHING, STEP);
    expect(world.life.score).toMatchObject({ hits: 1, streak: 1, lastHitPerson: victim.id });
  });

  it('keeps the streak of a bird that drops on the roof it walks on', () => {
    const world = worldWith(ON_ROOF);
    world.life.score.streak = 3;
    stepWorld(world, DROP, STEP);
    for (let i = 0; i < 30; i++) stepWorld(world, NOTHING, STEP);
    expect(world.life.splats).toHaveLength(1);
    expect(world.life.score.streak).toBe(3);
  });

  it('gives the same result for the same seed and input, also when saved and loaded in between', () => {
    const a = createWorld(5);
    const b = createWorld(5);
    // Enough to meet each other, and quick to step.
    for (const { life } of [a, b]) life.people.length = 200;
    play(a, 300, 1);
    play(b, 300, 1);
    expect(b.life.nextId).toBeGreaterThan(5);
    // JSON also has no negative zero, which would be the only difference.
    const saved = JSON.stringify(b);
    expect(saved).toBe(JSON.stringify(a));
    const loaded = JSON.parse(saved) as World;
    play(a, 300, 2);
    play(loaded, 300, 2);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(a));
    expect(JSON.stringify(createWorld(6).life.people)).not.toBe(JSON.stringify(createWorld(5).life.people));
  });
});

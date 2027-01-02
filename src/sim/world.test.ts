import { describe, expect, it } from 'vitest';
import { STAND_HEIGHT, START, type BirdState, type PlayerIntent } from './flight';
import { COOLDOWN } from './poop';
import { nextRandom } from './random';
import { BROAD_SOLIDS, FURNITURE, SEATS, SOLIDS } from './solids';
import type { Landing, Person, Player } from './street-life';
import { createPlayer, createWorld, predictDrop, stepWorld, type World } from './world';

const STEP = 1 / 60;
const NOTHING: PlayerIntent = { turn: 0, climb: 0, takeOff: false, drop: false, attack: false };
const DROP: PlayerIntent = { ...NOTHING, drop: true };
const ATTACK: PlayerIntent = { ...NOTHING, attack: true };
const COOLDOWN_STEPS = Math.round(COOLDOWN / STEP);

function worldWith(bird: Partial<BirdState>, seed = 1): World {
  const world = createWorld(seed);
  const [player] = world.players as [Player];
  player.bird = { ...player.bird, ...bird };
  return world;
}

/** On the flat part of a roof, and on the road in the middle of a crossing. */
const house = SOLIDS.find(({ x, z }) => x === -15 && z === 15)!;
const ON_ROOF: Partial<BirdState> = { mode: 'walking', x: house.x, y: house.height + STAND_HEIGHT, z: house.z, speed: 0 };
const ON_STREET: Partial<BirdState> = { mode: 'walking', x: 0, y: STAND_HEIGHT, z: 0, speed: 0 };

const emptyLanding = (): Landing => ({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, seconds: 0, willHit: false });

/** Flies, drops and takes off at random, the same way for the same seed. */
function play(world: World, steps: number, seed: number): void {
  const random = { seed };
  let intent = NOTHING;
  for (let i = 0; i < steps; i++) {
    if (i % 30 === 0) intent = { ...NOTHING, turn: nextRandom(random) * 2 - 1, climb: nextRandom(random) * 2 - 1.2 };
    const intents = world.players.map((_, player) => ({
      ...intent,
      turn: player === 0 ? intent.turn : -intent.turn,
      drop: nextRandom(random) < 0.05,
      takeOff: nextRandom(random) < 0.02,
      attack: nextRandom(random) < 0.05,
    }));
    stepWorld(world, intents, STEP);
  }
}

describe('createWorld', () => {
  it('starts with one player in flight, 1,200 people and nothing dropped', () => {
    const { players, life } = createWorld(1);
    expect(players).toHaveLength(1);
    expect(players[0]).toMatchObject({ bird: START, cooldown: 0, score: { hits: 0, streak: 0, lastHitPerson: -1 } });
    expect(life.people).toHaveLength(1200);
    expect(life.people.filter(({ seat }) => SEATS[seat])).toHaveLength(100);
    expect(life).toMatchObject({ drops: [], splats: [], ripples: [], nextId: 0 });
  });
});

describe('stepWorld', () => {
  it('moves the bird and the people', () => {
    const world = createWorld(1);
    const before = { bird: world.players[0]!.bird, person: { ...world.life.people[0]! } };
    stepWorld(world, [NOTHING], STEP);
    expect(before.bird).toEqual(START);
    expect(world.players[0]!.bird.z).toBeLessThan(START.z);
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
    stepWorld(world, [DROP], STEP);
    expect(world.life.drops).toHaveLength(1);
  });

  it.each(['falling', 'takingOff'] as const)('loses a press while %s', (mode) => {
    const world = worldWith({ mode, y: 30, launchYaw: 3 });
    stepWorld(world, [DROP], STEP);
    expect(world.life).toMatchObject({ drops: [], nextId: 0 });
    expect(world.players[0]!.cooldown).toBe(0);
  });

  it('drops once more when the press comes in the same step as the take-off', () => {
    const world = worldWith(ON_ROOF);
    stepWorld(world, [{ ...DROP, takeOff: true }], STEP);
    expect(world.players[0]!.bird.mode).toBe('takingOff');
    expect(world.life.drops).toHaveLength(1);
  });

  it('loses a press during the cooldown instead of saving it for later', () => {
    const world = worldWith({ y: 100 });
    stepWorld(world, [DROP], STEP);
    for (let i = 1; i < COOLDOWN_STEPS; i++) stepWorld(world, [DROP], STEP);
    expect(world.life.nextId).toBe(1);
    for (let i = 0; i < 5; i++) stepWorld(world, [NOTHING], STEP);
    expect(world.life.nextId).toBe(1);
    stepWorld(world, [DROP], STEP);
    expect(world.life.nextId).toBe(2);
  });

  it('lands where it was predicted in the moment of the press', () => {
    const world = worldWith({ pitch: 0.2 });
    const landing = emptyLanding();
    // Nobody in the way.
    world.life.people = [];
    expect(predictDrop(world.players[0]!.bird, world.life, landing)).toBe(true);
    stepWorld(world, [DROP], STEP);
    while (world.life.drops.length > 0) stepWorld(world, [NOTHING], STEP);
    const [splat] = world.life.splats;
    for (const key of ['x', 'y', 'z', 'nx', 'ny', 'nz'] as const) expect(splat![key]).toBeCloseTo(landing[key], 6);
  });

  it('drops through the trunk of a tree, and says so', () => {
    const { box } = FURNITURE.find(({ kind }) => kind === 'tree')!;
    expect(BROAD_SOLIDS).not.toContain(box);
    const world = worldWith({ x: box.x, y: 9, z: box.z, speed: 0 });
    const landing = emptyLanding();
    world.life.people = [];
    predictDrop(world.players[0]!.bird, world.life, landing);
    expect(landing.ny).toBe(1);
    expect(landing.y).toBeCloseTo(0, 9);
    stepWorld(world, [DROP], STEP);
    while (world.life.drops.length > 0) stepWorld(world, [NOTHING], STEP);
    expect(world.life.splats[0]!.y).toBeCloseTo(0, 9);
  });

  it('counts a person who was predicted to be hit', () => {
    const world = createWorld(1);
    const landing = emptyLanding();
    const victim = world.life.people[0]!;
    world.life.people = [victim];
    // Right above them, while they stand still.
    world.players[0]!.bird = { ...world.players[0]!.bird, x: victim.x, y: 6, z: victim.z, speed: 0 };
    Object.assign(victim, { speed: 0, reaction: 'outraged', reactionAge: 0 });
    predictDrop(world.players[0]!.bird, world.life, landing);
    expect(landing.willHit).toBe(true);
    stepWorld(world, [DROP], STEP);
    while (world.life.drops.length > 0) stepWorld(world, [NOTHING], STEP);
    expect(world.players[0]!.score).toMatchObject({ hits: 1, streak: 1, lastHitPerson: victim.id });
  });

  it('keeps the streak of a bird that drops on the roof it walks on', () => {
    const world = worldWith(ON_ROOF);
    world.players[0]!.score.streak = 3;
    stepWorld(world, [DROP], STEP);
    for (let i = 0; i < 30; i++) stepWorld(world, [NOTHING], STEP);
    expect(world.life.splats).toHaveLength(1);
    expect(world.players[0]!.score.streak).toBe(3);
  });

  it('pecks the marked person, which changes no score, and still counts a drop on them', () => {
    const world = worldWith({});
    const { life, players } = world;
    const [player] = players as [Player];
    life.people.length = 1;
    const [victim] = life.people as [Person];
    Object.assign(player.score, { hits: 2, streak: 2, bestStreak: 2, lastHitPerson: 7, lastHitAge: 1 });
    const forward = { x: Math.sin(victim.yaw), z: -Math.cos(victim.yaw) };
    player.bird = { ...START, x: victim.x - forward.x * 9, y: 3, z: victim.z - forward.z * 9, yaw: victim.yaw };
    stepWorld(world, [NOTHING], STEP);
    expect(player.attack).toMatchObject({ phase: 'idle', target: 0 });
    stepWorld(world, [ATTACK], STEP);
    expect(player.attack.phase).toBe('swoop');
    for (let i = 0; i < 90 && player.attack.phase === 'swoop'; i++) stepWorld(world, [NOTHING], STEP);
    expect(player.attack).toMatchObject({ phase: 'peck', target: 0 });
    expect(victim.reaction).toBe('startled');
    expect(player.score).toMatchObject({ hits: 2, streak: 2, bestStreak: 2, lastHitPerson: 7 });

    // The person needs a moment to stop.
    for (let i = 0; i < 30; i++) stepWorld(world, [NOTHING], STEP);
    player.bird = { ...START, x: victim.x, y: 6, z: victim.z, speed: 0 };
    stepWorld(world, [DROP], STEP);
    while (life.drops.length > 0) stepWorld(world, [NOTHING], STEP);
    expect(victim).toMatchObject({ reaction: 'outraged', provokedBy: 0 });
    expect(player.score).toMatchObject({ hits: 3, streak: 3, lastHitPerson: 0 });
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

describe('stepWorld with two players', () => {
  function twoPlayers(seed = 1): World {
    const world = createWorld(seed);
    const second = createPlayer();
    // In the next street.
    second.bird = { ...second.bird, x: 30 };
    world.players.push(second);
    return world;
  }

  it('gives each bird only its own intent', () => {
    const both = twoPlayers();
    const alone = createWorld(1);
    const intent = { ...NOTHING, turn: 0.3, climb: 0.5 };
    for (let i = 0; i < 60; i++) {
      stepWorld(both, [intent, i === 10 ? DROP : NOTHING], STEP);
      stepWorld(alone, [intent], STEP);
    }
    expect(both.players[0]).toEqual(alone.players[0]);
    expect(both.players[1]!.bird).toMatchObject({ x: 30, yaw: 0, y: START.y });
    expect(both.life.drops.map(({ owner }) => owner)).toEqual([1]);
  });

  it('lets both drop in the same step, and keeps the fall of one apart from the flight of the other', () => {
    const world = twoPlayers();
    world.players[0]!.bird = { ...START, ...ON_ROOF, x: house.x + 30, y: house.height + 5, mode: 'falling' };
    stepWorld(world, [DROP, DROP], STEP);
    expect(world.players.map(({ bird }) => bird.mode)).toEqual(['falling', 'flying']);
    expect(world.life.drops.map(({ owner }) => owner)).toEqual([1]);
    world.players[0]!.bird = { ...START };
    world.players[1]!.cooldown = 0;
    stepWorld(world, [DROP, DROP], STEP);
    expect(world.life.drops.map(({ owner }) => owner)).toEqual([1, 0, 1]);
  });

  it('gives the same result for the same seed and input, also when saved and loaded in between', () => {
    const a = twoPlayers(5);
    const b = twoPlayers(5);
    for (const { life } of [a, b]) life.people.length = 200;
    play(a, 300, 1);
    play(b, 300, 1);
    const saved = JSON.stringify(b);
    expect(saved).toBe(JSON.stringify(a));
    const loaded = JSON.parse(saved) as World;
    play(a, 300, 2);
    play(loaded, 300, 2);
    expect(JSON.stringify(loaded)).toBe(JSON.stringify(a));
  });
});

import { describe, expect, it, vi } from 'vitest';
import { LEVEL } from './channel.fixture';
import { STAND_HEIGHT, type PlayerIntent } from './flight';
import { nextRandom } from './random';
import type { Player } from './street-life';
import { createPlayer, createWorld, stepWorld, type World } from './world';

// The whole game with a river where the bird starts.

vi.mock('./solids', async (importOriginal) => {
  const original = await importOriginal<typeof import('./solids')>();
  const { mapSolids } = await import('./solid-map');
  const { mapForAttack } = await import('./attack');
  const { CHANNEL } = await import('./channel.fixture');
  return { ...original, solidsNear: mapSolids(CHANNEL), ATTACK_SOLIDS: mapForAttack(CHANNEL), BROAD_SOLIDS: CHANNEL };
});

const STEP = 1 / 60;
const NOTHING: PlayerIntent = { turn: 0, climb: 0, takeOff: false, drop: false, attack: false };

function riverWorld(): World {
  const world = createWorld(3);
  world.players.push(createPlayer());
  world.life.people = world.life.people.slice(0, 40);
  world.players.forEach((player, i) => (player.bird = { ...player.bird, x: 30, y: 2, z: i * 4 - 2, yaw: Math.PI / 2 }));
  return world;
}

describe('a game with a river', () => {
  it('shows one ripple, of full age, where a bird lands on the water', () => {
    const world = riverWorld();
    const [first] = world.players as [Player];
    let steps = 0;
    while (world.life.ripples.length === 0 && steps++ < 600) stepWorld(world, [{ ...NOTHING, climb: -1 }, NOTHING], STEP);
    expect(first.bird).toMatchObject({ mode: 'walking', y: LEVEL + STAND_HEIGHT });
    expect(world.life.ripples).toMatchObject([{ x: first.bird.x, z: first.bird.z, age: 0, size: 1 }]);
    for (let i = 0; i < 60; i++) stepWorld(world, [NOTHING, NOTHING], STEP);
    expect(world.life.ripples).toHaveLength(1);
    expect(world.life.ripples[0]!.age).toBeCloseTo(1);
    for (let i = 0; i < 31; i++) stepWorld(world, [NOTHING, NOTHING], STEP);
    expect(world.life.ripples).toHaveLength(0);
  });

  it('gives the same result for the same seed and input, also when saved and loaded in between', () => {
    const play = (saves: boolean) => {
      let world = riverWorld();
      const random = { seed: 9 };
      let ripples = 0;
      for (let i = 0; i < 1800; i++) {
        const intents = world.players.map(() => ({
          turn: nextRandom(random) * 2 - 1,
          climb: i % 240 < 150 ? -1 : 0,
          takeOff: i % 240 === 200,
          drop: nextRandom(random) < 0.05,
          attack: nextRandom(random) < 0.05,
        }));
        stepWorld(world, intents, STEP);
        ripples = Math.max(ripples, world.life.ripples.length);
        if (saves && i % 50 === 0) world = JSON.parse(JSON.stringify(world)) as World;
      }
      expect(ripples).toBeGreaterThan(2);
      return world;
    };
    expect(play(true)).toEqual(play(false));
  });
});

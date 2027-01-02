import { describe, expect, it } from 'vitest';
import { createAttack, startAttack, steerAttack, stepAttack } from './attack';
import { stepBird } from './bird';
import { CITY, type Building } from './city';
import { groundHeight, resolveCollision, resolveWalls } from './collision';
import { BIRD_RADIUS, STAND_HEIGHT, START, type BirdIntent, type BirdState } from './flight';
import { isOnWater } from './ground';
import { createPeople } from './people';
import { predictLanding, releaseDrop, stepPoop } from './poop';
import { nextRandom } from './random';
import { RIVER, RIVER_SOLIDS, WATER_LEVEL } from './river';
import { ATTACK_SOLIDS, BROAD_SOLIDS, SEATS, solidsNear } from './solids';
import type { Landing, Person, Player, StreetLife } from './street-life';
import { createWalkGraph, STREET } from './streets';
import { createPlayer } from './world';

// The bird, its beak and its drops on the river of the game itself.

const STEP = 1 / 60;
const NOTHING: BirdIntent = { turn: 0, climb: 0, takeOff: false };
const UP: BirdIntent = { ...NOTHING, climb: 1 };
const AFLOAT = WATER_LEVEL + STAND_HEIGHT;
const { bridges, water } = RIVER;
const everybody = createPeople(createWalkGraph(CITY, RIVER.cells), 1200, { seed: 2 }, SEATS, 100);

const step = (bird: BirdState, intent: BirdIntent) => stepBird(bird, intent, STEP, solidsNear(bird.x, bird.z));
const isIn = ({ x, z, width, depth }: Building, atX: number, atZ: number) =>
  Math.abs(atX - x) < width / 2 && Math.abs(atZ - z) < depth / 2;

/** Whether a bird can fly there. */
function isFree({ x, y, z }: BirdState): boolean {
  const near = solidsNear(x, z);
  return y >= groundHeight(x, z, near) + BIRD_RADIUS && !resolveCollision(x, y, z, BIRD_RADIUS, near);
}

/** What happens in this time. The first intent lasts one step, the second the rest. */
function play(from: BirdState, seconds: number, first: BirdIntent, rest = first) {
  const modes = new Set([from.mode]);
  let bird = from;
  for (let i = 0; i < seconds / STEP; i++) {
    bird = step(bird, i === 0 ? first : rest);
    modes.add(bird.mode);
  }
  return { bird, modes: [...modes] };
}

const createLife = (people: Person[]): StreetLife => ({ random: { seed: 1 }, people, drops: [], splats: [], ripples: [], nextId: 0 });
const playerWith = (bird: BirdState): Player => ({ ...createPlayer(), bird, attack: createAttack() });
/** Copies that stand still, with ids that fit their places in the list. */
const standing = (people: readonly Person[]): Person[] => people.map((person, id) => ({ ...person, id, speed: 0, walkSpeed: 0 }));

describe('flying under the seven bridges', () => {
  it.each(bridges.map((bridge) => [`${bridge.style} at ${bridge.deck.x}, ${bridge.deck.z}`, bridge] as const))('%s, both ways at top speed', (_, { along, deck, solids }) => {
    const piers = solids.filter(({ height }) => height < 0);
    const length = (along === 'x' ? deck.width : deck.depth) / 2;
    let passed = 0;
    for (const way of [-1, 1]) {
      for (let aside = 0.3 - length; aside < length - 0.25; aside += 0.35) {
        // Where a pier stands, or too close to it.
        if (piers.some((pier) => Math.abs(aside - (along === 'x' ? pier.x - deck.x : pier.z - deck.z)) < (along === 'x' ? pier.width : pier.depth) / 2 + 0.25)) continue;
        for (const y of [WATER_LEVEL + 1, -1.5, -0.75]) {
          const before = way * (STREET / 2 + 2);
          const from: BirdState = { ...START, x: deck.x + (along === 'x' ? aside : -before), y, z: deck.z + (along === 'x' ? before : aside), yaw: along === 'x' ? (way > 0 ? 0 : Math.PI) : (way * Math.PI) / 2, speed: 22 };
          const { bird, modes } = play(from, 1, NOTHING);
          if (modes.join() !== 'flying') expect.fail(`${modes} from ${from.x}, ${from.y}, ${from.z}`);
          // Out on the other side, still below the street.
          expect(along === 'x' ? (deck.z - bird.z) * way : (bird.x - deck.x) * way).toBeGreaterThan(STREET / 2);
          expect(bird.y).toBeLessThan(-0.5);
          passed++;
        }
      }
    }
    expect(passed).toBeGreaterThan(100);
  });
});

describe('getting out of the water', () => {
  /** All over the river and the harbour, close to every wall, and in the bay as far as it matters. */
  const places: BirdState[] = [];
  const piers = bridges.flatMap(({ solids }) => solids).filter(({ height }) => height < 0);
  for (const { x, z, width, depth } of water) {
    const [endX, endZ] = [Math.min(x + width / 2, 250), z + depth / 2];
    const along = (from: number, to: number) => {
      const values = [from + 0.02, from + 0.1, from + BIRD_RADIUS];
      for (let at = from + 1; at < to - 0.5; at += 2.3) values.push(at);
      return [...values, to - BIRD_RADIUS, to - 0.02];
    };
    for (const atX of along(x - width / 2, endX)) {
      for (const atZ of along(z - depth / 2, endZ)) {
        // A bird that has dropped off the edge of a bank or a bridge can overlap the wall there, but it never gets into a pier.
        if (resolveWalls(atX, atZ, WATER_LEVEL, BIRD_RADIUS - 0.01, piers)) continue;
        places.push({ ...START, mode: 'walking', x: atX, y: AFLOAT, z: atZ, yaw: places.length * 1.9, speed: 0 });
      }
    }
  }

  it('takes off from everywhere, whatever the heading, and flies on without a crash', () => {
    expect(places.length).toBeGreaterThan(2000);
    for (const from of places) {
      expect(isOnWater(from, RIVER_SOLIDS)).toBe(true);
      const { modes, bird } = play(from, 1.7, { ...NOTHING, takeOff: true }, NOTHING);
      if (modes.join() !== 'walking,takingOff,flying') expect.fail(`${modes} from ${from.x}, ${from.z} at yaw ${from.yaw}, ends at ${bird.x}, ${bird.z}`);
    }
  }, 30_000);

  it('climbs out over the streets from everywhere between the bridges', () => {
    let tried = 0;
    for (const from of places) {
      // Under a bridge, or right before one, the bird has to get past it first.
      if (bridges.some(({ deck }) => Math.abs(from.x - deck.x) < deck.width / 2 + 9 && Math.abs(from.z - deck.z) < deck.depth / 2 + 9)) continue;
      tried++;
      const { bird } = play(from, 2, { ...UP, takeOff: true }, UP);
      if (bird.mode !== 'flying' || bird.y < 1) expect.fail(`${bird.mode} at ${bird.y} m from ${from.x}, ${from.z} at yaw ${from.yaw}`);
    }
    expect(tried).toBeGreaterThan(500);
  }, 30_000);
});

describe('people above the river', () => {
  const mark = (life: StreetLife, player: Player) => {
    stepAttack(life, [player], 0, ATTACK_SOLIDS, STEP);
    return player.attack.target;
  };

  it('are never marked through a bridge, from the air or afloat', () => {
    for (const { deck } of bridges) {
      const people = standing(Array.from({ length: 60 }, (_, i) => ({
        ...everybody[i]!,
        x: deck.x + ((i % 10) / 9 - 0.5) * (deck.width - 1),
        z: deck.z + (Math.floor(i / 10) / 5 - 0.5) * (deck.depth - 1),
      })));
      for (let i = 0; i < 64; i++) {
        const from: BirdState = { ...START, x: deck.x + ((i % 4) - 1.5) * (deck.width / 5), z: deck.z + ((i >> 2) % 4 - 1.5) * (deck.depth / 5), yaw: (i >> 4) * 1.6 };
        for (const bird of [{ ...from, y: -2 }, { ...from, y: -0.8, pitch: 0.5 }, { ...from, mode: 'walking' as const, y: AFLOAT, speed: 0 }]) {
          const target = mark(createLife(people), playerWith(bird));
          if (target !== -1) expect.fail(`${bird.mode} at ${bird.x}, ${bird.y}, ${bird.z} marks ${people[target]!.x}, ${people[target]!.z}`);
        }
      }
    }
  });

  it('are reached when they are marked near a bank or a bridge, also from down in the channel', () => {
    const random = { seed: 8 };
    const between = (min: number, max: number) => min + (max - min) * nextRandom(random);
    const river = water.slice(0, 4);
    const fromBelow = new Set<number>();
    let marked = 0;
    for (let i = 0; i < 1500; i++) {
      const { x, z, width, depth } = river[i % river.length]!;
      const bird: BirdState = {
        ...START,
        x: x + between(-0.5, 0.5) * (width + 16),
        y: i % 2 ? between(-2.4, 0) : between(1, 6),
        z: z + between(-0.5, 0.5) * (depth + 16),
        yaw: between(0, 2 * Math.PI),
      };
      if (!isFree(bird)) continue;
      const people = standing(everybody.filter((person) => Math.hypot(person.x - bird.x, person.z - bird.z) < 25));
      const life = createLife(people);
      const player = playerWith(bird);
      const target = mark(life, player);
      if (target === -1) continue;
      marked++;
      if (bird.y < 0) fromBelow.add(i);
      startAttack(life, [player], 0);
      for (let time = 0; time < 2.4; time += STEP) {
        player.bird = step(player.bird, steerAttack(life, player, NOTHING, ATTACK_SOLIDS, STEP));
        stepAttack(life, [player], 0, ATTACK_SOLIDS, STEP);
        if (player.bird.mode === 'falling' && people[target]!.reaction === 'none') break;
      }
      if (people[target]!.reaction !== 'startled') expect.fail(`misses from ${bird.x}, ${bird.y}, ${bird.z} at yaw ${bird.yaw}: ${player.bird.mode}`);
    }
    expect(marked).toBeGreaterThan(100);
    expect(fromBelow.size).toBeGreaterThan(5);
  }, 30_000);
});

describe('drops over the river', () => {
  it('come down where it was predicted: on water, banks, bridges and what stands around', () => {
    const random = { seed: 6 };
    const between = (min: number, max: number) => min + (max - min) * nextRandom(random);
    const counts = { water: 0, street: 0, wall: 0, underside: 0, bridge: 0 };
    for (let i = 0; i < 1200; i++) {
      // Half of them around a bridge.
      const { x, z, width, depth } = i % 2 ? bridges[(i >> 1) % bridges.length]!.deck : water[(i >> 1) % 4]!;
      const bird: BirdState = {
        ...START,
        x: x + between(-0.5, 0.5) * (width + 12),
        y: i % 3 ? between(1, 25) : between(-2.5, -0.8),
        z: z + between(-0.5, 0.5) * (depth + 12),
        yaw: between(0, 2 * Math.PI),
        pitch: between(-0.75, 0.75),
        speed: between(10, 22),
      };
      if (!isFree(bird)) continue;
      // No drop gets further than this, and the whole city would take long.
      const solids = BROAD_SOLIDS.filter((box) => Math.abs(box.x - bird.x) < box.width / 2 + 60 && Math.abs(box.z - bird.z) < box.depth / 2 + 60);
      const landing: Landing = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, seconds: 0, willHit: false };
      const life = createLife([]);
      const player = playerWith(bird);
      expect(predictLanding(bird, life.people, solids, landing)).toBe(true);
      releaseDrop(life, [player], 0, solids);
      let seconds = 0;
      for (; life.drops.length > 0 && seconds < 10; seconds += STEP) stepPoop(life, [player], solids, STEP);
      expect(Math.abs(seconds - landing.seconds)).toBeLessThanOrEqual(STEP + 1e-9);
      const [splat] = life.splats;
      const [ripple] = life.ripples;
      expect(life.splats.length + life.ripples.length).toBe(1);
      for (const key of ['x', 'y', 'z'] as const) expect((splat ?? ripple)![key]).toBeCloseTo(landing[key], 6);
      if (splat) for (const key of ['nx', 'ny', 'nz'] as const) expect(splat[key]).toBeCloseTo(landing[key], 6);
      const isOverDeck = bridges.some(({ deck }) => isIn(deck, landing.x, landing.z));
      if (ripple) {
        expect(ripple.y).toBe(WATER_LEVEL);
        counts.water++;
      } else if (landing.ny < 0) counts.underside++;
      else if (landing.ny === 0) counts.wall++;
      else if (isOverDeck) counts.bridge++;
      else counts.street++;
      // Everything below the street is in the river.
      const isInRiver = groundHeight(landing.x + landing.nx * 0.01, landing.z + landing.nz * 0.01, water) === WATER_LEVEL;
      if (landing.y < -0.01 && !isInRiver) expect.fail(`from ${bird.x}, ${bird.y}, ${bird.z} to ${Object.values(landing)}`);
    }
    for (const [surface, count] of Object.entries(counts)) expect(count, surface).toBeGreaterThan(3);
  }, 30_000);
});

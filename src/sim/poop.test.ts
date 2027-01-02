import { describe, expect, it } from 'vitest';
import { BRIDGE, CHANNEL, DECK_BASE, EAST, FLOATING, LEVEL, SHORE } from './channel.fixture';
import { CITY, type Building } from './city';
import { STAND_HEIGHT, START, type BirdState } from './flight';
import { averageSpeed, bodyBehind, createPeople, SEAT_BEHIND, stepPeople } from './people';
import {
  COOLDOWN,
  DIRTY_TIME,
  HIT_RADIUS,
  MAX_DROPS,
  MAX_SPLATS,
  predictLanding,
  releaseDrop,
  SPLAT_LIFETIME,
  stepPoop,
} from './poop';
import { nextRandom } from './random';
import type { Landing, Person, Player, StreetLife } from './street-life';
import { createWalkGraph } from './streets';
import { createPlayer } from './world';

const DT = 1 / 60;
const [template] = createPeople(createWalkGraph(CITY), 1, { seed: 1 });

/** A person who stands still unless told otherwise. */
const personAt = (x: number, z: number, more: Partial<Person> = {}): Person => ({
  ...template!,
  x,
  z,
  yaw: 0,
  speed: 0,
  height: 1.8,
  ...more,
});

/** What all players share, together with the players. */
interface Game extends StreetLife {
  players: Player[];
  /** The first and usually the only one. */
  player: Player;
}

const createLife = (people: Person[] = [], player: Player = createPlayer()): Game => ({
  player,
  players: [player],
  random: { seed: 1 },
  people,
  drops: [],
  splats: [],
  ripples: [],
  nextId: 0,
});

const flying = (more: Partial<BirdState> = {}): BirdState => ({ ...START, x: 0, y: 20, z: 0, ...more });
const standing = (height: number, more: Partial<BirdState> = {}): BirdState =>
  flying({ mode: 'walking', y: height + STAND_HEIGHT, speed: 0, ...more });
/** Drops straight down from a height, at the origin. */
const above = (height: number): BirdState => flying({ y: height, speed: 0, z: -0.1 });

const emptyLanding = (): Landing => ({ x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, seconds: 0, willHit: false });

function releaseFrom(life: Game, bird: BirdState, solids: readonly Building[], owner = 0): void {
  life.players[owner]!.bird = bird;
  releaseDrop(life, life.players, owner, solids);
}

function step(life: Game, seconds: number, solids: readonly Building[] = []): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) stepPoop(life, life.players, solids, DT);
}

/** Drops once and waits for the landing. Returns how long it took. */
function drop(life: Game, bird: BirdState, solids: readonly Building[] = [], dt = DT): number {
  life.player.cooldown = 0;
  releaseFrom(life, bird, solids);
  let steps = 0;
  for (; life.drops.length > 0; steps++) stepPoop(life, life.players, solids, dt);
  return steps * dt;
}

const house: Building = { x: 0, z: -30, width: 16, depth: 16, height: 10 };
/** Runs down through the house. */
const chimney: Building = { x: 2, z: -26, width: 1, depth: 0.7, height: 12 };

describe('releaseDrop', () => {
  it('starts just behind a flying bird, with its velocity', () => {
    const life = createLife();
    releaseFrom(life, flying({ yaw: Math.PI / 2, pitch: -0.5, speed: 20 }), []);
    const [released] = life.drops;
    expect(released!.x).toBeCloseTo(-0.1, 9);
    expect(released!.z).toBeCloseTo(0, 9);
    expect(released!.vx).toBeCloseTo(20 * Math.cos(0.5), 9);
    expect(released!.vy).toBeCloseTo(-20 * Math.sin(0.5), 9);
    expect(released!.vz).toBeCloseTo(0, 9);
  });

  it('pushes the drop backwards from a walking bird', () => {
    const life = createLife();
    releaseFrom(life, standing(0, { speed: 0.4 }), []);
    expect(life.drops[0]!.vz).toBeCloseTo(0.6, 9);
    expect(life.drops[0]!.vy).toBe(0);
  });

  it('works during a landing as in flight, with the same marker', () => {
    const more = { y: 2.5, pitch: -0.4, speed: 8 };
    const people = [personAt(0.5, -5)];
    const results = (['flying', 'landing'] as const).map((mode) => {
      const bird = flying({ ...more, mode });
      const life = createLife(people.map((person) => ({ ...person })));
      const landing = emptyLanding();
      expect(predictLanding(bird, people, [], landing)).toBe(true);
      releaseFrom(life, bird, []);
      return { drops: life.drops, landing };
    });
    expect(results[1]!.drops).toHaveLength(1);
    expect(results[1]).toEqual(results[0]);
  });

  it('waits for the cooldown', () => {
    const life = createLife();
    const bird = flying({ y: 150 });
    releaseFrom(life, bird, []);
    releaseFrom(life, bird, []);
    expect(life.drops).toHaveLength(1);
    step(life, COOLDOWN - 2 * DT);
    releaseFrom(life, bird, []);
    expect(life.drops).toHaveLength(1);
    step(life, 3 * DT);
    releaseFrom(life, bird, []);
    expect(life.drops).toHaveLength(2);
    expect(life.drops[0]!.id).not.toBe(life.drops[1]!.id);
  });

  it.each(['falling', 'takingOff'] as const)('does nothing while the bird is %s', (mode) => {
    const life = createLife();
    releaseFrom(life, flying({ mode }), []);
    expect(life).toMatchObject({ drops: [], nextId: 0, player: { cooldown: 0 } });
    const landing = emptyLanding();
    expect(predictLanding(flying({ mode }), [], [], landing)).toBe(false);
    expect(landing).toEqual(emptyLanding());
  });

  it('limits the drops in the air', () => {
    const life = createLife();
    for (let i = 0; i < MAX_DROPS + 5; i++) {
      life.player.cooldown = 0;
      releaseFrom(life, flying(), []);
    }
    expect(life.drops).toHaveLength(MAX_DROPS);
  });
});

describe('landing', () => {
  it('lands 26 m ahead after 1.8 s when dropped from 20 m at cruise speed', () => {
    const life = createLife();
    expect(drop(life, flying())).toBeCloseTo(1.83, 1);
    expect(life.splats).toHaveLength(1);
    expect(life.splats[0]).toMatchObject({ y: 0, nx: 0, ny: 1, nz: 0 });
    expect(life.splats[0]!.z).toBeCloseTo(-25.5, 1);
  });

  it('leaves a splat on a roof, also from a very fast drop in long steps', () => {
    for (const dt of [DT, 0.5]) {
      const life = createLife();
      drop(life, flying({ x: -3, y: 100, z: -29.9, pitch: -Math.PI / 2, speed: 200 }), [house, chimney], dt);
      const [splat] = life.splats;
      expect(splat).toMatchObject({ nx: 0, ny: 1, nz: 0 });
      expect(splat!.y).toBeCloseTo(10, 6);
    }
  });

  it.each([
    ['south', { x: 0, z: -15, yaw: 0 }, { nz: 1, z: -22 }],
    ['north', { x: 0, z: -45, yaw: Math.PI }, { nz: -1, z: -38 }],
    ['west', { x: -15, z: -30, yaw: Math.PI / 2 }, { nx: -1, x: -8 }],
    ['east', { x: 15, z: -30, yaw: -Math.PI / 2 }, { nx: 1, x: 8 }],
  ])('faces out of the %s wall', (_, from, expected) => {
    for (const dt of [DT, 0.5]) {
      const life = createLife();
      drop(life, flying({ ...from, y: 8 }), [house], dt);
      const splat = life.splats[0]!;
      for (const [key, value] of Object.entries(expected)) expect(splat[key as 'x']).toBeCloseTo(value, 6);
      expect(Math.hypot(splat.nx, splat.ny, splat.nz)).toBeCloseTo(1, 9);
      expect(splat.y).toBeGreaterThan(0);
      expect(splat.y).toBeLessThan(8);
    }
  });

  it('hits a chimney above the roof and its top', () => {
    const wall = createLife();
    drop(wall, flying({ x: 2, y: 11.5, z: -24 }), [house, chimney]);
    expect(wall.splats[0]).toMatchObject({ nx: 0, ny: 0, nz: 1 });
    expect(wall.splats[0]!.z).toBeCloseTo(-25.65, 6);
    const top = createLife();
    drop(top, flying({ x: 2, y: 15, z: -26.1, speed: 0 }), [house, chimney]);
    expect(top.splats[0]!.y).toBeCloseTo(12, 6);
  });

  it('never takes a roof for a wall, whatever the height it starts from', () => {
    for (let i = 0; i < 300; i++) {
      const life = createLife();
      drop(life, flying({ y: 10 + (i * i * DT * DT) / 2 + i * 0.01, z: -28, speed: 1 }), [house]);
      expect(life.splats[0]!.ny).toBe(1);
    }
  });

  it('reaches the middle of the pavement from a bird with its tail over the edge of a 20 m roof', () => {
    const tower = { x: 0, z: 0, width: 16, depth: 16, height: 20 };
    const life = createLife();
    drop(life, standing(20, { z: 7.95 }), [tower]);
    expect(life.splats[0]!.y).toBe(0);
    expect(life.splats[0]!.z).toBeGreaterThan(8 + 1.5);
    expect(life.splats[0]!.z).toBeLessThan(8 + 2);
    // Further in, it stays on the roof.
    drop(life, standing(20, { z: 7 }), [tower]);
    expect(life.splats[1]!.y).toBeCloseTo(20, 9);
  });

  it('removes old splats, by age and by number', () => {
    const life = createLife();
    drop(life, above(5));
    step(life, SPLAT_LIFETIME - 1);
    expect(life.splats).toHaveLength(1);
    step(life, 1.1);
    expect(life.splats).toHaveLength(0);
    for (let i = 0; i < MAX_SPLATS + 3; i++) drop(life, above(1), [], 0.5);
    expect(life.splats).toHaveLength(MAX_SPLATS);
    const ids = life.splats.map(({ id }) => id);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(ids.at(-1)).toBe(life.nextId - 1);
  });
});

describe('over a river', () => {
  /** In the air above the water, flying slowly along the river. */
  const over = (more: Partial<BirdState> = {}) => flying({ x: 30, y: 5, z: 0, yaw: EAST, speed: 2, ...more });

  it('leaves a ripple on water, no splat, and counts as a miss', () => {
    const life = createLife();
    life.player.score.streak = 2;
    drop(life, over(), CHANNEL);
    expect(life.splats).toEqual([]);
    expect(life.ripples).toMatchObject([{ id: 1, y: LEVEL, size: 0.3, age: 0 }]);
    expect(life.ripples[0]!.x).toBeCloseTo(32.3, 0);
    expect(life.player.score.streak).toBe(0);
  });

  it('counts a miss on water only for its owner, and not from a bird that floats', () => {
    const life = createLife();
    life.players.push(createPlayer());
    for (const { score } of life.players) score.streak = 2;
    releaseFrom(life, over(), CHANNEL, 0);
    step(life, 3, CHANNEL);
    expect(life.players.map(({ score }) => score.streak)).toEqual([0, 2]);
    drop(life, FLOATING, CHANNEL);
    expect(life.ripples).toHaveLength(2);
    life.player.score.streak = 1;
    drop(life, FLOATING, CHANNEL);
    expect(life.player.score.streak).toBe(1);
  });

  it('ends on the bridge from above, and passes under it from below', () => {
    const life = createLife();
    drop(life, over({ x: -3, y: 3 }), CHANNEL);
    expect(life.splats[0]).toMatchObject({ ny: 1 });
    expect(life.splats[0]!.y).toBeCloseTo(0, 9);
    drop(life, over({ x: -6, y: -1, z: 4 }), CHANNEL);
    expect(life.splats).toHaveLength(1);
    expect(life.ripples).toHaveLength(1);
  });

  it('ends on the underside of a bridge when it is thrown up against it', () => {
    const life = createLife();
    life.player.score.streak = 1;
    drop(life, over({ x: -6, z: 4, speed: 10, pitch: 0.75 , y: -1.5 }), CHANNEL);
    expect(life.splats[0]).toMatchObject({ nx: 0, ny: -1, nz: 0 });
    expect(life.splats[0]!.y).toBeCloseTo(DECK_BASE, 9);
    expect(life.player.score.streak).toBe(1);
  });

  it('falls past the side of a bridge and under it, also when it was thrown up', () => {
    const life = createLife();
    const bird = over({ x: BRIDGE + 8.5, y: 2, z: 4, yaw: -EAST, pitch: 0.3, speed: 9 });
    drop(life, bird, CHANNEL);
    expect(life.splats).toEqual([]);
    expect(life.ripples[0]!.x).toBeLessThan(BRIDGE);
  });

  it.each([
    ['a bank', { y: -1, z: 5, yaw: Math.PI, speed: 14 }, { nz: -1, z: SHORE, room: 4.5 }],
    ['the side of a bridge', { x: BRIDGE + 2, y: -0.1, z: 4, yaw: -EAST, speed: 20 }, { nx: 1, x: BRIDGE, room: 0.5 }],
  ])('ends on the side of %s, with no more room than there is', (_, from, expected) => {
    const life = createLife();
    drop(life, over(from), CHANNEL);
    for (const [key, value] of Object.entries(expected)) expect(life.splats[0]![key as 'x']).toBeCloseTo(value, 6);
    expect(life.splats[0]!.y).toBeLessThan(0);
  });

  it('lands exactly where it was predicted, wherever that is', () => {
    const random = { seed: 5 };
    const between = (from: number, to: number) => from + nextRandom(random) * (to - from);
    const found = { water: 0, street: 0, side: 0, underside: 0 };
    let furthest = 0;
    let soonest = Infinity;
    for (let i = 0; i < 3000; i++) {
      const isLow = i % 2 === 0;
      const bird = over({
        x: between(-20, 20),
        y: isLow ? between(-2.5, -0.7) : between(0.5, 12),
        z: isLow ? between(1, 7) : between(-15, 15),
        yaw: between(0, 7),
        pitch: between(-0.75, 0.75),
        speed: between(5, 22),
      });
      const landing = emptyLanding();
      predictLanding(bird, [], CHANNEL, landing);
      const life = createLife();
      drop(life, bird, CHANNEL);
      const mark = life.splats[0] ?? life.ripples[0]!;
      furthest = Math.max(furthest, Math.hypot(mark.x - landing.x, mark.y - landing.y, mark.z - landing.z));
      soonest = Math.min(soonest, landing.seconds);
      if (life.ripples.length > 0) found.water++;
      else if (landing.ny === 1) found.street++;
      else if (landing.ny === -1) found.underside++;
      else found.side++;
    }
    expect(furthest).toBeLessThan(1e-6);
    expect(soonest).toBeGreaterThanOrEqual(0);
    expect(Math.min(...Object.values(found))).toBeGreaterThan(20);
  });

  it('hits people on a bridge from above only', () => {
    const hits = (bird: BirdState) => {
      const people = [personAt(0, 4)];
      const life = createLife(people);
      const landing = emptyLanding();
      predictLanding(bird, people, CHANNEL, landing);
      drop(life, bird, CHANNEL);
      expect(landing.willHit).toBe(life.player.score.hits > 0);
      return life.player.score.hits;
    };
    expect(hits(over({ x: 0, y: 5, z: 4, speed: 0.1 }))).toBe(1);
    for (const pitch of [-0.7, 0, 0.7]) {
      for (const y of [-2.5, -1.5, -0.75]) expect(hits(over({ x: -3, y, z: 4, pitch, speed: 14 }))).toBe(0);
    }
  });

  it('does not hit people at the edge of a bank once it has passed below the street', () => {
    const hits = (y: number, drift: number) => {
      const life = createLife();
      releaseFrom(life, over({ y, z: 0, yaw: Math.PI, speed: drift }), CHANNEL);
      // Too late for the aim assist. They stand right at the edge.
      life.people.push(personAt(30, SHORE + 0.1));
      step(life, 3, CHANNEL);
      return life.player.score.hits;
    };
    // Passes the height of the street 0.9 m before the edge, and their feet within reach but below the street.
    const time = Math.sqrt((2 * 5) / 12);
    expect(hits(5, (SHORE - 0.9) / time)).toBe(0);
    expect(hits(5, (SHORE - 0.3) / time)).toBe(1);
  });
});

describe('hitting people', () => {
  it('makes the person outraged and dirty, counts them and leaves no splat on the street', () => {
    const life = createLife([personAt(5, 5), personAt(0, 0, { id: 7 })]);
    drop(life, above(10));
    expect(life.people[1]).toMatchObject({ reaction: 'outraged', reactionAge: 0, dirtyFor: DIRTY_TIME });
    expect(life.people[0]).toEqual(personAt(5, 5));
    expect(life.player.score).toMatchObject({ hits: 1, streak: 1, lastHitPerson: 7, lastHitAge: 0 });
    expect(life.splats).toHaveLength(0);
    step(life, 1);
    expect(life.player.score.lastHitAge).toBeCloseTo(1, 6);
  });

  it.each([
    [HIT_RADIUS - 0.01, 1],
    [HIT_RADIUS + 0.01, 0],
  ])('from a drop %f m beside them: %i', (x, hits) => {
    const life = createLife();
    releaseFrom(life, above(10), []);
    // Too late for the aim assist.
    life.people.push(personAt(x, 0));
    step(life, 2);
    expect(life.player.score.hits).toBe(hits);
    expect(life.splats).toHaveLength(1 - hits);
  });

  it('works in very long steps and at great speed', () => {
    const life = createLife([personAt(0, -20)]);
    drop(life, flying({ y: 21, z: 0.9, pitch: -Math.PI / 4, speed: 300 }), [], 0.5);
    expect(life.player.score.hits).toBe(1);
  });

  it('needs a fall of 1 m', () => {
    // The last chance is at the feet.
    const low = createLife([personAt(0, 0)]);
    drop(low, above(0.99));
    expect(low.player.score.hits).toBe(0);
    expect(low.splats).toHaveLength(1);
    const high = createLife([personAt(0, 0)]);
    drop(high, above(1.01));
    expect(high.player.score.hits).toBe(1);
  });

  it('hits only one person, the first in the way', () => {
    const life = createLife([personAt(0, -25.4, { id: 1 }), personAt(0, -24.9, { id: 2 })]);
    drop(life, flying());
    expect(life.player.score).toMatchObject({ hits: 1, lastHitPerson: 2 });
    expect(life.people[0]!.reaction).toBe('none');
  });

  it('does not reach a person behind a wall', () => {
    const life = createLife([personAt(0, -22.7)]);
    drop(life, flying({ y: 3, z: -15 }), [{ ...house, z: -29.9 }]);
    expect(life.player.score.hits).toBe(0);
    expect(life.splats[0]!.nz).toBe(1);
  });

  it('neither counts a dirty person nor ends the streak, and counts them again once clean', () => {
    const person = personAt(0, 0);
    const life = createLife([person]);
    drop(life, above(10));
    person.reaction = 'none';
    person.dirtyFor = 10;
    drop(life, above(10));
    expect(life.player.score).toMatchObject({ hits: 1, streak: 1 });
    expect(person).toMatchObject({ reaction: 'outraged', dirtyFor: DIRTY_TIME });
    person.dirtyFor = 0;
    drop(life, above(10));
    expect(life.player.score).toMatchObject({ hits: 2, streak: 2 });
  });

  it('ends the streak with a miss', () => {
    const life = createLife([personAt(0, 0)]);
    drop(life, above(10));
    drop(life, flying({ x: 50 }));
    expect(life.player.score).toMatchObject({ hits: 1, streak: 0, bestStreak: 1 });
  });

  it.each([
    ['the roof under a walking bird', standing(10, { z: -30 }), 1],
    ['a roof just below a flying bird', flying({ y: 10.9, z: -28, speed: 10 }), 1],
    ['a roof far below', flying({ y: 11.1, z: -28, speed: 10 }), 0],
    ['the street, from the edge of the roof', standing(10, { z: -22.05 }), 0],
  ])('ends the streak only after a fall that could have hit somebody: %s', (_, bird, streak) => {
    const life = createLife([personAt(0, 0)]);
    drop(life, above(10));
    drop(life, bird, [house]);
    expect(life.splats).toHaveLength(1);
    expect(life.player.score.streak).toBe(streak);
  });
});

describe('two players', () => {
  const twoPlayers = (people: Person[]) => {
    const life = createLife(people);
    life.players.push(createPlayer());
    return life;
  };
  const scores = (life: Game) => life.players.map(({ score }) => score);

  it('have their own cooldown', () => {
    const life = twoPlayers([]);
    releaseFrom(life, flying(), [], 0);
    releaseFrom(life, flying(), [], 1);
    releaseFrom(life, flying(), [], 1);
    expect(life.drops.map(({ owner }) => owner)).toEqual([0, 1]);
  });

  it('have their own hits, misses and series', () => {
    const life = twoPlayers([personAt(0, 0)]);
    life.players[0]!.score.streak = 2;
    releaseFrom(life, flying({ x: 50 }), [], 0);
    releaseFrom(life, above(10), [], 1);
    step(life, 3);
    expect(life.drops).toHaveLength(0);
    expect(scores(life)).toMatchObject([
      { hits: 0, streak: 0, lastHitPerson: -1, lastHitAge: 0 },
      { hits: 1, streak: 1, lastHitPerson: template!.id },
    ]);
    expect(life.people[0]!.provokedBy).toBe(1);
  });

  it('count a person only once when both hit them in the same step', () => {
    const life = twoPlayers([personAt(0, 0)]);
    releaseFrom(life, above(10), [], 1);
    releaseFrom(life, above(10), [], 0);
    step(life, 3);
    expect(scores(life)).toMatchObject([{ hits: 0, streak: 0 }, { hits: 1, streak: 1 }]);
    // They shake a fist at whoever hit them last.
    expect(life.people[0]!.provokedBy).toBe(0);
  });
});

describe('aim assist', () => {
  /** Where an unassisted drop from 20 m comes down, about half a metre above the street. */
  const z = -25.2;
  const release = (people: Person[], solids: readonly Building[] = [], bird = flying()) => {
    const life = createLife(people);
    releaseFrom(life, bird, solids);
    return life.drops[0]!;
  };
  const unbent = release([]);

  it.each([
    ['beside', 2.2, 0],
    ['beyond', 0, -2.2],
    ['before', 0, 2.2],
  ])('hits a person who stands 2.2 m %s the landing', (_, dx, dz) => {
    const life = createLife([personAt(dx, z + dz)]);
    drop(life, flying());
    expect(life.player.score.hits).toBe(1);
  });

  it('leaves the drop alone when nobody clean is close', () => {
    expect(release([personAt(3.5, z), personAt(0, z - 3.5)])).toEqual(unbent);
    expect(release([personAt(1, z, { dirtyFor: 1 })])).toEqual(unbent);
  });

  it('bends only a little, and less in a short fall', () => {
    for (const y of [3, 5, 10, 20, 60]) {
      const bird = flying({ y });
      const straight = release([], [], bird);
      let bend = 0;
      for (let x = 0; x < 4; x += 0.1) {
        const person = personAt(x, straight.z + straight.vz * Math.sqrt((2 * (y - 0.5)) / 12));
        const bent = release([person], [], bird);
        bend = Math.max(bend, Math.hypot(bent.vx - straight.vx, bent.vz - straight.vz));
      }
      expect(bend).toBeGreaterThan(0.5);
      expect(bend).toBeLessThanOrEqual(2);
    }
  });

  it('prefers the person nearest to the landing, in any order', () => {
    const near = personAt(-1, z, { id: 1 });
    const far = personAt(1.5, z, { id: 2 });
    for (const people of [[near, far], [far, near]]) expect(release(people).vx).toBeLessThan(0);
  });

  it('never pulls a drop through a wall, but takes the next person who is free', () => {
    const wall: Building = { x: 1, z, width: 0.2, depth: 30, height: 15 };
    const behind = personAt(1.6, z, { id: 1 });
    expect(release([behind], [wall])).toEqual(unbent);
    const free = personAt(-1.9, z, { id: 2 });
    for (const people of [[behind, free], [free, behind]]) expect(release(people, [wall]).vx).toBeLessThan(0);
  });

  it('does not help a bird that is too low to hit anybody', () => {
    const bird = flying({ y: 1.4 });
    expect(release([personAt(0.3, -5)], [], bird)).toEqual(release([], [], bird));
  });
});

describe('a drop and somebody on a bench', () => {
  const bench: Building = { x: 0, z: -12, width: 1.6, depth: 0.4, height: 0.45 };
  const sitter = (more: Partial<Person> = {}) => personAt(0.4, -11.65, { seat: 0, from: -1, to: -1, walkSpeed: 0, yaw: Math.PI, ...more });

  it('passes over them where it would hit somebody who stands', () => {
    const hitsWhen = (more: Partial<Person>) => {
      // Dirty, so that the drop is not bent to them.
      const person = personAt(0, -6.97, { seat: 0, walkSpeed: 0, dirtyFor: 45, ...more });
      person.z -= bodyBehind(person);
      const life = createLife([person]);
      drop(life, flying({ y: 3.37 }));
      return life.people[0]!.reactionAge === 0 && life.people[0]!.provokedBy === 0;
    };
    expect(hitsWhen({})).toBe(false);
    expect(hitsWhen({ seat: -1 })).toBe(true);
    expect(hitsWhen({ reaction: 'startled', reactionAge: 1 })).toBe(true);
  });

  it('reaches as far around the body as around a walker, which is behind the feet', () => {
    const hitsAt = (x: number, z: number, more: Partial<Person> = {}) => {
      const life = createLife([sitter({ dirtyFor: 45, ...more })]);
      drop(life, flying({ x, y: 6, z: z - 0.1, speed: 0 }), [bench]);
      return life.splats.length === 0;
    };
    const body = -11.65 - SEAT_BEHIND;
    expect([-0.69, 0.69].map((aside) => hitsAt(0.4, body + aside))).toEqual([true, true]);
    expect([-0.71, 0.71].map((aside) => hitsAt(0.4, body + aside))).toEqual([false, false]);
    expect(hitsAt(0.4, -11.65 + 0.69, { reaction: 'startled', reactionAge: 1 })).toBe(true);
  });

  it('is bent to them and hits as the marker says, also while they are startled', () => {
    const wrong: string[] = [];
    for (const y of [4, 6, 15, 40]) {
      for (const aside of [-1, 0, 1]) {
        for (const reaction of ['none', 'startled'] as const) {
          for (const reactionAge of reaction === 'none' ? [0] : [0.1, 1.5, 2.9]) {
            const landing = emptyLanding();
            const bird = flying({ y, x: 0.4 + aside });
            predictLanding(bird, [], [], landing);
            const life = createLife([sitter({ reaction, reactionAge })]);
            bird.z = -11.65 - landing.z;
            predictLanding(bird, life.people, [bench], landing);
            releaseFrom(life, bird, [bench]);
            while (life.drops.length > 0) {
              stepPeople(life, [], life.players, DT);
              stepPoop(life, life.players, [bench], DT);
            }
            const hits = life.player.score.hits;
            if (hits !== 1 || !landing.willHit) wrong.push(JSON.stringify({ y, aside, reaction, reactionAge, hits, said: landing.willHit }));
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it('notes how much room there is for the splat', () => {
    const roomAt = (x: number, z: number, y = 6) => {
      const life = createLife();
      drop(life, flying({ x, y, z: z - 0.1, speed: 0 }), [bench, house]);
      return life.splats[0]!.room;
    };
    expect(roomAt(0, -12)).toBe(0.4);
    expect(roomAt(0, -30, 15)).toBe(16);
    expect(roomAt(0, 0)).toBeGreaterThan(5);
    const life = createLife();
    drop(life, flying({ y: 24 }), [house]);
    expect(life.splats[0]).toMatchObject({ nz: 1, room: 10 });
  });
});

describe('predictLanding', () => {
  const solids = [
    ...CITY,
    ...CITY.filter((_, i) => i % 3 === 0).map(({ x, z, height }) => ({ x: x + 3, z: z - 4, width: 1, depth: 0.7, height: height + 2 })),
  ];

  it('matches the real drop anywhere in the city', () => {
    const random = { seed: 3 };
    const between = (min: number, max: number) => min + (max - min) * nextRandom(random);
    const landing = emptyLanding();
    const surfaces = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const onStreet = Math.round(between(-6, 6)) * 30;
      const bird = flying({
        x: onStreet + between(-5, 5),
        y: between(1, 60),
        z: between(-200, 200),
        yaw: between(-4, 4),
        pitch: between(-0.75, 0.75),
        speed: between(10, 22),
      });
      expect(predictLanding(bird, [], solids, landing)).toBe(true);
      const life = createLife();
      const seconds = drop(life, bird, solids);
      const splat = life.splats[0]!;
      for (const key of ['x', 'y', 'z', 'nx', 'ny', 'nz'] as const) expect(splat[key]).toBeCloseTo(landing[key], 6);
      expect(Math.abs(seconds - landing.seconds)).toBeLessThanOrEqual(DT + 1e-9);
      surfaces.add(splat.ny === 0 ? 'wall' : splat.y > 0 ? 'roof' : 'street');
    }
    expect(surfaces.size).toBe(3);
  });

  it('agrees with the real drop also when it is bent to somebody among the houses', () => {
    const random = { seed: 5 };
    const people = createPeople(createWalkGraph(CITY), 1200, random).map((person) => ({ ...person, speed: 0 }));
    const landing = emptyLanding();
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const bird = flying({
        x: Math.round(nextRandom(random) * 10 - 5) * 30 + nextRandom(random) * 12 - 6,
        y: 5 + 30 * nextRandom(random),
        z: nextRandom(random) * 300 - 150,
        yaw: nextRandom(random) < 0.5 ? 0 : Math.PI,
      });
      predictLanding(bird, people, solids, landing);
      const life = createLife(people.map((person) => ({ ...person })));
      drop(life, bird, solids);
      expect(life.player.score.hits).toBe(landing.willHit ? 1 : 0);
      hits += life.player.score.hits;
      const [splat] = life.splats;
      if (splat) for (const key of ['x', 'y', 'z'] as const) expect(splat[key]).toBeCloseTo(landing[key], 6);
    }
    expect(hits).toBeGreaterThan(30);
  });

  it('tells whether a person who walks straight on will be hit, and agrees with the real drop', () => {
    const random = { seed: 4 };
    const landing = emptyLanding();
    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const bird = flying({ y: 3 + 37 * nextRandom(random), pitch: nextRandom(random) - 0.5 });
      predictLanding(bird, [], [], landing);
      const yaw = nextRandom(random) * 6;
      const speed = 1 + nextRandom(random);
      const person = personAt(0, 0, { yaw, speed });
      // So that they arrive near the landing at the same time.
      person.x = landing.x - Math.sin(yaw) * speed * landing.seconds + 3 * (nextRandom(random) - 0.5);
      person.z = landing.z + Math.cos(yaw) * speed * landing.seconds + 3 * (nextRandom(random) - 0.5);
      predictLanding(bird, [personAt(99, 99), person], [], landing);

      const life = createLife([person]);
      releaseFrom(life, bird, []);
      // In fine steps, because within one step people stand still.
      while (life.drops.length > 0) {
        person.x += (Math.sin(yaw) * speed) / 1000;
        person.z -= (Math.cos(yaw) * speed) / 1000;
        stepPoop(life, life.players, [], 1 / 1000);
      }
      // A very close call may go either way.
      if ((life.player.score.hits === 1) !== landing.willHit) hits -= 100;
      else hits += life.player.score.hits;
    }
    expect(hits).toBeGreaterThan(100);
  });

  it('hits a person who was just startled, also when they stop or walk on during the fall, and says so', () => {
    const graph = [
      { x: 0, z: 0, links: [{ to: 1, crossing: false }] },
      { x: 0, z: -80, links: [{ to: 0, crossing: false }] },
    ];
    const wrong: string[] = [];
    for (const y of [4, 8, 20, 40])
      for (const reactionAge of [0, 0.1, 0.3, 1, 2, 2.5, 2.9])
        for (const before of [0, 0.7, 1.4]) {
          const bird = flying({ y });
          const landing = emptyLanding();
          predictLanding(bird, [], [], landing);
          const person = personAt(0.5, landing.z + before, {
            reaction: 'startled',
            reactionAge,
            speed: Math.max(0, 1.4 - 4 * reactionAge),
            walkSpeed: 1.4,
            from: 0,
            to: 1,
            side: 0.5,
          });
          // So that they arrive just before the landing at the same time.
          person.z += averageSpeed(person, landing.seconds) * landing.seconds;
          const life = createLife([person]);
          predictLanding(bird, life.people, [], landing);
          releaseFrom(life, bird, []);
          while (life.drops.length > 0) {
            stepPeople(life, graph, life.players, DT);
            stepPoop(life, life.players, [], DT);
          }
          const hit = life.player.score.hits === 1;
          if (!hit || !landing.willHit) wrong.push(JSON.stringify({ y, reactionAge, before, hit, said: landing.willHit }));
        }
    expect(wrong).toEqual([]);
  });

  it('expects no hit on someone under a roof edge or next to a walking bird', () => {
    const landing = emptyLanding();
    predictLanding(flying({ y: 12, z: -20 }), [personAt(0, -31)], [house], landing);
    expect(landing).toMatchObject({ willHit: false, ny: 1 });
    predictLanding(standing(0), [personAt(0, 0.2)], [], landing);
    expect(landing.willHit).toBe(false);
  });
});

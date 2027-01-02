import { describe, expect, it } from 'vitest';
import { createAttack } from './attack';
import { stepBird } from './bird';
import { CITY, type Building } from './city';
import { START, STAND_HEIGHT, type BirdState } from './flight';
import { bodyBehind, createPeople, headHeight, isSeated, OUTRAGE_DURATION, SEAT_BEHIND, STARTLE_DURATION, stepPeople } from './people';
import { RIVER } from './river';
import { createScore } from './score';
import { FURNITURE, SEATS } from './solids';
import type { Person, Player, StreetLife } from './street-life';
import { createWalkGraph, PAVEMENT, STREET, ZEBRA_LENGTH, ZEBRA_START } from './streets';

const DT = 1 / 60;
const CLEARANCE = 0.45;
/** From the middle of a person to the furniture. */
const FURNITURE_CLEARANCE = 0.25;
const graph = createWalkGraph(CITY, RIVER.cells);
/** Four by four blocks of houses, for a dense crowd. */
const isInQuarter = ({ x, z }: { x: number; z: number }) => Math.abs(x) < 60 && z > 0 && z < 120;
const quarter = CITY.filter(isInQuarter);
const quarterGraph = createWalkGraph(quarter);
/** Everything around these blocks, and nothing of it elsewhere. */
const quarterFurniture = FURNITURE.map(({ box }) => box).filter(isInQuarter);

function createLife(count: number, seed = 1, nodes = graph): StreetLife {
  const random = { seed };
  return {
    random,
    people: createPeople(nodes, count, random),
    drops: [],
    splats: [],
    ripples: [],
    nextId: 0,
  };
}

const playerWith = (bird: BirdState): Player => ({ bird, score: createScore(), cooldown: 0, attack: createAttack() });

/** `birds` is the bird of every player. */
function walk(
  life: StreetLife,
  seconds: number,
  nodes = graph,
  birds: BirdState | readonly BirdState[] = START,
  check?: () => void,
): void {
  const players = [birds].flat().map(playerWith);
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepPeople(life, nodes, players, DT);
    check?.();
  }
}

/** A long straight pavement, closed by a loop far away. People on it walk towards -Z or back. */
const straight = [
  { x: 0, z: 0, links: [{ to: 1, crossing: false }, { to: 3, crossing: false }] },
  { x: 0, z: -40, links: [{ to: 0, crossing: false }, { to: 2, crossing: false }] },
  { x: 40, z: -40, links: [{ to: 1, crossing: false }, { to: 3, crossing: false }] },
  { x: 40, z: 0, links: [{ to: 2, crossing: false }, { to: 0, crossing: false }] },
];

/** Puts someone on the straight pavement, `along` metres from its start. */
function place(person: Person, along: number, towards: 1 | -1, side: number, walkSpeed = 1.4): void {
  const yaw = towards === 1 ? 0 : Math.PI;
  const x = side * towards;
  Object.assign(person, { x, z: -along, yaw, side, walkSpeed, speed: walkSpeed });
  [person.from, person.to] = towards === 1 ? [0, 1] : [1, 0];
}

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Distance outside a block whose corners are rounded by `radius`; negative inside. */
function outsideBlock(x: number, z: number, halfSize: number, radius: number): number {
  const dx = Math.abs(x) - (halfSize - radius);
  const dz = Math.abs(z) - (halfSize - radius);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - radius;
}

/** Why a person may not be here, or null. */
function misplaced({ x, z }: Person): string | null {
  const BLOCK = 30;
  const fromCentre = (value: number) => value - (Math.floor(value / BLOCK) + 0.5) * BLOCK;
  const [inX, inZ] = [fromCentre(x), fromCentre(z)];
  if (outsideBlock(inX, inZ, 8, 0) < CLEARANCE - 1e-6) return 'wall';
  if (outsideBlock(inX, inZ, 8 + PAVEMENT, 2) <= -CLEARANCE + 1e-6) return null;
  // On the road or at its edge: only within a zebra, along the one or the other street.
  const fromStreet = (value: number) => value - Math.round(value / BLOCK) * BLOCK;
  const [crossX, crossZ] = [Math.round(x / BLOCK), Math.round(z / BLOCK)];
  const [streetX, streetZ] = [Math.abs(fromStreet(x)), Math.abs(fromStreet(z))];
  const isInZebra = (along: number, across: number) =>
    along >= ZEBRA_START && along <= ZEBRA_START + ZEBRA_LENGTH && across <= STREET / 2;
  return (crossX + crossZ) % 2 === 0 && (isInZebra(streetX, streetZ) || isInZebra(streetZ, streetX)) ? null : 'road';
}

/** Horizontal distance to a box; 0 inside. */
const gapTo = ({ x, z }: Person, box: Building) =>
  Math.hypot(Math.max(Math.abs(x - box.x) - box.width / 2, 0), Math.max(Math.abs(z - box.z) - box.depth / 2, 0));

const touches = (person: Person, furniture: readonly Building[]) =>
  furniture.some((box) => gapTo(person, box) < FURNITURE_CLEARANCE);

/** The same as `misplaced` in streets along the river, where quays pass the ends of streets and people cross on bridges. */
function misplacedAtRiver(person: Person): string | null {
  const toWater = Math.min(...RIVER.water.map((box) => gapTo(person, box)));
  // Also right before its end, where the street leads onto it.
  const bridge = RIVER.bridges.find(({ deck }) => gapTo(person, deck) < CLEARANCE);
  if (!bridge && toWater < CLEARANCE) return 'water';
  let fromEdge = toWater;
  if (bridge) {
    const { along, deck } = bridge;
    fromEdge = STREET / 2 - (along === 'x' ? Math.abs(person.z - deck.z) : Math.abs(person.x - deck.x));
    if (fromEdge < CLEARANCE) return 'edge of a bridge';
  }
  const problem = misplaced(person);
  return problem === 'road' && fromEdge <= PAVEMENT - CLEARANCE + 1e-6 ? null : problem;
}

describe('createPeople', () => {
  const { people } = createLife(1200);

  it('makes people within the agreed limits', () => {
    expect(people).toHaveLength(1200);
    people.forEach((person, i) => {
      expect(person.id).toBe(i);
      expect(person.height).toBeGreaterThanOrEqual(1.5);
      expect(person.height).toBeLessThanOrEqual(1.95);
      expect(person.walkSpeed).toBeGreaterThanOrEqual(1.1);
      expect(person.walkSpeed).toBeLessThanOrEqual(1.7);
      expect(person.side).toBeGreaterThanOrEqual(0.3);
      expect(person.side).toBeLessThanOrEqual(1);
      expect(Number.isInteger(person.look) && person.look >= 0).toBe(true);
      expect(misplacedAtRiver(person)).toBeNull();
    });
  });

  it('spreads them over the whole city, apart from each other', () => {
    for (const [signX, signZ] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const there = people.filter(({ x, z }) => x * signX > 0 && z * signZ > 0).length;
      expect(Math.abs(there - 300)).toBeLessThan(75);
    }
    let closest = Infinity;
    people.forEach((a, i) => {
      for (let j = i + 1; j < people.length; j++) closest = Math.min(closest, distance(a, people[j]!));
    });
    expect(closest).toBeGreaterThanOrEqual(1);
  });
});

describe('people on benches', () => {
  const withSitters = (sitters: number, seats = SEATS): StreetLife => {
    const random = { seed: 1 };
    return { random, people: createPeople(graph, 300, random, seats, sitters), drops: [], splats: [], ripples: [], nextId: 0 };
  };

  it('are the last in the list, each on another seat all over the city, and face the road', () => {
    const { people } = withSitters(100);
    expect(people.map(({ id }) => id)).toEqual(people.map((_, i) => i));
    expect(people.slice(0, 200).every(({ seat, walkSpeed }) => seat === -1 && walkSpeed > 0)).toBe(true);
    const sitters = people.slice(200);
    for (const person of sitters) {
      expect(person).toMatchObject({ ...SEATS[person.seat]!, from: -1, to: -1, speed: 0, walkSpeed: 0 });
    }
    expect(new Set(sitters.map(({ seat }) => seat)).size).toBe(100);
    for (const sign of [-1, 1]) {
      expect(sitters.filter(({ x }) => x * sign > 0).length).toBeGreaterThan(30);
      expect(sitters.filter(({ z }) => z * sign > 0).length).toBeGreaterThan(30);
    }
  });

  it('are fewer when there are not enough seats, and none without seats', () => {
    for (const seats of [0, 3]) {
      const { people } = withSitters(100, SEATS.slice(0, seats));
      expect(people).toHaveLength(300);
      expect(people.filter(({ seat }) => seat >= 0)).toHaveLength(seats);
    }
  });

  it.each([
    ['outraged', OUTRAGE_DURATION],
    ['startled', STARTLE_DURATION],
  ] as const)('jump up when %s, and sit down again in the same place, also after a save', (reaction, duration) => {
    let life = withSitters(100);
    const sitter = life.people[250]!;
    const before = { ...sitter };
    expect(isSeated(sitter)).toBe(true);
    // The bench has the same height for everybody.
    expect(headHeight({ ...sitter, height: 1.74 })).toBeCloseTo(1.43, 2);
    expect(bodyBehind(sitter)).toBe(SEAT_BEHIND);
    Object.assign(sitter, { reaction, provokedBy: 0, dirtyFor: 45, peckSafeFor: 10 });
    expect(headHeight(sitter)).toBe(sitter.height);
    expect(bodyBehind(sitter)).toBe(0);
    expect([isSeated(sitter, duration - 0.01), isSeated(sitter, duration)]).toEqual([false, true]);
    const bird = { ...START, x: sitter.x + 20, z: sitter.z + 20 };
    walk(life, duration - 0.1, graph, bird);
    expect(isSeated(life.people[250]!)).toBe(false);
    life = JSON.parse(JSON.stringify(life)) as StreetLife;
    walk(life, 0.2, graph, bird);
    expect(isSeated(life.people[250]!)).toBe(true);
    // Still dirty, and never moved or turned.
    const { dirtyFor, peckSafeFor } = life.people[250]!;
    expect(life.people[250]).toEqual({ ...before, provokedBy: 0, dirtyFor, peckSafeFor });
    expect(dirtyFor).toBeCloseTo(45 - duration - 0.1, 1);
  });
});

describe('stepPeople', () => {
  it('gives the same result for the same seed after 10 minutes, also from saved data', () => {
    const a = createLife(30, 5, quarterGraph);
    const b = createLife(30, 5, quarterGraph);
    walk(a, 300, quarterGraph);
    walk(b, 300, quarterGraph);
    const restored = JSON.parse(JSON.stringify(b)) as StreetLife;
    walk(a, 300, quarterGraph);
    walk(restored, 300, quarterGraph);
    expect(restored).toEqual(a);
    const other = createLife(30, 6, quarterGraph);
    expect(other.people[0]).not.toEqual(createLife(30, 5, quarterGraph).people[0]);
    // The work itself is long: twenty minutes of a busy quarter.
  }, 30_000);

  it('keeps a dense crowd out of walls, away from furniture and off the road, moving smoothly and apart', () => {
    // About twice as many as in the game.
    const life = createLife(200, 2, quarterGraph);
    const problems = new Set<string>();
    let overlaps = 0;
    let steps = 0;
    const before = life.people.map(({ x, z }) => ({ x, z }));
    walk(life, 120, quarterGraph, START, () => {
      steps++;
      for (const person of life.people) {
        const problem = misplaced(person);
        if (problem) problems.add(`${problem} ${person.x.toFixed(2)} ${person.z.toFixed(2)}`);
        const moved = Math.hypot(person.x - person.previousX, person.z - person.previousZ);
        // Somewhat more than walking while drifting away from someone, for cutting the corner of a building.
        if (moved > 1.25 * (1.7 + 1) * DT) problems.add(`jump ${moved.toFixed(3)}`);
        if (Math.abs(person.yaw - person.previousYaw) > 4 * DT + 1e-9) problems.add('spin');
      }
      if (steps % 30) return;
      if (life.people.some((person) => touches(person, quarterFurniture))) problems.add('furniture');
      life.people.forEach((a, i) => {
        for (let j = i + 1; j < life.people.length; j++) if (distance(a, life.people[j]!) < 0.35) overlaps++;
      });
    });
    expect([...problems]).toEqual([]);
    // Of 48,000 checks of a person.
    expect(overlaps).toBeLessThan(50);
    const travelled = life.people.map((person, i) => distance(person, before[i]!));
    expect(travelled.filter((metres) => metres > 10).length).toBeGreaterThan(150);
    // The work itself is long: 1.4 million steps of a person.
  }, 30_000);

  it.each([
    // Blocks around a part of the river, from whose edge no quay leads on.
    ['the bends and bridges in the west', { west: -120, east: 60, north: -120, south: 30 }, 4],
    ['the harbour and its bridges', { west: 60, east: 210, north: -60, south: 150 }, 4],
  ])('keeps a dense crowd on the quays and bridges: %s', (_, { west, east, north, south }, bridgesThere) => {
    const isThere = ({ x, z }: { x: number; z: number }) => x > west && x < east && z > north && z < south;
    const nodes = createWalkGraph(CITY.filter(isThere), RIVER.cells.filter(isThere));
    const furniture = FURNITURE.map(({ box }) => box).filter(isThere);
    const solidsOnBridges = RIVER.bridges.flatMap(({ solids }) => solids).filter(({ height }) => height > 0);
    const life = createLife(320, 7, nodes);
    const problems = new Set<string>();
    const crossed = new Set<Building>();
    let steps = 0;
    walk(life, 60, nodes, START, () => {
      steps++;
      for (const person of life.people) {
        const problem = misplacedAtRiver(person);
        if (problem) problems.add(`${problem} ${person.x.toFixed(2)} ${person.z.toFixed(2)}`);
        const moved = Math.hypot(person.x - person.previousX, person.z - person.previousZ);
        if (moved > 1.25 * (1.7 + 1) * DT) problems.add(`jump ${moved.toFixed(3)}`);
      }
      if (steps % 30) return;
      for (const person of life.people) {
        if (touches(person, furniture)) problems.add('furniture');
        if (solidsOnBridges.some((box) => gapTo(person, box) < FURNITURE_CLEARANCE)) problems.add('parapet');
        for (const { deck } of RIVER.bridges) if (gapTo(person, deck) === 0) crossed.add(deck);
      }
    });
    expect([...problems]).toEqual([]);
    expect(crossed.size).toBeGreaterThanOrEqual(bridgesThere);
    // The work itself is long: 1.1 million steps of a person.
  }, 30_000);

  it('uses the zebras', () => {
    const life = createLife(100, 3, quarterGraph);
    const crossed = new Set<number>();
    walk(life, 60, quarterGraph, START, () => {
      for (const { id, from, to } of life.people) {
        if (quarterGraph[from]!.links.some((link) => link.to === to && link.crossing)) crossed.add(id);
      }
    });
    expect(crossed.size).toBeGreaterThan(40);
  });

  it('moves the feet in step with the distance', () => {
    const life = createLife(1, 1, straight);
    const [person] = life.people as [Person];
    place(person, 2, 1, 0.5);
    person.stride = 0;
    person.height = 1.8;
    walk(life, 1, straight);
    expect(-person.z - 2).toBeCloseTo(1.4, 2);
    expect(person.stride).toBeCloseTo((2 * Math.PI * 1.4) / (0.82 * 1.8), 2);
  });

  it.each([0.3, 0, -0.3])('lets two people pass who meet head-on, both %f m from the middle', (side) => {
    const life = createLife(2, 1, straight);
    const [a, b] = life.people as [Person, Person];
    place(a, 10, 1, side);
    place(b, 20, -1, side);
    let closest = Infinity;
    walk(life, 8, straight, START, () => (closest = Math.min(closest, distance(a, b))));
    expect(-a.z).toBeGreaterThan(20);
    expect(-b.z).toBeLessThan(10);
    expect(closest).toBeGreaterThan(0.45);
  });

  it('lets a fast walker overtake a slow one', () => {
    const life = createLife(2, 1, straight);
    const [fast, slow] = life.people as [Person, Person];
    place(fast, 5, 1, 0.8, 1.7);
    place(slow, 7, 1, 0.8, 1.1);
    let closest = Infinity;
    walk(life, 10, straight, START, () => (closest = Math.min(closest, distance(fast, slow))));
    expect(slow.z - fast.z).toBeGreaterThan(1);
    expect(closest).toBeGreaterThan(0.45);
  });

  it.each([-1.2, 0, 0.5, 1.2])('walks around a bird that stands %f m from the middle', (x) => {
    const life = createLife(1, 1, straight);
    const [person] = life.people as [Person];
    place(person, 10, 1, 0.5);
    const bird: BirdState = { ...START, mode: 'walking', x, y: STAND_HEIGHT, z: -14, speed: 0 };
    let closest = Infinity;
    walk(life, 6, straight, bird, () => (closest = Math.min(closest, distance(person, bird))));
    expect(-person.z).toBeGreaterThan(17);
    expect(closest).toBeGreaterThan(0.45);
  });

  it('walks around a bird that lands in front of them, without a jump', () => {
    for (const start of [-16, -18, -20]) {
      const life = createLife(1, 1, straight);
      const [person] = life.people as [Person];
      place(person, 10, 1, 0);
      // Towards the person, down to the pavement about 5 m further on.
      let bird: BirdState = { ...START, x: 0, y: 2, z: start - 5, yaw: Math.PI };
      let before = { x: person.x, z: person.z };
      let closest = Infinity;
      for (let i = 0; i < 60 * 8; i++) {
        bird = stepBird(bird, { turn: 0, climb: -1, takeOff: false }, DT, []);
        stepPeople(life, straight, [playerWith(bird)], DT);
        expect(distance(person, before)).toBeLessThan(3 * DT);
        before = { x: person.x, z: person.z };
        if (bird.mode === 'walking') closest = Math.min(closest, distance(person, bird));
      }
      expect(bird.mode).toBe('walking');
      expect(-person.z).toBeGreaterThan(17);
      expect(closest).toBeGreaterThan(0.4);
    }
  });

  it('ignores a bird in the air or on a roof', () => {
    for (const bird of [{ ...START, y: 1 }, { ...START, mode: 'walking' as const, y: 10 }]) {
      const life = createLife(1, 1, straight);
      const [person] = life.people as [Person];
      place(person, 10, 1, 0.5);
      walk(life, 4, straight, { ...bird, x: 0.5, z: -13 }, () => expect(person.x).toBeCloseTo(0.5, 6));
    }
  });

  it.each([
    ['floats', 'walking', -3.43],
    ['falls into the river', 'falling', -0.01],
  ] as const)('ignores a bird that %s under them', (_, mode, y) => {
    const life = createLife(1, 1, straight);
    const [person] = life.people as [Person];
    place(person, 10, 1, 0.5);
    const bird: BirdState = { ...START, mode, x: 0.5, y, z: -13, speed: 0 };
    walk(life, 4, straight, bird, () => expect(person.x).toBeCloseTo(0.5, 6));
  });

  it('stops an outraged person, turns them to the bird and then lets them hurry on, still dirty', () => {
    const life = createLife(1, 1, straight);
    const [person] = life.people as [Person];
    place(person, 10, 1, 0.5);
    Object.assign(person, { reaction: 'outraged', reactionAge: 0, dirtyFor: 45, provokedBy: 0 });
    const bird = { ...START, x: 30, z: -10.2 };
    walk(life, OUTRAGE_DURATION - 0.1, straight, bird);
    expect(person.reaction).toBe('outraged');
    expect(person.speed).toBe(0);
    expect(person.yaw).toBeCloseTo(Math.PI / 2, 1);
    walk(life, 1.5, straight, bird);
    expect(person).toMatchObject({ reaction: 'none', reactionAge: 0 });
    expect(person.speed).toBeCloseTo(1.4 * 1.5, 1);
    expect(person.dirtyFor).toBeCloseTo(45 - OUTRAGE_DURATION - 1.4, 1);
    walk(life, 45, straight, bird);
    expect(person.dirtyFor).toBe(0);
    expect(person.speed).toBeCloseTo(1.4, 1);
  });

  it('stops a startled person without turning them, and then lets them walk on', () => {
    const life = createLife(1, 1, straight);
    const [person] = life.people as [Person];
    place(person, 10, 1, 0.5);
    Object.assign(person, { reaction: 'startled', reactionAge: 0, peckSafeFor: 10, provokedBy: 0 });
    const bird = { ...START, x: 30, z: -10.2 };
    walk(life, STARTLE_DURATION - 0.1, straight, bird);
    expect(person).toMatchObject({ reaction: 'startled', speed: 0, yaw: 0 });
    walk(life, 1.1, straight, bird);
    expect(person).toMatchObject({ reaction: 'none', reactionAge: 0 });
    expect(person.speed).toBeCloseTo(1.4, 1);
    expect(person.peckSafeFor).toBeCloseTo(10 - STARTLE_DURATION - 1, 1);
    walk(life, 6.1, straight, bird);
    expect(person.peckSafeFor).toBe(0);
  });

  it('walks around every bird on the ground', () => {
    const life = createLife(1, 1, straight);
    const [person] = life.people as [Person];
    place(person, 10, 1, 0.5);
    const standing: BirdState = { ...START, mode: 'walking', x: 0.5, y: STAND_HEIGHT, z: -14, speed: 0 };
    const birds = [START, standing, { ...standing, x: -0.3, z: -18 }];
    let closest = Infinity;
    walk(life, 9, straight, birds, () => {
      closest = Math.min(closest, ...birds.slice(1).map((bird) => distance(person, bird)));
    });
    expect(-person.z).toBeGreaterThan(21);
    expect(closest).toBeGreaterThan(0.45);
  });

  it.each([
    [0, Math.PI / 2],
    [1, -Math.PI / 2],
  ])('turns an outraged person to the bird of player %i, who hit them', (provokedBy, yaw) => {
    const life = createLife(1, 1, straight);
    const [person] = life.people as [Person];
    place(person, 10, 1, 0.5);
    Object.assign(person, { reaction: 'outraged', provokedBy });
    walk(life, OUTRAGE_DURATION - 0.1, straight, [{ ...START, x: 30, z: -10.2 }, { ...START, x: -30, z: -10.2 }]);
    expect(person.yaw).toBeCloseTo(yaw, 1);
  });
});

import { describe, expect, it } from 'vitest';
import { stepBird } from './bird';
import { CITY, type Building } from './city';
import { STAND_HEIGHT, START, surfaceBelow, type BirdIntent, type BirdState } from './flight';
import { furnishStreets, isPost, seatsOf, type Furniture, type FurnitureKind } from './furniture';
import { RIVER, RIVER_SOLIDS } from './river';
import { BROAD_SOLIDS, FURNITURE, SEATS, SOLIDS, solidsNear } from './solids';
import { FURNITURE_REACH, FURNITURE_STRIP, PAVEMENT } from './streets';

const STEP = 1 / 60;
const NOTHING: BirdIntent = { turn: 0, climb: 0, takeOff: false };
const DOWN: BirdIntent = { ...NOTHING, climb: -1 };
const EPSILON = 1e-9;
const KINDS: readonly FurnitureKind[] = ['tree', 'lamp', 'bench', 'bin'];
const HEADINGS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/** Houses, and water with a quay around it. */
const BLOCKS = [...CITY, ...RIVER.cells];

/** The house or the block of water that a piece stands in front of, and where: metres from its wall, and from the middle of that side. */
function placeOf({ box }: Pick<Furniture, 'box'>) {
  const building = BLOCKS.find(({ x, z }) => Math.abs(x - box.x) < 15 && Math.abs(z - box.z) < 15)!;
  const dx = Math.abs(box.x - building.x);
  const dz = Math.abs(box.z - building.z);
  const [out, along, across, length] = dx > dz ? [dx, dz, box.width, box.depth] : [dz, dx, box.depth, box.width];
  return { near: out - across / 2 - 8, far: out + across / 2 - 8, end: along + length / 2 };
}

const gapBetween = (a: Building, b: Building) =>
  Math.hypot(
    Math.max(Math.abs(a.x - b.x) - (a.width + b.width) / 2, 0),
    Math.max(Math.abs(a.z - b.z) - (a.depth + b.depth) / 2, 0),
  );

const isInside = ({ x, y, z }: BirdState, box: Building) =>
  Math.abs(x - box.x) < box.width / 2 - EPSILON && Math.abs(z - box.z) < box.depth / 2 - EPSILON && y < box.height - EPSILON;

/** One of each kind, in different streets in the middle of the city. */
const samples = KINDS.flatMap((kind) =>
  FURNITURE.filter((piece) => piece.kind === kind && Math.hypot(piece.box.x, piece.box.z) < 100).slice(0, 6),
);

/** Every state for this time, or until the bird stands. Notes when it gets into anything solid. */
function play(from: BirdState, seconds: number, intent: BirdIntent, untilStanding: boolean, problems: string[]): BirdState {
  let bird = from;
  for (let i = 0; i < seconds / STEP; i++) {
    const near = solidsNear(bird.x, bird.z);
    bird = stepBird(bird, intent, STEP, near);
    if (near.some((box) => isInside(bird, box))) problems.push(`${bird.mode} inside at ${bird.x}, ${bird.y}, ${bird.z}`);
    if (untilStanding && bird.mode === 'walking') break;
  }
  return bird;
}

describe('furnishStreets', () => {
  it('gives the same furniture every time', () => expect(furnishStreets(CITY, RIVER.cells)).toEqual(FURNITURE));

  it('puts a lamp on every side of a block that has a pavement, a tree on most, and fewer benches and bins', () => {
    const sides = 4 * CITY.length + RIVER.cells.flatMap((cell) => cell.sides).filter((side) => side === 'bank').length;
    const count = (kind: FurnitureKind) => FURNITURE.filter((piece) => piece.kind === kind).length;
    expect(count('lamp')).toBe(sides);
    expect(count('tree')).toBeGreaterThan(sides / 2);
    expect(count('tree')).toBeLessThanOrEqual(sides);
    for (const kind of ['bench', 'bin'] as const) expect(Math.abs(count(kind) - 210)).toBeLessThan(40);
  });

  it('stays in its strip, away from corners and zebras', () => {
    const places = FURNITURE.map(placeOf);
    expect(Math.min(...places.map(({ near }) => near))).toBeGreaterThanOrEqual(FURNITURE_STRIP.min - EPSILON);
    expect(Math.max(...places.map(({ far }) => far))).toBeLessThanOrEqual(FURNITURE_STRIP.max + EPSILON);
    expect(Math.max(...places.map(({ end }) => end))).toBeLessThanOrEqual(FURNITURE_REACH + EPSILON);
  });

  it('leaves room between any two pieces', () => {
    let least = Infinity;
    FURNITURE.forEach(({ box }, i) => {
      for (let j = i + 1; j < FURNITURE.length; j++) least = Math.min(least, gapBetween(box, FURNITURE[j]!.box));
    });
    expect(least).toBeGreaterThanOrEqual(0.6);
  });

  it('faces the road, and seats people between the bench and the kerb', () => {
    for (const { box, yaw } of FURNITURE.slice(0, 50)) {
      const towardsRoad = { box: { ...box, x: box.x + Math.sin(yaw), z: box.z - Math.cos(yaw) } };
      expect(placeOf(towardsRoad).near).toBeCloseTo(placeOf({ box }).near + 1, 9);
    }
    expect(SEATS).toHaveLength(2 * FURNITURE.filter(({ kind }) => kind === 'bench').length);
    const feet = SEATS.map(({ x, z }) => placeOf({ box: { x, z, width: 0, depth: 0, height: 0 } }).near);
    expect(Math.min(...feet)).toBeGreaterThan(FURNITURE_STRIP.min + 0.4);
    expect(Math.max(...feet)).toBeLessThan(PAVEMENT);
    expect(seatsOf([])).toEqual([]);
  });
});

describe('solids', () => {
  it('are the city first, and trunks and lamps only for the bird', () => {
    expect(SOLIDS.slice(0, CITY.length)).toEqual(CITY);
    const posts = FURNITURE.filter(({ kind }) => isPost(kind)).map(({ box }) => box);
    expect(SOLIDS.filter((solid) => !BROAD_SOLIDS.includes(solid))).toEqual(posts);
    expect(FURNITURE.every(({ box }) => SOLIDS.includes(box))).toBe(true);
  });

  it('leave the start and the first flight free', () => {
    const problems: string[] = [];
    expect(play(START, 15, NOTHING, false, problems).mode).toBe('flying');
    // Down to the lowest flight and on along the street.
    let bird: BirdState = START;
    for (let i = 0; i < 15 / STEP; i++) bird = stepBird(bird, { ...NOTHING, climb: -0.4 }, STEP, solidsNear(bird.x, bird.z));
    expect(bird.mode).toBe('flying');
    expect(problems).toEqual([]);
  });
});

describe('the bird and the furniture', () => {
  it('falls when it hits any kind from any side at top speed, and ends on its feet', () => {
    const problems: string[] = [];
    for (const { kind, box } of samples) {
      for (const yaw of HEADINGS) {
        const from: BirdState = {
          ...START,
          x: box.x - Math.sin(yaw) * 1.6,
          // Low enough to hit it, and high enough to fly.
          y: Math.min(box.height - 0.05, 2),
          z: box.z + Math.cos(yaw) * 1.6,
          yaw,
          speed: 22,
        };
        if (solidsNear(from.x, from.z).some((solid) => gapBetween(solid, { ...from, width: 0.5, depth: 0.5, height: 0 }) === 0)) continue;
        let bird = from;
        for (let i = 0; i < 20 && bird.mode === 'flying'; i++) bird = stepBird(bird, { ...NOTHING, swoops: true }, STEP, [box]);
        if (bird.mode !== 'falling') problems.push(`${kind} passed at yaw ${yaw}: ${bird.mode}`);
        if (play(from, 4, NOTHING, true, problems).mode !== 'walking' && kind !== 'bench') problems.push(`${kind}: still not walking`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('can stand on every kind after a fall, or beside it, and takes off again', () => {
    const problems: string[] = [];
    for (const { kind, box } of samples) {
      for (const aside of [0, 0.1, 0.2, 0.35]) {
        const from: BirdState = { ...START, mode: 'falling', speed: 0, x: box.x + aside, y: box.height + 1, z: box.z + aside };
        const standing = play(from, 3, NOTHING, true, problems);
        if (standing.mode !== 'walking') problems.push(`${kind}: ${standing.mode}`);
        for (const yaw of HEADINGS) {
          const hop = stepBird({ ...standing, yaw }, { ...NOTHING, takeOff: true }, STEP, solidsNear(standing.x, standing.z));
          const flown = play(hop, 1.5, NOTHING, false, problems);
          if (flown.mode !== 'flying') problems.push(`${kind}: ${flown.mode} after a take-off ${aside} m aside at yaw ${yaw}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('walks away from beside every kind', () => {
    const problems: string[] = [];
    for (const { kind, box } of samples) {
      for (const yaw of HEADINGS) {
        // Pressed against the side that faces the wall, or the one that faces the road.
        for (const side of [-1, 1]) {
          const x = box.x + side * (box.width / 2 + 0.05);
          const from: BirdState = { ...START, mode: 'walking', speed: 0, x, y: STAND_HEIGHT, z: box.z, yaw };
          const walked = play(from, 5, { ...NOTHING, climb: 1, turn: 0.2 }, false, problems);
          if (Math.hypot(walked.x - x, walked.z - box.z) < 0.3) problems.push(`${kind}: stuck at yaw ${yaw}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('lands on the pavement wherever down is held, and mostly without a stumble', () => {
    const problems: string[] = [];
    let landings = 0;
    let stumbles = 0;
    for (let along = -150; along < 150; along += 3.7) {
      // The lanes of the walkers, the furniture and the kerb.
      for (const fromWall of [1, 1.6, 2.2, 3.1, 4]) {
        let bird: BirdState = { ...START, x: -7 + fromWall, y: 2.5, z: along };
        for (let i = 0; i < 5 / STEP && bird.mode !== 'walking' && bird.mode !== 'falling'; i++) {
          bird = stepBird(bird, DOWN, STEP, solidsNear(bird.x, bird.z));
        }
        landings++;
        if (bird.mode === 'falling') stumbles++;
        const stood = play(bird, 3, DOWN, true, problems);
        if (stood.mode !== 'walking' || stood.y > 1) problems.push(`${stood.mode} at ${stood.x}, ${stood.y}, ${stood.z}`);
      }
    }
    expect(problems).toEqual([]);
    // Nearly all of them in the lane of the furniture itself.
    expect(stumbles / landings).toBeLessThan(0.2);
  });

  it('flies and lands over trunks and lamps as if nothing was there, and minds benches and bins', () => {
    for (const { kind, box } of samples) {
      const above: BirdState = { ...START, x: box.x, y: box.height + 1.5, z: box.z };
      expect(surfaceBelow(above, [box])).toBe(isPost(kind) ? 0 : box.height);
    }
    const lamp: Building = { x: 0, z: -6, width: 0.24, depth: 0.24, height: 3.6, post: true };
    for (const y of [4.2, 5, 6.3]) {
      let [bird, free]: BirdState[] = [{ ...START, x: 0, y, z: 0 }, { ...START, x: 0, y, z: 0 }] as [BirdState, BirdState];
      for (let i = 0; i < 60; i++) {
        // Somewhere over the lamp down is already held.
        bird = stepBird(bird!, { ...NOTHING, climb: y > 5 ? -0.6 : 0 }, STEP, [lamp]);
        free = stepBird(free!, { ...NOTHING, climb: y > 5 ? -0.6 : 0 }, STEP, []);
      }
      expect(bird).toEqual(free);
    }
  });
});

describe('furnishStreets along a river', () => {
  const { cells, water, bridges } = RIVER;
  const houses = furnishStreets(CITY);
  const quays = FURNITURE.slice(houses.length);

  it('changes nothing for the houses', () => {
    expect(furnishStreets(CITY, [])).toEqual(houses);
    expect(FURNITURE.slice(0, houses.length)).toEqual(houses);
  });

  it('puts a lamp on every quay, and some of everything', () => {
    const count = (kind: FurnitureKind) => quays.filter((piece) => piece.kind === kind).length;
    expect(count('lamp')).toBe(cells.flatMap(({ sides }) => sides).filter((side) => side === 'bank').length);
    for (const kind of KINDS) expect(count(kind)).toBeGreaterThan(0);
  });

  it('keeps away from the water and off the bridges', () => {
    for (const { box } of FURNITURE) {
      for (const surface of water) expect(gapBetween(box, surface)).toBeGreaterThanOrEqual(0.5);
      for (const { deck } of bridges) expect(gapBetween(box, deck)).toBeGreaterThanOrEqual(0.5);
      for (const solid of RIVER_SOLIDS) expect(gapBetween(box, solid)).toBeGreaterThan(0);
    }
  });

  it('leaves room between any two pieces, and stays in the strip of the quay', () => {
    for (const { box } of quays) {
      for (const other of FURNITURE) if (other.box !== box) expect(gapBetween(box, other.box)).toBeGreaterThanOrEqual(0.6);
      const cell = cells.find(({ x, z }) => Math.abs(x - box.x) < 15 && Math.abs(z - box.z) < 15)!;
      const near = gapBetween(box, { ...cell, height: 0 });
      expect(near).toBeGreaterThanOrEqual(FURNITURE_STRIP.min - EPSILON);
      expect(near).toBeLessThan(FURNITURE_STRIP.max);
    }
  });

  it('faces the road, with the seats on its side of the bench', () => {
    for (const { box, yaw } of quays) {
      const cell = cells.find(({ x, z }) => Math.abs(x - box.x) < 15 && Math.abs(z - box.z) < 15)!;
      expect((box.x - cell.x) * Math.sin(yaw) - (box.z - cell.z) * Math.cos(yaw)).toBeGreaterThan(8);
    }
    for (const { x, z } of seatsOf(quays)) {
      for (const surface of water) expect(gapBetween({ x, z, width: 0, depth: 0, height: 0 }, surface)).toBeGreaterThan(3);
    }
  });
});

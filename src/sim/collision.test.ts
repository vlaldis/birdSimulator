import { describe, expect, it } from 'vitest';
import type { Building } from './city';
import { BODY_HEIGHT, groundHeight, isPathFree, resolveCollision, resolveWalls, supportHeight } from './collision';
import { BIRD_RADIUS, STAND_HEIGHT } from './flight';

const RADIUS = 0.6;
/** Walls at x = 5 and 15, z = -24 and -16; roof at y = 12. */
const tower: Building = { x: 10, z: -20, width: 10, depth: 8, height: 12 };
const resolve = (x: number, y: number, z: number, buildings = [tower]) => resolveCollision(x, y, z, RADIUS, buildings);

describe('resolveCollision', () => {
  it.each([
    ['west', [4.5, 6, -20], [4.4, 6, -20], [-1, 0, 0]],
    ['east', [15.5, 6, -20], [15.6, 6, -20], [1, 0, 0]],
    ['north', [10, 6, -24.5], [10, 6, -24.6], [0, 0, -1]],
    ['south', [10, 6, -15.5], [10, 6, -15.4], [0, 0, 1]],
    ['roof', [10, 12.5, -20], [10, 12.6, -20], [0, 1, 0]],
  ] as const)('pushes the sphere straight out of the %s side', (_side, from, to, normal) => {
    const contact = resolve(from[0], from[1], from[2])!;
    expect(contact.x).toBeCloseTo(to[0]);
    expect(contact.y).toBeCloseTo(to[1]);
    expect(contact.z).toBeCloseTo(to[2]);
    expect(contact.nx).toBeCloseTo(normal[0]);
    expect(contact.ny).toBeCloseTo(normal[1]);
    expect(contact.nz).toBeCloseTo(normal[2]);
  });

  it('pushes diagonally away from a vertical corner', () => {
    const contact = resolve(15.3, 6, -15.7)!;
    expect(contact.nx).toBeCloseTo(Math.SQRT1_2);
    expect(contact.ny).toBeCloseTo(0);
    expect(contact.nz).toBeCloseTo(Math.SQRT1_2);
    expect(Math.hypot(contact.x - 15, contact.z + 16)).toBeCloseTo(RADIUS);
  });

  it('pushes up and out from the edge of the roof', () => {
    const contact = resolve(15.3, 12.3, -20)!;
    expect(contact.nx).toBeCloseTo(Math.SQRT1_2);
    expect(contact.ny).toBeCloseTo(Math.SQRT1_2);
    expect(Math.hypot(contact.x - 15, contact.y - 12)).toBeCloseTo(RADIUS);
  });

  it('leaves through the nearest side when the centre is inside', () => {
    expect(resolve(5.5, 6, -20)).toMatchObject({ x: 4.4, nx: -1, ny: 0, nz: 0 });
    expect(resolve(10, 6, -16.5)!.z).toBeCloseTo(-15.4);
    expect(resolve(10, 11, -20)!.y).toBeCloseTo(12.6);
  });

  it('never pushes into the ground', () => {
    expect(resolve(10, 0.1, -20)!.y).toBeGreaterThan(0);
  });

  it('ignores a near miss at a wall, the roof and a corner', () => {
    expect(resolve(15.601, 6, -20)).toBeNull();
    expect(resolve(10, 12.601, -20)).toBeNull();
    // Inside both walls' reach, but further than the radius from the corner itself.
    expect(resolve(15.5, 6, -15.5)).toBeNull();
  });

  it('returns the deepest of several overlaps', () => {
    const neighbour: Building = { ...tower, x: 21 };
    // 1 m gap: 0.4 m from the tower and 0.6 m from its neighbour.
    expect(resolve(15.4, 6, -20, [neighbour, tower])!.nx).toBeCloseTo(1);
    expect(resolve(15.6, 6, -20, [tower, neighbour])!.nx).toBeCloseTo(-1);
  });

  it('is clear without buildings', () => {
    expect(resolve(0, 0, 0, [])).toBeNull();
  });
});

/** A 10 m house with a chimney that runs down through it to the street. */
const house: Building = { x: 0, z: 0, width: 10, depth: 10, height: 10 };
const chimney: Building = { x: 2, z: 0, width: 1, depth: 1, height: 11.5 };

describe.each([
  ['house first', [house, chimney]],
  ['chimney first', [chimney, house]],
])('stacked buildings, %s', (_order, buildings) => {
  it('supports the bird on the highest top at or below its feet', () => {
    expect(supportHeight(0, 0, 15, buildings)).toBe(10);
    expect(supportHeight(2, 0, 15, buildings)).toBe(11.5);
    expect(supportHeight(2, 0, 11, buildings)).toBe(10);
    expect(supportHeight(2, 0, 5, buildings)).toBe(0);
    expect(supportHeight(8, 0, 15, buildings)).toBe(0);
  });

  it('stands on a top just above the feet, but not on a step', () => {
    expect(supportHeight(0, 0, 9.995, buildings)).toBe(10);
    expect(supportHeight(0, 0, 9.98, buildings)).toBe(0);
  });

  it('is blocked by the chimney but not by the house underfoot', () => {
    expect(resolveWalls(0, 0, 10, 0.2, buildings)).toBeNull();
    expect(resolveWalls(1.4, 0, 10, 0.2, buildings)).toMatchObject({ nx: -1, ny: 0, nz: 0 });
    expect(resolveWalls(1.4, 0, 10, 0.2, buildings)!.x).toBeCloseTo(1.3);
    expect(resolveWalls(1.4, 0, 11.5, 0.2, buildings)).toBeNull();
  });

  it('is blocked by the house from the street', () => {
    expect(resolveWalls(5.1, 0, 0, 0.2, buildings)!.x).toBeCloseTo(5.2);
    expect(resolveWalls(5.21, 0, 0, 0.2, buildings)).toBeNull();
  });
});

describe('resolveWalls', () => {
  it('pushes diagonally away from a corner', () => {
    const contact = resolveWalls(5.1, 5.1, 0, 0.2, [house])!;
    expect(contact.nx).toBeCloseTo(Math.SQRT1_2);
    expect(contact.nz).toBeCloseTo(Math.SQRT1_2);
  });
});

describe('isPathFree', () => {
  const box: Building = { x: 10, z: 0, width: 4, depth: 2, height: 5 };
  const free = (from: [number, number, number], to: [number, number, number], radius = 0) =>
    isPathFree(...from, ...to, radius, [box]);

  it.each([
    ['through it', [0, 1, 0], [20, 1, 0], false],
    ['straight down into it', [10, 9, 0], [10, 1, 0], false],
    ['from inside it', [10, 1, 0], [10, 1, 9], false],
    ['diagonally through a corner', [7, 1, 0], [10, 1, 2], false],
    ['up through the roof edge', [7, 4, 0], [9, 5.5, 0], false],
    ['short of it', [0, 1, 0], [7.9, 1, 0], true],
    ['beside it', [0, 1, 1.1], [20, 1, 1.1], true],
    ['past a corner', [6, 1, 0], [9, 1, 3], true],
    ['over it', [0, 5.1, 0], [20, 5.1, 0], true],
    ['down behind it', [8, 7, 0], [13, 4.6, 0], true],
    ['nowhere', [0, 1, 0], [0, 1, 0], true],
  ] as const)('%s', (_, from, to, expected) => {
    expect(free([...from], [...to])).toBe(expected);
    expect(free([...to], [...from])).toBe(expected);
  });

  it('keeps the radius away from walls and the roof', () => {
    expect(free([0, 1, 1.3], [20, 1, 1.3], 0.2)).toBe(true);
    expect(free([0, 1, 1.3], [20, 1, 1.3], 0.4)).toBe(false);
    expect(free([0, 5.3, 0], [20, 5.3, 0], 0.2)).toBe(true);
    expect(free([0, 5.3, 0], [20, 5.3, 0], 0.4)).toBe(false);
  });
});

/** Water 16 m wide along X between two banks, with a bridge along Z across it. */
const WATER_LEVEL = -3.5;
const water: Building = { x: 0, z: 0, width: 100, depth: 16, height: WATER_LEVEL, water: true };
const banks: Building[] = [-8.5, 8.5].map((z) => ({ x: 0, z, width: 100, depth: 1, height: 0, base: -4.5 }));
const deck: Building = { x: 0, z: 0, width: 14, depth: 16, height: 0, base: -0.5 };
const river = [water, ...banks, deck];

describe('groundHeight', () => {
  it('is the street, or the water that replaces it', () => {
    expect(groundHeight(0, 0, [])).toBe(0);
    expect(groundHeight(0, 0, [tower, house])).toBe(0);
    expect(groundHeight(20, 0, river)).toBe(WATER_LEVEL);
    expect(groundHeight(20, 8.5, river)).toBe(0);
    expect(groundHeight(51, 0, river)).toBe(0);
  });

  it('is the water under a bridge', () => {
    expect(groundHeight(0, 0, river)).toBe(WATER_LEVEL);
  });

  it('is the higher one where two waters meet', () => {
    const lower: Building = { ...water, x: 100, height: -4.5 };
    expect(groundHeight(50, 0, [water, lower])).toBe(WATER_LEVEL);
    expect(groundHeight(50, 0, [lower, water])).toBe(WATER_LEVEL);
    expect(groundHeight(50.1, 0, [lower, water])).toBe(-4.5);
  });
});

describe('a box with an underside', () => {
  it.each([
    ['above', [0, 0.1, 0], [0, 0.2, 0], [0, 1, 0]],
    ['below', [0, -0.6, 0], [0, -0.7, 0], [0, -1, 0]],
    ['the side', [7.1, -0.2, 0], [7.2, -0.2, 0], [1, 0, 0]],
    ['inside, near the top', [0, -0.1, 0], [0, 0.2, 0], [0, 1, 0]],
    ['inside, near the underside', [0, -0.4, 0], [0, -0.7, 0], [0, -1, 0]],
    ['inside, near the side', [6.95, -0.25, 0], [7.2, -0.25, 0], [1, 0, 0]],
  ] as const)('pushes out a sphere from %s', (_, from, to, normal) => {
    const contact = resolveCollision(from[0], from[1], from[2], 0.2, river)!;
    [contact.x, contact.y, contact.z].forEach((value, i) => expect(value).toBeCloseTo(to[i]!));
    [contact.nx, contact.ny, contact.nz].forEach((value, i) => expect(value).toBeCloseTo(normal[i]!));
  });

  it('pushes down and out from its lower edge', () => {
    const contact = resolveCollision(7.1, -0.6, 0, 0.2, river)!;
    expect(contact.nx).toBeCloseTo(Math.SQRT1_2);
    expect(contact.ny).toBeCloseTo(-Math.SQRT1_2);
    expect(Math.hypot(contact.x - 7, contact.y + 0.5)).toBeCloseTo(0.2);
  });

  it('leaves everything below it free', () => {
    expect(resolveCollision(0, -0.701, 0, 0.2, river)).toBeNull();
    expect(resolveCollision(0, -0.7, 0, 0.2, river)).toBeNull();
    expect(resolveCollision(0, -3.3, 0, 0.2, river)).toBeNull();
  });

  it('never pushes into the ground when it stands in it', () => {
    // Closer to the underside than to any other side.
    expect(resolveCollision(0, -4.4, 8.5, 0.2, banks)).toMatchObject({ ny: 0 });
    const crate: Building = { x: 0, z: 0, width: 4, depth: 4, height: 3, base: 0 };
    expect(resolveCollision(0, 0.1, 0, 0.2, [crate])!.ny).toBe(0);
  });

  it('supports the bird from above only', () => {
    expect(supportHeight(0, 0, 5, river)).toBe(0);
    expect(supportHeight(0, 0, 0, river)).toBe(0);
    expect(supportHeight(0, 0, -0.005, river)).toBe(0);
    for (const feet of [-0.02, -0.5, -0.6, WATER_LEVEL]) expect(supportHeight(0, 0, feet, river)).toBe(WATER_LEVEL);
    expect(supportHeight(7.1, 0, 5, river)).toBe(WATER_LEVEL);
  });

  it('stops a walking or falling bird only at the height of its sides', () => {
    const wall = (feet: number, bodyHeight?: number) => resolveWalls(7.1, 0, feet, 0.2, river, bodyHeight);
    expect(wall(0)).toBeNull();
    expect(wall(-0.005)).toBeNull();
    expect(wall(-0.1)).toMatchObject({ nx: 1, ny: 0, nz: 0 });
    expect(wall(-0.1)!.x).toBeCloseTo(7.2);
    expect(wall(-0.5 - BODY_HEIGHT + 0.02)).not.toBeNull();
    expect(wall(-0.5 - BODY_HEIGHT)).toBeNull();
    expect(wall(WATER_LEVEL)).toBeNull();
    expect(wall(-1.2)).toBeNull();
    expect(wall(-1.2, 1.2)).not.toBeNull();
  });

  it('does not stop a bird that has just been pushed out below it', () => {
    for (const base of [-0.5, 0.1, 2.3, 2.7]) {
      const beam: Building = { ...deck, height: base + 0.5, base };
      const { y } = resolveCollision(1, base - 0.1, 0, BIRD_RADIUS, [beam])!;
      expect(resolveWalls(1, 0, y - STAND_HEIGHT, BIRD_RADIUS, [beam])).toBeNull();
    }
  });

  it('is as high for a walking bird as for a flying one', () => {
    expect(BODY_HEIGHT).toBeCloseTo(STAND_HEIGHT + BIRD_RADIUS);
  });

  it.each([
    ['under it', [-20, -2, 0], [20, -2, 0], true],
    ['along its underside with room', [-20, -0.71, 0], [20, -0.71, 0], true],
    ['too close to its underside', [-20, -0.69, 0], [20, -0.69, 0], false],
    ['through its side', [-20, -0.25, 0], [20, -0.25, 0], false],
    ['over it', [-20, 0.21, 0], [20, 0.21, 0], true],
    ['straight up into it', [0, -3, 0], [0, -0.6, 0], false],
    ['straight through it', [0, -3, 0], [0, 3, 0], false],
    ['straight up below it', [0, -3, 0], [0, -0.71, 0], true],
    ['up beside it', [8, -3, 0], [8, 3, 0], true],
    ['up past its edge', [4, -2, 0], [14, 1, 0], true],
    ['up through its edge', [0, -2, 0], [8, 0, 0], false],
  ] as const)('is passed or not: %s', (_, from, to, expected) => {
    const isFree = (a: readonly number[], b: readonly number[]) => isPathFree(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, 0.2, river);
    expect(isFree(from, to)).toBe(expected);
    expect(isFree(to, from)).toBe(expected);
  });
});

describe('water', () => {
  it('is never a wall', () => {
    expect(resolveCollision(20, WATER_LEVEL - 0.1, 0, 0.2, [water])).toBeNull();
    expect(resolveWalls(20, 0, WATER_LEVEL - 1, 0.2, [water])).toBeNull();
    expect(isPathFree(20, 5, 0, 20, -9, 0, 0.2, [water])).toBe(true);
  });

  it('holds the bird, whatever the height of its feet', () => {
    for (const feet of [5, WATER_LEVEL, WATER_LEVEL - 1]) expect(supportHeight(20, 0, feet, river)).toBe(WATER_LEVEL);
  });

  it('holds it below what stands in it, but not above', () => {
    const pier: Building = { x: 20, z: 0, width: 2, depth: 2, height: -1, base: -4.5 };
    expect(supportHeight(20, 0, 0, [...river, pier])).toBe(-1);
    expect(supportHeight(20, 0, -2, [...river, pier])).toBe(WATER_LEVEL);
    expect(supportHeight(20, 0, 0, [...river, { ...pier, height: -4 }])).toBe(WATER_LEVEL);
  });

  it('ends at its banks, which stop a floating bird', () => {
    expect(resolveWalls(20, 7.9, WATER_LEVEL, 0.2, river)).toMatchObject({ nz: -1 });
    expect(supportHeight(20, 8.1, 0, river)).toBe(0);
  });

  it('leaves the street at 0 for feet below it', () => {
    expect(supportHeight(20, 12, -2, river)).toBe(0);
  });
});

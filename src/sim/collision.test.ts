import { describe, expect, it } from 'vitest';
import type { Building } from './city';
import { isPathFree, resolveCollision, resolveWalls, supportHeight } from './collision';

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

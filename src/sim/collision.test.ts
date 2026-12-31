import { describe, expect, it } from 'vitest';
import type { Building } from './city';
import { resolveCollision } from './collision';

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

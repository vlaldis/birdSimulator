import { describe, expect, it } from 'vitest';
import type { Building } from './city';
import { nextRandom } from './random';
import { mapSolids, NEAR_REACH } from './solid-map';

describe('mapSolids', () => {
  const random = { seed: 1 };
  const between = (min: number, max: number) => min + (max - min) * nextRandom(random);
  const solids = Array.from({ length: 300 }, (): Building => ({
    x: between(-100, 80),
    z: between(-30, 90),
    width: between(0.2, 20),
    depth: between(0.2, 20),
    height: 5,
  }));
  const isInReach = (x: number, z: number, { x: atX, z: atZ, width, depth }: Building) =>
    Math.hypot(Math.max(Math.abs(x - atX) - width / 2, 0), Math.max(Math.abs(z - atZ) - depth / 2, 0)) <= NEAR_REACH;

  it('lists everything in reach in the order of the list, also outside the city and at its corners', () => {
    const near = mapSolids(solids);
    const places = Array.from({ length: 1000 }, () => [between(-160, 140), between(-90, 150)] as const);
    places.push([-1000, 0], [1000, 1000], [-100, -30], [80, 90]);
    let missing = 0;
    let unordered = 0;
    let longest = 0;
    for (const [x, z] of places) {
      const list = near(x, z);
      const indices = list.map((solid) => solids.indexOf(solid));
      missing += solids.filter((solid) => isInReach(x, z, solid) && !list.includes(solid)).length;
      if (indices.some((index, i) => i > 0 && index <= indices[i - 1]!)) unordered++;
      longest = Math.max(longest, list.length);
    }
    expect({ missing, unordered }).toEqual({ missing: 0, unordered: 0 });
    expect(longest).toBeLessThan(solids.length / 2);
  });

  it('gives the same list again instead of a copy', () => {
    const near = mapSolids(solids);
    expect(near(3, 4)).toBe(near(3, 4));
  });

  it('knows an empty street', () => expect(mapSolids([])(5, 5)).toEqual([]));
});

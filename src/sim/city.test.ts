import { describe, expect, it } from 'vitest';
import { CITY } from './city';
import { START } from './flight';

/** Room to fly between buildings, well above the size of the bird. */
const MIN_STREET = 5;

describe('CITY', () => {
  it('has 196 buildings between 8 and 30 m high', () => {
    expect(CITY).toHaveLength(196);
    const heights = CITY.map((building) => building.height);
    expect(Math.min(...heights)).toBe(8);
    expect(Math.max(...heights)).toBe(30);
  });

  it('leaves a street between every two buildings', () => {
    let narrowest = Infinity;
    CITY.forEach((a, i) => {
      for (const b of CITY.slice(i + 1)) {
        const gapX = Math.abs(a.x - b.x) - (a.width + b.width) / 2;
        const gapZ = Math.abs(a.z - b.z) - (a.depth + b.depth) / 2;
        narrowest = Math.min(narrowest, Math.max(gapX, gapZ));
      }
    });
    expect(narrowest).toBeGreaterThan(MIN_STREET);
  });

  it('keeps the start position clear of buildings', () => {
    for (const { x, z, width, depth } of CITY) {
      const gap = Math.max(Math.abs(START.x - x) - width / 2, Math.abs(START.z - z) - depth / 2);
      expect(gap).toBeGreaterThan(MIN_STREET);
    }
  });
});

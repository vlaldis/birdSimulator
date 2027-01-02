import { describe, expect, it } from 'vitest';
import { CITY } from './city';
import { START } from './flight';
import { RIVER } from './river';

/** Room to fly between buildings, well above the size of the bird. */
const MIN_STREET = 5;

describe('CITY', () => {
  it('has 174 buildings between 8 and 30 m high', () => {
    expect(CITY).toHaveLength(174);
    const heights = CITY.map((building) => building.height);
    expect(Math.min(...heights)).toBe(8);
    expect(Math.max(...heights)).toBe(30);
  });

  it('fills a grid of 14 x 14 blocks together with the river, and every house keeps the height of its place', () => {
    for (let i = 0; i < 196; i++) {
      const isThere = ({ x, z }: { x: number; z: number }) => x === (i % 14) * 30 - 195 && z === Math.floor(i / 14) * 30 - 195;
      const house = CITY.find(isThere);
      expect(RIVER.cells.some(isThere)).toBe(!house);
      if (house) expect(house).toMatchObject({ width: 16, depth: 16, height: 8 + ((i * 37) % 23) });
    }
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

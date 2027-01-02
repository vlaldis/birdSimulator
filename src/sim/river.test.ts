import { describe, expect, it } from 'vitest';
import { CITY, type Building } from './city';
import { groundHeight, resolveCollision, resolveWalls, supportHeight } from './collision';
import { RIVER, RIVER_SOLIDS, WATER_LEVEL } from './river';
import { SIDES, STREET } from './streets';

const { cells, water, banks, bridges } = RIVER;
const decks = bridges.map(({ deck }) => deck);

const isIn = ({ x, z, width, depth }: Building, px: number, pz: number) =>
  Math.abs(px - x) < width / 2 && Math.abs(pz - z) < depth / 2;
const isWet = (x: number, z: number) => water.some((box) => isIn(box, x, z));
const overlap = (a: Building, b: Building) =>
  Math.min((a.width + b.width) / 2 - Math.abs(a.x - b.x), (a.depth + b.depth) / 2 - Math.abs(a.z - b.z));
const isCell = (x: number, z: number) => cells.some((cell) => cell.x === x && cell.z === z);

/** Points all along the sides of the water boxes, this far outside them, and where they are diagonally off the corners. */
function* around(distance: number): Generator<[x: number, z: number]> {
  for (const { x, z, width, depth } of water) {
    const [halfX, halfZ] = [width / 2 + distance, depth / 2 + distance];
    for (let at = -halfX; at <= halfX; at += 0.25) for (const side of [-1, 1]) yield [x + at, z + side * halfZ];
    for (let at = -halfZ; at <= halfZ; at += 0.25) for (const side of [-1, 1]) yield [x + side * halfX, z + at];
    for (const sideX of [-1, 1]) for (const sideZ of [-1, 1]) yield [x + sideX * halfX, z + sideZ * halfZ];
  }
}

describe('the course', () => {
  it('takes 22 blocks of the city', () => {
    expect(cells).toHaveLength(22);
    for (const { x, z, width, depth } of cells) {
      const house = CITY.find((building) => building.x === x && building.z === z) ?? { width, depth };
      expect([house.width, house.depth]).toEqual([width, depth]);
    }
  });

  it('has water on exactly its cells and the streets that it joins or bridges', () => {
    for (let x = -209.5; x < 217; x++) {
      for (let z = -209.5; z < 217; z++) {
        // Of the block, its street to the east or south, or the crossing between four blocks.
        const near = cells.filter((cell) => Math.abs(x - cell.x) < 23 && Math.abs(z - cell.z) < 23);
        const isInCell = near.some((cell) => Math.abs(x - cell.x) < 8 && Math.abs(z - cell.z) < 8);
        const isBeside = near.some(({ x: cellX, z: cellZ, sides }) =>
          SIDES.some(
            ({ outX, outZ }, side) =>
              sides[side] !== 'bank' &&
              (outX ? (x - cellX) * outX > 8 && Math.abs(z - cellZ) < 8 : (z - cellZ) * outZ > 8 && Math.abs(x - cellX) < 8),
          ),
        );
        const isInBasin = x > 97 && z > 97 && z < 143;
        if (isWet(x, z) !== (isInCell || isBeside || isInBasin)) expect.unreachable(`${x}, ${z}`);
      }
    }
  });

  it('has sides that fit together', () => {
    for (const { x, z, sides } of cells) {
      SIDES.forEach(({ outX, outZ }, side) => {
        const next = cells.find((cell) => cell.x === x + outX * 30 && cell.z === z + outZ * 30);
        const middle = [x + outX * 15, z + outZ * 15] as const;
        const isBridged = decks.some((deck) => isIn(deck, ...middle));
        expect(sides[side]).toBe(isBridged ? 'bridge' : next ? 'joined' : 'bank');
        if (next) expect(next.sides[(side + 2) % 4]).toBe(sides[side]);
        expect(isWet(...middle)).toBe(sides[side] !== 'bank');
      });
    }
  });

  it('is one level, without overlaps, and in one piece', () => {
    for (const box of water) {
      expect(box.height).toBe(WATER_LEVEL);
      const touching = water.filter((other) => other !== box && overlap(box, other) >= 0);
      expect(touching.length).toBeGreaterThan(0);
      for (const other of touching) expect(overlap(box, other)).toBe(0);
    }
  });
});

describe('the banks', () => {
  it('close every shore, also at the corners, the tunnel and the bay', () => {
    for (const distance of [0.01, 0.3, 0.6, 0.99]) {
      for (const [x, z] of around(distance)) {
        if (isWet(x, z) || water.some((box) => overlap(box, { x, z, width: 0, depth: 0, height: 0 }) >= 0)) continue;
        if (!banks.some((bank) => isIn(bank, x, z))) expect.unreachable(`${x}, ${z}`);
      }
    }
  });

  it('stop a floating bird and one that flies low, everywhere', () => {
    for (const [x, z] of around(-0.1)) {
      if (!isWet(x, z)) continue;
      const near = RIVER_SOLIDS;
      const isShore = [-0.3, 0.3].some((by) => !isWet(x + by, z) || !isWet(x, z + by));
      if (!isShore) continue;
      if (!resolveWalls(x, z, WATER_LEVEL, 0.2, near) || !resolveCollision(x, -2, z, 0.2, near)) expect.unreachable(`${x}, ${z}`);
    }
  });

  it('are flush with the street, reach below the water and stay out of it', () => {
    for (const bank of banks) {
      expect(bank.height).toBe(0);
      expect(bank.base).toBeLessThan(WATER_LEVEL);
      for (const box of water) expect(overlap(bank, box)).toBeLessThanOrEqual(0);
    }
  });

  it('leave all remaining houses alone', () => {
    for (const house of CITY) {
      if (isCell(house.x, house.z)) continue;
      for (const box of RIVER_SOLIDS) expect(overlap(house, box)).toBeLessThan(0);
    }
  });
});

describe('the bridges', () => {
  it('stand in the seven places, and neighbours differ', () => {
    expect(bridges.map(({ along, deck }) => [along, along === 'x' ? deck.z : deck.x])).toEqual([
      ['x', -60],
      ['z', -60],
      ['z', 0],
      ['z', 60],
      ['x', 30],
      ['x', 90],
      ['z', 210],
    ]);
    expect(new Set(bridges.map(({ style }) => style)).size).toBe(4);
  });

  it('carry the whole street from bank to bank', () => {
    for (const { along, deck } of bridges) {
      const [length, width] = along === 'x' ? [deck.width, deck.depth] : [deck.depth, deck.width];
      expect(width).toBe(STREET);
      for (const end of [-1, 1]) {
        for (const aside of [-6.9, 0, 6.9]) {
          const at = (distance: number): [number, number] =>
            along === 'x' ? [deck.x + end * distance, deck.z + aside] : [deck.x + aside, deck.z + end * distance];
          expect(isWet(...at(length / 2 - 0.01))).toBe(true);
          expect(isWet(...at(length / 2 + 0.01))).toBe(false);
          // No step and no gap between the street and the bridge.
          for (const distance of [length / 2 - 0.01, length / 2, length / 2 + 0.01]) {
            expect(supportHeight(...at(distance), 0, RIVER_SOLIDS)).toBe(0);
          }
        }
      }
    }
  });

  it('let the bird through under the middle, over water', () => {
    for (const { along, deck } of bridges) {
      for (let at = -9; at <= 9; at += 0.5) {
        const [x, z] = along === 'x' ? [deck.x, deck.z + at] : [deck.x + at, deck.z];
        // The last bridge ends at the bay, and the one before it at the harbour.
        expect(groundHeight(x, z, RIVER_SOLIDS)).toBe(WATER_LEVEL);
        for (const y of [WATER_LEVEL + 1, -0.8]) expect(resolveCollision(x, y, z, 0.2, RIVER_SOLIDS)).toBeNull();
      }
    }
  });

  it('have piers from the ground to the deck, and parapets on its edges', () => {
    for (const { deck, solids } of bridges) {
      for (const solid of solids) {
        // Nothing sticks out of the sides of the deck.
        expect(Math.abs(solid.x - deck.x) + solid.width / 2).toBeLessThanOrEqual(deck.width / 2);
        expect(Math.abs(solid.z - deck.z) + solid.depth / 2).toBeLessThanOrEqual(deck.depth / 2);
        if (solid.base === 0) expect(solid.height).toBeLessThan(0.8);
        else expect([solid.height, solid.base! < WATER_LEVEL]).toEqual([deck.base, true]);
      }
    }
    expect(bridges.filter(({ solids }) => solids.some(({ base }) => base === 0)).map(({ style }) => style)).toEqual(['stone']);
  });
});

it('has everything among its solids, each with an underside or as water', () => {
  expect(RIVER_SOLIDS).toHaveLength(water.length + banks.length + bridges.reduce((sum, { solids }) => sum + 1 + solids.length, 0));
  for (const solid of RIVER_SOLIDS) expect(solid.water ? solid.base === undefined : solid.base !== undefined).toBe(true);
});

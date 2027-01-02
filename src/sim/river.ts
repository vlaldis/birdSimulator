import type { Building } from './city';
import { SIDES, STREET } from './streets';

export type BridgeStyle = 'stone' | 'concrete' | 'steel' | 'harbour';

/** What is beyond one side of a block of water: land, a street on a bridge, or more water. */
export type WaterSide = 'bank' | 'bridge' | 'joined';

/** One block of the grid that is water instead of a house. */
export interface WaterCell {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  /** In the order of `SIDES`. */
  readonly sides: readonly WaterSide[];
}

/** A flat bridge that carries a whole street with both pavements. */
export interface Bridge {
  /** Direction of its street. */
  readonly along: 'x' | 'z';
  readonly style: BridgeStyle;
  /** Spans the water from bank to bank. */
  readonly deck: Building;
  /** Piers, which reach from the deck down into the ground, and parapets, which stand on it. */
  readonly solids: readonly Building[];
}

export interface River {
  readonly cells: readonly WaterCell[];
  /** The surface, without overlaps; also below the decks, and the bay. */
  readonly water: readonly Building[];
  /** Embankments along every shore, just outside the water. Flush with the street. */
  readonly banks: readonly Building[];
  readonly bridges: readonly Bridge[];
}

export const WATER_LEVEL = -3.5;
/** Underside of everything that stands in the water, safely below its surface. */
const FOUNDATION = -4.5;
const BANK_WIDTH = 1;
const DECK_BASE = -0.5;
const PIER_WIDTH = 1.2;
/** How far a pier stands back from both sides of the deck. */
const PIER_RECESS = 0.5;
/** Walkers get as close as 0.55 m to the side of a deck, which leaves them 0.35 m. */
const PARAPET = { width: 0.2, height: 0.75 } as const;

/** Of a house or of a block of water. */
const FOOTPRINT = 16;
const BLOCK = FOOTPRINT + STREET;

/** The blocks of the city from north to south, and from west to east; `~` is water. */
const COURSE = [
  '..............',
  '..............',
  '..............',
  '...~..........',
  '...~..........',
  '...~..........',
  '...~~~~~~~~...',
  '..........~...',
  '..........~...',
  '..........~...',
  '..........~~~~',
  '..........~~~~',
  '..............',
  '..............',
];

interface Area {
  readonly west: number;
  readonly east: number;
  readonly north: number;
  readonly south: number;
}

/** The river fills the blocks of the course and the streets between them. */
const AREAS: readonly Area[] = [
  // Out of a tunnel in the north-west, past the housing estate.
  { west: -113, east: -97, north: -113, south: -7 },
  { west: -97, east: 113, north: -23, south: -7 },
  { west: 97, east: 113, north: -7, south: 97 },
  // The harbour, up to the edge of the city, and the bay outside it.
  { west: 97, east: 217, north: 97, south: 143 },
  { west: 217, east: 800, north: 10, south: 330 },
];

interface BridgePlan {
  readonly along: Bridge['along'];
  readonly style: BridgeStyle;
  /** Middle of the deck. */
  readonly x: number;
  readonly z: number;
  /** Over the water. */
  readonly length: number;
  /** Distance of the piers from the middle, on both sides of it. The middle stays free for the bird. */
  readonly piers?: number;
  readonly hasParapets?: true;
}

/** Downstream. */
const BRIDGES: readonly BridgePlan[] = [
  { along: 'x', style: 'concrete', x: -105, z: -60, length: 16 },
  { along: 'z', style: 'steel', x: -60, z: -15, length: 16 },
  { along: 'z', style: 'stone', x: 0, z: -15, length: 16, piers: 4, hasParapets: true },
  { along: 'z', style: 'concrete', x: 60, z: -15, length: 16 },
  { along: 'x', style: 'steel', x: 105, z: 30, length: 16 },
  { along: 'x', style: 'harbour', x: 105, z: 90, length: 16 },
  { along: 'z', style: 'harbour', x: 210, z: 120, length: 46, piers: 8 },
];

const boxOf = ({ west, east, north, south }: Area, height: number, base?: number): Building => ({
  x: (west + east) / 2,
  z: (north + south) / 2,
  width: east - west,
  depth: south - north,
  height,
  ...(base !== undefined && { base }),
});

const overlaps = (a: Area, b: Area) => a.west < b.east && b.west < a.east && a.north < b.south && b.north < a.south;

/** The parts of a line from `from` to `to` that none of the gaps covers. */
function without(from: number, to: number, gaps: readonly (readonly [from: number, to: number])[]): [number, number][] {
  let parts: [number, number][] = [[from, to]];
  for (const [start, end] of gaps) {
    parts = parts.flatMap(([a, b]): [number, number][] => [[a, Math.min(b, start)], [Math.max(a, end), b]]);
    parts = parts.filter(([a, b]) => a < b);
  }
  return parts;
}

/** Walls along everything that is not water, with their corners closed. */
function createBanks(areas: readonly Area[]): Building[] {
  return areas.flatMap(({ west, east, north, south }) =>
    SIDES.flatMap(({ outX, outZ }) => {
      const line = outX ? (outX > 0 ? east : west) : outZ > 0 ? south : north;
      const inner = outX + outZ > 0 ? line : line - BANK_WIDTH;
      /** From here to there along the shore. */
      const strip = (from: number, to: number): Area =>
        outX
          ? { west: inner, east: inner + BANK_WIDTH, north: from, south: to }
          : { west: from, east: to, north: inner, south: inner + BANK_WIDTH };
      const isFree = (area: Area) => !areas.some((water) => overlaps(area, water));
      const [start, end] = outX ? [north, south] : [west, east];
      const gaps = areas
        .filter((other) => overlaps(strip(start, end), other))
        .map((other) => (outX ? ([other.north, other.south] as const) : ([other.west, other.east] as const)));
      return without(start, end, gaps).map(([from, to]) => {
        const first = isFree(strip(from - BANK_WIDTH, from)) ? from - BANK_WIDTH : from;
        const last = isFree(strip(to, to + BANK_WIDTH)) ? to + BANK_WIDTH : to;
        return boxOf(strip(first, last), 0, FOUNDATION);
      });
    }),
  );
}

function createBridge({ along, style, x, z, length, piers, hasParapets }: BridgePlan): Bridge {
  /** A box on the deck or below it: its place and size along the street, and then across it. */
  const part = (at: number, size: number, across: number, width: number, height: number, base: number): Building =>
    along === 'x'
      ? { x: x + at, z: z + across, width: size, depth: width, height, base }
      : { x: x + across, z: z + at, width, depth: size, height, base };
  const solids: Building[] = [];
  for (const side of [-1, 1]) {
    if (piers !== undefined) solids.push(part(side * piers, PIER_WIDTH, 0, STREET - 2 * PIER_RECESS, DECK_BASE, FOUNDATION));
    if (hasParapets) solids.push(part(0, length, (side * (STREET - PARAPET.width)) / 2, PARAPET.width, PARAPET.height, 0));
  }
  return { along, style, deck: part(0, length, 0, STREET, 0, DECK_BASE), solids };
}

const isWaterAt = (column: number, row: number) => COURSE[row]?.[column] === '~';

function createCells(bridges: readonly Bridge[]): WaterCell[] {
  /** Half a block off centre, like the houses. */
  const centre = (index: number) => (index - COURSE.length / 2 + 0.5) * BLOCK;
  const isBridgeAt = (x: number, z: number) =>
    bridges.some(({ deck }) => Math.abs(x - deck.x) < deck.width / 2 && Math.abs(z - deck.z) < deck.depth / 2);
  return COURSE.flatMap((line, row) =>
    [...line].flatMap((_, column): WaterCell[] => {
      if (!isWaterAt(column, row)) return [];
      const x = centre(column);
      const z = centre(row);
      const sides = SIDES.map(({ outX, outZ }): WaterSide => {
        // The middle of the street beside it. At the mouth of the harbour there is a bridge but no block beyond.
        if (isBridgeAt(x + (outX * BLOCK) / 2, z + (outZ * BLOCK) / 2)) return 'bridge';
        return isWaterAt(column + outX, row + outZ) ? 'joined' : 'bank';
      });
      return [{ x, z, width: FOOTPRINT, depth: FOOTPRINT, sides }];
    }),
  );
}

function createRiver(): River {
  const bridges = BRIDGES.map(createBridge);
  return {
    cells: createCells(bridges),
    water: AREAS.map((area) => ({ ...boxOf(area, WATER_LEVEL), water: true as const })),
    banks: createBanks(AREAS),
    bridges,
  };
}

/** The river from the tunnel in the north-west to the bay in the east. */
export const RIVER: River = createRiver();

/** Everything of the river that belongs to the solids of the city. */
export const RIVER_SOLIDS: readonly Building[] = [
  ...RIVER.water,
  ...RIVER.banks,
  ...RIVER.bridges.flatMap(({ deck, solids }) => [deck, ...solids]),
];

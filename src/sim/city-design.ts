import { CITY, type Building } from './city';

export type RoofUnitKind = 'chimney' | 'aircon' | 'vent';

export interface RoofUnit {
  readonly kind: RoofUnitKind;
  /** From y = 0, down through the building, to the top of the unit. */
  readonly box: Building;
}

/** How a building looks where it matters for size and collisions. Colours and parts belong to the renderer. */
export interface BuildingDesign {
  readonly building: Building;
  /** Non-negative integer to derive colours from. Neighbours differ in `variant % NEIGHBOUR_STYLES`. */
  readonly variant: number;
  readonly windowStyle: 0 | 1;
  readonly groundHeight: number;
  readonly storeys: number;
  /** The rest up to `building.height` is a plain band under the roof. */
  readonly storeyHeight: number;
  readonly baysPerSide: number;
  /** 4 * baysPerSide entries; sides -Z, +X, +Z, -X; left to right seen from outside. */
  readonly ground: readonly ('shop' | 'door')[];
  readonly roof: readonly RoofUnit[];
}

interface Range {
  readonly min: number;
  readonly max: number;
}

export const NEIGHBOUR_STYLES = 6;
/** Buildings closer than this, across a street or diagonally across a crossing, are neighbours. */
const NEIGHBOUR_GAP = 20;

const GROUND_HEIGHT: Range = { min: 3.4, max: 4.6 };
const STOREY_HEIGHT: Range = { min: 2.8, max: 3.4 };
const ROOF_BAND: Range = { min: 0.4, max: 1.3 };

const SIDES = 4;
const BAYS_PER_SIDE = 5;
/** Every building has one main door; each other side has a door this often. */
const SIDE_DOOR_CHANCE = 0.5;

/** Free space between a roof unit and the roof edge, and between two units. */
const ROOF_CLEARANCE = 1;
const ROOF_UNIT_KINDS: readonly RoofUnitKind[] = ['chimney', 'aircon', 'vent'];
/** `long` and `short` are the horizontal sides, `rise` is the height above the roof. */
const ROOF_UNIT_SIZES: Readonly<Record<RoofUnitKind, Readonly<Record<'long' | 'short' | 'rise', Range>>>> = {
  chimney: { long: { min: 0.9, max: 1.4 }, short: { min: 0.6, max: 0.8 }, rise: { min: 1.4, max: 2.2 } },
  aircon: { long: { min: 1.6, max: 2.2 }, short: { min: 1, max: 1.3 }, rise: { min: 0.9, max: 1.3 } },
  vent: { long: { min: 0.6, max: 0.8 }, short: { min: 0.6, max: 0.8 }, rise: { min: 0.6, max: 0.9 } },
};
/** Units stand in separate quarters of the roof, which keeps them apart. Signs of X and Z. */
const ROOF_QUARTERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

/** Repeatable values in [0, 1). */
type Random = () => number;

function mixBits(value: number): number {
  let bits = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
  return (bits ^ (bits >>> 16)) >>> 0;
}

/** Seeded by the building itself, so that changing one building does not redesign the others. */
function randomFor({ x, z, height }: Building): Random {
  let state = 0;
  for (const value of [x, z, height]) state = mixBits(state + Math.round(value * 10) + 0x9e3779b9);
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    return mixBits(state) / 2 ** 32;
  };
}

const between = (random: Random, { min, max }: Range) => min + (max - min) * random();
const integerBetween = (random: Random, { min, max }: Range) => min + Math.floor(random() * (max - min + 1));

function designFloors(height: number, random: Random) {
  const storeys: Range = {
    min: Math.max(1, Math.ceil((height - GROUND_HEIGHT.max - ROOF_BAND.max) / STOREY_HEIGHT.max)),
    max: Math.floor((height - GROUND_HEIGHT.min - ROOF_BAND.min) / STOREY_HEIGHT.min),
  };
  if (storeys.min > storeys.max) throw new RangeError(`No floor heights add up to a building of ${height} m`);
  const count = integerBetween(random, storeys);
  // Each choice leaves room for the parts that follow to stay within their own ranges.
  const storeyHeight = between(random, {
    min: Math.max(STOREY_HEIGHT.min, (height - GROUND_HEIGHT.max - ROOF_BAND.max) / count),
    max: Math.min(STOREY_HEIGHT.max, (height - GROUND_HEIGHT.min - ROOF_BAND.min) / count),
  });
  const rest = height - count * storeyHeight;
  const groundHeight = between(random, {
    min: Math.max(GROUND_HEIGHT.min, rest - ROOF_BAND.max),
    max: Math.min(GROUND_HEIGHT.max, rest - ROOF_BAND.min),
  });
  return { storeys: count, storeyHeight, groundHeight };
}

function designGround(random: Random): ('shop' | 'door')[] {
  const ground = Array.from({ length: SIDES * BAYS_PER_SIDE }, (): 'shop' | 'door' => 'shop');
  const mainSide = Math.floor(random() * SIDES);
  for (let side = 0; side < SIDES; side++) {
    if (side !== mainSide && random() >= SIDE_DOOR_CHANCE) continue;
    ground[side * BAYS_PER_SIDE + Math.floor(random() * BAYS_PER_SIDE)] = 'door';
  }
  return ground;
}

/** Distance from the middle of the roof to a unit of this size in its quarter. */
function offsetOnRoof(random: Random, roofSize: number, unitSize: number): number {
  return between(random, {
    min: (ROOF_CLEARANCE + unitSize) / 2,
    max: roofSize / 2 - ROOF_CLEARANCE - unitSize / 2,
  });
}

function designRoof(building: Building, random: Random): RoofUnit[] {
  const count = integerBetween(random, { min: 1, max: ROOF_QUARTERS.length });
  const free = [...ROOF_QUARTERS];
  return Array.from({ length: count }, () => {
    const [[signX, signZ]] = free.splice(Math.floor(random() * free.length), 1) as [(typeof ROOF_QUARTERS)[number]];
    const kind = ROOF_UNIT_KINDS[Math.floor(random() * ROOF_UNIT_KINDS.length)]!;
    const size = ROOF_UNIT_SIZES[kind];
    const long = between(random, size.long);
    const short = between(random, size.short);
    const [width, depth] = random() < 0.5 ? [long, short] : [short, long];
    return {
      kind,
      box: {
        x: building.x + signX * offsetOnRoof(random, building.width, width),
        z: building.z + signZ * offsetOnRoof(random, building.depth, depth),
        width,
        depth,
        height: building.height + between(random, size.rise),
      },
    };
  });
}

function areNeighbours(a: Building, b: Building): boolean {
  const gapX = Math.abs(a.x - b.x) - (a.width + b.width) / 2;
  const gapZ = Math.abs(a.z - b.z) - (a.depth + b.depth) / 2;
  return Math.max(gapX, gapZ) < NEIGHBOUR_GAP;
}

function pickVariant(building: Building, designed: readonly BuildingDesign[], random: Random): number {
  const taken = new Set(
    designed.filter((other) => areNeighbours(building, other.building)).map((other) => other.variant % NEIGHBOUR_STYLES),
  );
  const styles = Array.from({ length: NEIGHBOUR_STYLES }, (_, style) => style);
  const free = styles.filter((style) => !taken.has(style));
  // A crowded layout can use up every style; then a repeat is unavoidable.
  const choices = free.length > 0 ? free : styles;
  const style = choices[Math.floor(random() * choices.length)]!;
  return Math.floor(random() * 1000) * NEIGHBOUR_STYLES + style;
}

/** Gives every building its floors, doors and roof units. The same buildings always get the same designs. */
export function designCity(buildings: readonly Building[]): readonly BuildingDesign[] {
  const designs: BuildingDesign[] = [];
  for (const building of buildings) {
    const random = randomFor(building);
    designs.push({
      building,
      variant: pickVariant(building, designs, random),
      windowStyle: random() < 0.5 ? 0 : 1,
      ...designFloors(building.height, random),
      baysPerSide: BAYS_PER_SIDE,
      ground: designGround(random),
      roof: designRoof(building, random),
    });
  }
  return designs;
}

export const CITY_DESIGN = designCity(CITY);

/** Everything the bird collides with: the buildings, followed by all roof units. */
export const SOLIDS: readonly Building[] = [
  ...CITY,
  ...CITY_DESIGN.flatMap((design) => design.roof.map((unit) => unit.box)),
];

import type { Building } from './city';
import { between, randomFor, type Random } from './city-design';
import type { WaterCell } from './river';
import { FURNITURE_STRIP, SIDES } from './streets';

export type FurnitureKind = 'tree' | 'lamp' | 'bench' | 'bin';

export interface Furniture {
  readonly kind: FurnitureKind;
  /** The solid part, from y = 0. For a tree only the trunk; birds fly through the foliage. */
  readonly box: Building;
  /** Faces the road. */
  readonly yaw: number;
  /** Non-negative integer, for the colour and the size of the foliage. */
  readonly variant: number;
}

/** A place on a bench. */
export interface Seat {
  /** Where the feet are, between the bench and the kerb. */
  readonly x: number;
  readonly z: number;
  /** Faces the road. */
  readonly yaw: number;
}

/** Top of a bench above the ground, in metres. */
export const SEAT_HEIGHT = 0.45;

/** `along` is the size along the street, `across` towards the road. */
const SIZES: Readonly<Record<FurnitureKind, { along: number; across: number; height: number }>> = {
  // Foliage begins at 3.2 m, so that it hides the top of the trunk.
  tree: { along: 0.3, across: 0.3, height: 3.4 },
  lamp: { along: 0.24, across: 0.24, height: 3.6 },
  bench: { along: 1.6, across: 0.4, height: SEAT_HEIGHT },
  // A bird that skims 1 m above the pavement just clears it.
  bin: { along: 0.45, across: 0.45, height: 0.75 },
};

/** Share of the sides of blocks that have one. More trees would leave the bird too few ways to reach people. */
const CHANCES: Readonly<Record<FurnitureKind, number>> = { tree: 0.7, lamp: 1, bench: 0.27, bin: 0.25 };

/** Everything on one side of a block stands near one of these places, in metres from its middle. */
const PLACES = [-4.5, -1.5, 1.5, 4.5];
/** How far from its place, which leaves at least 0.6 m between the longest neighbours. */
const SCATTER = 0.5;

/** Two people on one bench, this far from its middle, and their feet from the middle of the bench towards the road. */
const SEAT_ALONG = 0.4;
const SEAT_ACROSS = 0.35;

/** Too thin to land on, and no obstacle for the camera or for a drop, see `BROAD_SOLIDS`. */
export const isPost = (kind: FurnitureKind): boolean => kind === 'tree' || kind === 'lamp';

const VARIANTS = 2 ** 16;
/** Tells these random numbers from those that design the building. */
const SALT = 7;

/** Takes the place out of the list. */
const takePlace = (places: number[], random: Random) => places.splice(Math.floor(random() * places.length), 1)[0]!;

/**
 * What stands on the pavements around these buildings, and on the quays around these blocks of water, but never on a
 * bridge. The same blocks always get the same furniture.
 */
export function furnishStreets(buildings: readonly Building[], cells: readonly WaterCell[] = []): readonly Furniture[] {
  const blocks: readonly (Building & Partial<WaterCell>)[] = [...buildings, ...cells.map((cell) => ({ ...cell, height: 0 }))];
  return blocks.flatMap((building) => {
    const random = randomFor(building, SALT);
    return SIDES.flatMap(({ outX, outZ, alongX, alongZ }, side) => {
      if (building.sides && building.sides[side] !== 'bank') return [];
      const places = [...PLACES];
      // A lamp at one end of the side, and the others wherever there is room.
      const lampPlace = places.splice(random() < 0.5 ? 0 : places.length - 1, 1)[0]!;
      const placeOf = { lamp: lampPlace, tree: takePlace(places, random), bench: takePlace(places, random), bin: takePlace(places, random) };
      return (['lamp', 'tree', 'bench', 'bin'] as const).flatMap((kind): Furniture[] => {
        const isThere = random() < CHANCES[kind];
        const offset = placeOf[kind] + between(random, { min: -SCATTER, max: SCATTER });
        const variant = Math.floor(random() * VARIANTS);
        if (!isThere) return [];
        const { along, across, height } = SIZES[kind];
        const half = (outX ? building.width : building.depth) / 2;
        // Benches stand back, because of the feet in front of them; the rest in the middle of the strip.
        const fromWall = kind === 'bench' ? FURNITURE_STRIP.min + across / 2 : (FURNITURE_STRIP.min + FURNITURE_STRIP.max) / 2;
        const box = {
          x: building.x + outX * (half + fromWall) + alongX * offset,
          z: building.z + outZ * (half + fromWall) + alongZ * offset,
          width: outX ? across : along,
          depth: outX ? along : across,
          height,
          ...(isPost(kind) && { post: true as const }),
        };
        return [{ kind, box, yaw: Math.atan2(outX, -outZ), variant }];
      });
    });
  });
}

/** Every place to sit, two on each bench. */
export const seatsOf = (furniture: readonly Furniture[]): readonly Seat[] =>
  furniture
    .filter(({ kind }) => kind === 'bench')
    .flatMap(({ box, yaw }) =>
      [-SEAT_ALONG, SEAT_ALONG].map((along) => ({
        x: box.x + Math.sin(yaw) * SEAT_ACROSS + Math.cos(yaw) * along,
        z: box.z - Math.cos(yaw) * SEAT_ACROSS + Math.sin(yaw) * along,
        yaw,
      })),
    );

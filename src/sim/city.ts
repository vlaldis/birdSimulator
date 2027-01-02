import { RIVER } from './river';

/** An axis-aligned box. It stands on the ground, unless it has a `base`. Metres; x and z are the centre. */
export interface Building {
  readonly x: number;
  readonly z: number;
  /** Size along X. */
  readonly width: number;
  /** Size along Z. */
  readonly depth: number;
  /** Of the top above the street; negative for what lies lower. */
  readonly height: number;
  /** Height of the underside, such as of a bridge, which the bird can fly and walk under. Without it the box reaches down without end. */
  readonly base?: number;
  /**
   * The surface of water, at `height`. It is the ground there instead of the street, also under a bridge, and never a
   * wall. What surrounds it has to be solid, because the street beside it is higher.
   */
  readonly water?: true;
  /**
   * A trunk or a lamp. Flight and landings take no notice of its top, which passes below the bird in a moment, and it
   * does not stop the camera and the drops.
   */
  readonly post?: true;
}

const BLOCK = 30;
const BLOCKS_PER_SIDE = 14;
const FOOTPRINT = 16;
const LOWEST = 8;
const HEIGHT_VARIANTS = 23;

/** Half a block off centre leaves a street along the start direction. */
const blockCentre = (index: number) => (index - BLOCKS_PER_SIDE / 2 + 0.5) * BLOCK;

const isWater = (x: number, z: number) => RIVER.cells.some((cell) => cell.x === x && cell.z === z);

/** Placeholder city: a regular grid of blocks with varied heights, except where the river is. */
export const CITY: readonly Building[] = Array.from({ length: BLOCKS_PER_SIDE ** 2 }, (_, i) => ({
  x: blockCentre(i % BLOCKS_PER_SIDE),
  z: blockCentre(Math.floor(i / BLOCKS_PER_SIDE)),
  width: FOOTPRINT,
  depth: FOOTPRINT,
  height: LOWEST + ((i * 37) % HEIGHT_VARIANTS),
})).filter(({ x, z }) => !isWater(x, z));

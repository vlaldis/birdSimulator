/** An axis-aligned box standing on y = 0. Metres; x and z are the centre. */
export interface Building {
  readonly x: number;
  readonly z: number;
  /** Size along X. */
  readonly width: number;
  /** Size along Z. */
  readonly depth: number;
  readonly height: number;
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

/** Placeholder city: a regular grid of blocks with varied heights. */
export const CITY: readonly Building[] = Array.from({ length: BLOCKS_PER_SIDE ** 2 }, (_, i) => ({
  x: blockCentre(i % BLOCKS_PER_SIDE),
  z: blockCentre(Math.floor(i / BLOCKS_PER_SIDE)),
  width: FOOTPRINT,
  depth: FOOTPRINT,
  height: LOWEST + ((i * 37) % HEIGHT_VARIANTS),
}));

import type { Building } from './city';
import { STAND_HEIGHT, START, type BirdState } from './flight';

// A piece of river for tests: a channel along X between two banks, with a bridge across it on a pier.

export const LEVEL = -3.5;
export const DECK_BASE = -0.5;
/** Half of the channel: the banks begin here on both sides. */
export const SHORE = 8;
/** Half of the bridge along the river. */
export const BRIDGE = 7;
const LENGTH = 120;

const WATER: Building = { x: 0, z: 0, width: LENGTH, depth: 2 * SHORE, height: LEVEL, water: true };
const bank = (x: number, z: number, width: number, depth: number): Building => ({ x, z, width, depth, height: 0, base: -4.5 });
export const PIER: Building = { x: 0, z: 0, width: 2 * BRIDGE - 1, depth: 1.2, height: 0, base: -4.5 };
export const DECK: Building = { x: 0, z: 0, width: 2 * BRIDGE, depth: 2 * SHORE, height: 0, base: DECK_BASE };

export const CHANNEL: readonly Building[] = [
  WATER,
  bank(0, SHORE + 0.5, LENGTH + 2, 1),
  bank(0, -SHORE - 0.5, LENGTH + 2, 1),
  bank(LENGTH / 2 + 0.5, 0, 1, 2 * SHORE),
  bank(-LENGTH / 2 - 0.5, 0, 1, 2 * SHORE),
  PIER,
  DECK,
];

/** Towards +X, along the river. */
export const EAST = Math.PI / 2;
export const FLOATING: BirdState = { ...START, mode: 'walking', x: 30, y: LEVEL + STAND_HEIGHT, z: 0, yaw: EAST, speed: 0 };

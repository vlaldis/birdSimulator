import type { BirdState } from './flight';
import type { RandomState } from './random';

// Plain JSON data, changed in place so that a step allocates nothing. Metres, seconds, radians.

export interface Person {
  id: number;
  /** Where the feet are. People always walk at y = 0. */
  x: number;
  z: number;
  yaw: number;
  /** One step earlier, for blending between steps. */
  previousX: number;
  previousZ: number;
  previousYaw: number;
  speed: number;
  /** Speed of an undisturbed walk. */
  walkSpeed: number;
  /** Nodes of the walking graph. */
  from: number;
  to: number;
  /** Metres to the right of the line between the nodes. */
  side: number;
  height: number;
  /** Non-negative integer from which the renderer derives the appearance. It never affects the rules. */
  look: number;
  /** Phase of the walk, which advances with the distance covered. One full turn is two paces. */
  stride: number;
  reaction: 'none' | 'outraged';
  /** Time since the reaction began. */
  reactionAge: number;
  /** Time until clean again; 0 is clean. */
  dirtyFor: number;
  /** Index of the player who hit them last, or -1. */
  provokedBy: number;
}

export interface Drop {
  id: number;
  /** Index of the player who released it. */
  owner: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Metres fallen since the release. */
  fallen: number;
}

/** A mark on a street, roof or wall. */
export interface Splat {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Unit normal of the surface. */
  nx: number;
  ny: number;
  nz: number;
  age: number;
}

export interface Score {
  /** People hit while clean. */
  hits: number;
  /** Hits in a row without a miss. */
  streak: number;
  bestStreak: number;
  /** Id of the person, or -1 before the first hit. */
  lastHitPerson: number;
  /** Time since that hit; 0 before the first hit. */
  lastHitAge: number;
}

/** Everything that belongs to one player. Players are told apart by their index in the world. */
export interface Player {
  /** Replaced, never changed in place, so the one from before a step can be kept for blending. */
  bird: BirdState;
  score: Score;
  /** Time until the next drop may be released. */
  cooldown: number;
}

/** What all players share. */
export interface StreetLife {
  random: RandomState;
  people: Person[];
  drops: Drop[];
  splats: Splat[];
  /** Id for the next drop or splat. */
  nextId: number;
}

/** Where a drop released now would land. */
export interface Landing {
  x: number;
  y: number;
  z: number;
  /** Unit normal of the surface. */
  nx: number;
  ny: number;
  nz: number;
  seconds: number;
  /** Whether it would hit a person who keeps walking straight on. */
  willHit: boolean;
}

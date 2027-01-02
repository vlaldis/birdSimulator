import type { BirdState } from './flight';
import type { RandomState } from './random';

// Plain JSON data, changed in place so that a step allocates nothing. Metres, seconds, radians.

export interface Person {
  id: number;
  /** Where the feet are, also of those who sit. People always walk at y = 0. */
  x: number;
  z: number;
  yaw: number;
  /** One step earlier, for blending between steps. */
  previousX: number;
  previousZ: number;
  previousYaw: number;
  speed: number;
  /** Speed of an undisturbed walk; 0 for somebody with a seat. */
  walkSpeed: number;
  /** Nodes of the walking graph; -1 for somebody with a seat. */
  from: number;
  to: number;
  /** Metres to the right of the line between the nodes. */
  side: number;
  /**
   * Index of their place in `SEATS`, or -1 for a walker. They sit whenever `reaction` is 'none', see `isSeated`, and
   * stand in front of the bench during a reaction. They always face the road.
   */
  seat: number;
  /** When standing. */
  height: number;
  /** Non-negative integer from which the renderer derives the appearance. It never affects the rules. */
  look: number;
  /** Phase of the walk, which advances with the distance covered. One full turn is two paces. */
  stride: number;
  /** Outraged by a drop, startled by a peck. */
  reaction: 'none' | 'outraged' | 'startled';
  /** Time since the reaction began. */
  reactionAge: number;
  /** Time until clean again; 0 is clean. */
  dirtyFor: number;
  /** Time until the person can be pecked again. */
  peckSafeFor: number;
  /** Index of the player who caused the last reaction, by a drop or a peck, or -1. */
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
  /** Smaller side of the face that it lies on, in metres, so that it is not drawn larger than a bench. */
  room: number;
  age: number;
}

export interface Score {
  /** People hit while clean. */
  hits: number;
  /** Hits in a row without a miss. */
  streak: number;
  bestStreak: number;
  /** People pecked, apart from the hits. The same one counts again. */
  pecks: number;
  /** Id of the person, or -1 before the first hit. */
  lastHitPerson: number;
  /** Time since that hit; 0 before the first hit. */
  lastHitAge: number;
}

/** What one player's beak is doing. */
export interface Attack {
  /** `peck` is the snap of the beak, also when it reaches nobody. */
  phase: 'idle' | 'swoop' | 'peck';
  /** Time since the phase began. */
  age: number;
  /** Time until the next attack may start. */
  cooldown: number;
  /**
   * Id of the person: while idle the one that a press would attack now, in a swoop the one the bird flies at, in a peck
   * the one who was pecked. -1 is nobody.
   */
  target: number;
  /**
   * Heading from before a swoop, which the bird turns back to after it. The player's own turns move it. Null once the
   * bird flies clear.
   */
  returnYaw: number | null;
  /** Time until the bird stops turning back by itself. */
  helpFor: number;
}

/** Everything that belongs to one player. Players are told apart by their index in the world. */
export interface Player {
  /** Replaced, never changed in place, so the one from before a step can be kept for blending. */
  bird: BirdState;
  score: Score;
  /** Time until the next drop may be released. */
  cooldown: number;
  /** Changed in place. */
  attack: Attack;
}

/** A ring that spreads over water. */
export interface Ripple {
  id: number;
  x: number;
  y: number;
  z: number;
  /** How strong it is: 1 is that of a bird. */
  size: number;
  age: number;
}

/** What all players share. */
export interface StreetLife {
  random: RandomState;
  people: Person[];
  drops: Drop[];
  splats: Splat[];
  /** The oldest first. */
  ripples: Ripple[];
  /** Id for the next drop, splat or ripple. */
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
  /** Whether it would hit a person who keeps walking straight on, or who has just been startled. */
  willHit: boolean;
}

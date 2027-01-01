import { PECK_DURATION } from '../../sim/attack';
import type { BirdState } from '../../sim/flight';
import type { Attack, Person } from '../../sim/street-life';
import type { BirdPose } from './pose';

/** An attack as the bird shows it. */
export interface Strike {
  phase: Attack['phase'];
  /** Seconds since the phase began. */
  age: number;
  /** Radians from the heading to the pecked person, positive right. Only a walking bird turns. */
  angle: number;
  /** Metres that a walking bird may hop towards that person. */
  reach: number;
}

/** Longest hop towards a pecked person, in metres. */
const MAX_LUNGE = 0.3;
/** From the middle of a person to the middle of a bird that touches the shin with its beak, in metres. */
const BESIDE_PERSON = 0.28;
const HOP_HEIGHT = 0.11;
/** More than the strike moves any part of the bird, in metres. */
export const STRIKE_ROOM = 0.35;
const STEP = 1 / 60;

/** Moments of the two snaps, in seconds: a big one at once and a smaller one that makes sure. */
const FIRST = { start: 0, hit: 0.06, end: 0.16 };
const SECOND = { start: 0.16, hit: 0.21, end: PECK_DURATION };
const SECOND_SIZE = 0.7;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

function ease(value: number, from: number, to: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

/** From 0 to 1 at the hit and back. */
const jab = (age: number, { start, hit, end }: typeof FIRST) => ease(age, start, hit) * (1 - ease(age, hit, end));
/** The beak is widest just before the hit and shut right after it. */
const gape = (age: number, { start, hit }: typeof FIRST) => ease(age, start, mix(start, hit, 0.5)) * (1 - ease(age, hit, hit + 0.025));

/** From 0 to 1 and back while a walking bird hops to the person and returns. */
const hopAt = (age: number) => ease(age, 0, 0.08) * (1 - ease(age, 0.17, PECK_DURATION));

/** Radians that a walking bird is turned towards the person right now. */
export const turnOf = ({ phase, age, angle }: Strike) => (phase === 'peck' ? angle * hopAt(age) : 0);

export const createStrike = (): Strike => ({ phase: 'idle', age: 0, angle: 0, reach: 0 });

/** Writes the attack at the drawn moment, `alpha` of a step after the previous one, into `out`. */
export function readStrike(
  { phase, age, target }: Readonly<Attack>,
  { mode, x, z, yaw }: Readonly<BirdState>,
  people: readonly Person[],
  alpha: number,
  out: Strike,
): Strike {
  out.phase = phase;
  out.age = Math.max(0, age - (1 - alpha) * STEP);
  out.angle = out.reach = 0;
  // Ids equal the indices.
  const person = phase === 'peck' && mode === 'walking' ? people[target] : undefined;
  if (!person) return out;
  const angle = Math.atan2(person.x - x, z - person.z) - yaw;
  out.angle = Math.atan2(Math.sin(angle), Math.cos(angle));
  out.reach = clamp(Math.hypot(person.x - x, person.z - z) - BESIDE_PERSON, 0, MAX_LUNGE);
  return out;
}

/** Turns a pose in flight into a determined dive, by `weight` from 0 to 1. `pitch` is that of the path. */
export function addSwoop(weight: number, pitch: number, age: number, out: BirdPose): void {
  if (weight <= 0) return;
  const to = (key: keyof BirdPose, value: number) => (out[key] = mix(out[key], value, weight));
  to('pitch', pitch - 0.08);
  to('bodyLift', 0);
  // Half folded, and trembling with effort.
  to('innerWing', 0.3 + 0.07 * Math.sin(age * 47));
  to('outerWing', -0.25);
  to('wingSweep', 1.15);
  to('wingSkew', 0);
  to('wingFold', 0.25);
  to('tailPitch', 0.06);
  to('tailSpread', 0.7);
  to('headPitch', 0.12);
  to('headYaw', 0);
  to('headRoll', -0.65 * out.bank);
  to('headForward', 0.01);
  to('headStretch', 0.45);
  to('beakOpen', 0.6);
  to('legExtend', 0);
}

/** Adds the snap of the beak. It begins and ends with nothing, so it fits any pose. */
export function addPeck({ age, reach }: Strike, isWalking: boolean, out: BirdPose): void {
  const hit = jab(age, FIRST) + SECOND_SIZE * jab(age, SECOND);
  out.beakOpen = Math.max(out.beakOpen, gape(age, FIRST), SECOND_SIZE * gape(age, SECOND));
  out.headStretch += 0.9 * hit;
  out.headForward += 0.014 * hit;
  out.tailPitch += 0.5 * hit;
  out.tailSpread += 0.5 * hit;
  if (!isWalking) {
    out.pitch -= 0.22 * hit;
    out.headPitch -= 0.45 * hit;
    return;
  }
  const hop = hopAt(age);
  const lift = HOP_HEIGHT * hop;
  out.lunge += reach * hop;
  out.bodyLift += lift;
  out.pitch -= 0.5 * hit;
  out.headPitch += 0.3 * hit;
  // Little wings help a little.
  out.wingFold = mix(out.wingFold, 0.3, hop);
  out.innerWing = mix(out.innerWing, 0.35 + 0.5 * Math.cos(age * 42), hop);
  // Feet first, as if it were going to run up the leg.
  out.rightFootForward += reach * hop + 0.03 * hop;
  out.leftFootForward += reach * hop + 0.012 * hop;
  out.rightFootUp += lift + 0.02 * hop;
  out.leftFootUp += lift;
}

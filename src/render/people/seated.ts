import { MathUtils } from 'three';
import { PECK_SAFE_TIME } from '../../sim/attack';
import { OUTRAGE_DURATION, STARTLE_DURATION } from '../../sim/people';
import type { Person } from '../../sim/street-life';
import { MODEL_HEIGHT } from './geometry';

/** Top of the bench, and how far behind the feet the hips rest on it, in metres for everybody. */
export const SEAT_HEIGHT = 0.45;
export const SEAT_BEHIND = 0.33;
/** Joint of the hips above the ground when standing, and above the bench when sitting, in metres of the model. */
export const HIP_HEIGHT = 0.88;
export const HIP_ON_SEAT = 0.095;

/** Everybody jumps up in this time, and sits down in the last part of the reaction. In seconds. */
const STAND_UP_TIME = 0.18;
const SIT_DOWN_TIME = 0.6;

/**
 * Seconds since the peck that startled the person, or -1. Somebody who is hit by a drop meanwhile becomes outraged, but
 * the fright has to fade out of the pose.
 */
export function sincePeck({ reaction, reactionAge, peckSafeFor }: Person): number {
  if (reaction === 'startled') return reactionAge;
  const age = PECK_SAFE_TIME - peckSafeFor;
  return reaction === 'outraged' && age < STARTLE_DURATION ? age : -1;
}

/** From 1 down to 0 and back, over a reaction. */
const seatedDuring = (age: number, duration: number) =>
  1 - MathUtils.smoothstep(age, 0, STAND_UP_TIME) + MathUtils.smoothstep(age, duration - SIT_DOWN_TIME, duration);

/** How far somebody has sat down, as it is drawn: 1 on the bench, 0 on their feet, as walkers always are. */
export function seatedShare(person: Person): number {
  const { seat, reaction, reactionAge } = person;
  if (seat < 0) return 0;
  if (reaction === 'none') return 1;
  if (reaction === 'startled') return seatedDuring(reactionAge, STARTLE_DURATION);
  // Somebody hit by a drop while startled is on their feet already, or is just sitting down.
  const age = sincePeck(person);
  const before = age < 0 ? 1 : seatedDuring(age, STARTLE_DURATION);
  return Math.min(before, seatedDuring(reactionAge, OUTRAGE_DURATION));
}

/** Top of the head above the ground in the drawn pose, without hops. */
export function drawnHeadHeight({ height }: Person, seated: number): number {
  const sitting = SEAT_HEIGHT + (height * (HIP_ON_SEAT + MODEL_HEIGHT - HIP_HEIGHT)) / MODEL_HEIGHT;
  return height + (sitting - height) * seated;
}

import type { Building } from './city';
import { STAND_HEIGHT, type BirdState } from './flight';
import { isOnWater } from './ground';
import type { StreetLife } from './street-life';

/** When there are more, the oldest goes. */
export const MAX_RIPPLES = 16;
export const RIPPLE_LIFETIME = 1.5;
const BIRD_RIPPLE = 1;
export const DROP_RIPPLE = 0.3;

export function addRipple(life: StreetLife, x: number, y: number, z: number, size: number): void {
  if (life.ripples.length >= MAX_RIPPLES) life.ripples.shift();
  life.ripples.push({ id: life.nextId++, x, y, z, size, age: 0 });
}

/** Adds a ripple when the bird comes to stand on water in this step, whether it landed, fell or walked in. */
export function rippleUnderBird(
  life: StreetLife,
  before: BirdState,
  after: BirdState,
  buildings: readonly Building[],
): void {
  if (!isOnWater(after, buildings) || isOnWater(before, buildings)) return;
  addRipple(life, after.x, after.y - STAND_HEIGHT, after.z, BIRD_RIPPLE);
}

export function stepRipples({ ripples }: StreetLife, dt: number): void {
  for (let i = 0; i < ripples.length; i++) ripples[i]!.age += dt;
  while (ripples.length > 0 && ripples[0]!.age >= RIPPLE_LIFETIME) ripples.shift();
}

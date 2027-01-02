import type { Building } from '../../sim/city';
import type { BirdState } from '../../sim/flight';
import { isOnWater } from '../../sim/ground';

/** How a bird on water is drawn differently from one that stands there. */
export interface Floating {
  /** Height above the place of the bird in the simulation, in metres. */
  lift: number;
  /** Slope to the side, in radians. */
  roll: number;
}

/** How deep the feet and the belly are in the water, in metres. */
const DEPTH = 0.04;
const BOB = 0.008;
const ROLL = 0.05;
/** How quickly the bird sinks in and comes out, per second. */
const RESPONSE = 14;
/** Both waves fit into this time, in seconds. */
const PERIOD = 4 * Math.PI;

/** Call the result once for every picture. It returns the same object every time. */
export function createFloating(solids: readonly Building[]): (bird: BirdState, dt: number) => Readonly<Floating> {
  const water = solids.filter((solid) => solid.water);
  const floating: Floating = { lift: 0, roll: 0 };
  /** From 0 on land and in the air to 1. */
  let share = 0;
  let time = 0;
  return (bird, dt) => {
    time = (time + dt) % PERIOD;
    const goal = isOnWater(bird, water) ? 1 : 0;
    share = goal + (share - goal) * Math.exp(-RESPONSE * dt);
    floating.lift = share * (BOB * Math.sin(time * 2.5) - DEPTH);
    floating.roll = share * ROLL * Math.sin(time * 1.5);
    return floating;
  };
}

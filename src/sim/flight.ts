/** What the player wants, independent of the device. Every axis is in [-1, 1]. */
export interface FlightIntent {
  /** Positive turns right. */
  turn: number;
  /** Positive climbs. */
  climb: number;
}

/** Metres and radians. Y is up; yaw 0 flies towards -Z. */
export interface BirdState {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Above the street that leads into the city. */
export const START: Readonly<BirdState> = { x: 0, y: 20, z: 60, yaw: 0 };

const SPEED = 14;
const CLIMB_SPEED = 8;
const TURN_RATE = 1.6;
const MIN_HEIGHT = 1;
const MAX_HEIGHT = 150;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function stepFlight(bird: BirdState, intent: FlightIntent, dt: number): BirdState {
  const yaw = bird.yaw + clamp(intent.turn, -1, 1) * TURN_RATE * dt;
  return {
    x: bird.x + Math.sin(yaw) * SPEED * dt,
    y: clamp(bird.y + clamp(intent.climb, -1, 1) * CLIMB_SPEED * dt, MIN_HEIGHT, MAX_HEIGHT),
    z: bird.z - Math.cos(yaw) * SPEED * dt,
    yaw,
  };
}

/** What the player wants, independent of the device. Every axis is in [-1, 1]. */
export interface FlightIntent {
  /** Positive turns right. */
  turn: number;
  /** Positive climbs. */
  climb: number;
}

/** Metres, seconds and radians. Y is up; yaw 0 flies towards -Z. */
export interface BirdState {
  x: number;
  y: number;
  z: number;
  /** Never wrapped to a single turn, so that it can be blended and followed smoothly. */
  yaw: number;
  /** Positive is nose up. */
  pitch: number;
  /** Along the heading. */
  speed: number;
  /** Positive turns right. */
  turnRate: number;
}

export const MAX_TURN_RATE = 2;
const MAX_PITCH = 0.75;

const CRUISE_SPEED = 14;
/** Approached in the steepest climb. */
const MIN_SPEED = 10;
/** Approached in the steepest dive. */
const MAX_SPEED = 22;

/** How quickly each value approaches its target, per second. */
const TURN_RESPONSE = 6;
const PITCH_RESPONSE = 5;
const SPEED_RESPONSE = 1;

const MIN_HEIGHT = 1;
const MAX_HEIGHT = 150;
/** Within this distance of the ground or the ceiling the bird gradually levels out. */
const FLARE_DISTANCE = 8;

/** Above the street that leads into the city. */
export const START: Readonly<BirdState> = { x: 0, y: 20, z: 60, yaw: 0, pitch: 0, speed: CRUISE_SPEED, turnRate: 0 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Moves towards the target by the same amount per second whatever the step length. */
const ease = (value: number, target: number, rate: number, dt: number) =>
  value + (target - value) * (1 - Math.exp(-rate * dt));

/** Steepest pitch allowed at this distance from the ground or the ceiling. */
const pitchLimit = (distance: number) => MAX_PITCH * clamp(distance / FLARE_DISTANCE, 0, 1);

/** Climbing costs speed, diving gains it. */
function targetSpeed(pitch: number): number {
  const steepness = pitch / MAX_PITCH;
  return CRUISE_SPEED - steepness * (steepness > 0 ? CRUISE_SPEED - MIN_SPEED : MAX_SPEED - CRUISE_SPEED);
}

export function stepFlight(bird: BirdState, intent: FlightIntent, dt: number): BirdState {
  const turnRate = ease(bird.turnRate, clamp(intent.turn, -1, 1) * MAX_TURN_RATE, TURN_RESPONSE, dt);
  const yaw = bird.yaw + turnRate * dt;
  const pitch = clamp(
    ease(bird.pitch, clamp(intent.climb, -1, 1) * MAX_PITCH, PITCH_RESPONSE, dt),
    -pitchLimit(bird.y - MIN_HEIGHT),
    pitchLimit(MAX_HEIGHT - bird.y),
  );
  const speed = ease(bird.speed, targetSpeed(pitch), SPEED_RESPONSE, dt);
  const forward = Math.cos(pitch) * speed * dt;
  return {
    x: bird.x + Math.sin(yaw) * forward,
    // The flare already holds the limits; the clamp only guards against very long steps.
    y: clamp(bird.y + Math.sin(pitch) * speed * dt, MIN_HEIGHT, MAX_HEIGHT),
    z: bird.z - Math.cos(yaw) * forward,
    yaw,
    pitch,
    speed,
    turnRate,
  };
}

const mix = (a: number, b: number, alpha: number) => a * (1 - alpha) + b * alpha;

/** Writes the state between two steps into `out`: `from` at alpha 0, `to` at alpha 1. */
export function blendBird(from: BirdState, to: BirdState, alpha: number, out: BirdState): BirdState {
  out.x = mix(from.x, to.x, alpha);
  out.y = mix(from.y, to.y, alpha);
  out.z = mix(from.z, to.z, alpha);
  out.yaw = mix(from.yaw, to.yaw, alpha);
  out.pitch = mix(from.pitch, to.pitch, alpha);
  out.speed = mix(from.speed, to.speed, alpha);
  out.turnRate = mix(from.turnRate, to.turnRate, alpha);
  return out;
}

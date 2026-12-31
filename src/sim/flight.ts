import type { Building } from './city';
import { resolveCollision, type Contact } from './collision';

/** What the player wants, independent of the device. Every axis is in [-1, 1]. */
export interface FlightIntent {
  /** Positive turns right. */
  turn: number;
  /** Positive climbs. */
  climb: number;
}

export interface PlayerIntent extends FlightIntent {
  /** True for one step per press. */
  takeOff: boolean;
}

export type BirdMode = 'flying' | 'falling' | 'walking' | 'takingOff';

/** Metres, seconds and radians. Y is up; yaw 0 flies towards -Z. */
export interface BirdState {
  mode: BirdMode;
  x: number;
  /** Of the centre of the body, in every mode. */
  y: number;
  z: number;
  /** Never wrapped to a single turn, so that it can be blended and followed smoothly. */
  yaw: number;
  /** Positive is nose up. */
  pitch: number;
  /** Along the heading; negative when walking backwards. */
  speed: number;
  /** Positive turns right. */
  turnRate: number;
  /** Velocity in m/s, used only while falling and otherwise 0. */
  vx: number;
  vy: number;
  vz: number;
  /** The heading to fly off in, used only while taking off and otherwise 0. */
  launchYaw: number;
}

export const MAX_TURN_RATE = 2;
/** The bird collides as a sphere of this size. */
export const BIRD_RADIUS = 0.2;
/** From the feet up to the centre of the body of a standing bird. */
export const STAND_HEIGHT = 0.07;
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

/** Hitting a building never slows the bird below this. */
const MIN_SLIDE_SPEED = 5;
/** How fast a wall turns the bird along itself, in rad/s. Beats the player's own turning. */
const WALL_TURN_RATE = 4;
/** Surfaces whose normal points up at least this much are flown over rather than turned along. */
const ROOF_NORMAL = 0.7;
/** Closer than this to exactly head-on, neither way along the wall is preferred. */
const HEAD_ON_ANGLE = 0.001;

/** Above the street that leads into the city. */
export const START: Readonly<BirdState> = {
  mode: 'flying',
  x: 0,
  y: 20,
  z: 60,
  yaw: 0,
  pitch: 0,
  speed: CRUISE_SPEED,
  turnRate: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  launchYaw: 0,
};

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

/** Turns the heading towards the direction along the wall, by at most `maxTurn`. */
function turnAlongWall(yaw: number, contact: Contact, turn: number, maxTurn: number): number {
  const intoWall = Math.atan2(-contact.nx, contact.nz);
  // Heading relative to flying straight into the wall, in (-PI, PI].
  const offset = Math.atan2(Math.sin(yaw - intoWall), Math.cos(yaw - intoWall));
  const remaining = Math.PI / 2 - Math.abs(offset);
  if (remaining <= 0) return yaw;
  const side = Math.abs(offset) < HEAD_ON_ANGLE ? turn : offset;
  return yaw + (side < 0 ? -1 : 1) * Math.min(remaining, maxTurn);
}

/** Stops the bird at the surface it hit and lets it slide along. `share` is the part of the step `dt` being moved. */
function slide(bird: BirdState, contact: Contact, turn: number, dt: number, share: number): BirdState {
  const { nx, ny, nz } = contact;
  const position = { x: contact.x, y: contact.y, z: contact.z };
  const flat = Math.cos(bird.pitch);
  const towards = Math.sin(bird.yaw) * flat * nx + Math.sin(bird.pitch) * ny - Math.cos(bird.yaw) * flat * nz;
  // Already leaving the surface: only the position needs correcting.
  if (towards >= 0) return { ...bird, ...position };

  const alongSurface = Math.sqrt(Math.max(0, 1 - towards ** 2));
  return {
    ...bird,
    ...position,
    // The power makes the loss over a whole step independent of the number of parts.
    speed: Math.max(bird.speed * alongSurface ** share, Math.min(bird.speed, MIN_SLIDE_SPEED)),
    pitch: ny > 0 ? Math.max(bird.pitch, 0) : bird.pitch,
    yaw: ny < ROOF_NORMAL ? turnAlongWall(bird.yaw, contact, turn, WALL_TURN_RATE * dt * share) : bird.yaw,
  };
}

/** Moves the bird along its heading for a part of the step and resolves a collision. */
function move(bird: BirdState, turn: number, dt: number, share: number, buildings: readonly Building[]): BirdState {
  const distance = bird.speed * dt * share;
  const forward = Math.cos(bird.pitch) * distance;
  const moved: BirdState = {
    ...bird,
    x: bird.x + Math.sin(bird.yaw) * forward,
    // The flare already holds the limits; the clamp only guards against very long steps.
    y: clamp(bird.y + Math.sin(bird.pitch) * distance, MIN_HEIGHT, MAX_HEIGHT),
    z: bird.z - Math.cos(bird.yaw) * forward,
  };
  const contact = resolveCollision(moved.x, moved.y, moved.z, BIRD_RADIUS, buildings);
  return contact ? slide(moved, contact, turn, dt, share) : moved;
}

export function stepFlight(
  bird: BirdState,
  intent: FlightIntent,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  const turnRate = ease(bird.turnRate, clamp(intent.turn, -1, 1) * MAX_TURN_RATE, TURN_RESPONSE, dt);
  const yaw = bird.yaw + turnRate * dt;
  const pitch = clamp(
    ease(bird.pitch, clamp(intent.climb, -1, 1) * MAX_PITCH, PITCH_RESPONSE, dt),
    -pitchLimit(bird.y - MIN_HEIGHT),
    pitchLimit(MAX_HEIGHT - bird.y),
  );
  const speed = ease(bird.speed, targetSpeed(pitch), SPEED_RESPONSE, dt);
  // Shorter moves than the radius keep the centre of the bird out of buildings, so it always stops at the side it hits.
  const parts = Math.floor((speed * dt) / BIRD_RADIUS) + 1;
  let moved: BirdState = { ...bird, yaw, pitch, speed, turnRate };
  for (let i = 0; i < parts; i++) moved = move(moved, intent.turn, dt, 1 / parts, buildings);
  return moved;
}

const mix = (a: number, b: number, alpha: number) => a * (1 - alpha) + b * alpha;

/** Writes the state between two steps into `out`: `from` at alpha 0, `to` at alpha 1. The mode is that of `to`. */
export function blendBird(from: BirdState, to: BirdState, alpha: number, out: BirdState): BirdState {
  out.mode = to.mode;
  out.x = mix(from.x, to.x, alpha);
  out.y = mix(from.y, to.y, alpha);
  out.z = mix(from.z, to.z, alpha);
  out.yaw = mix(from.yaw, to.yaw, alpha);
  out.pitch = mix(from.pitch, to.pitch, alpha);
  out.speed = mix(from.speed, to.speed, alpha);
  out.turnRate = mix(from.turnRate, to.turnRate, alpha);
  out.vx = mix(from.vx, to.vx, alpha);
  out.vy = mix(from.vy, to.vy, alpha);
  out.vz = mix(from.vz, to.vz, alpha);
  out.launchYaw = mix(from.launchYaw, to.launchYaw, alpha);
  return out;
}

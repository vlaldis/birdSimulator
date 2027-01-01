import type { Building } from './city';
import { resolveCollision, type Contact } from './collision';

/** What the player wants, independent of the device. Every axis is in [-1, 1]. */
export interface FlightIntent {
  /** Positive turns right. */
  turn: number;
  /** Positive climbs. */
  climb: number;
}

/** What moves the bird. */
export interface BirdIntent extends FlightIntent {
  /** True for one step per press. */
  takeOff: boolean;
}

/** Everything the player wants in one step. The input devices turn a held button into a single press. */
export interface PlayerIntent extends BirdIntent {
  /**
   * True for one step per press. A press that comes too early or in the wrong mode is lost, not saved for later.
   * Optional only until the devices send it.
   */
  drop?: boolean;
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
  /** Seconds left until the landing, used only while falling and otherwise 0. */
  landsIn: number;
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

/** Part of the speed along the surface that is left after a hit. */
const BOUNCE_KEPT = 0.25;
/** Speed of the bounce away from a wall, in m/s. */
const BOUNCE_SPEED = 1;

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
  landsIn: 0,
  launchYaw: 0,
};

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Moves towards the target by the same amount per second whatever the step length. */
export const ease = (value: number, target: number, rate: number, dt: number) =>
  value + (target - value) * (1 - Math.exp(-rate * dt));

/** Steepest pitch allowed at this distance from the ground or the ceiling. */
const pitchLimit = (distance: number) => MAX_PITCH * clamp(distance / FLARE_DISTANCE, 0, 1);

/** Climbing costs speed, diving gains it. */
function targetSpeed(pitch: number): number {
  const steepness = pitch / MAX_PITCH;
  return CRUISE_SPEED - steepness * (steepness > 0 ? CRUISE_SPEED - MIN_SPEED : MAX_SPEED - CRUISE_SPEED);
}

/** Velocity in m/s of a bird that flies along its heading. */
export function velocity({ yaw, pitch, speed }: BirdState) {
  const forward = Math.cos(pitch) * speed;
  return { vx: Math.sin(yaw) * forward, vy: Math.sin(pitch) * speed, vz: -Math.cos(yaw) * forward };
}

/** The bird bounces off the surface it hit and starts to fall. `towards` is its speed along the normal, negative. */
function startFall(bird: BirdState, { nx, ny, nz }: Contact, towards: number): BirdState {
  const { vx, vy, vz } = velocity(bird);
  const flat = Math.hypot(nx, nz);
  const bounce = flat > 0 ? BOUNCE_SPEED / flat : 0;
  return {
    ...bird,
    mode: 'falling',
    speed: 0,
    turnRate: 0,
    vx: (vx - towards * nx) * BOUNCE_KEPT + nx * bounce,
    vy: Math.min(0, (vy - towards * ny) * BOUNCE_KEPT),
    vz: (vz - towards * nz) * BOUNCE_KEPT + nz * bounce,
  };
}

/** Moves the bird along its heading for a part of a step. Flying into a building starts a fall. */
function move(bird: BirdState, dt: number, buildings: readonly Building[]): BirdState {
  const { vx, vy, vz } = velocity(bird);
  let moved: BirdState = {
    ...bird,
    x: bird.x + vx * dt,
    // The flare already holds the limits; the clamp only guards against very long steps.
    y: clamp(bird.y + vy * dt, MIN_HEIGHT, MAX_HEIGHT),
    z: bird.z + vz * dt,
  };
  // Twice, because the bird can leave one building while it hits another, such as a chimney on a roof.
  for (let i = 0; i < 2; i++) {
    const contact = resolveCollision(moved.x, moved.y, moved.z, BIRD_RADIUS, buildings);
    if (!contact) break;
    moved = { ...moved, x: contact.x, y: contact.y, z: contact.z };
    const towards = vx * contact.nx + vy * contact.ny + vz * contact.nz;
    if (towards < 0) return startFall(moved, contact, towards);
  }
  return moved;
}

/** Flies for one step. A bird that hits a building comes back `falling`. */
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
  for (let i = 0; i < parts && moved.mode === 'flying'; i++) moved = move(moved, dt / parts, buildings);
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
  // It starts from its full value, not from 0.
  out.landsIn = from.mode === to.mode ? mix(from.landsIn, to.landsIn, alpha) : to.landsIn;
  out.launchYaw = mix(from.launchYaw, to.launchYaw, alpha);
  return out;
}

import type { Building } from './city';
import { groundHeight, resolveCollision, supportHeight, type Contact } from './collision';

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
  /**
   * The bird steers itself at somebody's head, see `steerAttack`. It turns tighter, and it neither lands nor
   * levels out early above the street, because nobody's head is below the lowest flight.
   */
  swoops?: boolean;
}

/** Everything the player wants in one step. The input devices turn a held button into a single press. */
export interface PlayerIntent extends BirdIntent {
  /** True for one step per press. A press that comes too early or in the wrong mode is lost, not saved for later. */
  drop: boolean;
  /** The same for a peck with the beak. */
  attack: boolean;
}

export type BirdMode = 'flying' | 'landing' | 'falling' | 'walking' | 'takingOff';

/** In the air and under the player's control. */
export const isAirborne = (mode: BirdMode) => mode === 'flying' || mode === 'landing';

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
  /**
   * Down has been held since the last landing or take-off. It neither walks the bird backwards nor lands it again until
   * the player lets go of it, or until the bird has flown clear of the surface it left.
   */
  holdsDown: boolean;
}

export const MAX_TURN_RATE = 2;
/** The bird collides as a sphere of this size. */
export const BIRD_RADIUS = 0.2;
/** From the feet up to the centre of the body of a standing bird. */
export const STAND_HEIGHT = 0.07;
export const MAX_PITCH = 0.75;

export const CRUISE_SPEED = 14;
/** Approached in the steepest climb. */
const MIN_SPEED = 10;
/** Approached in the steepest dive. */
const MAX_SPEED = 22;

/** How quickly each value approaches its target, per second. */
const TURN_RESPONSE = 6;
const PITCH_RESPONSE = 5;
/** The bird turns tighter and its nose follows faster in a swoop, which makes up for the late moment of the press. */
const SWOOP_TURN_RATE = 3;
const SWOOP_TURN_RESPONSE = 10;
const SWOOP_PITCH_RESPONSE = 10;
export const SPEED_RESPONSE = 1;

/** Lowest flight above the street, a roof or water. */
const MIN_CLEARANCE = 1;
const MAX_HEIGHT = 150;
/** Within this distance of the lowest flight or the ceiling the bird gradually levels out. */
const FLARE_DISTANCE = 8;
/** How quickly the bird levels out when it is too steep for the surface below, which may be a sudden roof, per second. */
const FLARE_RESPONSE = 12;
/** A descent also minds the roofs that the bird reaches within these times, in seconds. */
const LOOK_AHEAD_TIMES = [0.15, 0.3];
/** A bird below the lowest flight rises: radians of pitch per metre that is missing, and the most. */
const RISE_PER_METRE = 0.5;
const MAX_RISE_PITCH = 0.3;

/** Input that starts a landing. Weaker input only descends, so that the bird can skim along the surface. */
const LAND_INTENT = -0.5;
/** Weaker input than this lets go of down. */
const RELEASE_INTENT = -0.15;
/** A landing starts this close to the surface, in metres. */
export const LAND_HEIGHT = 3;
/** A bird that meets a surface from above faster than this falls instead of landing, in m/s. */
export const HARD_TOUCH = 6;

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
  holdsDown: false,
};

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Moves towards the target by the same amount per second whatever the step length. */
export const ease = (value: number, target: number, rate: number, dt: number) =>
  value + (target - value) * (1 - Math.exp(-rate * dt));

/** Steepest pitch allowed at this distance from the lowest flight or the ceiling. */
const pitchLimit = (distance: number) => MAX_PITCH * clamp(distance / FLARE_DISTANCE, 0, 1);

/** Height of the street, the roof, the bench or the water right below the bird, which it may fly along or land on. */
export const surfaceBelow = ({ x, y, z }: BirdState, buildings: readonly Building[]) =>
  supportHeight(x, z, y - STAND_HEIGHT, buildings, false);

/** The wanted pitch, or the lowest one allowed above the surfaces below and just ahead. */
function flarePitch(bird: BirdState, wanted: number, swoops: boolean, buildings: readonly Building[]): number {
  let surface = surfaceBelow(bird, buildings);
  const room = bird.y - MIN_CLEARANCE - surface;
  if (room < 0) return Math.max(wanted, Math.min(MAX_RISE_PITCH, -room * RISE_PER_METRE));
  if (wanted >= 0 || swoops) return wanted;
  const { vx, vz } = velocity(bird);
  for (const time of LOOK_AHEAD_TIMES) {
    const ahead = { ...bird, x: bird.x + vx * time, z: bird.z + vz * time };
    const there = surfaceBelow(ahead, buildings);
    // The bank beside a bird that flies low over a river is a wall ahead and no surface to level out above.
    if (there <= bird.y) surface = Math.max(surface, there);
  }
  return Math.max(wanted, -pitchLimit(bird.y - MIN_CLEARANCE - surface));
}

export const isDownHeld = ({ climb }: FlightIntent) => climb < RELEASE_INTENT;

const wantsToLand = (bird: BirdState, { climb }: FlightIntent, buildings: readonly Building[]) =>
  !bird.holdsDown && climb <= LAND_INTENT && bird.y - surfaceBelow(bird, buildings) <= LAND_HEIGHT;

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
export function startFall(bird: BirdState, { nx, ny, nz }: Omit<Contact, 'x' | 'y' | 'z'>, towards: number): BirdState {
  const { vx, vy, vz } = velocity(bird);
  const flat = Math.hypot(nx, nz);
  const bounce = flat > 0 ? BOUNCE_SPEED / flat : 0;
  return {
    ...bird,
    mode: 'falling',
    speed: 0,
    turnRate: 0,
    holdsDown: false,
    vx: (vx - towards * nx) * BOUNCE_KEPT + nx * bounce,
    vy: Math.min(0, (vy - towards * ny) * BOUNCE_KEPT),
    vz: (vz - towards * nz) * BOUNCE_KEPT + nz * bounce,
  };
}

/** Turns by the same rules in flight and while landing. */
export function steer(
  bird: BirdState,
  turn: number,
  dt: number,
  fastest = MAX_TURN_RATE,
  response = TURN_RESPONSE,
): Pick<BirdState, 'yaw' | 'turnRate'> {
  const turnRate = ease(bird.turnRate, clamp(turn, -1, 1) * fastest, response, dt);
  return { turnRate, yaw: bird.yaw + turnRate * dt };
}

/** Shorter moves than the radius keep the centre of the bird out of buildings, so it always stops at the side it hits. */
export const movesPerStep = (speed: number, dt: number) => Math.floor((speed * dt) / BIRD_RADIUS) + 1;

/**
 * Moves the bird along its heading for a part of a step. Flying into a building, also from below, starts a fall, a soft
 * touch of a roof a landing.
 */
function move(bird: BirdState, dt: number, buildings: readonly Building[]): BirdState {
  const { vx, vy, vz } = velocity(bird);
  const x = bird.x + vx * dt;
  const z = bird.z + vz * dt;
  let moved: BirdState = {
    ...bird,
    x,
    // The flare already holds the limits; the clamp only guards against very long steps.
    y: clamp(bird.y + vy * dt, groundHeight(x, z, buildings) + BIRD_RADIUS, MAX_HEIGHT),
    z,
  };
  // Twice, because the bird can leave one building while it hits another, such as a chimney on a roof.
  for (let i = 0; i < 2; i++) {
    const contact = resolveCollision(moved.x, moved.y, moved.z, BIRD_RADIUS, buildings);
    if (!contact) break;
    moved = { ...moved, x: contact.x, y: contact.y, z: contact.z };
    const towards = vx * contact.nx + vy * contact.ny + vz * contact.nz;
    if (towards >= 0) continue;
    const onTop = contact.ny > 0 && contact.nx === 0 && contact.nz === 0;
    if (onTop && towards > -HARD_TOUCH) return { ...moved, mode: 'landing' };
    return startFall(moved, contact, towards);
  }
  return moved;
}

/** Flies for one step. A bird that hits a building comes back `falling`, one that is about to land `landing`. */
export function stepFlight(
  bird: BirdState,
  intent: FlightIntent & Pick<BirdIntent, 'swoops'>,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  const swoops = intent.swoops ?? false;
  const response = swoops ? SWOOP_PITCH_RESPONSE : PITCH_RESPONSE;
  const { yaw, turnRate } = swoops
    ? steer(bird, intent.turn, dt, SWOOP_TURN_RATE, SWOOP_TURN_RESPONSE)
    : steer(bird, intent.turn, dt);
  const steered = ease(bird.pitch, clamp(intent.climb, -1, 1) * MAX_PITCH, response, dt);
  // Eased, because the lowest pitch jumps where the edge of a roof passes below.
  const flared = flarePitch(bird, steered, swoops, buildings);
  const raised = Math.max(steered, Math.min(flared, ease(bird.pitch, flared, FLARE_RESPONSE, dt)));
  const pitch = Math.min(raised, pitchLimit(MAX_HEIGHT - bird.y));
  const speed = ease(bird.speed, targetSpeed(pitch), SPEED_RESPONSE, dt);
  const parts = movesPerStep(speed, dt);
  const holdsDown = bird.holdsDown && isDownHeld(intent) && bird.y - surfaceBelow(bird, buildings) <= LAND_HEIGHT;
  let moved: BirdState = { ...bird, yaw, pitch, speed, turnRate, holdsDown };
  for (let i = 0; i < parts && moved.mode === 'flying'; i++) moved = move(moved, dt / parts, buildings);
  const lands = moved.mode === 'flying' && !swoops && wantsToLand(moved, intent, buildings);
  return lands ? { ...moved, mode: 'landing' } : moved;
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
  out.holdsDown = to.holdsDown;
  return out;
}

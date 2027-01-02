import type { Building } from './city';
import { resolveCollision, resolveWalls, supportHeight } from './collision';
import { BIRD_RADIUS, clamp, ease, isDownHeld, STAND_HEIGHT, type BirdIntent, type BirdState, type FlightIntent } from './flight';

/** Much stronger than real gravity, so that a fall is a quick joke and not a wait. */
const GRAVITY = 25;
const MAX_FALL_SPEED = 22;
/** Slows the horizontal part of a fall, per second. */
const FALL_DRAG = 1.5;

const WALK_SPEED = 1;
const BACK_SPEED = 0.4;
/** Forward and back on water. */
const PADDLE_SPEED = 0.4;
/** Weaker forward or back input than this is taken for a slightly tilted stick. */
const WALK_THRESHOLD = 0.15;
const WALK_TURN_RATE = 2.5;
/** How quickly walking and turning approach their targets, per second. */
const WALK_RESPONSE = 10;
/** The same for a bird that comes to rest just before an edge. */
const EDGE_BRAKING = 20;
/** In metres. */
const EDGE_PRECISION = 0.002;
/** How quickly the body levels out after a hit, per second. */
const LEVEL_RESPONSE = 5;

/** How fast a building may push out a bird that already overlaps it, in m/s. More would look like a jerk. */
const PUSH_OUT_SPEED = 1.5;
/** Enough for a corner between two walls. */
const MAX_CONTACTS = 3;
const ROUNDING = 1e-9;

/** Height above the ground at which a hop becomes flight. */
const LAUNCH_HEIGHT = 1.2;
const LAUNCH_SPEED = 5;
const LAUNCH_PITCH = 0.5;
const HOP_SPEED = 2.5;
const HOP_TURN_RATE = 8;
const HOP_PITCH_RESPONSE = 6;

/** The free space needed to launch: a cone that widens from the bird up to a limit. */
const CLEAR_DISTANCE = 12;
/** Close enough to see a corner right beside the bird. */
const CLEAR_START = 0.1;
/** Distance between two samples as a share of their radius, so that they overlap well. */
const CLEAR_SPACING = 1 / 3;
/** Just below the radius of the bird, so that it can leave a wall that it touches. */
const CLEAR_BASE = 0.19;
const CLEAR_WIDENING = 0.15;
const CLEAR_MAX_RADIUS = 1;
const LAUNCH_ANGLE_STEP = Math.PI / 12;
const LAUNCH_ANGLES = 12;

/** A horizontal move next to walls: where it ends and the velocity that is left. */
interface Move {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/**
 * Moves the bird horizontally. Walls cancel all movement into them, but only slowly push out a bird that already
 * overlaps them, for example after it dropped off the edge of a roof.
 */
export function moveAtWalls(bird: BirdState, vx: number, vz: number, dt: number, buildings: readonly Building[]): Move {
  const feet = bird.y - STAND_HEIGHT;
  const wallAt = (x: number, z: number) => {
    const contact = resolveWalls(x, z, feet, BIRD_RADIUS, buildings);
    return contact && { nx: contact.nx, nz: contact.nz, depth: Math.hypot(contact.x - x, contact.z - z) };
  };

  const move: Move = { x: bird.x + vx * dt, z: bird.z + vz * dt, vx, vz };
  for (let i = 0; i < MAX_CONTACTS; i++) {
    const wall = wallAt(move.x, move.z);
    if (!wall) return move;
    const { nx, nz, depth } = wall;
    const towards = Math.min(0, move.vx * nx + move.vz * nz);
    move.vx -= towards * nx;
    move.vz -= towards * nz;
    // How far this step has already moved the bird away from the wall; negative when it moved closer.
    const away = (move.x - bird.x) * nx + (move.z - bird.z) * nz;
    const push = clamp(PUSH_OUT_SPEED * dt - away, 0, depth);
    move.x += nx * push;
    move.z += nz * push;
  }

  // Too narrow to clear every wall. Any move that brings the bird no deeper is fine, so that it can always walk out.
  const allowed = (wallAt(bird.x, bird.z)?.depth ?? 0) + ROUNDING;
  const isAllowed = ({ x, z }: Move) => (wallAt(x, z)?.depth ?? 0) <= allowed;
  if (isAllowed(move)) return move;
  const unpushed = [
    [move.vx, move.vz],
    [vx, vz],
    [vx, 0],
    [0, vz],
  ] as const;
  for (const [alongX, alongZ] of unpushed) {
    const attempt = { x: bird.x + alongX * dt, z: bird.z + alongZ * dt, vx: alongX, vz: alongZ };
    if (isAllowed(attempt)) return attempt;
  }
  return { x: bird.x, z: bird.z, vx: 0, vz: 0 };
}

export function stepFall(bird: BirdState, dt: number, buildings: readonly Building[]): BirdState {
  const drag = Math.exp(-FALL_DRAG * dt);
  const { x, z, vx, vz } = moveAtWalls(bird, bird.vx * drag, bird.vz * drag, dt, buildings);
  const vy = Math.max(bird.vy - GRAVITY * dt, -MAX_FALL_SPEED);
  const y = bird.y + vy * dt;
  const pitch = ease(bird.pitch, 0, LEVEL_RESPONSE, dt);

  // Seen from before the move, so that a fast fall cannot pass through a roof.
  const standing = supportHeight(x, z, bird.y - STAND_HEIGHT, buildings) + STAND_HEIGHT;
  if (y > standing) return { ...bird, x, y, z, pitch, vx, vy, vz, landsIn: Math.max(0, bird.landsIn - dt) };
  const speed = vx * Math.sin(bird.yaw) - vz * Math.cos(bird.yaw);
  return { ...bird, mode: 'walking', x, y: standing, z, pitch, speed, vx: 0, vy: 0, vz: 0, landsIn: 0 };
}

/** Seconds until a falling bird lands. Exact, because nothing can change a fall, not even the player. */
export function fallDuration(bird: BirdState, dt: number, buildings: readonly Building[]): number {
  let steps = 0;
  for (let next = bird; next.mode === 'falling'; next = stepFall(next, dt, buildings)) steps++;
  return steps * dt;
}

/**
 * Distance that a bird coasting at this speed has before the edge of what it stands on, in metres, and no more than it
 * needs to brake evenly.
 */
function roomToCoast(bird: BirdState, speed: number, buildings: readonly Building[]): number {
  const needed = Math.abs(speed) / EDGE_BRAKING;
  const feet = bird.y - STAND_HEIGHT;
  const isOn = (distance: number) => {
    const along = Math.sign(speed) * distance;
    return supportHeight(bird.x + Math.sin(bird.yaw) * along, bird.z - Math.cos(bird.yaw) * along, feet, buildings) >= feet - ROUNDING;
  };
  if (isOn(needed)) return needed;
  let room = 0;
  for (let part = needed / 2; part > EDGE_PRECISION; part /= 2) if (isOn(room + part)) room += part;
  return room;
}

/** Whether a bird that touches down at this speed can stop before the edge. */
export const canStop = (bird: BirdState, speed: number, buildings: readonly Building[]) =>
  roomToCoast(bird, speed, buildings) >= Math.abs(speed) / EDGE_BRAKING;

/** Height of the water at this place, also under a bridge, or -Infinity where there is none. */
export function waterHeight(x: number, z: number, buildings: readonly Building[]): number {
  let level = -Infinity;
  for (const { water, x: atX, z: atZ, width, depth, height } of buildings) {
    if (water && Math.abs(x - atX) <= width / 2 && Math.abs(z - atZ) <= depth / 2) level = Math.max(level, height);
  }
  return level;
}

/** Whether the bird floats, rather than stands on something dry or on a bridge over the water. */
export const isOnWater = ({ mode, x, y, z }: BirdState, buildings: readonly Building[]): boolean =>
  mode === 'walking' && y - STAND_HEIGHT <= waterHeight(x, z, buildings) + ROUNDING;

/** Speed along the heading that the player asks for. */
function walkingSpeed(climb: number, floats: boolean): number {
  if (Math.abs(climb) < WALK_THRESHOLD) return 0;
  if (floats) return clamp(climb, -1, 1) * PADDLE_SPEED;
  return clamp(climb, -1, 1) * (climb > 0 ? WALK_SPEED : BACK_SPEED);
}

export function stepWalk(
  bird: BirdState,
  intent: BirdIntent,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  if (intent.takeOff) {
    const launchYaw = findLaunchYaw(bird, intent.turn, buildings);
    return { ...bird, mode: 'takingOff', speed: 0, turnRate: 0, launchYaw };
  }

  const turnRate = ease(bird.turnRate, clamp(intent.turn, -1, 1) * WALK_TURN_RATE, WALK_RESPONSE, dt);
  const yaw = bird.yaw + turnRate * dt;
  const pitch = ease(bird.pitch, 0, LEVEL_RESPONSE, dt);
  const forwardX = Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);

  // Ease towards the speed that the walls allow. Easing towards the wanted speed and losing a part of it to the wall
  // in every step would leave a bird that walks along a wall at a crawl.
  const holdsDown = bird.holdsDown && isDownHeld(intent);
  const wanted = holdsDown ? 0 : walkingSpeed(intent.climb, isOnWater(bird, buildings));
  const free = moveAtWalls(bird, forwardX * wanted, forwardZ * wanted, dt, buildings);
  const possible = free.vx * forwardX + free.vz * forwardZ;
  const eased = ease(bird.speed, possible, WALK_RESPONSE, dt);
  const braking = wanted === 0 ? roomToCoast({ ...bird, yaw }, eased, buildings) * EDGE_BRAKING : Infinity;
  const speed = clamp(eased, -braking, braking);
  let vx = forwardX * speed;
  let vz = forwardZ * speed;
  if (Math.abs(possible) > ROUNDING) {
    const fastest = Math.max(Math.abs(wanted), Math.abs(bird.speed)) / Math.hypot(free.vx, free.vz);
    const scale = clamp(speed / possible, -fastest, fastest);
    vx = free.vx * scale;
    vz = free.vz * scale;
  }

  const moved = moveAtWalls(bird, vx, vz, dt, buildings);
  const feet = bird.y - STAND_HEIGHT;
  const support = supportHeight(moved.x, moved.z, feet, buildings);
  const next: BirdState = { ...bird, x: moved.x, z: moved.z, yaw, pitch, turnRate, holdsDown };
  if (support < feet - ROUNDING) {
    // A bird that only comes to rest, such as after a landing, stops at the edge.
    if (wanted === 0) return { ...bird, yaw, pitch, turnRate, holdsDown, speed: 0 };
    return { ...next, mode: 'falling', speed: 0, turnRate: 0, holdsDown: false, vx: moved.vx, vy: 0, vz: moved.vz };
  }
  return { ...next, y: support + STAND_HEIGHT, speed: moved.vx * forwardX + moved.vz * forwardZ };
}

/** Radius around the launch position that is free of buildings, up to `CLEAR_BASE`. */
function freeRadius(x: number, y: number, z: number, buildings: readonly Building[]): number {
  const contact = resolveCollision(x, y, z, CLEAR_BASE, buildings);
  return contact ? CLEAR_BASE - Math.hypot(contact.x - x, contact.y - y, contact.z - z) : CLEAR_BASE;
}

/** Free distance ahead of a bird that launches from here in this direction, up to `CLEAR_DISTANCE`. */
function clearDistance(
  x: number,
  y: number,
  z: number,
  yaw: number,
  startRadius: number,
  buildings: readonly Building[],
): number {
  let radius: number;
  for (let distance = CLEAR_START; distance <= CLEAR_DISTANCE; distance += radius * CLEAR_SPACING) {
    radius = Math.min(CLEAR_MAX_RADIUS, startRadius + CLEAR_WIDENING * distance);
    if (resolveCollision(x + Math.sin(yaw) * distance, y, z - Math.cos(yaw) * distance, radius, buildings)) {
      return distance;
    }
  }
  return Infinity;
}

/** The free direction nearest to the heading. Of two equally near ones, the side the player steers to, else right. */
function findLaunchYaw(bird: BirdState, turn: number, buildings: readonly Building[]): number {
  const y = bird.y - STAND_HEIGHT + LAUNCH_HEIGHT;
  // Smaller than usual for a bird that still overlaps a wall it dropped beside; it must be able to fly away from it.
  const startRadius = freeRadius(bird.x, y, bird.z, buildings);
  const firstSide = turn < 0 ? -1 : 1;
  let best = bird.yaw;
  let furthest = 0;
  for (let i = 0; i <= LAUNCH_ANGLES; i++) {
    for (const side of [firstSide, -firstSide]) {
      const yaw = bird.yaw + side * i * LAUNCH_ANGLE_STEP;
      const distance = clearDistance(bird.x, y, bird.z, yaw, startRadius, buildings);
      if (distance === Infinity) return yaw;
      if (distance <= furthest) continue;
      furthest = distance;
      best = yaw;
    }
  }
  return best;
}

/** A hop straight up, during which the bird turns to its launch heading and then starts to fly. */
export function stepTakeOff(
  bird: BirdState,
  intent: FlightIntent,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  const launchHeight = supportHeight(bird.x, bird.z, bird.y - STAND_HEIGHT, buildings) + LAUNCH_HEIGHT;
  const y = Math.min(bird.y + HOP_SPEED * dt, launchHeight);
  const remaining = bird.launchYaw - bird.yaw;
  const yaw = bird.yaw + clamp(remaining, -HOP_TURN_RATE * dt, HOP_TURN_RATE * dt);
  const pitch = ease(bird.pitch, LAUNCH_PITCH, HOP_PITCH_RESPONSE, dt);
  const next: BirdState = { ...bird, y, yaw, pitch, holdsDown: isDownHeld(intent) };
  if (y < launchHeight || Math.abs(bird.launchYaw - yaw) > ROUNDING) return next;
  return { ...next, mode: 'flying', speed: LAUNCH_SPEED, launchYaw: 0 };
}

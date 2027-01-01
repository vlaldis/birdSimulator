import type { Building } from './city';
import { resolveCollision } from './collision';
import {
  BIRD_RADIUS,
  CRUISE_SPEED,
  ease,
  HARD_TOUCH,
  LAND_HEIGHT,
  movesPerStep,
  SPEED_RESPONSE,
  STAND_HEIGHT,
  startFall,
  steer,
  surfaceBelow,
  velocity,
  type BirdState,
  type FlightIntent,
} from './flight';
import { moveAtWalls } from './ground';

/** Weaker input than this calls the landing off. Much less than what starts it, because a pushed mouse centres itself. */
const KEEP_INTENT = -0.1;
/** The surface may drop this much further below, such as at the edge of a low roof, before the landing is called off. */
const LAND_HEIGHT_MARGIN = 1;

/** Forward speed just before the touchdown, in m/s. */
const TOUCHDOWN_SPEED = 1.5;
/** How quickly the bird brakes, per second. */
const BRAKE_RESPONSE = 3;
/** Sinking speed per metre of height, and the slowest, in m/s. */
const SINK_PER_METRE = 2.5;
const MIN_SINK = 0.8;
/** How quickly the sinking speed changes, per second. */
const SINK_RESPONSE = 8;

/** A wall met faster than this starts a fall, in m/s. A slower bird slides along it. */
const SOFT_TOUCH = 1.5;

/** After a landing is called off the bird rises at this speed, in m/s, until it has this much room below. */
const RISE_SPEED = 1;
const FLIGHT_ROOM = 0.4;
/** It flies again once it sinks no faster than this, in m/s, or has more room than `LAND_HEIGHT`. */
const FLIGHT_SINK = 0.5;

/** Whether the bird can go on in flight, where it collides as a whole sphere and not just above its feet. */
function canFly(bird: BirdState, height: number, buildings: readonly Building[]): boolean {
  const caught = height > LAND_HEIGHT || (height >= FLIGHT_ROOM && velocity(bird).vy >= -FLIGHT_SINK);
  return caught && !resolveCollision(bird.x, bird.y, bird.z, BIRD_RADIUS, buildings);
}

/** Moves the landing bird for a part of a step, until it stands or hits a wall. */
function move(bird: BirdState, dt: number, buildings: readonly Building[]): BirdState {
  const { vx, vy, vz } = velocity(bird);
  const free = moveAtWalls(bird, vx, vz, dt, buildings);
  const lostX = free.vx - vx;
  const lostZ = free.vz - vz;
  const impact = Math.hypot(lostX, lostZ);
  const moved: BirdState = { ...bird, x: free.x, z: free.z };
  if (impact > SOFT_TOUCH) return startFall(moved, { nx: lostX / impact, ny: 0, nz: lostZ / impact }, -impact);

  // Seen from before the move, so that the bird cannot sink through a roof.
  const standing = surfaceBelow(moved, buildings) + STAND_HEIGHT;
  const y = bird.y + vy * dt;
  if (y > standing) return { ...moved, y };
  if (vy < -HARD_TOUCH) return startFall({ ...moved, y: standing }, { nx: 0, ny: 1, nz: 0 }, vy);
  const speed = free.vx * Math.sin(bird.yaw) - free.vz * Math.cos(bird.yaw);
  return { ...moved, mode: 'walking', y: standing, pitch: 0, speed, holdsDown: true };
}

/**
 * Brakes and sinks to the surface below while the player holds down; then the bird stands. `pitch` and `speed`
 * describe the path as in flight, so that the flight can go on from any moment of a landing.
 */
export function stepLanding(
  bird: BirdState,
  intent: FlightIntent,
  dt: number,
  buildings: readonly Building[],
): BirdState {
  const height = bird.y - surfaceBelow(bird, buildings);
  const lands = intent.climb <= KEEP_INTENT && height <= LAND_HEIGHT + LAND_HEIGHT_MARGIN;
  if (!lands && canFly(bird, height, buildings)) return { ...bird, mode: 'flying' };

  const { vy } = velocity(bird);
  const forward = Math.cos(bird.pitch) * bird.speed;
  const sink = Math.max(MIN_SINK, SINK_PER_METRE * (height - STAND_HEIGHT));
  const nextForward = lands
    ? ease(forward, TOUCHDOWN_SPEED, BRAKE_RESPONSE, dt)
    : ease(forward, CRUISE_SPEED, SPEED_RESPONSE, dt);
  const nextVy = ease(vy, lands ? -sink : RISE_SPEED, SINK_RESPONSE, dt);
  const speed = Math.hypot(nextForward, nextVy);
  const parts = movesPerStep(speed, dt);
  let moved: BirdState = { ...bird, ...steer(bird, intent.turn, dt), speed, pitch: Math.atan2(nextVy, nextForward) };
  for (let i = 0; i < parts && moved.mode === 'landing'; i++) moved = move(moved, dt / parts, buildings);
  return moved;
}

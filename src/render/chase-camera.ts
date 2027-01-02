import type { Building } from '../sim/city';
import { groundHeight } from '../sim/collision';
import type { BirdState } from '../sim/flight';
import type { LookAngles } from './look-around';

interface Point {
  x: number;
  y: number;
  z: number;
}

/** Where the camera stands and the point it looks at. */
export interface ChasePose {
  readonly position: Readonly<Point>;
  readonly target: Readonly<Point>;
}

const BEHIND = 1.3;
const ABOVE = 0.45;
/** The same for a walking bird. */
const WALK_BEHIND = 0.62;
const WALK_ABOVE = 0.16;
/** Lowest place of the camera above the street or the water there, so that the near plane stays out of it. */
const MIN_HEIGHT = 0.1;
/** How far ahead of the bird the camera looks, as a share of its distance behind the bird. */
const LOOK_AHEAD = 0.5;
/** Keeps a horizontal view direction when a wall pushes the camera right above the bird. */
const MIN_LOOK_AHEAD = 0.16;
/** The same while the player looks around: closer, so that the whole bird stays in the picture right below the camera. */
const LOOK_MIN_LOOK_AHEAD = 0.07;

/** How quickly the camera catches up with the bird, per second. The height lags by about 0.4 m in the fastest dive. */
const YAW_RESPONSE = 5;
const HEIGHT_RESPONSE = 38;
/** How quickly the camera returns to its usual place once nothing blocks the view, per second. */
const RETURN_RESPONSE = 2.5;
/** The same while the player looks around: a push from a wall on one side means nothing on the other. */
const LOOK_RETURN_RESPONSE = 10;
/** Closest to the centre of the bird while the player looks around, in metres, so that the camera stays out of its body. */
export const LOOK_MIN_DISTANCE = 0.35;
/** The rules for looking around grow up to this angle, in radians, so that the usual view does not change with a jump. */
export const LOOK_FULL_ANGLE = 0.5;
/**
 * Turned around the bird, the camera can end up on the far side of a house, with no straight way back. After this many
 * seconds without seeing the bird it cuts to its clear place.
 */
const MAX_HIDDEN_TIME = 0.2;
/** How quickly the camera changes between the distances for flying and walking, per second. */
const DISTANCE_RESPONSE = 3;
/**
 * How fast the camera moves around the bird, in m/s, when the clear spot jumps, for example to the other side of a
 * corner. Quick enough that the view is blocked only for a moment, slow enough to be seen as a movement.
 */
export const MAX_SHIFT_SPEED = 9;

export const CAMERA_NEAR = 0.03;
/**
 * Kept free around the camera. More than the corners of the near plane reach on a 32:9 screen (0.08 m), and small
 * enough that a bird touching the corner of a building is outside it (0.2 m / sqrt(3)).
 */
export const CAMERA_MARGIN = 0.1;
/** Enough for the camera to slide along the walls of a street corner. */
const MAX_SLIDES = 3;
const ROUNDING = 1e-6;
const STRAIGHT: LookAngles = { yaw: 0, pitch: 0 };

type Axis = keyof Point;

/** The nearest building face on the way from one point to another. */
interface Hit {
  /** Share of the way; 1 or more means that nothing is in between. */
  t: number;
  axis: Axis;
  /** Coordinate on that axis just outside the face, margin included. */
  face: number;
  /** Whether it is the side of something with an underside, such as a bridge. */
  isDeckSide: boolean;
}

const catchUp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/**
 * A camera that trails the bird with a slight lag. It is never inside a building or in the water, and leaves a building
 * between itself and the bird only for the moment it needs to move around a corner. The player can turn it around the
 * bird.
 */
export function createChaseCamera(
  buildings: readonly Building[],
): (bird: BirdState, dt: number, look?: LookAngles) => ChasePose {
  // Everything below is reused, so that following the bird allocates nothing.
  const water = buildings.filter((building) => building.water);
  const walls = buildings.filter((building) => !building.water);
  const position: Point = { x: 0, y: 0, z: 0 };
  /** Where the camera stood in the previous frame. */
  const last: Point = { x: 0, y: 0, z: 0 };
  /** From the bird to the camera. */
  const offset: Point = { x: 0, y: 0, z: 0 };
  const target: Point = { x: 0, y: 0, z: 0 };
  const pose: ChasePose = { position, target };
  /** How far buildings have pushed the camera away from its usual place. */
  const push: Point = { x: 0, y: 0, z: 0 };
  /** Where the camera was too close to the bird. */
  const crowded: Point = { x: 0, y: 0, z: 0 };
  const hit: Hit = { t: 1, axis: 'x', face: 0, isDeckSide: false };
  let yaw = 0;
  let height = 0;
  /** 0 = at the distance for flying, 1 = for walking. */
  let closeness = 0;
  let started = false;
  /** From the first look around until the view is back to normal and clear. */
  let looking = false;
  /** Whether the side of a bridge stopped the last `clearLine`. */
  let heldByDeck = false;
  /** Seconds since a building came between the bird and a camera that looks around. */
  let hiddenTime = 0;

  const lowestHeight = () => groundHeight(position.x, position.z, water) + MIN_HEIGHT;

  // Results of the current box, see clip().
  let enter = 0;
  let leave = 0;
  let enterAxis: Axis = 'x';
  let enterFace = 0;

  /** Narrows the part of the line to the camera position that is inside the box. */
  function clip(axis: Axis, from: number, min: number, max: number) {
    const along = position[axis] - from;
    if (along === 0) {
      if (from <= min || from >= max) leave = -Infinity;
      return;
    }
    const face = along > 0 ? min : max;
    const near = (face - from) / along;
    if (near > enter) {
      enter = near;
      enterAxis = axis;
      enterFace = face;
    }
    leave = Math.min(leave, ((along > 0 ? max : min) - from) / along);
  }

  /** Keeps `space` around the line free, or as much of it as there is around its start. */
  function findHit(from: Readonly<Point>, space = CAMERA_MARGIN) {
    hit.t = 1;
    const reach = Math.hypot(position.x - from.x, position.y - from.y, position.z - from.z) + CAMERA_MARGIN;
    for (const { x, z, width, depth, height: roof, base = -Infinity } of walls) {
      const gap = Math.max(Math.abs(from.x - x) - width / 2, Math.abs(from.z - z) - depth / 2, from.y - roof, base - from.y);
      if (gap > reach) continue;
      // Between two steps the drawn bird can cut a corner; the line must still start outside the box.
      const margin = Math.min(space, gap - ROUNDING);
      const halfWidth = width / 2 + margin;
      const halfDepth = depth / 2 + margin;
      enter = -Infinity;
      leave = Infinity;
      clip('x', from.x, x - halfWidth, x + halfWidth);
      clip('y', from.y, base - margin, roof + margin);
      clip('z', from.z, z - halfDepth, z + halfDepth);
      if (enter < 0 || enter >= leave || enter >= hit.t) continue;
      hit.t = enter;
      hit.axis = enterAxis;
      hit.isDeckSide = base > -Infinity && enterAxis !== 'y';
      // Just outside, so that a camera held by a wall does not creep into the margin.
      hit.face = enterFace + Math.sign(from[enterAxis] - enterFace) * ROUNDING;
    }
  }

  /**
   * Moves the camera position until the line to it from a point outside the buildings is clear. Takes the smallest
   * move: along the blocking walls, or straight back as a last resort.
   */
  function clearLine(from: Readonly<Point>) {
    heldByDeck = false;
    for (let i = 0; i < MAX_SLIDES; i++) {
      findHit(from);
      if (hit.t >= 1) return;
      heldByDeck ||= hit.isDeckSide;
      position[hit.axis] = hit.face;
    }
    findHit(from);
    if (hit.t >= 1) return;
    position.x = from.x + (position.x - from.x) * hit.t;
    position.y = from.y + (position.y - from.y) * hit.t;
    position.z = from.z + (position.z - from.z) * hit.t;
  }

  /** Limits how far the camera moves around the bird in a frame and keeps it out of buildings on the way. */
  function moveSmoothly(bird: BirdState, dt: number) {
    const clearY = position.y;
    const shiftX = position.x - bird.x - offset.x;
    const shiftY = position.y - bird.y - offset.y;
    const shiftZ = position.z - bird.z - offset.z;
    const shift = Math.hypot(shiftX, shiftY, shiftZ);
    const share = Math.min(1, (MAX_SHIFT_SPEED * dt) / Math.max(shift, ROUNDING));
    position.x = bird.x + offset.x + shiftX * share;
    position.y = bird.y + offset.y + shiftY * share;
    position.z = bird.z + offset.z + shiftZ * share;
    clearLine(last);
    if (!heldByDeck) return;
    // The bird gets away under or over the bridge, and the further it is, the slower the camera would follow up or down.
    const furthest = MAX_SHIFT_SPEED * dt;
    position.y = last.y + Math.max(-furthest, Math.min(furthest, clearY - last.y));
    clearLine(last);
  }

  /** Call after the camera has moved. Cuts to the clear place when the bird has been hidden for too long. */
  function keepBirdInView(bird: BirdState, clearX: number, clearY: number, clearZ: number, dt: number) {
    findHit(bird, 0);
    hiddenTime = hit.t < 1 ? hiddenTime + dt : 0;
    if (hiddenTime <= MAX_HIDDEN_TIME) return;
    hiddenTime = 0;
    position.x = clearX;
    position.y = clearY;
    position.z = clearZ;
  }

  /** Moves the camera straight up or down to this height, or until something is in the way. */
  function moveTo(height: number) {
    position.y = Math.max(height, lowestHeight());
    findHit(crowded);
    if (hit.t < 1) position.y = hit.face;
  }

  /** Raises the camera above a bird that it is too close to. Where a bridge leaves no room for that, it goes below. */
  function keepOutOfBird(bird: BirdState, nearest: number) {
    const level = Math.hypot(position.x - bird.x, position.z - bird.z);
    if (Math.hypot(level, position.y - bird.y) >= nearest) return;
    const aside = Math.sqrt(nearest ** 2 - level ** 2);
    crowded.x = position.x;
    crowded.y = position.y;
    crowded.z = position.z;
    moveTo(bird.y + aside);
    if (hit.t >= 1) return;
    const highest = position.y;
    moveTo(bird.y - aside);
    // Too little room on both sides: the better one.
    if (Math.abs(position.y - bird.y) < Math.abs(highest - bird.y)) position.y = highest;
  }

  return (bird, dt, look = STRAIGHT) => {
    const first = !started;
    if (first) {
      started = true;
      yaw = bird.yaw;
      height = bird.y;
      closeness = bird.mode === 'walking' ? 1 : 0;
    }
    yaw += (bird.yaw - yaw) * catchUp(YAW_RESPONSE, dt);
    height += (bird.y - height) * catchUp(HEIGHT_RESPONSE, dt);
    closeness += ((bird.mode === 'walking' ? 1 : 0) - closeness) * catchUp(DISTANCE_RESPONSE, dt);
    const straightBehind = BEHIND + (WALK_BEHIND - BEHIND) * closeness;
    const straightAbove = ABOVE + (WALK_ABOVE - ABOVE) * closeness;
    // Looking up or down moves the camera along a circle around the bird.
    const cosPitch = Math.cos(look.pitch);
    const sinPitch = Math.sin(look.pitch);
    const behind = straightBehind * cosPitch + straightAbove * sinPitch;
    const raised = straightAbove * (cosPitch - 1) - straightBehind * sinPitch;
    const lookYaw = yaw + look.yaw;
    const forwardX = Math.sin(lookYaw);
    const forwardZ = -Math.cos(lookYaw);
    const turned = Math.hypot(look.yaw, look.pitch);
    const share = Math.min(1, turned / LOOK_FULL_ANGLE);
    const usualX = bird.x - forwardX * behind;
    const usualY = height + ABOVE + (WALK_ABOVE - ABOVE) * closeness + raised;
    const usualZ = bird.z - forwardZ * behind;

    const keep = 1 - catchUp(turned > 0 ? LOOK_RETURN_RESPONSE : RETURN_RESPONSE, dt);
    position.x = usualX + push.x * keep;
    position.y = usualY + push.y * keep;
    position.z = usualZ + push.z * keep;
    clearLine(bird);
    position.y = Math.max(position.y, lowestHeight());
    push.x = position.x - usualX;
    push.y = position.y - usualY;
    push.z = position.z - usualZ;

    if (!first) moveSmoothly(bird, dt);
    looking = turned > 0 || (looking && hiddenTime > 0);
    if (looking) keepBirdInView(bird, usualX + push.x, usualY + push.y, usualZ + push.z, dt);
    position.y = Math.max(position.y, lowestHeight());
    keepOutOfBird(bird, LOOK_MIN_DISTANCE * share);
    last.x = position.x;
    last.y = position.y;
    last.z = position.z;
    offset.x = position.x - bird.x;
    offset.y = position.y - bird.y;
    offset.z = position.z - bird.z;

    const distance = Math.hypot(position.x - bird.x, position.z - bird.z);
    const nearest = MIN_LOOK_AHEAD + (LOOK_MIN_LOOK_AHEAD - MIN_LOOK_AHEAD) * share;
    const ahead = Math.max(distance * LOOK_AHEAD, nearest);
    target.x = bird.x + forwardX * ahead;
    target.y = bird.y;
    target.z = bird.z + forwardZ * ahead;
    return pose;
  };
}

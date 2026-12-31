import type { Building } from '../sim/city';
import type { BirdState } from '../sim/flight';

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
/** Lowest place of the camera, so that the near plane stays above the street. */
const MIN_HEIGHT = 0.1;
/** How far ahead of the bird the camera looks, as a share of its distance behind the bird. */
const LOOK_AHEAD = 0.5;
/** Keeps a horizontal view direction when a wall pushes the camera right above the bird. */
const MIN_LOOK_AHEAD = 0.16;

/** How quickly the camera catches up with the bird, per second. The height lags by about 0.4 m in the fastest dive. */
const YAW_RESPONSE = 5;
const HEIGHT_RESPONSE = 38;
/** How quickly the camera returns to its usual place once nothing blocks the view, per second. */
const RETURN_RESPONSE = 2.5;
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

type Axis = keyof Point;

/** The nearest building face on the way from one point to another. */
interface Hit {
  /** Share of the way; 1 or more means that nothing is in between. */
  t: number;
  axis: Axis;
  /** Coordinate on that axis just outside the face, margin included. */
  face: number;
}

const catchUp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/**
 * A camera that trails the bird with a slight lag. It is never inside a building, and leaves one between itself and
 * the bird only for the moment it needs to move around a corner.
 */
export function createChaseCamera(buildings: readonly Building[]): (bird: BirdState, dt: number) => ChasePose {
  // Everything below is reused, so that following the bird allocates nothing.
  const position: Point = { x: 0, y: 0, z: 0 };
  /** Where the camera stood in the previous frame. */
  const last: Point = { x: 0, y: 0, z: 0 };
  /** From the bird to the camera. */
  const offset: Point = { x: 0, y: 0, z: 0 };
  const target: Point = { x: 0, y: 0, z: 0 };
  const pose: ChasePose = { position, target };
  /** How far buildings have pushed the camera away from its usual place. */
  const push: Point = { x: 0, y: 0, z: 0 };
  const hit: Hit = { t: 1, axis: 'x', face: 0 };
  let yaw = 0;
  let height = 0;
  /** 0 = at the distance for flying, 1 = for walking. */
  let closeness = 0;
  let started = false;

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

  function findHit(from: Readonly<Point>) {
    hit.t = 1;
    const reach = Math.hypot(position.x - from.x, position.y - from.y, position.z - from.z) + CAMERA_MARGIN;
    for (const { x, z, width, depth, height: roof } of buildings) {
      const gap = Math.max(Math.abs(from.x - x) - width / 2, Math.abs(from.z - z) - depth / 2, from.y - roof);
      if (gap > reach) continue;
      // Between two steps the drawn bird can cut a corner; the line must still start outside the box.
      const margin = Math.min(CAMERA_MARGIN, gap - ROUNDING);
      const halfWidth = width / 2 + margin;
      const halfDepth = depth / 2 + margin;
      enter = -Infinity;
      leave = Infinity;
      clip('x', from.x, x - halfWidth, x + halfWidth);
      clip('y', from.y, -margin, roof + margin);
      clip('z', from.z, z - halfDepth, z + halfDepth);
      if (enter < 0 || enter >= leave || enter >= hit.t) continue;
      hit.t = enter;
      hit.axis = enterAxis;
      // Just outside, so that a camera held by a wall does not creep into the margin.
      hit.face = enterFace + Math.sign(from[enterAxis] - enterFace) * ROUNDING;
    }
  }

  /**
   * Moves the camera position until the line to it from a point outside the buildings is clear. Takes the smallest
   * move: along the blocking walls, or straight back as a last resort.
   */
  function clearLine(from: Readonly<Point>) {
    for (let i = 0; i < MAX_SLIDES; i++) {
      findHit(from);
      if (hit.t >= 1) return;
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
    const shiftX = position.x - bird.x - offset.x;
    const shiftY = position.y - bird.y - offset.y;
    const shiftZ = position.z - bird.z - offset.z;
    const shift = Math.hypot(shiftX, shiftY, shiftZ);
    const share = Math.min(1, (MAX_SHIFT_SPEED * dt) / Math.max(shift, ROUNDING));
    position.x = bird.x + offset.x + shiftX * share;
    position.y = bird.y + offset.y + shiftY * share;
    position.z = bird.z + offset.z + shiftZ * share;
    clearLine(last);
  }

  return (bird, dt) => {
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
    const behind = BEHIND + (WALK_BEHIND - BEHIND) * closeness;
    const forwardX = Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const usualX = bird.x - forwardX * behind;
    const usualY = height + ABOVE + (WALK_ABOVE - ABOVE) * closeness;
    const usualZ = bird.z - forwardZ * behind;

    const keep = 1 - catchUp(RETURN_RESPONSE, dt);
    position.x = usualX + push.x * keep;
    position.y = usualY + push.y * keep;
    position.z = usualZ + push.z * keep;
    clearLine(bird);
    position.y = Math.max(position.y, MIN_HEIGHT);
    push.x = position.x - usualX;
    push.y = position.y - usualY;
    push.z = position.z - usualZ;

    if (!first) moveSmoothly(bird, dt);
    position.y = Math.max(position.y, MIN_HEIGHT);
    last.x = position.x;
    last.y = position.y;
    last.z = position.z;
    offset.x = position.x - bird.x;
    offset.y = position.y - bird.y;
    offset.z = position.z - bird.z;

    const distance = Math.hypot(position.x - bird.x, position.z - bird.z);
    const ahead = Math.max(distance * LOOK_AHEAD, MIN_LOOK_AHEAD);
    target.x = bird.x + forwardX * ahead;
    target.y = bird.y;
    target.z = bird.z + forwardZ * ahead;
    return pose;
  };
}

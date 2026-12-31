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

const BEHIND = 2;
const ABOVE = 0.7;
/** How far ahead of the bird the camera looks, as a share of its distance behind the bird. */
const LOOK_AHEAD = 0.5;
/** Keeps a horizontal view direction when a wall pushes the camera right above the bird. */
const MIN_LOOK_AHEAD = 0.25;

/** How quickly the camera catches up with the bird, per second. The height lags by about 0.6 m in the fastest dive. */
const YAW_RESPONSE = 5;
const HEIGHT_RESPONSE = 25;
/** How quickly the camera returns to its usual place once nothing blocks the view, per second. */
const RETURN_RESPONSE = 2.5;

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

/** The nearest building face between the bird and the camera. */
interface Hit {
  /** Share of the way from the bird to the camera; 1 or more means a clear view. */
  t: number;
  axis: Axis;
  /** Coordinate of the face on that axis, margin included. */
  face: number;
}

const catchUp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** A camera that trails the bird with a slight lag and never has a building in between. */
export function createChaseCamera(buildings: readonly Building[]): (bird: BirdState, dt: number) => ChasePose {
  // Everything below is reused, so that following the bird allocates nothing.
  const position: Point = { x: 0, y: 0, z: 0 };
  const target: Point = { x: 0, y: 0, z: 0 };
  const pose: ChasePose = { position, target };
  /** How far buildings have pushed the camera away from its usual place. */
  const push: Point = { x: 0, y: 0, z: 0 };
  const hit: Hit = { t: 1, axis: 'x', face: 0 };
  let yaw = 0;
  let height = 0;
  let started = false;

  // Results of the current box, see clip().
  let enter = 0;
  let leave = 0;
  let enterAxis: Axis = 'x';
  let enterFace = 0;

  /** Narrows the part of the line from the bird to the camera that is inside the box. */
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

  function findHit(bird: BirdState) {
    hit.t = 1;
    for (const { x, z, width, depth, height: roof } of buildings) {
      const gap = Math.max(Math.abs(bird.x - x) - width / 2, Math.abs(bird.z - z) - depth / 2, bird.y - roof);
      // Between two steps the drawn bird can cut a corner; the line to the camera must still start outside the box.
      const margin = Math.min(CAMERA_MARGIN, gap - ROUNDING);
      const halfWidth = width / 2 + margin;
      const halfDepth = depth / 2 + margin;
      enter = -Infinity;
      leave = Infinity;
      clip('x', bird.x, x - halfWidth, x + halfWidth);
      clip('y', bird.y, -margin, roof + margin);
      clip('z', bird.z, z - halfDepth, z + halfDepth);
      if (enter < 0 || enter >= leave || enter >= hit.t) continue;
      hit.t = enter;
      hit.axis = enterAxis;
      hit.face = enterFace;
    }
  }

  /** Clears the view with the smallest move: along the blocking walls, or straight in as a last resort. */
  function clearView(bird: BirdState) {
    for (let i = 0; i < MAX_SLIDES; i++) {
      findHit(bird);
      if (hit.t >= 1) return;
      position[hit.axis] = hit.face;
    }
    findHit(bird);
    if (hit.t >= 1) return;
    position.x = bird.x + (position.x - bird.x) * hit.t;
    position.y = bird.y + (position.y - bird.y) * hit.t;
    position.z = bird.z + (position.z - bird.z) * hit.t;
  }

  return (bird, dt) => {
    if (!started) {
      started = true;
      yaw = bird.yaw;
      height = bird.y;
    }
    yaw += (bird.yaw - yaw) * catchUp(YAW_RESPONSE, dt);
    height += (bird.y - height) * catchUp(HEIGHT_RESPONSE, dt);
    const forwardX = Math.sin(yaw);
    const forwardZ = -Math.cos(yaw);
    const usualX = bird.x - forwardX * BEHIND;
    const usualY = height + ABOVE;
    const usualZ = bird.z - forwardZ * BEHIND;

    const keep = 1 - catchUp(RETURN_RESPONSE, dt);
    position.x = usualX + push.x * keep;
    position.y = usualY + push.y * keep;
    position.z = usualZ + push.z * keep;
    clearView(bird);
    push.x = position.x - usualX;
    push.y = position.y - usualY;
    push.z = position.z - usualZ;

    const distance = Math.hypot(position.x - bird.x, position.z - bird.z);
    const ahead = Math.max(distance * LOOK_AHEAD, MIN_LOOK_AHEAD);
    target.x = bird.x + forwardX * ahead;
    target.y = bird.y;
    target.z = bird.z + forwardZ * ahead;
    return pose;
  };
}

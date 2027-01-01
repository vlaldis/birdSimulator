import { MathUtils, type Vector3 } from 'three';

/** Distances from the middle of a person to the line of sight between which the person appears, in metres. */
const IN_THE_WAY = 0.35;
const ASIDE = 0.6;
/** Somebody who stands this much further away than the bird is not in the way at all. */
const BEYOND = 0.25;
/** A view from straight above has no direction along the ground; shorter than this it does not count as one. */
const SHORTEST_VIEW = 0.05;

/**
 * How solid a person looks from this camera: 0 for somebody who touches the camera or stands between it and the bird,
 * 1 for everybody else. The whole person dissolves, because a part of a body in the air would look odd.
 */
export function solidityOf(x: number, z: number, height: number, camera: Readonly<Vector3>, bird: Readonly<Vector3>): number {
  const wayX = bird.x - camera.x;
  const wayY = bird.y - camera.y;
  const wayZ = bird.z - camera.z;
  const toX = x - camera.x;
  const toZ = z - camera.z;
  const flat = wayX * wayX + wayZ * wayZ;
  const along = toX * wayX + toZ * wayZ;

  // The point of the line of sight closest to the person, as a share of the way to the bird.
  let share = flat > 0 ? MathUtils.clamp(along / flat, 0, 1) : 0;
  if (camera.y + wayY * share > height) {
    // It passes above, so take the point closest to the top of the head, or where the line comes down to that height.
    const way = flat + wayY * wayY;
    share = way > 0 ? MathUtils.clamp((along + (height - camera.y) * wayY) / way, 0, 1) : 0;
    if (camera.y + wayY * share < height) share = (height - camera.y) / wayY;
  }
  const above = Math.max(0, camera.y + wayY * share - height);
  const distance = Math.sqrt((toX - wayX * share) ** 2 + (toZ - wayZ * share) ** 2 + above * above);

  const length = Math.sqrt(flat);
  const beyond = along / Math.max(length, SHORTEST_VIEW) - length;
  return Math.max(MathUtils.smoothstep(distance, IN_THE_WAY, ASIDE), MathUtils.smoothstep(beyond, 0, BEYOND));
}

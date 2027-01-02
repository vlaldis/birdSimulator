import type { Building } from './city';

// The ground is not solid here: it is the street at y = 0, or the surface of water where there is some. Functions that
// look for obstacles take no notice of it, and only `groundHeight` and `supportHeight` tell where it is.

export interface Contact {
  /** Corrected centre, just touching the building. */
  x: number;
  y: number;
  z: number;
  /** Unit normal, pointing away from the building. */
  nx: number;
  ny: number;
  nz: number;
}

/** Tops this close to the feet are stood on rather than walked into, and undersides this close to the head are free. */
const TOLERANCE = 0.01;
/** From the feet to the top of the body: as high as the sphere that the bird collides as in flight. */
export const BODY_HEIGHT = 0.27;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Whether the point is above or below the box, or in it. */
const isAbove = (x: number, z: number, building: Building) =>
  Math.abs(x - building.x) <= building.width / 2 && Math.abs(z - building.z) <= building.depth / 2;

/** Height of the street, or of the water that replaces it here. Bridges above do not count. */
export function groundHeight(x: number, z: number, buildings: readonly Building[]): number {
  let level = -Infinity;
  for (const building of buildings) {
    if (building.water && isAbove(x, z, building)) level = Math.max(level, building.height);
  }
  return level === -Infinity ? 0 : level;
}

/**
 * Finds the deepest overlap of a sphere with the buildings, or null when it is clear of them all. A sphere that touches
 * an underside gets a normal that points down. Water is no obstacle.
 */
export function resolveCollision(
  x: number,
  y: number,
  z: number,
  radius: number,
  buildings: readonly Building[],
): Contact | null {
  let contact: Contact | null = null;
  let deepest = 0;

  const consider = (depth: number, nx: number, ny: number, nz: number) => {
    if (depth <= deepest) return;
    deepest = depth;
    contact = { x: x + nx * depth, y: y + ny * depth, z: z + nz * depth, nx, ny, nz };
  };

  for (const building of buildings) {
    const fromX = x - building.x;
    const fromZ = z - building.z;
    const halfWidth = building.width / 2;
    const halfDepth = building.depth / 2;
    const base = building.base ?? -Infinity;
    if (Math.abs(fromX) >= halfWidth + radius || Math.abs(fromZ) >= halfDepth + radius) continue;
    if (building.water || y >= building.height + radius || y <= base - radius) continue;

    // From the closest point of the building to the centre of the sphere.
    const dx = fromX - clamp(fromX, -halfWidth, halfWidth);
    const dy = y - clamp(y, base, building.height);
    const dz = fromZ - clamp(fromZ, -halfDepth, halfDepth);
    const distance = Math.hypot(dx, dy, dz);
    if (distance > 0) {
      consider(radius - distance, dx / distance, dy / distance, dz / distance);
      continue;
    }

    // The centre is inside: leave through the nearest side, but never into the ground.
    const toWallX = halfWidth - Math.abs(fromX);
    const toWallZ = halfDepth - Math.abs(fromZ);
    const toRoof = building.height - y;
    const toBase = base > -Infinity && base > groundHeight(x, z, buildings) ? y - base : Infinity;
    if (toRoof <= toWallX && toRoof <= toWallZ && toRoof <= toBase) consider(toRoof + radius, 0, 1, 0);
    else if (toBase <= toWallX && toBase <= toWallZ) consider(toBase + radius, 0, -1, 0);
    else if (toWallX <= toWallZ) consider(toWallX + radius, fromX < 0 ? -1 : 1, 0, 0);
    else consider(toWallZ + radius, 0, 0, fromZ < 0 ? -1 : 1);
  }
  return contact;
}

/**
 * Whether a sphere can move straight from one point to the other without touching a building. It may pass under one
 * with a `base`. The street and water do not stop it.
 */
export function isPathFree(
  x: number,
  y: number,
  z: number,
  toX: number,
  toY: number,
  toZ: number,
  radius: number,
  buildings: readonly Building[],
): boolean {
  for (let i = 0; i < buildings.length; i++) {
    const building = buildings[i]!;
    if (building.water) continue;
    const halfWidth = building.width / 2 + radius;
    const halfDepth = building.depth / 2 + radius;
    const top = building.height + radius;
    const bottom = (building.base ?? -Infinity) - radius;
    // Most buildings are nowhere near.
    if (Math.min(x, toX) >= building.x + halfWidth || Math.max(x, toX) <= building.x - halfWidth) continue;
    if (Math.min(z, toZ) >= building.z + halfDepth || Math.max(z, toZ) <= building.z - halfDepth) continue;
    if (Math.min(y, toY) >= top || Math.max(y, toY) <= bottom) continue;

    // The share of the path that lies inside the box, cut down axis by axis.
    let enter = 0;
    let leave = 1;
    const cut = (from: number, move: number, half: number) => {
      if (move === 0) return;
      const a = (-half - from) / move;
      const b = (half - from) / move;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    };
    cut(x - building.x, toX - x, halfWidth);
    cut(z - building.z, toZ - z, halfDepth);
    if (toY !== y) {
      const atTop = (top - y) / (toY - y);
      const atBottom = (bottom - y) / (toY - y);
      enter = Math.max(enter, Math.min(atTop, atBottom));
      leave = Math.min(leave, Math.max(atTop, atBottom));
    }
    if (enter < leave) return false;
  }
  return true;
}

/** Whether a bird with its feet at this height can stand on the building or fall to it. */
const isBelow = (building: Building, feet: number) => building.height <= feet + TOLERANCE;

/**
 * Finds the deepest horizontal overlap of a bird on its feet with the buildings around it, or null. Works with
 * buildings inside each other, such as a chimney that runs down through its house. What is below the feet, water and
 * an underside above the body are not in the way. `bodyHeight` is how far up from `feet` to look: pass more to ask from
 * a place below the feet.
 */
export function resolveWalls(
  x: number,
  z: number,
  feet: number,
  radius: number,
  buildings: readonly Building[],
  bodyHeight = BODY_HEIGHT,
): Contact | null {
  let contact: Contact | null = null;
  let deepest = 0;

  const consider = (depth: number, nx: number, nz: number) => {
    if (depth <= deepest) return;
    deepest = depth;
    contact = { x: x + nx * depth, y: feet, z: z + nz * depth, nx, ny: 0, nz };
  };

  for (const building of buildings) {
    const fromX = x - building.x;
    const fromZ = z - building.z;
    const halfWidth = building.width / 2;
    const halfDepth = building.depth / 2;
    if (Math.abs(fromX) >= halfWidth + radius || Math.abs(fromZ) >= halfDepth + radius) continue;
    if (building.water || isBelow(building, feet)) continue;
    if ((building.base ?? -Infinity) >= feet + bodyHeight - TOLERANCE) continue;

    const dx = fromX - clamp(fromX, -halfWidth, halfWidth);
    const dz = fromZ - clamp(fromZ, -halfDepth, halfDepth);
    const distance = Math.hypot(dx, dz);
    const toWallX = halfWidth - Math.abs(fromX);
    const toWallZ = halfDepth - Math.abs(fromZ);
    if (distance > 0) consider(radius - distance, dx / distance, dz / distance);
    else if (toWallX <= toWallZ) consider(toWallX + radius, fromX < 0 ? -1 : 1, 0);
    else consider(toWallZ + radius, 0, fromZ < 0 ? -1 : 1);
  }
  return contact;
}

/**
 * Height of what a bird with its feet at this height stands on or falls to: the highest roof or bridge below, else the
 * ground, which is the street or water. What is above the feet does not count, such as the bridge over a floating bird.
 * Only the ground does: at a place without water the answer is at least 0, even for feet down in the river.
 * Without `posts` it leaves out the tops of trunks and lamps.
 */
export function supportHeight(x: number, z: number, feet: number, buildings: readonly Building[], posts = true): number {
  let ground = -Infinity;
  let support = -Infinity;
  for (const building of buildings) {
    if (!isAbove(x, z, building)) continue;
    if (building.water) ground = Math.max(ground, building.height);
    else if (isBelow(building, feet) && (posts || !building.post)) support = Math.max(support, building.height);
  }
  return Math.max(support, ground === -Infinity ? 0 : ground);
}

import type { Building } from './city';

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

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Finds the deepest overlap of a sphere with the buildings, or null when it is clear of them all. */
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
    if (Math.abs(fromX) >= halfWidth + radius || Math.abs(fromZ) >= halfDepth + radius) continue;
    if (y >= building.height + radius) continue;

    // From the closest point of the building to the centre of the sphere.
    const dx = fromX - clamp(fromX, -halfWidth, halfWidth);
    const dy = Math.max(y - building.height, 0);
    const dz = fromZ - clamp(fromZ, -halfDepth, halfDepth);
    const distance = Math.hypot(dx, dy, dz);
    if (distance > 0) {
      consider(radius - distance, dx / distance, dy / distance, dz / distance);
      continue;
    }

    // The centre is inside: leave through the nearest wall or the roof, never through the ground.
    const toWallX = halfWidth - Math.abs(fromX);
    const toWallZ = halfDepth - Math.abs(fromZ);
    const toRoof = building.height - y;
    if (toRoof <= toWallX && toRoof <= toWallZ) consider(toRoof + radius, 0, 1, 0);
    else if (toWallX <= toWallZ) consider(toWallX + radius, fromX < 0 ? -1 : 1, 0, 0);
    else consider(toWallZ + radius, 0, 0, fromZ < 0 ? -1 : 1);
  }
  return contact;
}

import type { Building } from './city';

/** Everything solid that matters to a bird at this place. Never copies, so that asking costs nothing. */
export type SolidsNear = (x: number, z: number) => readonly Building[];

/**
 * A list from `mapSolids` has everything at most this far away, in metres. That is further than a bird gets or looks in
 * one step, in a whole fall or at a take-off.
 */
export const NEAR_REACH = 20;
const CELL = 10;

/** Sorts solids by place once. The lists keep the order of `solids`. */
export function mapSolids(solids: readonly Building[]): SolidsNear {
  if (solids.length === 0) return () => solids;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const { x, z, width, depth } of solids) {
    minX = Math.min(minX, x - width / 2);
    maxX = Math.max(maxX, x + width / 2);
    minZ = Math.min(minZ, z - depth / 2);
    maxZ = Math.max(maxZ, z + depth / 2);
  }
  const lastColumn = Math.floor((maxX - minX) / CELL);
  const lastRow = Math.floor((maxZ - minZ) / CELL);
  // Outside the city the nearest cell on its edge is right as well: nothing is further from it than from the bird.
  const columnOf = (x: number) => Math.min(lastColumn, Math.max(0, Math.floor((x - minX) / CELL)));
  const rowOf = (z: number) => Math.min(lastRow, Math.max(0, Math.floor((z - minZ) / CELL)));

  const cells: Building[][] = Array.from({ length: (lastColumn + 1) * (lastRow + 1) }, () => []);
  for (const solid of solids) {
    const reachX = solid.width / 2 + NEAR_REACH;
    const reachZ = solid.depth / 2 + NEAR_REACH;
    for (let row = rowOf(solid.z - reachZ); row <= rowOf(solid.z + reachZ); row++) {
      for (let column = columnOf(solid.x - reachX); column <= columnOf(solid.x + reachX); column++) {
        cells[row * (lastColumn + 1) + column]!.push(solid);
      }
    }
  }
  return (x, z) => cells[rowOf(z) * (lastColumn + 1) + columnOf(x)]!;
}
